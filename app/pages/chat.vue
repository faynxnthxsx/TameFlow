<script setup lang="ts">
import { CHAT_COLORS } from '~/stores/chat'
import { resolveCapabilities } from '~/utils/permissions'
import { formatDate as _formatDate, initials } from '~/utils/dates'

// Apple Messages-style team chat: clean unified frame, compact message bubbles,
// sleek composer bar, toggleable details drawer, live Supabase realtime messages.
const { t, locale } = useI18n()
const store = useWorkspacesStore()
const chat = useChatStore()
const supabase = useSupabaseClient()

const LAST_TEAM_KEY = 'tf_chat_last_team'
const activeId = ref<string | null>(null)
const draft = ref('')
const myId = ref<string | null>(null)
const showColors = ref(false)
const showDetails = ref(false)
const showSearch = ref(false)
const search = ref('')
const msgSearch = ref('')
const scroller = ref<HTMLElement | null>(null)
const editingId = ref<string | null>(null)
const editDraft = ref('')
const imageInput = ref<HTMLInputElement | null>(null)
const uploadingImage = ref(false)

const { pending } = await useAsyncData('chat-teams', async () => {
  if (!store.loaded) await store.fetchWorkspaces()
  return true
}, { lazy: true })

onMounted(async () => {
  const { data } = await supabase.auth.getUser()
  myId.value = data.user?.id ?? null
})

const filteredTeams = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return store.workspaces
  return store.workspaces.filter((w) => w.name.toLowerCase().includes(q))
})

const activeTeam = computed(() =>
  store.workspaces.find((w) => w.id === activeId.value) ?? null
)
const canSetColor = computed(
  () => !!activeTeam.value && resolveCapabilities(activeTeam.value.role).manageChat
)
const canSend = computed(
  () => !!activeTeam.value && !resolveCapabilities(activeTeam.value.role).viewOnly
)

// Shared-links panel: pull every URL people have posted in the conversation
const URL_RE = /(https?:\/\/[^\s]+)/g
const sharedLinks = computed(() => {
  const seen = new Set<string>()
  const out: { url: string; label: string }[] = []
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const found = chat.messages[i].body.match(URL_RE)
    if (!found) continue
    for (const raw of found) {
      const url = raw.replace(/[.,)\]]+$/, '')
      if (seen.has(url)) continue
      seen.add(url)
      let label = url
      try {
        label = new URL(url).hostname.replace(/^www\./, '')
      } catch {
        // keep raw url as the label
      }
      out.push({ url, label })
    }
  }
  return out.slice(0, 10)
})

function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString(locale.value)
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

async function openTeam(id: string) {
  activeId.value = id
  if (import.meta.client) localStorage.setItem(LAST_TEAM_KEY, id)
  showColors.value = false
  showSearch.value = false
  msgSearch.value = ''
  chat.reset()
  await Promise.all([chat.fetchMessages(id), chat.fetchColor(id), chat.fetchMembers(id)])
  chat.subscribe(id)
  scrollToBottom()
}

function backToList() {
  activeId.value = null
  showDetails.value = false
  if (import.meta.client) localStorage.removeItem(LAST_TEAM_KEY)
  chat.unsubscribe()
}

// Reopen the last conversation once the team list is available
const restored = ref(false)
watch(
  () => store.workspaces,
  (teams) => {
    if (restored.value || activeId.value || !teams.length || !import.meta.client) return
    const last = localStorage.getItem(LAST_TEAM_KEY)
    if (last && teams.some((w) => w.id === last)) {
      restored.value = true
      openTeam(last)
    }
  },
  { immediate: true }
)

async function send() {
  if (!draft.value.trim() || !activeId.value) return
  const body = draft.value
  draft.value = ''
  await chat.sendMessage(activeId.value, body)
  scrollToBottom()
}

async function uploadImage(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file || !activeId.value || !myId.value) return

  uploadingImage.value = true
  const ext = file.name.split('.').pop()
  const fileName = `chat/${Date.now()}-${Math.random().toString(36).substring(7)}.${ext}`
  const filePath = `${myId.value}/${fileName}`

  try {
    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, file)

    if (uploadError) throw uploadError

    const { data: { publicUrl } } = supabase.storage
      .from('avatars')
      .getPublicUrl(filePath)

    await chat.sendMessage(activeId.value, `![image](${publicUrl})`)
    scrollToBottom()
  } catch (err) {
    alert(t('error.generic') || 'Upload failed')
  } finally {
    uploadingImage.value = false
    if (imageInput.value) imageInput.value.value = ''
  }
}

