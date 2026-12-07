<template>
  <div
    v-if="isOwn"
    data-miyako-intel-nav="1"
    class="miyako-intel-nav"
    :class="{ 'is-collapsed': isCollapsed }"
    :style="positionStyle"
  >
    <div
      class="miyako-intel-nav__header"
      @mousedown="startMove"
      @touchstart="startMove"
    >
      <span class="miyako-intel-nav__grip" aria-hidden="true"></span>
      <strong>miyako-intel</strong>
      <button
        type="button"
        class="miyako-intel-nav__toggle"
        @click="toggleCollapse"
        @mousedown.stop
        @touchstart.stop
      >
        ^
      </button>
    </div>

    <div class="miyako-intel-nav__body">
      <div class="miyako-intel-nav__section">
        <div class="miyako-intel-nav__section-title">配置</div>
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="miyako-intel-nav__item"
          :class="{ 'is-active': activeItem === item.id }"
          @click="scrollTo(item)"
        >
          {{ item.label }}
        </button>
      </div>

      <div class="miyako-intel-nav__section">
        <div class="miyako-intel-nav__section-title">动态频道</div>
        <div class="miyako-intel-nav__status">
          <span>账号</span>
          <strong>{{ channelStatus.nickname || (channelStatus.loggedIn ? '已登录' : '未登录') }}</strong>
        </div>
        <input v-model="channelPhone" class="miyako-intel-nav__input" placeholder="手机号" autocomplete="username">
        <template v-if="!channelUseCode">
          <input v-model="channelPassword" class="miyako-intel-nav__input" type="password" placeholder="密码" autocomplete="current-password">
          <button type="button" class="miyako-intel-nav__action" :disabled="channelBusy" @click="loginPassword">
            {{ channelBusy ? '登录中...' : '密码登录' }}
          </button>
        </template>
        <template v-else>
          <div class="miyako-intel-nav__inline">
            <input v-model="channelCode" class="miyako-intel-nav__input" placeholder="短信验证码" inputmode="numeric">
            <button type="button" class="miyako-intel-nav__action" :disabled="channelBusy || channelCountdown > 0" @click="sendChannelCode">
              {{ channelCountdown > 0 ? `${channelCountdown}s` : '发送验证码' }}
            </button>
          </div>
          <button type="button" class="miyako-intel-nav__action" :disabled="channelBusy" @click="loginChannelCode">
            {{ channelBusy ? '登录中...' : '验证码登录' }}
          </button>
        </template>
        <button type="button" class="miyako-intel-nav__link" @click="channelUseCode = !channelUseCode">
          {{ channelUseCode ? '改用密码登录' : '改用短信验证码' }}
        </button>
        <button
          type="button"
          class="miyako-intel-nav__action"
          :disabled="channelBusy"
          @click="checkChannel"
        >
          {{ channelBusy ? '检查中...' : '立即检查新动态' }}
        </button>
        <button
          type="button"
          class="miyako-intel-nav__action"
          :disabled="channelBusy"
          @click="testPushChannel"
        >
          {{ channelBusy ? '推送中...' : '推送最新动态（测试）' }}
        </button>
        <button v-if="channelStatus.loggedIn" type="button" class="miyako-intel-nav__link" @click="logoutChannel">
          退出登录
        </button>
        <div v-if="channelMessage" class="miyako-intel-nav__message">{{ channelMessage }}</div>
      </div>

      <div class="miyako-intel-nav__section">
        <div class="miyako-intel-nav__section-title">状态</div>
        <div class="miyako-intel-nav__status">
          <span>每日信笺</span>
          <strong>{{ dailyStatus }}</strong>
        </div>
        <div class="miyako-intel-nav__status">
          <span>定时推送</span>
          <strong>{{ pushStatus }}</strong>
        </div>
        <div class="miyako-intel-nav__status">
          <span>PRTS 站点</span>
          <strong>{{ status.sites.prts }}</strong>
        </div>
        <div class="miyako-intel-nav__status">
          <span>官方 API</span>
          <strong>{{ status.sites.warfarin }}</strong>
        </div>
        <div class="miyako-intel-nav__status">
          <span>全文缓存</span>
          <strong>{{ status.sites.story }}</strong>
        </div>
        <div class="miyako-intel-nav__status">
          <span>资料搜索缓存</span>
          <strong>{{ searchCacheStatus }}</strong>
        </div>
        <button
          type="button"
          class="miyako-intel-nav__action"
          :disabled="isUpdatingStory"
          @click="updateStoryBundle"
          @mousedown.stop
          @touchstart.stop
        >
          {{ isUpdatingStory ? '拉取中...' : '拉取远端全文包' }}
        </button>
        <div v-if="storyUpdateMessage" class="miyako-intel-nav__message">
          {{ storyUpdateMessage }}
        </div>
        <button
          type="button"
          class="miyako-intel-nav__action"
          :disabled="isPreviewingDigest"
          @click="previewWikiDigest"
          @mousedown.stop
          @touchstart.stop
        >
          {{ isPreviewingDigest ? '生成中...' : '预览热点检索词条' }}
        </button>
        <div
          v-if="digestPreviewText"
          class="miyako-intel-nav__message miyako-intel-nav__scrollable"
        >
          {{ digestPreviewText }}
        </div>
        <button
          type="button"
          class="miyako-intel-nav__action"
          :disabled="isRunningDigest"
          @click="runWikiDigest"
          @mousedown.stop
          @touchstart.stop
        >
          {{ isRunningDigest ? '执行中...' : '立即执行热点检索词条周报' }}
        </button>
        <div
          v-if="digestRunText"
          class="miyako-intel-nav__message miyako-intel-nav__scrollable"
        >
          {{ digestRunText }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  ComputedRef,
  computed,
  inject,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { send } from '@koishijs/client'

interface CurrentSettings {
  config?: Record<string, any>
}

interface NavItem {
  id: string
  label: string
  keys: string[]
}

const pluginName = inject<ComputedRef<string>>('plugin:name')
const current = inject<ComputedRef<CurrentSettings>>('manager.settings.current')

const isOwn = computed(() => pluginName?.value === 'koishi-plugin-miyako-intel')
const isCollapsed = ref(false)
const activeItem = ref('')
const isUpdatingStory = ref(false)
const storyUpdateMessage = ref('')
const isPreviewingDigest = ref(false)
const digestPreviewText = ref('')
const isRunningDigest = ref(false)
const digestRunText = ref('')

const channelStatus = ref({ loggedIn: false, nickname: '', expiresAt: 0, enabled: false, channels: 0 })
const channelPhone = ref('')
const channelPassword = ref('')
const channelCode = ref('')
const channelUseCode = ref(false)
const channelBusy = ref(false)
const channelMessage = ref('')
const channelCountdown = ref(0)
let channelTimer: number | undefined

const mouse = reactive({
  moving: false,
  top: 96,
  right: 24,
  startTop: 0,
  startRight: 0,
  startX: 0,
  startY: 0,
  width: 0,
  height: 0,
})

const navItems: NavItem[] = [
  { id: 'site', label: '基础设置', keys: ['dailyCardEnabled', 'refreshCron', 'logLevel'] },
  { id: 'push', label: '定时任务', keys: ['scheduledPush', 'channels'] },
  { id: 'wiki', label: 'Warfarin 资料检索', keys: ['wiki', 'storyBaseUrl', 'searchCacheTtlMs'] },
]

const status = ref({
  daily: { enabled: true, refreshCron: '' },
  push: { enabled: false, channels: 0, cron: '' },
  sites: { prts: '未检查', warfarin: '未检查', story: '未检查' },
  cache: { searchTtlMs: 0, searchEntries: 0, searchMaxEntries: 0, searchLabel: '关闭' },
})
let statusTimer: number | undefined

const positionStyle = computed(() => ({
  top: `${mouse.top}px`,
  right: `${mouse.right}px`,
}))

const dailyStatus = computed(() => {
  if (!status.value.daily.enabled) return '关闭'
  return status.value.daily.refreshCron || '开启'
})

const pushStatus = computed(() => {
  if (!status.value.push.enabled) return '关闭'
  return `${status.value.push.channels} 个频道`
})

const searchCacheStatus = computed(() => {
  return status.value.cache.searchLabel
})

async function loadStatus() {
  if (!isOwn.value) return
  try {
    status.value = await send('miyako-intel/status') as typeof status.value
  } catch {
    status.value.sites = { prts: '未检查', warfarin: '未检查', story: '未检查' }
  }
}

async function updateStoryBundle() {
  if (isUpdatingStory.value) return
  isUpdatingStory.value = true
  storyUpdateMessage.value = ''
  try {
    const result = await send('miyako-intel/update-story') as { ok?: boolean; message?: string }
    storyUpdateMessage.value = result?.message || (result?.ok ? '已完成。' : '拉取失败。')
    await loadStatus()
  } catch {
    storyUpdateMessage.value = '拉取失败，请查看日志。'
  } finally {
    isUpdatingStory.value = false
  }
}

async function previewWikiDigest() {
  if (isPreviewingDigest.value) return
  isPreviewingDigest.value = true
  try {
    const result = await send('miyako-intel/wiki-digest-preview') as { ok?: boolean; text?: string }
    digestPreviewText.value = result?.text || '本周还没有可统计的检索词条。'
  } catch {
    digestPreviewText.value = '预览失败，请查看日志。'
  } finally {
    isPreviewingDigest.value = false
  }
}

async function loadChannelStatus() {
  if (!isOwn.value) return
  try {
    channelStatus.value = await send('miyako-intel/channel/status') as typeof channelStatus.value
  } catch {
    channelStatus.value.loggedIn = false
  }
}

function startChannelCountdown() {
  channelCountdown.value = 60
  if (channelTimer) window.clearInterval(channelTimer)
  channelTimer = window.setInterval(() => {
    channelCountdown.value = Math.max(0, channelCountdown.value - 1)
    if (channelCountdown.value <= 0 && channelTimer) {
      window.clearInterval(channelTimer)
      channelTimer = undefined
    }
  }, 1000)
}

async function loginPassword() {
  if (channelBusy.value) return
  channelBusy.value = true
  channelMessage.value = ''
  try {
    const result = await send('miyako-intel/channel/login-password', {
      phone: channelPhone.value.trim(),
      password: channelPassword.value,
    }) as { ok?: boolean; nickname?: string; message?: string }
    if (result?.ok) {
      channelPassword.value = ''
      channelMessage.value = `已登录${result.nickname ? `：${result.nickname}` : ''}`
      await loadChannelStatus()
    } else {
      channelMessage.value = result?.message || '登录失败。'
    }
  } catch {
    channelMessage.value = '登录失败，请查看日志。'
  } finally {
    channelBusy.value = false
  }
}

async function sendChannelCode() {
  if (channelBusy.value || channelCountdown.value > 0) return
  channelBusy.value = true
  channelMessage.value = ''
  try {
    const result = await send('miyako-intel/channel/send-code', {
      phone: channelPhone.value.trim(),
    }) as { ok?: boolean; message?: string }
    channelMessage.value = result?.message || (result?.ok ? '验证码已发送。' : '发送失败。')
    if (result?.ok) startChannelCountdown()
  } catch {
    channelMessage.value = '发送失败，请查看日志。'
  } finally {
    channelBusy.value = false
  }
}

async function loginChannelCode() {
  if (channelBusy.value) return
  channelBusy.value = true
  channelMessage.value = ''
  try {
    const result = await send('miyako-intel/channel/login-code', {
      phone: channelPhone.value.trim(),
      code: channelCode.value.trim(),
    }) as { ok?: boolean; nickname?: string; message?: string }
    if (result?.ok) {
      channelCode.value = ''
      channelMessage.value = `已登录${result.nickname ? `：${result.nickname}` : ''}`
      await loadChannelStatus()
    } else {
      channelMessage.value = result?.message || '登录失败。'
    }
  } catch {
    channelMessage.value = '登录失败，请查看日志。'
  } finally {
    channelBusy.value = false
  }
}

async function checkChannel() {
  if (channelBusy.value) return
  channelBusy.value = true
  channelMessage.value = ''
  try {
    const result = await send('miyako-intel/channel/check') as { ok?: boolean; message?: string }
    channelMessage.value = result?.message || (result?.ok ? '已检查。' : '检查失败。')
    await loadChannelStatus()
  } catch {
    channelMessage.value = '检查失败，请查看日志。'
  } finally {
    channelBusy.value = false
  }
}

async function testPushChannel() {
  if (channelBusy.value) return
  channelBusy.value = true
  channelMessage.value = ''
  try {
    const result = await send('miyako-intel/channel/test-push') as { ok?: boolean; message?: string }
    channelMessage.value = result?.message || (result?.ok ? '已推送。' : '推送失败。')
  } catch {
    channelMessage.value = '推送失败，请查看日志。'
  } finally {
    channelBusy.value = false
  }
}

async function logoutChannel() {
  channelBusy.value = true
  try {
    await send('miyako-intel/channel/logout')
    channelMessage.value = '已退出动态频道账号。'
    await loadChannelStatus()
  } catch {
    channelMessage.value = '退出失败，请查看日志。'
  } finally {
    channelBusy.value = false
  }
}

async function runWikiDigest() {
  if (isRunningDigest.value) return
  isRunningDigest.value = true
  try {
    const result = await send('miyako-intel/wiki-digest-run') as { ok?: boolean; text?: string }
    digestRunText.value = result?.text || '没有可执行的热点词条周报。'
  } catch {
    digestRunText.value = '执行失败，请查看日志。'
  } finally {
    isRunningDigest.value = false
  }
}

function toggleCollapse(event: MouseEvent) {
  event.stopPropagation()
  isCollapsed.value = !isCollapsed.value
}

function getText(node: HTMLElement) {
  return `${node.innerHTML}\n${node.textContent || ''}`
}

function findSchemaNode(keys: string[]) {
  const nodes = document.querySelectorAll<HTMLElement>('.k-schema-left')
  for (const node of nodes) {
    const text = getText(node)
    if (keys.some((key) => text.includes(key))) return node
  }
}

function scrollTo(item: NavItem) {
  const node = findSchemaNode(item.keys)
  if (!node) return
  node.scrollIntoView({ block: 'center' })
  activeItem.value = item.id
}

function getPointer(event: MouseEvent | TouchEvent) {
  return event instanceof TouchEvent
    ? event.touches[0] as unknown as MouseEvent
    : event
}

function startMove(event: MouseEvent | TouchEvent) {
  const pointer = getPointer(event)
  const rect = (pointer.target as HTMLElement)
    .closest('[data-miyako-intel-nav="1"]')
    ?.getBoundingClientRect()

  if (rect) {
    mouse.width = rect.width
    mouse.height = rect.height
  }

  mouse.startTop = mouse.top
  mouse.startRight = mouse.right
  mouse.startX = pointer.clientX
  mouse.startY = pointer.clientY
  mouse.moving = true
}

function onMove(event: MouseEvent | TouchEvent) {
  if (!mouse.moving) return
  const pointer = getPointer(event)
  let top = mouse.startTop + pointer.clientY - mouse.startY
  let right = mouse.startRight - (pointer.clientX - mouse.startX)
  const boundary = document.querySelector('.plugin-view')?.getBoundingClientRect()

  let minTop = 0
  let maxTop = window.innerHeight - mouse.height
  let minRight = 0
  let maxRight = window.innerWidth - mouse.width

  if (boundary) {
    minTop = boundary.top
    maxTop = boundary.bottom - mouse.height
    minRight = window.innerWidth - boundary.right
    maxRight = window.innerWidth - boundary.left - mouse.width
  }

  mouse.top = Math.min(Math.max(top, minTop), maxTop)
  mouse.right = Math.min(Math.max(right, minRight), maxRight)
}

function endMove() {
  mouse.moving = false
}

const observed = new Map<Element, string>()
let observer: IntersectionObserver | undefined

function initObserver() {
  observer?.disconnect()
  observed.clear()

  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const id = observed.get(entry.target)
      if (id) activeItem.value = id
    }
  }, {
    root: null,
    rootMargin: '-40% 0px -40% 0px',
    threshold: 0,
  })

  for (const item of navItems) {
    const node = findSchemaNode(item.keys)
    if (!node) continue
    observer.observe(node)
    observed.set(node, item.id)
  }
}

