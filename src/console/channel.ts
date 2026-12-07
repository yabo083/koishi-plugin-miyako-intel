import type { Context } from 'koishi'
import type { ChannelRuntime } from '../channel/runtime'
import type { ChannelPoller } from '../channel/service'

interface LoginPayload {
  phone?: string
  password?: string
  code?: string
}

async function attempt<T extends object>(run: () => Promise<T>) {
  try {
    return { ok: true, ...(await run()) }
  } catch (error) {
    return { ok: false, message: (error as Error)?.message || '操作失败' }
  }
}

/** 控制台里的动态频道登录入口：只处理手机号/密码/验证码，不暴露 token */
export function registerChannelConsole(ctx: Context, runtime: ChannelRuntime, poller?: ChannelPoller) {
  ctx.console?.addListener?.('miyako-intel/channel/status', () => runtime.status())
  ctx.console?.addListener?.('miyako-intel/channel/login-password', (payload: LoginPayload) =>
    attempt(async () => {
      const phone = String(payload?.phone || '').trim()
      const password = String(payload?.password || '')
      const result = await runtime.loginWithPassword(phone, password)
      return { nickname: result.nickname }
    }))
  ctx.console?.addListener?.('miyako-intel/channel/send-code', (payload: LoginPayload) =>
    attempt(async () => {
      const phone = String(payload?.phone || '').trim()
      await runtime.sendCode(phone)
      return { message: '验证码已发送；若提示风控，请稍后再试。' }
    }))
  ctx.console?.addListener?.('miyako-intel/channel/login-code', (payload: LoginPayload) =>
    attempt(async () => {
      const phone = String(payload?.phone || '').trim()
      const code = String(payload?.code || '').trim()
      const result = await runtime.loginWithCode(phone, code)
      return { nickname: result.nickname }
    }))
  ctx.console?.addListener?.('miyako-intel/channel/check', () =>
    attempt(async () => {
      const status = await runtime.status()
      if (!status.loggedIn) return { message: '尚未登录，未执行检查。' }
      if (!status.channels) return { message: '未配置推送目标频道，未执行检查。' }
      await poller?.check()
      return { message: '已执行一轮检查。' }
    }))
  ctx.console?.addListener?.('miyako-intel/channel/test-push', (payload?: { type?: string; target?: string }) =>
    attempt(async () => {
      const result = await poller?.pushLatest(payload?.type, payload?.target)
      return { message: result ? `已推送 ${result.type} 动态到 ${result.target}：${result.id}` : '没有可推送的动态。' }
    }))
  ctx.console?.addListener?.('miyako-intel/channel/logout', () =>
    attempt(async () => {
      await runtime.logout()
      return { message: '已退出动态频道账号。' }
    }))
}
