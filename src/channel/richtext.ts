export interface RichTextOptions {
  /** emoji 短码 → CDN 图片地址 */
  emojis?: Record<string, string>
  /** 文本颜色标签 `[c=#hex]…[/c]` 是否解析（默认 true） */
  colors?: boolean
}

const COLOR_TAG = /\[c=(#[0-9a-fA-F]{3,8})\]/g
const COLOR_END = '[/c]'
const EMOJI = /:([A-Za-z0-9#]{2,16}):/g

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch] as string))
}

/**
 * 把动态频道正文转成安全的 HTML：
 * - `[c=#5e5e5e]…[/c]` → 彩色 span（频道正文用它标记话题/引用）
 * - `:Pwly:` → emoji 内联图（短码来自 /api/emojis；未知短码原样保留）
 * - 换行 → <br>
 */
export function renderRichText(content: string, options: RichTextOptions = {}) {
  const { emojis = {}, colors = true } = options
  const source = String(content ?? '')
  let html = ''
  let cursor = 0
  let openColor = false

  const pushText = (text: string) => {
    html += escapeHtml(text).replace(/\n/g, '<br>')
  }

  const flush = (end: number) => {
    if (end > cursor) pushText(source.slice(cursor, end))
  }

  while (cursor < source.length) {
    let next = -1
    let kind: 'color' | 'colorEnd' | 'emoji' = 'color'
    let match: RegExpExecArray | null = null

    if (colors) {
      COLOR_TAG.lastIndex = cursor
      const color = COLOR_TAG.exec(source)
      if (color && (next === -1 || color.index < next)) {
        next = color.index
        kind = 'color'
        match = color
      }
      const end = source.indexOf(COLOR_END, cursor)
      if (end !== -1 && (next === -1 || end < next)) {
        next = end
        kind = 'colorEnd'
        match = null
      }
    }

    EMOJI.lastIndex = cursor
    const emoji = EMOJI.exec(source)
    if (emoji && (next === -1 || emoji.index < next)) {
      next = emoji.index
      kind = 'emoji'
      match = emoji
    }

    if (next === -1) {
      flush(source.length)
      break
    }

    flush(next)

    if (kind === 'color' && match) {
      if (openColor) html += '</span>'
      html += `<span style="color:${match[1]}">`
      openColor = true
      cursor = next + match[0].length
      continue
    }

    if (kind === 'colorEnd') {
      if (openColor) {
        html += '</span>'
        openColor = false
      }
      cursor = next + COLOR_END.length
      continue
    }

    if (kind === 'emoji' && match) {
      const code = match[1]
      const url = emojis[code]
      if (url) {
        html += `<img class="cc-emoji" src="${escapeHtml(url)}" alt=":${escapeHtml(code)}:" loading="lazy">`
      } else {
        html += escapeHtml(match[0])
      }
      cursor = next + match[0].length
      continue
    }

    cursor = next + 1
  }

  if (openColor) html += '</span>'
  return html
}
