const ACCOUNT_BASE = 'https://as.hypergryph.com'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export class ChannelLoginError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message)
    this.name = 'ChannelLoginError'
  }
}

interface LoginEnvelope {
  status?: number
  msg?: string
  type?: string
  data?: { token?: string }
}

async function post(fetchImpl: typeof fetch, path: string, body: unknown): Promise<LoginEnvelope> {
  const response = await fetchImpl(`${ACCOUNT_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': UA,
      Origin: 'https://ak.hypergryph.com',
      Referer: 'https://ak.hypergryph.com/',
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  let payload: LoginEnvelope
  try {
    payload = JSON.parse(text) as LoginEnvelope
  } catch {
    throw new ChannelLoginError(`登录接口返回异常（HTTP ${response.status}）`, response.status)
  }
  if (payload.status !== 0) {
    throw new ChannelLoginError(payload.msg || '登录失败', payload.status)
  }
  return payload
}

/** 账号密码登录：手机号 + 密码 → 账号 token */
export async function loginWithPhonePassword(fetchImpl: typeof fetch, phone: string, password: string) {
  if (!phone || !password) throw new ChannelLoginError('手机号和密码不能为空')
  const payload = await post(fetchImpl, '/user/auth/v1/token_by_phone_password', { phone, password })
  const token = payload.data?.token
  if (!token) throw new ChannelLoginError('登录成功但没有返回账号 token')
  return token
}

/** 发送短信验证码（type=2 为登录验证码） */
export async function sendPhoneCode(fetchImpl: typeof fetch, phone: string) {
  if (!phone) throw new ChannelLoginError('手机号不能为空')
  await post(fetchImpl, '/general/v1/send_phone_code', { phone, type: 2 })
}

/** 短信验证码登录：手机号 + 验证码 → 账号 token */
export async function loginWithPhoneCode(fetchImpl: typeof fetch, phone: string, code: string) {
  if (!phone || !code) throw new ChannelLoginError('手机号和验证码不能为空')
  const payload = await post(fetchImpl, '/user/auth/v2/token_by_phone_code', { phone, code })
  const token = payload.data?.token
  if (!token) throw new ChannelLoginError('登录成功但没有返回账号 token')
  return token
}