async function pickColor(c: string) {
  if (!activeId.value) return
  await chat.setColor(activeId.value, c)
  showColors.value = false
}

function scrollToBottom() {
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  })
}
watch(() => chat.messages.length, scrollToBottom)

onBeforeUnmount(() => chat.unsubscribe())

const filteredMessages = computed(() => {
  const q = msgSearch.value.toLowerCase().trim()
  if (!q) return chat.messages
  return chat.messages.filter((m) => m.body.toLowerCase().includes(q))
})

const messagesWithDate = computed(() => {
  const result: any[] = []
  let lastDate = ''
  for (const m of filteredMessages.value) {
    const d = _formatDate(m.createdAt, locale.value)
    if (d !== lastDate) {
      result.push({ isDate: true, id: `date-${m.id}`, text: d })
      lastDate = d
    }
    result.push({ isDate: false, ...m })
  }
  return result
})

function isImageMessage(body: string) {
  return body.startsWith('![image](') && body.endsWith(')')
}

function extractImageUrl(body: string) {
  return body.slice(9, -1)
}

async function saveEdit(id: string) {
  if (!editDraft.value.trim()) return
  await chat.updateMessage(id, editDraft.value)
  editingId.value = null
  editDraft.value = ''
}

function startEdit(id: string, body: string) {
  editingId.value = id
  editDraft.value = body
}

function cancelEdit() {
  editingId.value = null
  editDraft.value = ''
}

async function deleteMsg(id: string) {
  if (confirm(t('chat.confirmDelete'))) {
    await chat.deleteMessage(id)
  }
}

function canDeleteMsg(userId: string) {
  return userId === myId.value || (activeTeam.value && resolveCapabilities(activeTeam.value.role).manageChat)
}

function canEditMsg(userId: string) {
  return userId === myId.value
}

const TINTS = [
  'bg-primary/10 text-primary',
  'bg-success/10 text-success',
  'bg-warning/10 text-warning',
  'bg-brand-accent/10 text-brand-accent',
  'bg-info/10 text-info'
]
function tint(id: string) {
  let h = 0
  for (const c of id) h = (h + c.charCodeAt(0)) % TINTS.length
  return TINTS[h]
}
</script>

