import type { Context } from 'koishi'
import { join } from 'node:path'
import type { ChannelConfig } from '../types'
import type { ScopedLogger } from '../core/logger'
import { ChannelClient } from './api'
import { ChannelTokenStore } from './store'

export interface ChannelStatus {
  loggedIn: boolean
  nickname: string
  expiresAt: number
  enabled: boolean
  channels: number
}

export interface ChannelRuntime {
  ready: () => Promise<void>
  status: () => Promise<ChannelStatus>
  loginWithPassword: (phone: string, password: string) => Promise<{ nickname: string; expiresAt: number }>
  sendCode: (phone: string) => Promise<void>
  loginWithCode: (phone: string, code: string) => Promise<{ nickname: string; expiresAt: number }>
  logout: () => Promise<void>
  client: ChannelClient
  store: ChannelTokenStore
}

export interface ChannelRuntimeDeps {
  ctx: Context
  config: ChannelConfig
  logger: ScopedLogger
}

/**
 * 动态频道运行时：负责账号 token 的本地保存、登录与后续取数。
 * 登录信息只保存在 data/miyako-intel/channel-auth.json，不进插件配置、不进日志。
 */
export function createChannelRuntime(deps: ChannelRuntimeDeps): ChannelRuntime {
  const { ctx, config, logger } = deps
  const store = new ChannelTokenStore(join(ctx.baseDir, 'data', 'miyako-intel', 'channel-auth.json'), logger)
  const client = new ChannelClient({
    minIntervalMs: config.minIntervalMs,
    onCredential: (credential) => store.write({ ...credential, updatedAt: Date.now() }),
    onLogout: () => store.clear(),
  })

  let loaded = false
  let loading: Promise<void> | undefined
  const ready = async () => {
    if (loaded) return
    loading ||= (async () => {
      const credential = await store.read()
      if (credential) client.hydrate(credential.accountToken)
      loaded = true
    })().finally(() => { loading = undefined })
    await loading
  }

  const status = async () => {
    await ready()
    const state = client.status
    const credential = state.nickname ? undefined : await store.read()
    return {
      loggedIn: state.configured,
      nickname: state.nickname || credential?.nickname || '',
      expiresAt: state.expiresAt,
      enabled: config.enabled,
      channels: config.channels.length,
    }
  }

  const loginWithPassword = async (phone: string, password: string) => {
    await ready()
    return await client.loginWithPassword(phone, password)
  }

  const sendCode = async (phone: string) => {
    await ready()
    await client.requestSmsCode(phone)
  }

  const loginWithCode = async (phone: string, code: string) => {
    await ready()
    return await client.loginWithSmsCode(phone, code)
  }

  const logout = async () => {
    await ready()
    await client.logout()
  }

  return { ready, status, loginWithPassword, sendCode, loginWithCode, logout, client, store }
}
