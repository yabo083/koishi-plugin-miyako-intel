import { renderRichText } from './richtext'
import type { ChannelAsset, ChannelPost } from './types'

/**
 * 动态频道的静态资源都放在官方 WebView 的 assets/imgs 下。
 * 文件名带内容哈希，官方前端升级后可能变化；加载失败不影响卡片文字。
 */
const ASSET_BASE = 'https://web.hycdn.cn/arknights/webview/m114Lb9F2RNzXrZy/communication_channel/assets/imgs'
const ASSETS = {
  avatarDefault: `${ASSET_BASE}/avatar_default.77c92a.png`,
  coverLogo: `${ASSET_BASE}/post-cover-logo.fc1f0e.png`,
  coverGradient: `${ASSET_BASE}/cover-gradient.b279aa.png`,
  play: `${ASSET_BASE}/play.61636d.png`,
  like: `${ASSET_BASE}/like_inactive.770702.png`,
  likeActive: `${ASSET_BASE}/like_active.7a5889.png`,
} as const

const MONO_FONT_URL = 'https://web.hycdn.cn/arknights/webview/m114Lb9F2RNzXrZy/communication_channel/assets/fonts/SourceCodePro-Medium.536f6a.woff2'

export interface CardRenderOptions {
  emojis?: Record<string, string>
  /** 是否渲染底部点赞按钮（账号态，默认关闭，避免把登录账号的点赞状态带进群卡片） */
  showLike?: boolean
  /** 卡片底部展示的“观察者”名字；留空隐藏该行 */
  identityName?: string
  /** 可选的中文无衬线字体（file:// 相对路径或 CDN），用于贴近游戏内的思源黑体 */
  fontUrl?: string
}

function escapeHtml(text: string) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch] as string))
}