window.addEventListener('mousemove', onMove)
window.addEventListener('mouseup', endMove)
window.addEventListener('touchmove', onMove)
window.addEventListener('touchend', endMove)

watch(isOwn, (value) => {
  if (!value) return
  setTimeout(initObserver, 800)
  loadStatus()
  loadChannelStatus()
  if (statusTimer) window.clearInterval(statusTimer)
  statusTimer = window.setInterval(loadStatus, 60000)
}, { immediate: true })

watch(current || ref(), () => {
  if (isOwn.value) setTimeout(initObserver, 800)
})

onUnmounted(() => {
  window.removeEventListener('mousemove', onMove)
  window.removeEventListener('mouseup', endMove)
  window.removeEventListener('touchmove', onMove)
  window.removeEventListener('touchend', endMove)
  observer?.disconnect()
  if (statusTimer) window.clearInterval(statusTimer)
  if (channelTimer) window.clearInterval(channelTimer)
})
</script>

<style scoped>
.miyako-intel-nav {
  position: absolute;
  z-index: 1000;
  width: 210px;
  max-width: 90vw;
  max-height: 70vh;
  overflow: hidden;
  user-select: none;
  border: 1px solid var(--k-card-border);
  border-radius: 8px;
  background: var(--k-card-bg);
  box-shadow: var(--k-card-shadow);
  color: var(--k-text-normal);
  transition: box-shadow .2s ease, max-height .2s ease;
}

