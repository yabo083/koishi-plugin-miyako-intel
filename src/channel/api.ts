import type { ChannelAuthData, ChannelEmojiMap, ChannelFeedPage, ChannelPost } from './types'
import { loginWithPhoneCode, loginWithPhonePassword, sendPhoneCode } from './login'

const CHANNEL_BASE = 'https://ak-webview.hypergryph.com/sub-server/communication-channel'
const ACCOUNT_BASE = 'https://as.hypergryph.com'
const BINDING_BASE = 'https://binding-api-account-prod.hypergryph.com'
const APP_CODE = 'be36d44aa36bfb5b'
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export class ChannelApiError extends Error {
  constructor(message: string, readonly code?: number, readonly status?: number) {
    super(message)
    this.name = 'ChannelApiError'
  }
}

export interface ChannelClientOptions {
  /** 已保存的鹰角账号 token（网页登录会话；用于换取 OAuth → 绑定角色 → u8_token） */
  accountToken?: string
  /** 已持有的 u8_token；配置后跳过账号链路，便于本地调试 */
  u8Token?: string
  /** 读取当前账号昵称（卡片底部身份行） */
  onAuth?: (auth: ChannelAuthData) => void
  /** 登录成功/昵称刷新后落盘（只含账号 token 与昵称） */
  onCredential?: (credential: { accountToken: string; nickname?: string }) => void | Promise<void>
  /** 退出登录时清理落盘 */
  onLogout?: () => void | Promise<void>
  /** 最小请求间隔，避免连续刷新触发风控 */
  minIntervalMs?: number
  /** 动态列表缓存时间 */
  feedTtlMs?: number
  /** emoji 缓存时间 */
  emojiTtlMs?: number
  now?: () => number
  fetch?: typeof fetch
}

interface JsonResponse<T> {
  status: number
  headers: Headers
  body: T | null
  notModified: boolean
}

interface CacheEntry<T> {
  value: T
  expiresAt: number
  etag?: string
}

/**
 * 动态频道的私有 REST 客户端。
 *
 * 认证链路（服务端不开游戏时必须走这条）：
 *   accountToken → as/oauth2/grant → OAuth
 *   OAuth → binding_list(arknights) → uid
 *   OAuth + uid → u8_token_by_uid → u8_token
 *   u8_token → /api/auth/token → Bearer（默认 2 小时）
 */
export class ChannelClient {
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly minIntervalMs: number
  private readonly feedTtlMs: number
  private readonly emojiTtlMs: number
  private nextCallAt = 0

  private accountToken?: string
  private auth?: { token: string; expiresAt: number; nickname: string }
  private authInflight?: Promise<{ token: string; expiresAt: number; nickname: string }>
  private feedCache = new Map<string, CacheEntry<ChannelFeedPage>>()
  private feedInflight = new Map<string, Promise<ChannelFeedPage>>()
  private emojiCache?: CacheEntry<ChannelEmojiMap>
  private emojiInflight?: Promise<ChannelEmojiMap>

  constructor(private readonly options: ChannelClientOptions = {}) {
    this.accountToken = options.accountToken
    this.fetchImpl = options.fetch || globalThis.fetch
    this.now = options.now || (() => Date.now())
    this.minIntervalMs = options.minIntervalMs ?? 1500
    this.feedTtlMs = options.feedTtlMs ?? 60_000
    this.emojiTtlMs = options.emojiTtlMs ?? 24 * 60 * 60 * 1000
  }

  /** 是否具备取数条件（账号 token 或 u8 token） */
  get configured() {
    return Boolean(this.accountToken || this.options.u8Token)
  }

  get status() {
    return {
      configured: this.configured,
      nickname: this.auth?.nickname || '',
      expiresAt: this.auth?.expiresAt || 0,
    }
  }

  /** 当前账号昵称（换取 Bearer 后可用） */
  get nickname() {
    return this.auth?.nickname || ''
  }

  async getAuth(): Promise<{ token: string; expiresAt: number; nickname: string }> {
    if (this.auth && this.auth.expiresAt - 60_000 > this.now()) return this.auth
    if (!this.authInflight) {
      this.authInflight = this.refreshAuth().finally(() => { this.authInflight = undefined })
    }
    this.auth = await this.authInflight
    return this.auth
  }