/** 官方 CDN 只放行列表用的缩放图（原图 403），按需补 -w600 后缀 */
function thumbUrl(url: string, width = 600) {
  if (!url || !/\/imports\/post-image\//.test(url) || /-w\d+\.[a-z]+$/i.test(url)) return url
  return url.replace(/(\.[a-z]+)(\?.*)?$/i, `-w${width}$1$2`)
}

function imageAssets(post: ChannelPost): ChannelAsset[] {
  const images = (post.assets || []).filter((asset) => asset && asset.type === 'image' && asset.url)
  if (images.length) return images
  return post.coverUrl ? [{ type: 'image', url: post.coverUrl, width: 1, height: 1 }] : []
}

function coverRatio(post: ChannelPost) {
  if (post.type === 'pic') {
    const first = imageAssets(post)[0]
    if (first?.width && first?.height) return `${first.width} / ${first.height}`
    return '3 / 4'
  }
  const ratio = Number(post.coverAspectRatio)
  if (ratio > 0) return `${ratio} / 1`
  return '741 / 509'
}

function textCover(post: ChannelPost) {
  const params = post.coverParams || {}
  const title = String(params.coordinateText || post.title || '').trim()
  const fontSize = Number(params.fontSize) || 38
  const textColor = params.textColor || '#ffffff'
  const background = post.coverUrl || params.backgroundUrl || ''
  return `
    <div class="cc-cover cc-cover-text" style="aspect-ratio:${coverRatio(post)}">
      ${background ? `<img class="cc-cover-bg" src="${escapeHtml(background)}" alt="">` : ''}
      <div class="cc-cover-fade"></div>
      <div class="cc-cover-inner">
        <img class="cc-cover-logo" src="${ASSETS.coverLogo}" alt="">
        <div class="cc-cover-title" style="color:${escapeHtml(textColor)};font-size:calc(${fontSize} * 0.135cqw)">${escapeHtml(title).replace(/\n/g, '<br>')}</div>
      </div>
    </div>`
}

function picCover(post: ChannelPost) {
  const images = imageAssets(post)
  const shown = images.slice(0, 4)
  const rest = images.length - shown.length
  const cells = shown.map((image, index) => {
    const last = index === shown.length - 1
    const ratio = image.width && image.height ? `${image.width} / ${image.height}` : '3 / 4'
    return `<div class="cc-pic-cell" style="aspect-ratio:${ratio}">
      <img class="cc-pic-img" src="${escapeHtml(thumbUrl(image.url))}" alt="">
      ${last && rest > 0 ? `<span class="cc-pic-more">+${rest}</span>` : ''}
    </div>`
  }).join('')
  return `<div class="cc-cover cc-cover-pic"><div class="cc-pic-list">${cells}</div><div class="cc-cover-fade cc-cover-fade-soft"></div></div>`
}

function musicCover(post: ChannelPost) {
  return `
    <div class="cc-cover cc-cover-music" style="aspect-ratio:${coverRatio(post)}">
      ${post.coverUrl ? `<img class="cc-cover-bg" src="${escapeHtml(thumbUrl(post.coverUrl))}" alt="">` : ''}
      <div class="cc-music-wave"></div>
      <img class="cc-play" src="${ASSETS.play}" alt="">
    </div>`
}

function musicMeta(post: ChannelPost) {
  const artist = String(post.content || '').replace(/\s+/g, ' ').trim()
  return `<div class="cc-music-meta">
    <p class="cc-music-title">${escapeHtml(post.title || '')}</p>
    ${artist ? `<p class="cc-music-artist">${escapeHtml(artist)}</p>` : ''}
  </div>`
}

function authorRow(post: ChannelPost) {
  const defaultColor = post.type === 'text' ? '#ffffff' : '#4a4a4a'
  const color = post.displayParams?.authorNameColor || defaultColor
  return `<div class="cc-author" style="--author-color:${escapeHtml(color)}">
    <span class="cc-avatar">
      <img class="cc-avatar-frame" src="${ASSETS.avatarDefault}" alt="">
      <img class="cc-avatar-img" src="${escapeHtml(post.author?.avatar || '')}" alt="">
    </span>
    <span class="cc-author-name">${escapeHtml(post.author?.name || '')}</span>
  </div>`
}

function footer(_post: ChannelPost, opts: CardRenderOptions) {
  const rawName = opts.identityName || ''
  const name = rawName ? (/^Dr\./i.test(rawName) ? rawName : `Dr.${rawName}`) : ''
  if (!opts.showLike && !name) return ''
  return `<div class="cc-foot">
    ${opts.showLike ? `<img class="cc-like" src="${ASSETS.like}" alt="">` : ''}
    ${name ? `<span class="cc-me">${escapeHtml(name)}</span>` : ''}
  </div>`
}

/** 单张动态卡片（393px 设计稿宽） */
export function renderChannelCard(post: ChannelPost, opts: CardRenderOptions = {}) {
  const kind = post.type === 'music' ? 'Music.' : post.type === 'pic' ? 'Pic.' : 'Text.'
  const cover = post.type === 'music' ? musicCover(post) : post.type === 'pic' ? picCover(post) : textCover(post)
  const body = post.type === 'music'
    ? musicMeta(post)
    : (post.content ? `<div class="cc-content">${renderRichText(post.content, { emojis: opts.emojis })}</div>` : '')
  const foot = footer(post, opts)
  return `<article class="cc-card cc-card-${post.type}">
    <div class="cc-kind-row"><span class="cc-kind">${kind}</span></div>
    <div class="cc-main">
      ${authorRow(post)}
      ${cover}
      ${body}
      ${foot || '<div class="cc-bottom-space"></div>'}
    </div>
  </article>`
}

/** 单卡片预览页：只放一张卡，方便浏览器查看与 Puppeteer 截图 */
export function renderChannelCardPage(post: ChannelPost, opts: CardRenderOptions = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(post.title || post.author?.name || '罗德岛动态频道')}</title>
<style>${cardCss(opts.fontUrl)}</style>
</head>
<body class="cc-single-body">
<main class="cc-single">${renderChannelCard(post, opts)}</main>
</body>
</html>`
}

function cardCss(fontUrl?: string) {
  const sansFace = fontUrl
    ? `@font-face{font-family:'CCSans';src:url('${fontUrl.replace(/'/g, '%27')}') format('woff2');font-weight:400 700;font-display:swap}`
    : ''
  return `
@font-face{font-family:SourceCodePro-Medium;src:url(${MONO_FONT_URL}) format('woff2');font-display:swap}
${sansFace}
:root{
  --mono:'SourceCodePro-Medium','SFMono-Regular',Consolas,monospace;
  --sans:'CCSans','SourceHanSansCN-Medium','Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif;
  --sans-bold:'CCSans','SourceHanSansCN-Bold','Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif;
  --teal:#29ddd7;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:var(--sans);color:#333}
img{display:block}
.cc-single-body{background:#e9e9e9;display:flex;justify-content:center;padding:24px 0;min-height:100vh}
.cc-single{width:393px}
.cc-card{background:#fff;border-radius:13.33px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.06);transition:box-shadow .2s}
.cc-card:hover{box-shadow:0 6px 19px rgba(0,0,0,.12)}
.cc-kind-row{height:24.67px;display:flex;align-items:center;padding:10.67px 12.67px 6.67px}
.cc-kind{font-family:var(--mono);font-size:11.33px;line-height:1;color:#8c8c8c}
.cc-main{position:relative}
.cc-author{position:absolute;top:10.67px;left:16px;z-index:4;display:flex;align-items:center;max-width:calc(100% - 51.3px);padding:4px 10.67px 4px 4px}
.cc-avatar{position:relative;width:42.67px;height:42.67px;flex:none;border-radius:50%;overflow:hidden;background:#656565}
.cc-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%}
.cc-author-name{margin-left:6.67px;font-family:var(--sans-bold);font-size:16px;line-height:1.45;color:var(--author-color,#fff);text-shadow:0 1px 2px rgba(0,0,0,.18);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-card-pic .cc-author-name,.cc-card-music .cc-author-name{text-shadow:none}
.cc-cover{position:relative;width:100%;overflow:hidden;container-type:inline-size;background:#d9d9d9}
.cc-cover-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cc-cover-text .cc-cover-bg{transform:scale(1.01)}
.cc-cover-fade{position:absolute;left:0;right:0;bottom:-4px;height:86px;background:url(${ASSETS.coverGradient}) center bottom/100% 100% no-repeat;pointer-events:none}
.cc-cover-fade-soft{height:42px;opacity:.5}
.cc-cover-inner{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:4.32cqw 6.48cqw;color:#fff}
.cc-cover-logo{width:23.75cqw;height:auto;flex:none;filter:brightness(0) invert(1);opacity:.92}
.cc-cover-title{margin-left:3.24cqw;max-width:56.7cqw;font-family:var(--mono);font-weight:500;line-height:1.3;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;text-shadow:0 1px 3px rgba(0,0,0,.18)}
.cc-pic-list{padding:0;display:flex;flex-direction:column;gap:2px;background:#f4f4f4}
.cc-pic-cell{position:relative;width:100%;overflow:hidden;background:#d9d9d9}
.cc-pic-img{width:100%;height:100%;object-fit:cover}
.cc-pic-more{position:absolute;right:10px;bottom:10px;padding:2px 10px;border-radius:12px;background:rgba(0,0,0,.55);color:#fff;font:600 12px var(--sans)}
.cc-cover-music .cc-cover-bg{object-fit:cover}
.cc-music-wave{position:absolute;inset:0;background:linear-gradient(145deg,rgba(220,232,229,.35),rgba(246,244,234,.12));mix-blend-mode:screen}
.cc-play{position:absolute;left:50%;top:50%;width:14.9cqw;height:14.7cqw;transform:translate(-50%,-50%);opacity:.9;filter:drop-shadow(0 2px 6px rgba(0,0,0,.25))}
.cc-content{padding:10px 12.67px 2px;font-size:14.67px;line-height:1.5;color:#3c3c3c;word-break:break-word;overflow-wrap:anywhere}
.cc-emoji{display:inline-block;height:1.45em;vertical-align:-.28em;margin:0 .08em}
.cc-music-meta{padding:10px 12.67px 2px}
.cc-music-title{margin:0;font-size:14.67px;line-height:1.5;color:#1e1e1e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-music-artist{margin:2px 0 0;font-size:14.67px;line-height:1.5;color:#848484;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-foot{display:flex;align-items:center;padding:18.67px 20px 13.33px}
.cc-like{width:38px;height:37.33px;flex:none;object-fit:contain}
.cc-bottom-space{height:16px}
.cc-me{margin-left:10.67px;font-family:var(--sans-bold);font-size:14px;line-height:1.3;color:var(--teal);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`
}