.miyako-intel-nav:hover {
  box-shadow: var(--k-card-shadow-hover, 0 4px 16px rgba(0, 0, 0, .15));
}

.miyako-intel-nav__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--k-color-divider, #ebeef5);
  background: var(--k-hover-bg);
  cursor: move;
}

.miyako-intel-nav__header strong {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 13px;
}

.miyako-intel-nav__grip {
  width: 14px;
  height: 14px;
  flex: none;
  opacity: .7;
  background:
    radial-gradient(currentColor 1px, transparent 1.5px) 0 0 / 5px 5px;
}

.miyako-intel-nav__toggle {
  width: 22px;
  height: 22px;
  flex: none;
  border: 0;
  background: transparent;
  color: var(--k-text-light);
  cursor: pointer;
  transition: transform .2s ease, color .2s ease;
}

.miyako-intel-nav__toggle:hover {
  color: var(--k-color-primary);
}

.miyako-intel-nav__body {
  max-height: calc(70vh - 34px);
  overflow-y: auto;
  padding: 4px 0;
  transition: max-height .2s ease, opacity .2s ease;
}

.miyako-intel-nav__section {
  margin-bottom: 4px;
}

.miyako-intel-nav__section-title {
  padding: 6px 12px;
  background: var(--k-bg-light);
  color: var(--k-text-light);
  font-size: 12px;
  font-weight: 600;
}

