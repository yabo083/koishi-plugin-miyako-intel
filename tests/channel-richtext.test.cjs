const assert = require('node:assert/strict')
const test = require('node:test')

const { renderRichText } = require('../lib/channel/richtext.js')

test('channel richtext: color tags, emoji and escaping', () => {
  const html = renderRichText('a [c=#5e5e5e]#tag[/c] :Pwly: <b>\nnext', {
    emojis: { Pwly: 'https://cdn/emoji/pwly.png' },
  })
  assert.match(html, /<span style="color:#5e5e5e">#tag<\/span>/)
  assert.match(html, /<img class="cc-emoji" src="https:\/\/cdn\/emoji\/pwly.png"/)
  assert.match(html, /&lt;b&gt;<br>next/)
})

test('channel richtext: unknown emoji stays text and unclosed color closes', () => {
  const html = renderRichText('x :NOPE: [c=#123456]tail', { emojis: {} })
  assert.match(html, /:NOPE:/)
  assert.match(html, /<span style="color:#123456">tail<\/span>$/)
})