  private async refreshAuth() {
    const u8Token = this.options.u8Token || await this.mintU8Token()
    const body = await this.requestJson<{ code: number; message?: string; data?: ChannelAuthData }>(
      `${CHANNEL_BASE}/api/auth/token`, { method: 'POST', body: { token: u8Token }, auth: false, noThrottle: true,
      headers: { Referer: 'https://ak-webview.hypergryph.com/page/communication-channel' },
    })
    const data = body.body
    if (!data || data.code !== 0 || !data.data?.accessToken) {
      throw new ChannelApiError(data?.message || '动态频道登录失败', data?.code, body.status)
    }
    const auth = {
      token: data.data.accessToken,
      expiresAt: this.now() + Math.max(60, Number(data.data.expiresIn) || 7200) * 1000,
      nickname: String(data.data.nickname || ''),
    }
    this.options.onAuth?.(data.data)
    return auth
  }

  private async mintU8Token() {
    const accountToken = this.accountToken
    if (!accountToken) throw new ChannelApiError('未登录动态频道账号', undefined, 401)
    const grant = await this.requestJson<{ status: number; msg?: string; data?: { token?: string } }>(
      `${ACCOUNT_BASE}/user/oauth2/v2/grant`, {
        method: 'POST', auth: false, body: { token: accountToken, appCode: APP_CODE, type: 1 },
      },
    )
    const oauth = grant.body?.data?.token
    if (!oauth) throw new ChannelApiError(grant.body?.msg || '账号 token 换取 OAuth 失败', grant.body?.status, grant.status)

    const binding = await this.requestJson<{
      status: number
      msg?: string
      data?: { list?: Array<{ appCode?: string; bindingList?: Array<{ uid?: string }> }> }
    }>(`${BINDING_BASE}/account/binding/v1/binding_list?token=${encodeURIComponent(oauth)}&appCode=arknights`, { auth: false })
    const group = binding.body?.data?.list?.find((item) => item?.appCode === 'arknights') || binding.body?.data?.list?.[0]
    const uid = group?.bindingList?.[0]?.uid
    if (!uid) throw new ChannelApiError(binding.body?.msg || '读取明日方舟角色 UID 失败', binding.body?.status, binding.status)

    const u8 = await this.requestJson<{ status: number; msg?: string; data?: { token?: string } }>(
      `${BINDING_BASE}/account/binding/v1/u8_token_by_uid`, {
        method: 'POST', auth: false, body: { token: oauth, uid },
      },
    )
    const token = u8.body?.data?.token
    if (!token) throw new ChannelApiError(u8.body?.msg || 'UID 换取 u8_token 失败', u8.body?.status, u8.status)
    return token
  }

  async fetchPosts(options: { limit?: number; cursor?: string; category?: string } = {}): Promise<ChannelFeedPage> {
    const limit = Math.max(1, Math.min(50, Number(options.limit) || 20))
    const cursor = options.cursor || ''
    const category = options.category || 'all'
    const key = `${category}|${limit}|${cursor}`
    const cached = this.feedCache.get(key)
    if (cached && cached.expiresAt > this.now()) return cached.value
    const inflight = this.feedInflight.get(key)
    if (inflight) return inflight

    const task = this.loadPosts(category, limit, cursor, cached).finally(() => { this.feedInflight.delete(key) })
    this.feedInflight.set(key, task)
    return task
  }

  private async loadPosts(category: string, limit: number, cursor: string, cached?: CacheEntry<ChannelFeedPage>) {
    const query = new URLSearchParams({ category, limit: String(limit) })
    if (cursor) query.set('cursor', cursor)
    const response = await this.withAuthRetry((token) => this.requestJson<{ code: number; message?: string; data?: { posts?: ChannelPost[]; nextCursor?: string; hasMore?: boolean } }>(
      `${CHANNEL_BASE}/api/posts?${query}`, { token, etag: cached?.etag },
    ))
    if (response.notModified && cached) {
      cached.expiresAt = this.now() + this.feedTtlMs
      return cached.value
    }
    const body = response.body
    if (!body || body.code !== 0 || !body.data) {
      throw new ChannelApiError(body?.message || '读取动态失败', body?.code, response.status)
    }
    const page: ChannelFeedPage = {
      posts: Array.isArray(body.data.posts) ? body.data.posts : [],
      nextCursor: body.data.nextCursor || null,
      hasMore: Boolean(body.data.hasMore),
    }
    this.feedCache.set(`${category}|${limit}|${cursor}`, {
      value: page, expiresAt: this.now() + this.feedTtlMs, etag: response.headers.get('etag') || undefined,
    })
    return page
  }