<template>
  <div class="flex h-[calc(100vh-6.75rem)] min-h-[460px] overflow-hidden border border-border bg-surface shadow-card">
    <!-- Team list (Left Panel: Messages List) -->
    <aside
      class="w-full flex-col border-r border-border bg-surface md:flex md:w-64 lg:w-72 md:shrink-0"
      :class="activeId ? 'hidden' : 'flex'"
    >
      <!-- Top header -->
      <div class="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <div>
          <h1 class="text-sm font-bold text-text">{{ t('chat.title') }}</h1>
          <p class="text-[11px] text-text-muted">{{ t('chat.subtitle') }}</p>
        </div>
      </div>

      <!-- Search bar (Clean iOS/macOS Style) -->
      <div class="border-b border-border px-3 py-2 bg-surface">
        <div class="relative flex items-center">
          <AppIcon name="search" class="pointer-events-none absolute left-3 h-4 w-4 text-text-muted" />
          <input
            v-model="search"
            type="text"
            :placeholder="t('chat.searchTeams')"
            class="h-9 w-full rounded-xl bg-surface-alt pl-9 pr-8 text-sm text-text placeholder:text-text-muted border border-border/40 focus:border-primary/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15 transition-all"
          />
          <button
            v-if="search"
            type="button"
            class="absolute right-2.5 grid h-4 w-4 place-items-center rounded-full bg-text-muted/30 text-surface hover:bg-text-muted transition-colors"
            @click="search = ''"
          >
            <AppIcon name="x" class="h-2.5 w-2.5" />
          </button>
        </div>
      </div>

      <!-- Channel items -->
      <div class="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        <p class="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
          {{ t('chat.yourTeams') }}
        </p>
        <p v-if="pending" class="p-3 text-xs text-text-muted">{{ t('common.loading') }}</p>
        <p v-else-if="store.workspaces.length === 0" class="p-3 text-xs text-text-muted">
          {{ t('chat.noTeams') }}
        </p>
        <button
          v-for="w in filteredTeams"
          :key="w.id"
          type="button"
          class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors"
          :class="activeId === w.id ? 'bg-primary/10 text-primary font-medium' : 'text-text hover:bg-surface-alt/70'"
          @click="openTeam(w.id)"
        >
          <span
            class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold"
            :class="tint(w.id)"
          >
            {{ initials(w.name) }}
          </span>
          <span class="min-w-0 flex-1 leading-tight">
            <span class="block truncate text-xs font-semibold" :class="activeId === w.id ? 'text-primary' : 'text-text'">{{ w.name }}</span>
            <span class="block truncate text-[11px] text-text-muted">{{ t(`role.${w.role}`) }}</span>
          </span>
        </button>
      </div>
    </aside>

    <!-- Conversation (Middle Panel) -->
    <section
      class="flex min-w-0 flex-1 flex-col bg-surface"
      :class="activeId ? 'flex' : 'hidden md:flex'"
    >
      <!-- Empty state: no team picked -->
      <div
        v-if="!activeTeam"
        class="hidden flex-1 place-items-center p-6 text-center text-text-muted md:grid"
      >
        <div>
          <span class="mx-auto grid h-12 w-12 place-items-center rounded-full bg-surface-alt text-text-muted">
            <AppIcon name="chat" class="h-6 w-6 opacity-60" />
          </span>
          <p class="mt-3 text-sm font-medium text-text">{{ t('chat.selectTeam') }}</p>
          <p class="mt-1 text-xs text-text-muted">{{ t('chat.subtitle') }}</p>
        </div>
      </div>

      <template v-else>
        <!-- Header (iMessage style) -->
        <div class="flex items-center gap-2.5 border-b border-border px-3.5 py-2 bg-surface">
          <!-- Back button on mobile -->
          <button
            type="button"
            class="grid h-7 w-7 place-items-center rounded-full text-text-muted hover:bg-surface-alt hover:text-text md:hidden"
            @click="backToList"
          >
            <AppIcon name="chevron-left" class="h-4 w-4" />
          </button>

          <!-- Conversation avatar -->
          <span
            class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold"
            :class="tint(activeTeam.id)"
          >
            {{ initials(activeTeam.name) }}
          </span>

          <div class="min-w-0 flex-1 leading-tight">
            <p class="truncate text-xs font-semibold text-text sm:text-sm">{{ activeTeam.name }}</p>
            <p class="text-[11px] text-text-muted flex items-center gap-1">
              <span>{{ chat.members.length }} {{ t('chat.members') }}</span>
              <span v-if="activeTeam.role">· {{ t(`role.${activeTeam.role}`) }}</span>
            </p>
          </div>

          <!-- Actions -->
          <div class="flex items-center gap-1">
            <!-- Search toggle -->
            <button
              type="button"
              class="grid h-8 w-8 place-items-center rounded-full transition-colors text-text-muted hover:bg-surface-alt hover:text-text"
              :class="{ 'bg-primary/10 text-primary': showSearch }"
              :title="t('chat.searchMessages', 'Search messages')"
              @click="showSearch = !showSearch"
            >
              <AppIcon name="search" class="h-4 w-4" />
            </button>

            <!-- Color picker (managers only) -->
            <div v-if="canSetColor" class="relative">
              <button
                type="button"
                class="grid h-8 w-8 place-items-center rounded-full transition-colors text-text-muted hover:bg-surface-alt hover:text-text"
                :title="t('chat.color')"
                @click="showColors = !showColors"
              >
                <span class="h-4 w-4 rounded-full border border-border shadow-xs" :style="{ backgroundColor: chat.color }" />
              </button>
              <div v-if="showColors" class="fixed inset-0 z-10" @click="showColors = false" />
              <div
                v-if="showColors"
                class="absolute right-0 top-full z-20 mt-1 w-44 rounded-xl border border-border bg-surface p-2 shadow-card"
              >
                <p class="px-1.5 pb-1 text-[10px] font-semibold uppercase text-text-muted">{{ t('chat.color') }}</p>
                <div class="grid grid-cols-5 gap-1.5 pt-1">
                  <button
                    v-for="c in CHAT_COLORS"
                    :key="c"
                    type="button"
                    class="grid aspect-square w-full place-items-center rounded-full transition hover:scale-110"
                    :style="{ backgroundColor: c }"
                    @click="pickColor(c)"
                  >
                    <AppIcon v-if="chat.color === c" name="check" class="h-3 w-3 text-white" />
                  </button>
                </div>
              </div>
            </div>

            <!-- Details toggle button -->
            <button
              type="button"
              class="grid h-8 w-8 place-items-center rounded-full transition-colors text-text-muted hover:bg-surface-alt hover:text-text"
              :class="{ 'bg-primary/10 text-primary': showDetails }"
              :title="t('chat.details', 'Details')"
              @click="showDetails = !showDetails"
            >
              <AppIcon name="info" class="h-4 w-4" />
            </button>
          </div>
        </div>

        <!-- Inline Message Search Bar (Clean modern bar) -->
        <div v-if="showSearch" class="border-b border-border bg-surface px-3 py-2 flex items-center gap-2 transition-all">
          <div class="relative flex-1 flex items-center">
            <AppIcon name="search" class="pointer-events-none absolute left-3 h-4 w-4 text-text-muted" />
            <input
              v-model="msgSearch"
              type="text"
              :placeholder="t('chat.searchMessages', 'Search messages...')"
              class="h-9 w-full rounded-xl bg-surface-alt pl-9 pr-8 text-sm text-text placeholder:text-text-muted border border-border/40 focus:border-primary/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15 transition-all"
              autofocus
            />
            <button
              v-if="msgSearch"
              type="button"
              class="absolute right-2.5 grid h-4 w-4 place-items-center rounded-full bg-text-muted/30 text-surface hover:bg-text-muted transition-colors"
              @click="msgSearch = ''"
            >
              <AppIcon name="x" class="h-2.5 w-2.5" />
            </button>
          </div>
          <button
            type="button"
            class="grid h-9 w-9 place-items-center rounded-xl text-text-muted hover:bg-surface-alt hover:text-text transition-colors"
            @click="showSearch = false; msgSearch = ''"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <!-- Message Thread -->
        <div ref="scroller" class="flex-1 space-y-2 overflow-y-auto px-4 py-3">
          <p v-if="chat.loading && filteredMessages.length === 0" class="text-center text-xs text-text-muted">
            {{ t('common.loading') }}
          </p>
          <p
            v-else-if="filteredMessages.length === 0"
            class="py-10 text-center text-xs text-text-muted"
          >
            {{ msgSearch ? t('chat.noResults', 'No messages found') : t('chat.empty') }}
          </p>

          <template v-for="m in messagesWithDate" :key="m.id">
            <!-- Date divider -->
            <div v-if="m.isDate" class="flex items-center justify-center my-2.5">
              <span class="rounded-full bg-surface-alt px-3 py-0.5 text-[11px] font-medium text-text-muted shadow-xs">
                {{ m.text }}
              </span>
            </div>

            <!-- Outgoing message (sent by me) -->
            <div
              v-else-if="m.userId === myId"
              class="group flex flex-col items-end max-w-[82%] sm:max-w-[70%] ml-auto"
            >
              <div class="flex items-center gap-1.5">
                <!-- Action buttons (Edit/Delete) on left of outgoing bubble -->
                <div
                  v-if="editingId !== m.id && (canEditMsg(m.userId) || canDeleteMsg(m.userId))"
                  class="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                >
                  <button
                    v-if="canEditMsg(m.userId) && !isImageMessage(m.body)"
                    type="button"
                    class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-text"
                    title="Edit"
                    @click="startEdit(m.id, m.body)"
                  >
                    <AppIcon name="edit" class="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-danger"
                    title="Delete"
                    @click="deleteMsg(m.id)"
                  >
                    <AppIcon name="trash" class="h-3.5 w-3.5" />
                  </button>
                </div>

                <!-- Inline editing -->
                <div
                  v-if="editingId === m.id"
                  class="flex items-center gap-1.5 rounded-2xl bg-surface-alt px-3 py-1.5 border border-border shadow-xs"
                >
                  <input
                    v-model="editDraft"
                    type="text"
                    class="rounded-lg bg-transparent px-2 py-0.5 text-sm text-text focus:outline-none"
                    @keyup.enter="saveEdit(m.id)"
                    @keyup.esc="cancelEdit"
                    autofocus
                  />
                  <button type="button" class="text-success hover:opacity-80 p-0.5" @click="saveEdit(m.id)">
                    <AppIcon name="check" class="h-4 w-4" />
                  </button>
                  <button type="button" class="text-text-muted hover:opacity-80 p-0.5" @click="cancelEdit">
                    <AppIcon name="x" class="h-4 w-4" />
                  </button>
                </div>

                <!-- iMessage blue outgoing bubble -->
                <div
                  v-else
                  class="whitespace-pre-wrap break-words text-sm leading-relaxed"
                  :class="[
                    isImageMessage(m.body)
                      ? 'p-0 bg-transparent'
                      : 'rounded-2xl rounded-br-xs px-3.5 py-2 text-white shadow-xs'
                  ]"
                  :style="!isImageMessage(m.body) ? { backgroundColor: chat.color || 'var(--tf-color-primary)' } : {}"
                >
                  <img
                    v-if="isImageMessage(m.body)"
                    :src="extractImageUrl(m.body)"
                    class="max-w-[240px] max-h-[300px] rounded-2xl object-cover shadow-sm border border-border"
                  />
                  <template v-else>{{ m.body }}</template>
                </div>
              </div>

              <!-- Timestamp -->
              <p class="mt-0.5 mr-1 text-[10px] text-text-muted flex items-center gap-1">
                {{ timeLabel(m.createdAt) }}
                <span v-if="m.updatedAt" class="opacity-75">(edited)</span>
              </p>
            </div>

            <!-- Incoming message (from others) -->
            <div
              v-else
              class="group flex items-end gap-2 max-w-[82%] sm:max-w-[70%]"
            >
              <AppAvatar
                :src="m.authorAvatar"
                :name="m.authorName"
                size="h-7 w-7"
                class="mb-3 shrink-0"
              />
              <div class="min-w-0 flex-1">
                <p class="mb-0.5 ml-1 text-[11px] font-medium text-text-muted">
                  {{ m.authorName }}
                </p>
                <div class="flex items-center gap-1.5">
                  <!-- iMessage gray incoming bubble -->
                  <div
                    class="whitespace-pre-wrap break-words text-sm leading-relaxed"
                    :class="[
                      isImageMessage(m.body)
                        ? 'p-0 bg-transparent'
                        : 'rounded-2xl rounded-bl-xs bg-surface-alt text-text px-3.5 py-2 shadow-xs'
                    ]"
                  >
                    <img
                      v-if="isImageMessage(m.body)"
                      :src="extractImageUrl(m.body)"
                      class="max-w-[240px] max-h-[300px] rounded-2xl object-cover shadow-sm border border-border"
                    />
                    <template v-else>{{ m.body }}</template>
                  </div>

                  <!-- Action buttons on right of incoming bubble -->
                  <div
                    v-if="canDeleteMsg(m.userId)"
                    class="opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                  >
                    <button
                      type="button"
                      class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-danger"
                      title="Delete"
                      @click="deleteMsg(m.id)"
                    >
                      <AppIcon name="trash" class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <!-- Timestamp -->
                <p class="mt-0.5 ml-1 text-[10px] text-text-muted">
                  {{ timeLabel(m.createdAt) }}
                  <span v-if="m.updatedAt" class="ml-1 opacity-75">(edited)</span>
                </p>
              </div>
            </div>
          </template>
        </div>

        <!-- Composer (Authentic Messages-style input bar) -->
        <form
          v-if="canSend"
          class="border-t border-border bg-surface px-3 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2"
          @submit.prevent="send"
        >
          <input type="file" ref="imageInput" accept="image/*" class="hidden" @change="uploadImage" />
          
          <!-- Photo / attachment button -->
          <button
            type="button"
            class="grid h-9 w-9 shrink-0 place-items-center rounded-full text-text-muted transition hover:bg-surface-alt hover:text-text"
            :title="t('chat.uploadPhoto', 'Photo')"
            :disabled="uploadingImage"
            @click="imageInput?.click()"
          >
            <AppIcon v-if="uploadingImage" name="refresh" class="h-4 w-4 animate-spin text-primary" />
            <AppIcon v-else name="camera" class="h-5 w-5" />
          </button>

          <!-- Messages Unified Pill Input -->
          <div class="flex-1 min-h-[42px] flex items-center gap-2 rounded-full border border-border/80 bg-surface-alt pl-4 pr-1.5 py-1 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/20 transition-all">
            <input
              v-model="draft"
              type="text"
              maxlength="2000"
              :placeholder="uploadingImage ? t('common.loading') : t('chat.placeholder')"
              :disabled="uploadingImage"
              class="w-full bg-transparent text-sm text-text placeholder:text-text-muted focus:outline-none disabled:opacity-50 py-1 leading-normal"
            />

            <!-- Circular send button docked inside the pill (like Apple Messages) -->
            <button
              type="submit"
              :disabled="!draft.trim() || uploadingImage"
              class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white transition-all transform active:scale-95 shadow-xs"
              :style="{ backgroundColor: chat.color || 'var(--tf-color-primary)' }"
              :class="draft.trim() ? 'opacity-100 scale-100 cursor-pointer' : 'opacity-25 scale-90 cursor-not-allowed'"
              title="Send"
            >
              <AppIcon name="arrow-up" class="h-4 w-4 stroke-[2.5]" />
            </button>
          </div>
        </form>
        <p v-else class="border-t border-border px-4 py-2.5 text-center text-xs text-text-muted">
          {{ t('chat.viewerOnly') }}
        </p>
      </template>
    </section>

    <!-- Details Drawer (Right Panel: Toggleable & Compact) -->
    <aside
      v-if="activeTeam && showDetails"
      class="w-64 lg:w-72 shrink-0 border-l border-border bg-surface-alt/10 flex flex-col overflow-y-auto"
    >
      <div class="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <h2 class="text-xs font-semibold text-text uppercase tracking-wider">{{ t('chat.details') }}</h2>
        <button
          type="button"
          class="grid h-6 w-6 place-items-center rounded-md text-text-muted hover:bg-surface-alt hover:text-text"
          @click="showDetails = false"
        >
          <AppIcon name="x" class="h-3.5 w-3.5" />
        </button>
      </div>

      <div class="p-3 space-y-3">
        <!-- Team card -->
        <div class="border border-border bg-surface p-3 text-center">
          <span
            class="mx-auto grid h-10 w-10 place-items-center rounded-full text-xs font-bold"
            :class="tint(activeTeam.id)"
          >
            {{ initials(activeTeam.name) }}
          </span>
          <p class="mt-2 text-xs font-semibold text-text truncate">{{ activeTeam.name }}</p>
          <p class="text-[11px] text-text-muted">{{ t(`role.${activeTeam.role}`) }}</p>
          <p class="mt-1 text-[10px] text-text-muted">
            {{ t('chat.createdOn', { date: dateLabel(activeTeam.createdAt) }) }}
          </p>
        </div>

        <!-- Members -->
        <div class="border border-border bg-surface p-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold text-text">{{ t('chat.members') }}</span>
            <span class="text-[11px] text-text-muted">({{ chat.members.length }})</span>
          </div>
          <ul class="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            <li v-for="m in chat.members" :key="m.id" class="flex items-center gap-2">
              <AppAvatar
                :src="m.avatar"
                :name="m.name"
                size="h-6 w-6"
              />
              <span class="min-w-0 flex-1 truncate text-xs text-text font-medium">{{ m.name }}</span>
              <span class="text-[10px] text-text-muted">{{ t(`role.${m.role}`) }}</span>
            </li>
          </ul>
        </div>

        <!-- Shared links -->
        <div class="border border-border bg-surface p-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold text-text">{{ t('chat.sharedLinks') }}</span>
            <span class="text-[11px] text-text-muted">({{ sharedLinks.length }})</span>
          </div>
          <p v-if="sharedLinks.length === 0" class="text-[11px] text-text-muted">
            {{ t('chat.noLinks') }}
          </p>
          <ul v-else class="space-y-1 max-h-44 overflow-y-auto pr-1">
            <li v-for="link in sharedLinks" :key="link.url" class="flex items-center gap-2">
              <AppIcon name="link" class="h-3 w-3 text-primary shrink-0" />
              <a
                :href="link.url"
                target="_blank"
                rel="noopener noreferrer"
                class="min-w-0 flex-1 truncate text-xs text-primary hover:underline"
                :title="link.url"
              >
                {{ link.label }}
              </a>
            </li>
          </ul>
        </div>
      </div>
    </aside>
  </div>
</template>
