const assert = require('node:assert/strict')
const test = require('node:test')

const { loginWithPhonePassword, sendPhoneCode, loginWithPhoneCode, ChannelLoginError } = require('../lib/channel/login.js')
const { ChannelClient } = require('../lib/channel/api.js')

function reply(body, status = 200, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(headers),
    text: async () => JSON.stringify(body),
  }
}

test('hypergryph login: password, sms send and sms login hit documented endpoints', async () => {
  const calls = []
  const fetchMock = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined })
    if (url.includes('token_by_phone_password')) return reply({ status: 0, data: { token: 'account-token' } })
    if (url.includes('send_phone_code')) return reply({ status: 0 })
    if (url.includes('token_by_phone_code')) return reply({ status: 0, data: { token: 'sms-token' } })
    throw new Error(`unexpected ${url}`)
  }
  assert.equal(await loginWithPhonePassword(fetchMock, '13800000000', 'pw'), 'account-token')
  await sendPhoneCode(fetchMock, '13800000000')
  assert.equal(await loginWithPhoneCode(fetchMock, '13800000000', '123456'), 'sms-token')
  assert.deepEqual(calls[0].body, { phone: '13800000000', password: 'pw' })
  assert.deepEqual(calls[1].body, { phone: '13800000000', type: 2 })
  assert.deepEqual(calls[2].body, { phone: '13800000000', code: '123456' })
})

test('hypergryph login: api error message is surfaced', async () => {
  const fetchMock = async () => reply({ status: 100, msg: '登录失败，账号或密码错误' })
  await assert.rejects(
    () => loginWithPhonePassword(fetchMock, '1', 'x'),
    (error) => error instanceof ChannelLoginError && /账号或密码错误/.test(error.message),
  )
})

test('channel client: account token chain then cached feed', async () => {
  const calls = []
  let postsCalls = 0
  const credentials = []
  const postFixture = {
    id: 'p1', type: 'text', title: 'T', content: 'C', coverUrl: '', coverAspectRatio: 1,
    coverParams: null, assets: [], author: { name: 'Medic', avatar: '' }, displayParams: null,
    likedBy: [], categories: [], isFavorited: true, isNew: false,
  }
  const fetchMock = async (url, init) => {
    calls.push({ url, init })
    if (url.includes('token_by_phone_password')) return reply({ status: 0, data: { token: 'account' } })
    if (url.includes('/user/oauth2/v2/grant')) return reply({ status: 0, data: { token: 'oauth' } })
    if (url.includes('binding_list')) return reply({ status: 0, data: { list: [{ appCode: 'arknights', bindingList: [{ uid: 'uid-1' }] }] } })
    if (url.includes('u8_token_by_uid')) return reply({ status: 0, data: { token: 'u8' } })
    if (url.endsWith('/api/auth/token')) return reply({ code: 0, data: { accessToken: 'bearer', expiresIn: 7200, nickname: 'Doc' } })
    if (url.includes('/api/posts')) { postsCalls += 1; return reply({ code: 0, data: { posts: [postFixture], nextCursor: null, hasMore: false } }) }
    if (url.includes('/api/emojis')) return reply({ code: 0, data: { emojis: { Pwly: 'https://cdn/e.png' } } })
    throw new Error(`unexpected ${url}`)
  }

  const client = new ChannelClient({
    fetch: fetchMock,
    minIntervalMs: 0,
    onCredential: (credential) => credentials.push(credential),
  })

  const login = await client.loginWithPassword('13800000000', 'pw')
  assert.equal(login.nickname, 'Doc')
  assert.ok(credentials.some((item) => item.accountToken === 'account'))

  const grant = calls.find((call) => call.url.includes('/user/oauth2/v2/grant'))
  assert.equal(JSON.parse(grant.init.body).token, 'account')
  const u8 = calls.find((call) => call.url.includes('u8_token_by_uid'))
  assert.deepEqual(JSON.parse(u8.init.body), { token: 'oauth', uid: 'uid-1' })

  const page = await client.fetchPosts({ limit: 5 })
  assert.equal(page.posts[0].id, 'p1')
  const postsCall = calls.findLast((call) => call.url.includes('/api/posts'))
  assert.match(postsCall.url, /category=all&limit=5/)
  assert.equal(postsCall.init.headers.Authorization, 'Bearer bearer')

  await client.fetchPosts({ limit: 5 })
  assert.equal(postsCalls, 1)

  const emojis = await client.fetchEmojis()
  assert.equal(emojis.Pwly, 'https://cdn/e.png')
})