  fetchEmojis(): Promise<ChannelEmojiMap> {
    if (this.emojiCache && this.emojiCache.expiresAt > this.now()) return Promise.resolve(this.emojiCache.value)
    if (this.emojiInflight) return this.emojiInflight
    const task = this.loadEmojis().finally(() => { this.emojiInflight = undefined })
    this.emojiInflight = task
    return task
  }

  private async loadEmojis() {
    const response = await this.withAuthRetry((token) => this.requestJson<{ code: number; message?: string; data?: { emojis?: ChannelEmojiMap } }>(
      `${CHANNEL_BASE}/api/emojis`, { token, etag: this.emojiCache?.etag },
    ))
    if (response.notModified && this.emojiCache) {
      this.emojiCache.expiresAt = this.now() + this.emojiTtlMs
      return this.emojiCache.value
    }
    const body = response.body
    if (!body || body.code !== 0 || !body.data?.emojis) {
      throw new ChannelApiError(body?.message || '读取 emoji 失败', body?.code, response.status)
    }
    this.emojiCache = {
      value: body.data.emojis,
      expiresAt: this.now() + this.emojiTtlMs,
      etag: response.headers.get('etag') || undefined,
    }
    return body.data.emojis
  }

  async loginWithPassword(phone: string, password: string) {
    await this.throttle()
    const token = await loginWithPhonePassword(this.fetchImpl, phone, password)
    await this.setAccountToken(token)
    const auth = await this.getAuth()
    await this.options.onCredential?.({ accountToken: token, nickname: auth.nickname })
    return { nickname: auth.nickname, expiresAt: auth.expiresAt }
  }

  async requestSmsCode(phone: string) {
    await this.throttle()
    await sendPhoneCode(this.fetchImpl, phone)
  }

  async loginWithSmsCode(phone: string, code: string) {
    await this.throttle()
    const token = await loginWithPhoneCode(this.fetchImpl, phone, code)
    await this.setAccountToken(token)
    const auth = await this.getAuth()
    await this.options.onCredential?.({ accountToken: token, nickname: auth.nickname })
    return { nickname: auth.nickname, expiresAt: auth.expiresAt }
  }

  /** 从本地存储恢复账号 token（不触发落盘） */
  hydrate(token: string) {
    this.accountToken = token
    this.auth = undefined
  }

  async setAccountToken(token: string) {
    this.accountToken = token
    this.auth = undefined
    await this.options.onCredential?.({ accountToken: token })
  }

  async logout() {
    this.accountToken = undefined
    this.auth = undefined
    this.feedCache.clear()
    this.emojiCache = undefined
    await this.options.onLogout?.()
  }

  private async withAuthRetry<T>(run: (token: string) => Promise<JsonResponse<T>>): Promise<JsonResponse<T>> {
    let auth = await this.getAuth()
    try {
      return await run(auth.token)
    } catch (error) {
      if (error instanceof ChannelApiError && error.status === 401) {
        auth = await this.getAuth()
        return await run(auth.token)
      }
      throw error
    }
  }

  private async requestJson<T>(
    url: string,
    options: {
      method?: string
      body?: unknown
      token?: string
      auth?: boolean
      etag?: string
      headers?: Record<string, string>
      noThrottle?: boolean
    } = {},
  ): Promise<JsonResponse<T>> {
    if (!options.noThrottle) await this.throttle()
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
      Origin: 'https://ak-webview.hypergryph.com',
      ...options.headers,
    }
    if (options.auth !== false) {
      const token = options.token || (await this.getAuth()).token
      headers.Authorization = `Bearer ${token}`
    }
    if (options.etag) headers['If-None-Match'] = options.etag
    let payload: string | undefined
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(options.body)
    }
    const response = await this.fetchImpl(url, { method: options.method || 'GET', headers, body: payload })
    if (response.status === 304) return { status: 304, headers: response.headers, body: null, notModified: true }
    const text = await response.text()
    let parsed: T | null = null
    if (text) {
      try { parsed = JSON.parse(text) as T } catch { parsed = null }
    }
    if (!response.ok && !parsed) {
      throw new ChannelApiError(`动态频道接口 ${response.status}`, undefined, response.status)
    }
    if (response.status === 401 && options.auth !== false) {
      this.auth = undefined
      throw new ChannelApiError('动态频道登录已过期', undefined, 401)
    }
    return { status: response.status, headers: response.headers, body: parsed, notModified: false }
  }

  private async throttle() {
    const wait = this.nextCallAt - this.now()
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    this.nextCallAt = this.now() + this.minIntervalMs
  }
}
