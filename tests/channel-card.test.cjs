const assert = require('node:assert/strict')
const test = require('node:test')

const { renderChannelCard, renderChannelCardPage } = require('../lib/channel/card.js')

const TEXT_POST = {
  id: 't1',
  type: 'text',
  title: 'Medical Department\n(Custom Location)',
  content: '医疗部小提示：\n请定期检查 [c=#5e5e5e]#测试[/c] :Pwly:',
  coverUrl: 'https://web.hycdn.cn/arknights/webview/communication_channel/imports/text-cover-render/a.png',
  coverAspectRatio: 1.455795677799607,
  coverParams: { coordinateText: 'Medical Department\n(Custom Location)', fontSize: 38, textColor: '#ffffff' },
  assets: [],
  author: { name: 'Medic', avatar: 'https://cdn/avatar.png' },
  displayParams: { authorNameColor: null },
  likedBy: [],
  categories: [],
  isFavorited: true,
  isNew: false,
}

const PIC_POST = {
  ...TEXT_POST,
  id: 'p1',
  type: 'pic',
  title: null,
  content: '图 :Pwly:',
  coverParams: null,
  assets: [{
    type: 'image',
    url: 'https://web.hycdn.cn/arknights/webview/communication_channel/imports/post-image/v1/abc.png',
    width: 1200,
    height: 1600,
  }],
  author: { name: '谬因', avatar: 'https://cdn/cat.png' },
}

test('channel card: text post ignores account like state by default', () => {
  const html = renderChannelCard(TEXT_POST, { emojis: { Pwly: 'https://cdn/emoji.png' } })
  assert.match(html, /cc-cover-title/)
  assert.match(html, /Medical Department/)
  assert.match(html, /请定期检查/)
  assert.match(html, /cc-emoji/)
  assert.doesNotMatch(html, /cc-foot/)
  assert.doesNotMatch(html, /like_active/)
  assert.doesNotMatch(html, /Dr\./)
})

test('channel card: footer only when explicitly enabled and never uses favorite state', () => {
  const html = renderChannelCard(TEXT_POST, { showLike: true })
  assert.match(html, /cc-foot/)
  assert.match(html, /like_inactive/)
  assert.doesNotMatch(html, /like_active/)
})

test('channel card: identity name is opt-in', () => {
  const html = renderChannelCard(TEXT_POST, { identityName: '张三' })
  assert.match(html, /Dr\.张三/)
  assert.doesNotMatch(html, /like_/)
})

test('channel card: post images use the -w600 variant', () => {
  const html = renderChannelCard(PIC_POST, {})
  assert.match(html, /abc-w600\.png/)
  assert.match(html, /aspect-ratio:1200 \/ 1600/)
})

test('channel card page contains exactly one card', () => {
  const html = renderChannelCardPage(PIC_POST, {})
  assert.equal((html.match(/class="cc-card /g) || []).length, 1)
  assert.match(html, /cc-single/)
})