.miyako-intel-nav__item {
  display: block;
  width: 100%;
  padding: 8px 14px;
  border: 0;
  border-left: 3px solid transparent;
  background: transparent;
  color: var(--k-text-normal);
  cursor: pointer;
  text-align: left;
  font-size: 13px;
}

.miyako-intel-nav__item:hover {
  background: var(--k-hover-bg);
  color: var(--k-text-active);
}

.miyako-intel-nav__item.is-active {
  border-left-color: var(--k-color-primary);
  background: var(--k-activity-bg);
  color: var(--k-color-primary);
  font-weight: 600;
}

.miyako-intel-nav__status {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  font-size: 12px;
}

.miyako-intel-nav__status span {
  color: var(--k-text-light);
}

.miyako-intel-nav__action {
  display: block;
  width: calc(100% - 24px);
  margin: 6px 12px;
  padding: 7px 8px;
  border: 1px solid var(--k-color-primary);
  border-radius: 6px;
  background: transparent;
  color: var(--k-color-primary);
  cursor: pointer;
  font-size: 12px;
}

.miyako-intel-nav__action:disabled {
  cursor: wait;
  opacity: .65;
}

.miyako-intel-nav__input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  margin-top: 8px;
  padding: 6px 8px;
  border: 1px solid var(--k-card-border);
  border-radius: 6px;
  background: var(--k-card-bg);
  color: inherit;
  font-size: 13px;
  outline: none;
}

