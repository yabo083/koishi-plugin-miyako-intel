import type { Context } from 'koishi'
import { h } from 'koishi'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { ChannelConfig } from '../types'
import type { ScopedLogger } from '../core/logger'
import type { DeliveryHandle } from '../core/delivery'
import { TIMEZONE } from '../core/constants'
import type { ChannelEmojiMap, ChannelPost } from './types'
import type { ChannelRuntime } from './runtime'
import { renderChannelCardPage } from './card'

export interface ChannelPoller {
  check: () => Promise<void>
  pushLatest: (type?: string, target?: string) => Promise<{ id: string; type: string; target: string }>
  start: () => () => void
}

export interface ChannelPollerDeps {
  ctx: Context
  config: ChannelConfig
  runtime: ChannelRuntime
  delivery: DeliveryHandle
  logger: ScopedLogger
}

const SCOPE = 'miyako-intel:channel'
const NAVIGATION_TIMEOUT_MS = 30_000

/**
 * 新动态轮询：按 pollCron（默认每天 3 次）拉一页，只比对首条 id。
 * 发现新动态就逐条渲染单卡广播；music 额外发一条语音。
 */
export function createChannelPoller(deps: ChannelPollerDeps): ChannelPoller {
  const { ctx, config, runtime, delivery, logger } = deps
  const stateFile = path.join(ctx.baseDir, 'data', 'miyako-intel', 'channel-state.json')
  let lastSeenId: string | undefined
  let stateLoaded = false
  let running = false

  async function loadState() {
    if (stateLoaded) return
    try {
      const raw = await fs.readFile(stateFile, 'utf8')
      const state = JSON.parse(raw) as { lastSeenId?: string }
      if (state?.lastSeenId) lastSeenId = state.lastSeenId
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        logger.warn(`读取动态频道游标失败：${(error as Error)?.message || error}`)
      }
    }
    stateLoaded = true
  }

  async function saveState(id: string) {
    lastSeenId = id
    try {
      await fs.mkdir(path.dirname(stateFile), { recursive: true })
      const temporary = `${stateFile}.${process.pid}.tmp`
      await fs.writeFile(temporary, JSON.stringify({ lastSeenId: id, updatedAt: Date.now() }), 'utf8')
      await fs.rename(temporary, stateFile)
    } catch (error) {
      logger.warn(`保存动态频道游标失败：${(error as Error)?.message || error}`)
    }
  }

  async function renderCard(post: ChannelPost, emojis: ChannelEmojiMap) {
    const puppeteer = ctx.puppeteer
    if (!puppeteer || typeof puppeteer.page !== 'function') throw new Error('未检测到 koishi-plugin-puppeteer 服务')
    const html = renderChannelCardPage(post, {
      emojis,
      identityName: config.identityName || '',
    })
    const page = await puppeteer.page()
    try {
      await page.setViewport({ width: 441, height: 900, deviceScaleFactor: 2 })
      await page.setContent(html, { waitUntil: 'networkidle2', timeout: NAVIGATION_TIMEOUT_MS })
      await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => undefined) : undefined)).catch(() => undefined)
      await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete), { timeout: 10_000 }).catch(() => undefined)
      const target = await page.$('.cc-card')
      if (!target) throw new Error('动态卡片截图节点创建失败')
      let buffer = await target.screenshot({ type: 'png' })
      if (buffer.byteLength > 2 * 1024 * 1024) {
        buffer = await target.screenshot({ type: 'jpeg', quality: 90 })
      }
      return Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
    } finally {
      await page.close?.().catch?.(() => undefined)
    }
  }

  async function pushPost(post: ChannelPost, emojis: ChannelEmojiMap, dedupeKey = post.id, channelOverride?: string[]) {
    const channels = (channelOverride ?? config.channels).map((item) => item.trim()).filter(Boolean)
    if (!channels.length) return
    const image = await renderCard(post, emojis)
    if (!delivery.broadcast) throw new Error('miyako-delivery 未提供 broadcast')
    const result = await delivery.broadcast(channels.map((channelId) => ({
      target: { channelId },
      elements: [h.image(`data:image/png;base64,${image.toString('base64')}`)],
      scope: SCOPE,
      dedupeKey,
    })))
    for (const outcome of result.outcomes) {
      if (!outcome.ok) {
        logger.warn(`动态推送失败（${outcome.target?.channelId ?? '未知频道'}）：${outcome.error?.code ?? 'UNKNOWN'} ${outcome.error?.message ?? ''}`.trim())
      }
    }
    if (!result.ok) throw new Error('部分频道卡片投递失败，保留游标等待下一轮重试')
    const music = post.type === 'music' && config.sendMusicVoice
      ? (post.assets || []).find((asset) => asset?.type === 'music' && asset.url)
      : undefined
    if (!music?.url) return
    const voice = await delivery.broadcast(channels.map((channelId) => ({
      target: { channelId },
      elements: [h.audio(music.url)],
      scope: SCOPE,
      dedupeKey: `${dedupeKey}:voice`,
    })))
    for (const outcome of voice.outcomes) {
      if (!outcome.ok) {
        logger.warn(`动态语音推送失败（${outcome.target?.channelId ?? '未知频道'}）：${outcome.error?.code ?? 'UNKNOWN'} ${outcome.error?.message ?? ''}`.trim())
      }
    }
  }

  async function check() {
    if (running) {
      logger.debug('动态频道上一轮仍在运行，跳过本次触发。')
      return
    }
    if (!config.enabled) return
    if (!config.channels.some((item) => String(item || '').trim())) {
      logger.debug('动态频道未配置推送目标，跳过。')
      return
    }
    running = true
    try {
      await runtime.ready()
      await loadState()
      if (!runtime.client.configured) {
        logger.debug('动态频道尚未登录，跳过。')
        return
      }
      const page = await runtime.client.fetchPosts({ limit: Math.max(1, config.pageSize) })
      const first = page.posts[0]
      if (!first) return
      if (!lastSeenId) {
        await saveState(first.id)
        logger.info(`动态频道已记录游标：${first.id}`)
        return
      }
      if (first.id === lastSeenId) return
      const index = page.posts.findIndex((post) => post.id === lastSeenId)
      const fresh = (index >= 0 ? page.posts.slice(0, index) : page.posts).reverse()
      if (!fresh.length) return
      const emojis = await runtime.client.fetchEmojis()
      logger.info(`动态频道发现 ${fresh.length} 条新动态。`)
      let failed = false
      for (const post of fresh) {
        try {
          await pushPost(post, emojis)
        } catch (error) {
          failed = true
          logger.warn(`动态卡片「${post.id}」推送失败：${(error as Error)?.message || error}`)
        }
      }
      if (!failed) await saveState(first.id)
    } finally {
      running = false
    }
  }

  async function pushLatest(type?: string, target?: string) {
    await runtime.ready()
    if (!runtime.client.configured) throw new Error('动态频道尚未登录')
    const testTarget = (target || config.testChannel || config.channels[0] || '').trim()
    if (!testTarget) throw new Error('未配置测试推送目标')
    const page = await runtime.client.fetchPosts({ limit: Math.max(1, config.pageSize) })
    const post = type ? page.posts.find((item) => item.type === type) : page.posts[0]
    if (!post) throw new Error(type ? `没有找到 ${type} 类型的动态` : '官方接口没有返回动态')
    const emojis = await runtime.client.fetchEmojis()
    await pushPost(post, emojis, `test:${post.id}:${Date.now()}`, [testTarget])
    return { id: post.id, type: post.type, target: testTarget }
  }

  return {
    check,
    pushLatest,
    start() {
      if (!config.enabled) return () => undefined
      try {
        return delivery.scheduleCron(config.pollCron, check, { timeZone: TIMEZONE })
      } catch (error) {
        logger.warn(`动态频道 pollCron「${config.pollCron}」无效：${(error as Error)?.message || error}`)
        return () => undefined
      }
    },
  }
}
