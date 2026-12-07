import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'

/**
 * 用本地快照渲染单张「罗德岛动态频道」卡片，避免反复请求官方接口。
 *
 * 用法：
 *   node scripts/preview-channel.mjs [posts.json] [emojis.json] [--type=text|pic|music] [--index=0] [--open]
 *
 * 快照形状：
 *   posts.json  → { code, data: { posts, nextCursor, hasMore } }
 *   emojis.json → { code, data: { emojis: { 短码: 图片地址 } } }
 */

const root = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const open = args.includes('--open')
const typeArg = args.find((arg) => arg.startsWith('--type='))?.split('=')[1]
const indexArg = Number(args.find((arg) => arg.startsWith('--index='))?.split('=')[1] || 0)
const files = args.filter((arg) => !arg.startsWith('--') && !arg.startsWith('-'))
const postsFile = files[0] || path.join(root, 'tmp', 'channel-sample.json')
const emojisFile = files[1] || path.join(root, 'tmp', 'channel-emojis.json')
const outFile = path.join(root, 'tmp', 'channel-card.html')

for (const file of [postsFile, emojisFile]) {
  if (!fs.existsSync(file)) {
    console.error(`缺少快照文件：${file}`)
    process.exit(1)
  }
}

const { renderChannelCardPage } = await import(pathToFileURL(path.join(root, 'lib', 'channel', 'card.js')).href)
const posts = JSON.parse(fs.readFileSync(postsFile, 'utf8'))?.data?.posts || []
const emojis = JSON.parse(fs.readFileSync(emojisFile, 'utf8'))?.data?.emojis || {}
const candidates = typeArg ? posts.filter((post) => post.type === typeArg) : posts
const post = candidates[indexArg] || candidates[0] || posts[0]
if (!post) {
  console.error('快照里没有可渲染的动态')
  process.exit(1)
}

const fontFile = path.join(root, 'tmp', 'SourceHanSansCN-Medium.woff2')
const html = renderChannelCardPage(post, {
  emojis,

  fontUrl: fs.existsSync(fontFile) ? 'SourceHanSansCN-Medium.woff2' : undefined,
})

fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, html, 'utf8')
console.log(`${post.type}\t${post.id}\t${outFile}`)

if (open && process.platform === 'win32') {
  spawn('pwsh', ['-NoProfile', '-Command', `Start-Process '${outFile.replace(/'/g, "''")}'`], {
    detached: true,
    stdio: 'ignore',
  }).unref()
}