.miyako-intel-nav__inline {
  display: flex;
  gap: 6px;
  align-items: center;
}

.miyako-intel-nav__inline .miyako-intel-nav__input {
  flex: 1;
  min-width: 0;
}

.miyako-intel-nav__link {
  display: block;
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--k-text-secondary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.miyako-intel-nav__link:hover {
  color: var(--k-text-normal);
}

.miyako-intel-nav__message {
  padding: 2px 12px 8px;
  color: var(--k-text-light);
  font-size: 12px;
  line-height: 1.4;
}

.miyako-intel-nav__scrollable {
  max-height: 240px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-all;
  scrollbar-width: thin;
  scrollbar-color: var(--k-text-secondary) transparent;
}

.miyako-intel-nav__body::-webkit-scrollbar {
  width: 0;
  height: 0;
}

.miyako-intel-nav__scrollable::-webkit-scrollbar {
  width: 4px;
}

.miyako-intel-nav__scrollable::-webkit-scrollbar-thumb {
  background: var(--k-text-secondary);
  border-radius: 2px;
}

.miyako-intel-nav__scrollable::-webkit-scrollbar-track {
  background: transparent;
}

.miyako-intel-nav.is-collapsed {
  max-height: 34px;
}

.miyako-intel-nav.is-collapsed .miyako-intel-nav__body {
  max-height: 0;
  opacity: 0;
  overflow: hidden;
}

.miyako-intel-nav.is-collapsed .miyako-intel-nav__toggle {
  transform: rotate(-90deg);
}

@media (max-width: 768px) {
  .miyako-intel-nav {
    width: 170px;
    max-height: 55vh;
  }
}
</style>
