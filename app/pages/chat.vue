<script setup lang="ts">
import { CHAT_COLORS, type ChatMessage } from '~/stores/chat'
import { resolveCapabilities } from '~/utils/permissions'
import { formatDate as _formatDate, initials } from '~/utils/dates'
import {
  CHAT_FILE_ACCEPT,
  CHAT_MAX_FILE_SIZE,
  extractLegacyImageUrl,
  extractMentionedUserIds,
  findActiveMentionQuery,
  formatFileSize,
  isLegacyImageMessage,
  isPreviewableImage,
  messagePreviewText,
  parseMessageSegments
} from '~/utils/chat'
import { TASK_PRIORITIES, type TaskPriority } from '~/utils/tasks'

const { t, locale } = useI18n()
const route = useRoute()
const store = useWorkspacesStore()
const chat = useChatStore()
const supabase = useSupabaseClient()
const toast = useToast()
const taskModal = useTaskModal()

const LAST_TEAM_KEY = 'tf_chat_last_team'
const activeId = ref<string | null>(null)
const draft = ref('')
const myId = ref<string | null>(null)
const showColors = ref(false)
const showDetails = ref(false)
const showSearch = ref(false)
const showPinnedList = ref(false)
const search = ref('')
const msgSearch = ref('')
const scroller = ref<HTMLElement | null>(null)
const draftInput = ref<HTMLInputElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

// Editing
const editingId = ref<string | null>(null)
const editDraft = ref('')

// Reply
const replyingTo = ref<ChatMessage | null>(null)

// Thread side panel (separate sub-conversation from main chat)
const activeThreadRootId = ref<string | null>(null)
const threadDraft = ref('')
const threadSending = ref(false)
const threadScroller = ref<HTMLElement | null>(null)
const threadInput = ref<HTMLInputElement | null>(null)
const threadFileInput = ref<HTMLInputElement | null>(null)
const threadPendingFile = ref<File | null>(null)

const activeThreadRoot = computed(() =>
  activeThreadRootId.value
    ? chat.messages.find((m) => m.id === activeThreadRootId.value) ?? null
    : null
)
const activeThreadReplies = computed(() =>
  activeThreadRootId.value
    ? chat.threadRepliesByRoot.get(activeThreadRootId.value) ?? []
    : []
)

function threadRepliesFor(rootId: string): ChatMessage[] {
  return chat.threadRepliesByRoot.get(rootId) ?? []
}

function threadParticipants(rootId: string) {
  const seen = new Set<string>()
  const out: { id: string; name: string; avatar: string | null }[] = []
  for (const r of threadRepliesFor(rootId)) {
    if (seen.has(r.userId)) continue
    seen.add(r.userId)
    out.push({ id: r.userId, name: r.authorName, avatar: r.authorAvatar })
    if (out.length >= 3) break
  }
  return out
}

function openThread(rootId: string) {
  showDetails.value = false
  activeThreadRootId.value = rootId
  tappedMsgId.value = null
  nextTick(() => {
    scrollThreadToBottom()
    threadInput.value?.focus()
  })
}

function closeThread() {
  activeThreadRootId.value = null
  threadDraft.value = ''
  threadPendingFile.value = null
}

function scrollThreadToBottom() {
  nextTick(() => {
    if (threadScroller.value) {
      threadScroller.value.scrollTop = threadScroller.value.scrollHeight
    }
  })
}

function onPickThreadFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (threadFileInput.value) threadFileInput.value.value = ''
  if (!file) return
  if (file.size > CHAT_MAX_FILE_SIZE) {
    toast.error(t('chat.fileTooLarge'))
    return
  }
  threadPendingFile.value = file
  nextTick(() => threadInput.value?.focus())
}

async function sendThreadReply() {
  if (!activeId.value || !activeThreadRootId.value || threadSending.value) return
  const text = threadDraft.value.trim()
  const file = threadPendingFile.value
  if (!text && !file) return

  threadSending.value = true
  try {
    let attachment = null
    if (file) {
      attachment = await chat.uploadAttachment(activeId.value, file)
    }
    const mentions = extractMentionedUserIds(text, chat.members)
    await chat.sendMessage(activeId.value, {
      body: text,
      threadRootId: activeThreadRootId.value,
      mentions,
      attachment
    })
    threadDraft.value = ''
    threadPendingFile.value = null
    scrollThreadToBottom()
  } catch (err: any) {
    if (err?.message === 'FILE_TOO_LARGE') toast.error(t('chat.fileTooLarge'))
    else toast.error(t('error.generic'))
  } finally {
    threadSending.value = false
  }
}

// Attachment staging
const pendingFile = ref<File | null>(null)
const pendingFilePreview = ref<string | null>(null)
const sending = ref(false)

// Highlighted message when jumping from reply / pin / search / notification
const highlightedMsgId = ref<string | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null

// Mobile tapped message (reveals actions on touch screens)
const tappedMsgId = ref<string | null>(null)

// @Mention autocomplete state
const mentionOpen = ref(false)
const mentionQuery = ref('')
const mentionStartIndex = ref(-1)
const mentionCursor = ref(0)

// Convert chat message to task modal
const convertingMsg = ref<ChatMessage | null>(null)
const taskTitle = ref('')
const taskDescription = ref('')
const taskProjectId = ref('')
const taskAssigneeId = ref('')
const taskPriority = ref<TaskPriority>('medium')
const taskDueDate = ref('')
const convertingSaving = ref(false)
const convertError = ref('')

const { pending } = await useAsyncData(
  'chat-teams',
  async () => {
    if (!store.loaded) await store.fetchWorkspaces()
    return true
  },
  { lazy: true }
)

onMounted(async () => {
  const { data } = await supabase.auth.getUser()
  myId.value = data.user?.id ?? null
})

const filteredTeams = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return store.workspaces
  return store.workspaces.filter((w) => w.name.toLowerCase().includes(q))
})

const activeTeam = computed(
  () => store.workspaces.find((w) => w.id === activeId.value) ?? null
)
const activeCaps = computed(() =>
  activeTeam.value ? resolveCapabilities(activeTeam.value.role) : null
)
const canSetColor = computed(() => Boolean(activeCaps.value?.manageChat))
const canSend = computed(() => Boolean(activeCaps.value && !activeCaps.value.viewOnly))
const canPin = computed(() => Boolean(activeCaps.value?.pinChat))
const canCreateTask = computed(() => Boolean(activeCaps.value?.createTask))

const memberNames = computed(() => chat.members.map((m) => m.name))

const mentionCandidates = computed(() => {
  if (!mentionOpen.value) return []
  const q = mentionQuery.value.trim().toLowerCase()
  return chat.members
    .filter((m) => !q || m.name.toLowerCase().includes(q))
    .slice(0, 6)
})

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
        // keep raw url
      }
      out.push({ url, label })
    }
  }
  return out.slice(0, 10)
})

const sharedFiles = computed(() =>
  chat.messages
    .filter((m) => m.attachmentUrl && m.attachmentName)
    .slice(-10)
    .reverse()
)

function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString(locale.value)
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function previewOf(msg: { body: string; attachmentName?: string | null }) {
  return messagePreviewText(msg, t('chat.photoLabel'), t('chat.fileLabel'))
}

async function openTeam(id: string, targetMsgId?: string | null) {
  activeId.value = id
  if (import.meta.client) localStorage.setItem(LAST_TEAM_KEY, id)
  showColors.value = false
  showSearch.value = false
  showPinnedList.value = false
  activeThreadRootId.value = null
  threadDraft.value = ''
  threadPendingFile.value = null
  msgSearch.value = ''
  replyingTo.value = null
  clearPendingFile()
  mentionOpen.value = false
  chat.reset()
  await Promise.all([
    chat.fetchMessages(id),
    chat.fetchColor(id),
    chat.fetchMembers(id),
    chat.fetchWorkspaceProjects(id)
  ])
  chat.subscribe(id)
  if (targetMsgId) {
    nextTick(() => jumpToMessage(targetMsgId))
  } else {
    scrollToBottom()
  }
}

function backToList() {
  activeId.value = null
  showDetails.value = false
  closeThread()
  replyingTo.value = null
  clearPendingFile()
  if (import.meta.client) localStorage.removeItem(LAST_TEAM_KEY)
  chat.unsubscribe()
}

// Reopen team from query param (?team=...&msg=...) or last visited team
const restored = ref(false)
watch(
  [() => store.workspaces, () => route.query.team, () => route.query.msg],
  ([teams, qTeam, qMsg]) => {
    if (!teams.length || !import.meta.client) return
    const queryTeamId = typeof qTeam === 'string' ? qTeam : null
    const queryMsgId = typeof qMsg === 'string' ? qMsg : null

    if (queryTeamId && teams.some((w) => w.id === queryTeamId)) {
      if (activeId.value !== queryTeamId) {
        restored.value = true
        openTeam(queryTeamId, queryMsgId)
      } else if (queryMsgId) {
        nextTick(() => jumpToMessage(queryMsgId))
      }
      return
    }

    if (restored.value || activeId.value) return
    const last = localStorage.getItem(LAST_TEAM_KEY)
    if (last && teams.some((w) => w.id === last)) {
      restored.value = true
      openTeam(last)
    }
  },
  { immediate: true }
)

function jumpToMessage(msgId: string) {
  if (!import.meta.client) return
  const target = chat.messages.find((m) => m.id === msgId)
  if (target?.threadRootId) {
    showDetails.value = false
    activeThreadRootId.value = target.threadRootId
    nextTick(() => {
      const el = document.getElementById(`chat-msg-${msgId}`)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      highlightedMsgId.value = msgId
      if (highlightTimer) clearTimeout(highlightTimer)
      highlightTimer = setTimeout(() => {
        highlightedMsgId.value = null
      }, 2200)
    })
    return
  }
  const el = document.getElementById(`chat-msg-${msgId}`)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  highlightedMsgId.value = msgId
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => {
    highlightedMsgId.value = null
  }, 2200)
}

function scrollToBottom() {
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  })
}

watch(
  () => chat.messages.length,
  (nextLen, prevLen) => {
    if (nextLen > prevLen && !highlightedMsgId.value) scrollToBottom()
  }
)

onBeforeUnmount(() => {
  chat.unsubscribe()
  clearPendingFile()
  if (highlightTimer) clearTimeout(highlightTimer)
})

// --- File Attachment Handling ---
function onPickFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (fileInput.value) fileInput.value.value = ''
  if (!file) return

  if (file.size > CHAT_MAX_FILE_SIZE) {
    toast.error(t('chat.fileTooLarge'))
    return
  }
  clearPendingFile()
  pendingFile.value = file
  if (isPreviewableImage(file.type, file.name)) {
    pendingFilePreview.value = URL.createObjectURL(file)
  }
  nextTick(() => draftInput.value?.focus())
}

function clearPendingFile() {
  if (pendingFilePreview.value) {
    URL.revokeObjectURL(pendingFilePreview.value)
    pendingFilePreview.value = null
  }
  pendingFile.value = null
}

// --- @Mention Input Handling ---
function onDraftInput(e: Event) {
  const input = e.target as HTMLInputElement
  const cursor = input.selectionStart ?? draft.value.length
  const match = findActiveMentionQuery(draft.value, cursor)
  if (match && chat.members.length > 0) {
    mentionOpen.value = true
    mentionQuery.value = match.query
    mentionStartIndex.value = match.startIndex
    mentionCursor.value = 0
  } else {
    mentionOpen.value = false
  }
}

function onDraftKeydown(e: KeyboardEvent) {
  if (!mentionOpen.value || mentionCandidates.value.length === 0) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    mentionCursor.value = (mentionCursor.value + 1) % mentionCandidates.value.length
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    mentionCursor.value =
      (mentionCursor.value - 1 + mentionCandidates.value.length) %
      mentionCandidates.value.length
  } else if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault()
    const picked = mentionCandidates.value[mentionCursor.value]
    if (picked) insertMention(picked.name)
  } else if (e.key === 'Escape') {
    mentionOpen.value = false
  }
}

function insertMention(name: string) {
  const input = draftInput.value
  const cursor = input?.selectionStart ?? draft.value.length
  const start = mentionStartIndex.value >= 0 ? mentionStartIndex.value : draft.value.length
  const before = draft.value.slice(0, start)
  const after = draft.value.slice(cursor)
  const inserted = `@${name} `
  draft.value = `${before}${inserted}${after}`
  mentionOpen.value = false
  nextTick(() => {
    if (input) {
      input.focus()
      const pos = before.length + inserted.length
      input.setSelectionRange(pos, pos)
    }
  })
}

function triggerMentionPicker() {
  const input = draftInput.value
  if (!input) return
  const prefix = draft.value && !draft.value.endsWith(' ') ? `${draft.value} @` : `${draft.value}@`
  draft.value = prefix
  mentionStartIndex.value = prefix.length - 1
  mentionQuery.value = ''
  mentionCursor.value = 0
  mentionOpen.value = true
  nextTick(() => {
    input.focus()
    input.setSelectionRange(prefix.length, prefix.length)
  })
}

// --- Send Message ---
async function send() {
  if (!activeId.value || sending.value) return
  const text = draft.value.trim()
  const file = pendingFile.value
  if (!text && !file) return

  sending.value = true
  try {
    let attachment = null
    if (file) {
      attachment = await chat.uploadAttachment(activeId.value, file)
    }
    const mentions = extractMentionedUserIds(text, chat.members)
    const replyToId = replyingTo.value?.id ?? null

    await chat.sendMessage(activeId.value, {
      body: text,
      replyToId,
      mentions,
      attachment
    })

    draft.value = ''
    replyingTo.value = null
    mentionOpen.value = false
    clearPendingFile()
    scrollToBottom()
  } catch (err: any) {
    if (err?.message === 'FILE_TOO_LARGE') {
      toast.error(t('chat.fileTooLarge'))
    } else {
      toast.error(t('error.generic'))
    }
  } finally {
    sending.value = false
  }
}

// --- Reply / Pin / Edit / Delete ---
function startReply(m: ChatMessage) {
  replyingTo.value = m
  tappedMsgId.value = null
  nextTick(() => draftInput.value?.focus())
}

async function handleTogglePin(m: ChatMessage) {
  tappedMsgId.value = null
  try {
    await chat.togglePinMessage(m.id, !m.isPinned)
    toast.success(m.isPinned ? t('chat.pinnedSuccess') : t('chat.unpinnedSuccess'))
  } catch {
    toast.error(t('error.generic'))
  }
}

async function pickColor(c: string) {
  if (!activeId.value) return
  await chat.setColor(activeId.value, c)
  showColors.value = false
}

const filteredMessages = computed(() => {
  const q = msgSearch.value.toLowerCase().trim()
  if (!q) return chat.rootMessages
  return chat.rootMessages.filter((m) => {
    const selfMatch =
      m.body.toLowerCase().includes(q) ||
      (m.attachmentName ?? '').toLowerCase().includes(q) ||
      m.authorName.toLowerCase().includes(q)
    if (selfMatch) return true
    return threadRepliesFor(m.id).some(
      (r) =>
        r.body.toLowerCase().includes(q) ||
        (r.attachmentName ?? '').toLowerCase().includes(q) ||
        r.authorName.toLowerCase().includes(q)
    )
  })
})

type TimelineEntry =
  | { isDate: true; id: string; text: string }
  | ({ isDate: false } & ChatMessage)

const messagesWithDate = computed<TimelineEntry[]>(() => {
  const result: TimelineEntry[] = []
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

async function saveEdit(id: string) {
  if (!editDraft.value.trim()) return
  await chat.updateMessage(id, editDraft.value)
  editingId.value = null
  editDraft.value = ''
}

function startEdit(id: string, body: string) {
  editingId.value = id
  editDraft.value = body
  tappedMsgId.value = null
}

function cancelEdit() {
  editingId.value = null
  editDraft.value = ''
}

async function deleteMsg(id: string) {
  tappedMsgId.value = null
  if (confirm(t('chat.confirmDelete'))) {
    await chat.deleteMessage(id)
  }
}

function canDeleteMsg(userId: string) {
  return userId === myId.value || Boolean(activeCaps.value?.manageChat)
}

function canEditMsg(userId: string) {
  return userId === myId.value
}

// --- Convert Chat Message to Task ---
const priorityOptions = computed(() =>
  TASK_PRIORITIES.map((p) => ({ value: p, label: t(`taskPriority.${p}`) }))
)

const projectOptions = computed(() =>
  chat.projects.map((p) => ({ value: p.id, label: p.name }))
)

const assigneeOptions = computed(() => [
  { value: '', label: t('task.unassigned') },
  ...chat.members.map((m) => ({ value: m.id, label: m.name }))
])

function openConvertToTask(m: ChatMessage) {
  tappedMsgId.value = null
  convertingMsg.value = m
  convertError.value = ''
  const preview = previewOf(m)
  taskTitle.value = preview.slice(0, 140)
  const descLines = [
    m.body && !isLegacyImageMessage(m.body) ? m.body : '',
    m.attachmentName ? `${t('chat.attachmentLabel')}: ${m.attachmentName}` : '',
    `— ${m.authorName}`
  ].filter(Boolean)
  taskDescription.value = descLines.join('\n')
  taskProjectId.value = chat.projects[0]?.id ?? ''
  taskAssigneeId.value = m.mentions[0] ?? ''
  taskPriority.value = 'medium'
  taskDueDate.value = ''
}

function closeConvertModal() {
  convertingMsg.value = null
  convertError.value = ''
}

async function submitConvertToTask() {
  const msg = convertingMsg.value
  const title = taskTitle.value.trim()
  if (!msg || !title || !taskProjectId.value) return

  convertingSaving.value = true
  convertError.value = ''
  const { data: created, error: insertError } = await supabase
    .from('tasks')
    .insert({
      project_id: taskProjectId.value,
      title,
      description: taskDescription.value.trim(),
      priority: taskPriority.value,
      type: 'other',
      due_date: taskDueDate.value || null,
      assignee_id: taskAssigneeId.value || null,
      status: 'todo',
      source_chat_message_id: msg.id,
      created_by: myId.value
    })
    .select('id, title, status')
    .single()

  if (insertError || !created) {
    convertingSaving.value = false
    convertError.value = t('error.generic')
    return
  }

  try {
    await chat.linkTaskToMessage(msg.id, {
      id: created.id,
      title: created.title,
      status: created.status
    })
  } catch {
    // Task is already created; ignore link error if migration isn't applied
  }

  if (taskAssigneeId.value) {
    const proj = chat.projects.find((p) => p.id === taskProjectId.value)
    $fetch('/api/line/notify', {
      method: 'POST',
      body: {
        assigneeId: taskAssigneeId.value,
        taskTitle: title,
        projectName: proj?.name ?? '',
        projectId: taskProjectId.value
      }
    }).catch(() => {})
  }

  convertingSaving.value = false
  closeConvertModal()
  toast.success(t('chat.taskCreatedSuccess'))
}

watch(taskModal.refreshTrigger, () => {
  if (activeId.value) chat.fetchMessages(activeId.value)
})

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
  <div class="relative flex h-[calc(100dvh-6.75rem)] min-h-[460px] overflow-hidden border border-border bg-surface shadow-card">
    <!-- Team list (Left Panel) -->
    <aside
      class="w-full flex-col border-r border-border bg-surface md:flex md:w-64 lg:w-72 md:shrink-0"
      :class="activeId ? 'hidden' : 'flex'"
    >
      <div class="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <div>
          <h1 class="text-sm font-bold text-text">{{ t('chat.title') }}</h1>
          <p class="text-[11px] text-text-muted">{{ t('chat.subtitle') }}</p>
        </div>
      </div>

      <div class="border-b border-border bg-surface px-3 py-2">
        <div class="relative flex items-center">
          <AppIcon name="search" class="pointer-events-none absolute left-3 h-4 w-4 text-text-muted" />
          <input
            v-model="search"
            type="text"
            :placeholder="t('chat.searchTeams')"
            class="h-9 w-full rounded-xl border border-border/40 bg-surface-alt pl-9 pr-8 text-sm text-text placeholder:text-text-muted transition-all focus:border-primary/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
          <button
            v-if="search"
            type="button"
            class="absolute right-2.5 grid h-4 w-4 place-items-center rounded-full bg-text-muted/30 text-surface transition-colors hover:bg-text-muted"
            @click="search = ''"
          >
            <AppIcon name="x" class="h-2.5 w-2.5" />
          </button>
        </div>
      </div>

      <div class="flex-1 space-y-0.5 overflow-y-auto p-1.5">
        <p class="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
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
          :class="activeId === w.id ? 'bg-primary/10 font-medium text-primary' : 'text-text hover:bg-surface-alt/70'"
          @click="openTeam(w.id)"
        >
          <span
            class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold"
            :class="tint(w.id)"
          >
            {{ initials(w.name) }}
          </span>
          <span class="min-w-0 flex-1 leading-tight">
            <span class="block truncate text-xs font-semibold" :class="activeId === w.id ? 'text-primary' : 'text-text'">
              {{ w.name }}
            </span>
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
        <!-- Header -->
        <div class="flex items-center gap-2.5 border-b border-border bg-surface px-3.5 py-2">
          <button
            type="button"
            class="grid h-7 w-7 place-items-center rounded-full text-text-muted hover:bg-surface-alt hover:text-text md:hidden"
            @click="backToList"
          >
            <AppIcon name="chevron-left" class="h-4 w-4" />
          </button>

          <span
            class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold"
            :class="tint(activeTeam.id)"
          >
            {{ initials(activeTeam.name) }}
          </span>

          <div class="min-w-0 flex-1 leading-tight">
            <p class="truncate text-xs font-semibold text-text sm:text-sm">{{ activeTeam.name }}</p>
            <p class="flex items-center gap-1 text-[11px] text-text-muted">
              <span>{{ chat.members.length }} {{ t('chat.members') }}</span>
              <span v-if="activeTeam.role">· {{ t(`role.${activeTeam.role}`) }}</span>
            </p>
          </div>

          <div class="flex items-center gap-1">
            <!-- Pinned counter toggle -->
            <button
              v-if="chat.pinnedMessages.length > 0"
              type="button"
              class="inline-flex h-8 items-center gap-1 rounded-full px-2 text-xs font-medium text-text-muted transition-colors hover:bg-surface-alt hover:text-text"
              :class="{ 'bg-primary/10 text-primary': showPinnedList }"
              :title="t('chat.pinnedMessages')"
              @click="showPinnedList = !showPinnedList"
            >
              <AppIcon name="pin" class="h-3.5 w-3.5" />
              <span>{{ chat.pinnedMessages.length }}</span>
            </button>

            <button
              type="button"
              class="grid h-8 w-8 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-alt hover:text-text"
              :class="{ 'bg-primary/10 text-primary': showSearch }"
              :title="t('chat.searchMessages')"
              @click="showSearch = !showSearch"
            >
              <AppIcon name="search" class="h-4 w-4" />
            </button>

            <div v-if="canSetColor" class="relative">
              <button
                type="button"
                class="grid h-8 w-8 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-alt hover:text-text"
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

            <button
              type="button"
              class="grid h-8 w-8 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-alt hover:text-text"
              :class="{ 'bg-primary/10 text-primary': showDetails }"
              :title="t('chat.details')"
              @click="showDetails = !showDetails; if (showDetails) activeThreadRootId = null"
            >
              <AppIcon name="info" class="h-4 w-4" />
            </button>
          </div>
        </div>

        <!-- Pinned Messages Banner -->
        <div
          v-if="chat.pinnedMessages.length > 0"
          class="border-b border-border bg-primary/5 px-3.5 py-2"
        >
          <div class="flex items-center gap-2">
            <AppIcon name="pin" class="h-3.5 w-3.5 shrink-0 text-primary" />
            <button
              type="button"
              class="min-w-0 flex-1 text-left"
              @click="jumpToMessage(chat.pinnedMessages[0].id)"
            >
              <span class="text-[11px] font-semibold text-primary">
                {{ chat.pinnedMessages[0].authorName }}:
              </span>
              <span class="ml-1 truncate text-xs text-text">
                {{ previewOf(chat.pinnedMessages[0]) }}
              </span>
            </button>
            <button
              v-if="chat.pinnedMessages.length > 1"
              type="button"
              class="shrink-0 text-[11px] font-semibold text-primary hover:underline"
              @click="showPinnedList = !showPinnedList"
            >
              {{ showPinnedList ? t('common.close') : `+${chat.pinnedMessages.length - 1}` }}
            </button>
          </div>

          <ul
            v-if="showPinnedList && chat.pinnedMessages.length > 0"
            class="mt-2 max-h-36 space-y-1 overflow-y-auto border-t border-border/60 pt-2"
          >
            <li
              v-for="pm in chat.pinnedMessages"
              :key="pm.id"
              class="flex items-center justify-between gap-2 rounded-md bg-surface px-2.5 py-1.5 text-xs"
            >
              <button
                type="button"
                class="min-w-0 flex-1 truncate text-left hover:text-primary"
                @click="jumpToMessage(pm.id); showPinnedList = false"
              >
                <span class="font-semibold">{{ pm.authorName }}:</span>
                <span class="ml-1 text-text-muted">{{ previewOf(pm) }}</span>
              </button>
              <button
                v-if="canPin"
                type="button"
                class="shrink-0 text-[11px] text-text-muted hover:text-danger"
                @click="handleTogglePin(pm)"
              >
                {{ t('chat.unpin') }}
              </button>
            </li>
          </ul>
        </div>

        <!-- Inline Message Search Bar -->
        <div v-if="showSearch" class="flex items-center gap-2 border-b border-border bg-surface px-3 py-2">
          <div class="relative flex flex-1 items-center">
            <AppIcon name="search" class="pointer-events-none absolute left-3 h-4 w-4 text-text-muted" />
            <input
              v-model="msgSearch"
              type="text"
              :placeholder="t('chat.searchMessages')"
              class="h-9 w-full rounded-xl border border-border/40 bg-surface-alt pl-9 pr-8 text-sm text-text placeholder:text-text-muted transition-all focus:border-primary/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15"
              autofocus
            />
            <button
              v-if="msgSearch"
              type="button"
              class="absolute right-2.5 grid h-4 w-4 place-items-center rounded-full bg-text-muted/30 text-surface hover:bg-text-muted"
              @click="msgSearch = ''"
            >
              <AppIcon name="x" class="h-2.5 w-2.5" />
            </button>
          </div>
          <button
            type="button"
            class="grid h-9 w-9 place-items-center rounded-xl text-text-muted hover:bg-surface-alt hover:text-text"
            @click="showSearch = false; msgSearch = ''"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <!-- Message Thread -->
        <div ref="scroller" class="flex-1 space-y-2.5 overflow-y-auto px-3 py-3 sm:px-4">
          <p v-if="chat.loading && filteredMessages.length === 0" class="text-center text-xs text-text-muted">
            {{ t('common.loading') }}
          </p>
          <p
            v-else-if="filteredMessages.length === 0"
            class="py-10 text-center text-xs text-text-muted"
          >
            {{ msgSearch ? t('chat.noResults') : t('chat.empty') }}
          </p>

          <template v-for="m in messagesWithDate" :key="m.id">
            <!-- Date divider -->
            <div v-if="m.isDate" class="my-2.5 flex items-center justify-center">
              <span class="rounded-full bg-surface-alt px-3 py-0.5 text-[11px] font-medium text-text-muted shadow-xs">
                {{ m.text }}
              </span>
            </div>

            <!-- Outgoing message -->
            <div
              v-else-if="m.userId === myId"
              :id="`chat-msg-${m.id}`"
              class="group ml-auto flex max-w-[88%] flex-col items-end rounded-xl p-1 transition-colors sm:max-w-[72%]"
              :class="{ 'bg-primary/15 ring-1 ring-primary/40': highlightedMsgId === m.id }"
              @click="tappedMsgId = tappedMsgId === m.id ? null : m.id"
            >
              <div class="flex items-center gap-1.5">
                <!-- Actions -->
                <div
                  v-if="editingId !== m.id"
                  class="flex items-center gap-0.5 transition-opacity duration-150"
                  :class="tappedMsgId === m.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
                  @click.stop
                >
                  <button
                    v-if="canSend"
                    type="button"
                    class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-primary"
                    :title="t('chat.reply')"
                    @click="startReply(m)"
                  >
                    <AppIcon name="reply" class="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-primary"
                    :title="t('chat.replyInThread')"
                    @click="openThread(m.id)"
                  >
                    <AppIcon name="thread" class="h-3.5 w-3.5" />
                  </button>
                  <button
                    v-if="canPin"
                    type="button"
                    class="rounded-full p-1 transition hover:bg-surface-alt"
                    :class="m.isPinned ? 'text-primary' : 'text-text-muted hover:text-primary'"
                    :title="m.isPinned ? t('chat.unpin') : t('chat.pin')"
                    @click="handleTogglePin(m)"
                  >
                    <AppIcon name="pin" class="h-3.5 w-3.5" />
                  </button>
                  <button
                    v-if="canCreateTask"
                    type="button"
                    class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-primary"
                    :title="t('chat.convertToTask')"
                    @click="openConvertToTask(m)"
                  >
                    <AppIcon name="check-square" class="h-3.5 w-3.5" />
                  </button>
                  <button
                    v-if="canEditMsg(m.userId) && m.body && !isLegacyImageMessage(m.body)"
                    type="button"
                    class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-text"
                    :title="t('common.edit')"
                    @click="startEdit(m.id, m.body)"
                  >
                    <AppIcon name="edit" class="h-3.5 w-3.5" />
                  </button>
                  <button
                    v-if="canDeleteMsg(m.userId)"
                    type="button"
                    class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-danger"
                    :title="t('common.delete')"
                    @click="deleteMsg(m.id)"
                  >
                    <AppIcon name="trash" class="h-3.5 w-3.5" />
                  </button>
                </div>

                <!-- Inline editing -->
                <div
                  v-if="editingId === m.id"
                  class="flex items-center gap-1.5 rounded-2xl border border-border bg-surface-alt px-3 py-1.5 shadow-xs"
                  @click.stop
                >
                  <input
                    v-model="editDraft"
                    type="text"
                    class="rounded-lg bg-transparent px-2 py-0.5 text-sm text-text focus:outline-none"
                    autofocus
                    @keyup.enter="saveEdit(m.id)"
                    @keyup.esc="cancelEdit"
                  />
                  <button type="button" class="p-0.5 text-success hover:opacity-80" @click="saveEdit(m.id)">
                    <AppIcon name="check" class="h-4 w-4" />
                  </button>
                  <button type="button" class="p-0.5 text-text-muted hover:opacity-80" @click="cancelEdit">
                    <AppIcon name="x" class="h-4 w-4" />
                  </button>
                </div>

                <!-- Outgoing Bubble -->
                <div v-else class="flex flex-col items-end gap-1">
                  <!-- Reply quote -->
                  <button
                    v-if="m.replyPreview"
                    type="button"
                    class="max-w-xs truncate rounded-lg border-l-2 border-primary bg-surface-alt px-2.5 py-1 text-left text-[11px] text-text-muted hover:bg-surface-alt/80"
                    @click.stop="jumpToMessage(m.replyPreview.id)"
                  >
                    <span class="font-semibold text-text">{{ m.replyPreview.authorName }}:</span>
                    <span class="ml-1">{{ previewOf(m.replyPreview) }}</span>
                  </button>

                  <!-- Legacy image message -->
                  <a
                    v-if="isLegacyImageMessage(m.body)"
                    :href="extractLegacyImageUrl(m.body)"
                    target="_blank"
                    rel="noopener noreferrer"
                    @click.stop
                  >
                    <img
                      :src="extractLegacyImageUrl(m.body)"
                      class="max-h-[300px] max-w-[240px] rounded-2xl border border-border object-cover shadow-sm"
                    />
                  </a>

                  <!-- New attachment (image or file card) -->
                  <template v-if="m.attachmentUrl">
                    <a
                      v-if="isPreviewableImage(m.attachmentType, m.attachmentName)"
                      :href="m.attachmentUrl"
                      target="_blank"
                      rel="noopener noreferrer"
                      @click.stop
                    >
                      <img
                        :src="m.attachmentUrl"
                        :alt="m.attachmentName || 'image'"
                        class="max-h-[300px] max-w-[260px] rounded-2xl border border-border object-cover shadow-sm"
                      />
                    </a>
                    <a
                      v-else
                      :href="m.attachmentUrl"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="flex items-center gap-2.5 rounded-xl border border-border bg-surface-alt px-3 py-2 text-xs text-text shadow-xs transition hover:border-primary"
                      @click.stop
                    >
                      <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                        <AppIcon name="file" class="h-4 w-4" />
                      </span>
                      <span class="min-w-0 flex-1">
                        <span class="block max-w-[180px] truncate font-semibold">{{ m.attachmentName || t('chat.fileLabel') }}</span>
                        <span class="block text-[10px] text-text-muted">{{ formatFileSize(m.attachmentSize) }}</span>
                      </span>
                      <AppIcon name="download" class="h-4 w-4 shrink-0 text-primary" />
                    </a>
                  </template>

                  <!-- Text body -->
                  <div
                    v-if="m.body && !isLegacyImageMessage(m.body)"
                    class="whitespace-pre-wrap break-words rounded-2xl rounded-br-xs px-3.5 py-2 text-sm leading-relaxed text-white shadow-xs"
                    :style="{ backgroundColor: chat.color || 'var(--tf-color-primary)' }"
                  >
                    <template v-for="(seg, idx) in parseMessageSegments(m.body, memberNames)" :key="idx">
                      <a
                        v-if="seg.kind === 'url'"
                        :href="seg.href"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="underline decoration-white/70 hover:opacity-90"
                        @click.stop
                      >
                        {{ seg.text }}
                      </a>
                      <span
                        v-else-if="seg.kind === 'mention'"
                        class="rounded bg-white/20 px-1 py-0.2 font-semibold"
                      >
                        {{ seg.text }}
                      </span>
                      <template v-else>{{ seg.text }}</template>
                    </template>
                  </div>

                  <!-- Linked task badge -->
                  <button
                    v-if="m.linkedTask"
                    type="button"
                    class="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary transition hover:bg-primary/15"
                    @click.stop="taskModal.open(m.linkedTask.id)"
                  >
                    <AppIcon name="check-square" class="h-3 w-3" />
                    <span class="max-w-[200px] truncate">{{ m.linkedTask.title }}</span>
                    <span class="rounded bg-surface px-1 text-[10px] text-text-muted">
                      {{ t(`taskStatus.${m.linkedTask.status}`) }}
                    </span>
                  </button>

                  <!-- Thread replies pill -->
                  <button
                    v-if="threadRepliesFor(m.id).length > 0"
                    type="button"
                    class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-primary shadow-xs transition hover:border-primary/60 hover:bg-primary/5"
                    @click.stop="openThread(m.id)"
                  >
                    <div class="flex -space-x-1.5">
                      <AppAvatar
                        v-for="p in threadParticipants(m.id)"
                        :key="p.id"
                        :src="p.avatar"
                        :name="p.name"
                        size="h-4 w-4"
                        class="ring-1 ring-surface"
                      />
                    </div>
                    <span>{{ t('chat.threadRepliesCount', { count: threadRepliesFor(m.id).length }) }}</span>
                    <span class="text-[10px] font-normal text-text-muted">
                      · {{ timeLabel(threadRepliesFor(m.id)[threadRepliesFor(m.id).length - 1].createdAt) }}
                    </span>
                  </button>
                </div>
              </div>

              <p class="mr-1 mt-0.5 flex items-center gap-1.5 text-[10px] text-text-muted">
                <span v-if="m.isPinned" class="inline-flex items-center gap-0.5 font-semibold text-primary">
                  <AppIcon name="pin" class="h-2.5 w-2.5" />
                  {{ t('chat.pinned') }}
                </span>
                <span>{{ timeLabel(m.createdAt) }}</span>
                <span v-if="m.updatedAt" class="opacity-75">({{ t('chat.edited') }})</span>
              </p>
            </div>

            <!-- Incoming message -->
            <div
              v-else
              :id="`chat-msg-${m.id}`"
              class="group flex max-w-[88%] items-end gap-2 rounded-xl p-1 transition-colors sm:max-w-[72%]"
              :class="{ 'bg-primary/15 ring-1 ring-primary/40': highlightedMsgId === m.id }"
              @click="tappedMsgId = tappedMsgId === m.id ? null : m.id"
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
                  <div class="flex min-w-0 flex-col items-start gap-1">
                    <!-- Reply quote -->
                    <button
                      v-if="m.replyPreview"
                      type="button"
                      class="max-w-xs truncate rounded-lg border-l-2 border-primary bg-surface-alt px-2.5 py-1 text-left text-[11px] text-text-muted hover:bg-surface-alt/80"
                      @click.stop="jumpToMessage(m.replyPreview.id)"
                    >
                      <span class="font-semibold text-text">{{ m.replyPreview.authorName }}:</span>
                      <span class="ml-1">{{ previewOf(m.replyPreview) }}</span>
                    </button>

                    <!-- Legacy image -->
                    <a
                      v-if="isLegacyImageMessage(m.body)"
                      :href="extractLegacyImageUrl(m.body)"
                      target="_blank"
                      rel="noopener noreferrer"
                      @click.stop
                    >
                      <img
                        :src="extractLegacyImageUrl(m.body)"
                        class="max-h-[300px] max-w-[240px] rounded-2xl border border-border object-cover shadow-sm"
                      />
                    </a>

                    <!-- Attachment -->
                    <template v-if="m.attachmentUrl">
                      <a
                        v-if="isPreviewableImage(m.attachmentType, m.attachmentName)"
                        :href="m.attachmentUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        @click.stop
                      >
                        <img
                          :src="m.attachmentUrl"
                          :alt="m.attachmentName || 'image'"
                          class="max-h-[300px] max-w-[260px] rounded-2xl border border-border object-cover shadow-sm"
                        />
                      </a>
                      <a
                        v-else
                        :href="m.attachmentUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="flex items-center gap-2.5 rounded-xl border border-border bg-surface-alt px-3 py-2 text-xs text-text shadow-xs transition hover:border-primary"
                        @click.stop
                      >
                        <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                          <AppIcon name="file" class="h-4 w-4" />
                        </span>
                        <span class="min-w-0 flex-1">
                          <span class="block max-w-[180px] truncate font-semibold">{{ m.attachmentName || t('chat.fileLabel') }}</span>
                          <span class="block text-[10px] text-text-muted">{{ formatFileSize(m.attachmentSize) }}</span>
                        </span>
                        <AppIcon name="download" class="h-4 w-4 shrink-0 text-primary" />
                      </a>
                    </template>

                    <!-- Text body -->
                    <div
                      v-if="m.body && !isLegacyImageMessage(m.body)"
                      class="whitespace-pre-wrap break-words rounded-2xl rounded-bl-xs bg-surface-alt px-3.5 py-2 text-sm leading-relaxed text-text shadow-xs"
                    >
                      <template v-for="(seg, idx) in parseMessageSegments(m.body, memberNames)" :key="idx">
                        <a
                          v-if="seg.kind === 'url'"
                          :href="seg.href"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="text-primary underline hover:opacity-80"
                          @click.stop
                        >
                          {{ seg.text }}
                        </a>
                        <span
                          v-else-if="seg.kind === 'mention'"
                          class="rounded bg-primary/15 px-1 py-0.2 font-semibold text-primary"
                        >
                          {{ seg.text }}
                        </span>
                        <template v-else>{{ seg.text }}</template>
                      </template>
                    </div>

                    <!-- Linked task badge -->
                    <button
                      v-if="m.linkedTask"
                      type="button"
                      class="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary transition hover:bg-primary/15"
                      @click.stop="taskModal.open(m.linkedTask.id)"
                    >
                      <AppIcon name="check-square" class="h-3 w-3" />
                      <span class="max-w-[200px] truncate">{{ m.linkedTask.title }}</span>
                      <span class="rounded bg-surface px-1 text-[10px] text-text-muted">
                        {{ t(`taskStatus.${m.linkedTask.status}`) }}
                      </span>
                    </button>

                    <!-- Thread replies pill -->
                    <button
                      v-if="threadRepliesFor(m.id).length > 0"
                      type="button"
                      class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-primary shadow-xs transition hover:border-primary/60 hover:bg-primary/5"
                      @click.stop="openThread(m.id)"
                    >
                      <div class="flex -space-x-1.5">
                        <AppAvatar
                          v-for="p in threadParticipants(m.id)"
                          :key="p.id"
                          :src="p.avatar"
                          :name="p.name"
                          size="h-4 w-4"
                          class="ring-1 ring-surface"
                        />
                      </div>
                      <span>{{ t('chat.threadRepliesCount', { count: threadRepliesFor(m.id).length }) }}</span>
                      <span class="text-[10px] font-normal text-text-muted">
                        · {{ timeLabel(threadRepliesFor(m.id)[threadRepliesFor(m.id).length - 1].createdAt) }}
                      </span>
                    </button>
                  </div>

                  <!-- Incoming Actions -->
                  <div
                    class="flex items-center gap-0.5 transition-opacity duration-150"
                    :class="tappedMsgId === m.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
                    @click.stop
                  >
                    <button
                      v-if="canSend"
                      type="button"
                      class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-primary"
                      :title="t('chat.reply')"
                      @click="startReply(m)"
                    >
                      <AppIcon name="reply" class="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-primary"
                      :title="t('chat.replyInThread')"
                      @click="openThread(m.id)"
                    >
                      <AppIcon name="thread" class="h-3.5 w-3.5" />
                    </button>
                    <button
                      v-if="canPin"
                      type="button"
                      class="rounded-full p-1 transition hover:bg-surface-alt"
                      :class="m.isPinned ? 'text-primary' : 'text-text-muted hover:text-primary'"
                      :title="m.isPinned ? t('chat.unpin') : t('chat.pin')"
                      @click="handleTogglePin(m)"
                    >
                      <AppIcon name="pin" class="h-3.5 w-3.5" />
                    </button>
                    <button
                      v-if="canCreateTask"
                      type="button"
                      class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-primary"
                      :title="t('chat.convertToTask')"
                      @click="openConvertToTask(m)"
                    >
                      <AppIcon name="check-square" class="h-3.5 w-3.5" />
                    </button>
                    <button
                      v-if="canDeleteMsg(m.userId)"
                      type="button"
                      class="rounded-full p-1 text-text-muted hover:bg-surface-alt hover:text-danger"
                      :title="t('common.delete')"
                      @click="deleteMsg(m.id)"
                    >
                      <AppIcon name="trash" class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p class="ml-1 mt-0.5 flex items-center gap-1.5 text-[10px] text-text-muted">
                  <span v-if="m.isPinned" class="inline-flex items-center gap-0.5 font-semibold text-primary">
                    <AppIcon name="pin" class="h-2.5 w-2.5" />
                    {{ t('chat.pinned') }}
                  </span>
                  <span>{{ timeLabel(m.createdAt) }}</span>
                  <span v-if="m.updatedAt" class="opacity-75">({{ t('chat.edited') }})</span>
                </p>
              </div>
            </div>
          </template>
        </div>

        <!-- Composer Wrapper (Reply bar + Attachment preview + @Mention popup + Input bar) -->
        <div v-if="canSend" class="relative border-t border-border bg-surface">
          <!-- @Mention Autocomplete Popup -->
          <div
            v-if="mentionOpen && mentionCandidates.length > 0"
            class="absolute bottom-full left-3 right-3 z-20 mb-1 max-w-xs overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-modal"
          >
            <p class="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              {{ t('chat.mentionMember') }}
            </p>
            <button
              v-for="(member, idx) in mentionCandidates"
              :key="member.id"
              type="button"
              class="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs transition"
              :class="idx === mentionCursor ? 'bg-primary/10 text-primary' : 'text-text hover:bg-surface-alt'"
              @mousedown.prevent="insertMention(member.name)"
            >
              <AppAvatar :src="member.avatar" :name="member.name" size="h-6 w-6" />
              <span class="min-w-0 flex-1 truncate font-medium">{{ member.name }}</span>
              <span class="text-[10px] text-text-muted">{{ t(`role.${member.role}`) }}</span>
            </button>
          </div>

          <!-- Active Reply Preview -->
          <div
            v-if="replyingTo"
            class="flex items-center justify-between gap-2 border-b border-border/60 bg-surface-alt/60 px-3.5 py-2 text-xs"
          >
            <div class="flex min-w-0 items-center gap-2 border-l-2 border-primary pl-2">
              <AppIcon name="reply" class="h-3.5 w-3.5 shrink-0 text-primary" />
              <div class="min-w-0">
                <p class="truncate font-semibold text-text">
                  {{ t('chat.replyingTo', { name: replyingTo.authorName }) }}
                </p>
                <p class="truncate text-[11px] text-text-muted">{{ previewOf(replyingTo) }}</p>
              </div>
            </div>
            <button
              type="button"
              class="grid h-6 w-6 shrink-0 place-items-center rounded-full text-text-muted hover:bg-surface hover:text-text"
              @click="replyingTo = null"
            >
              <AppIcon name="x" class="h-3.5 w-3.5" />
            </button>
          </div>

          <!-- Staged Attachment Preview -->
          <div
            v-if="pendingFile"
            class="flex items-center justify-between gap-2 border-b border-border/60 bg-surface-alt/40 px-3.5 py-2 text-xs"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <img
                v-if="pendingFilePreview"
                :src="pendingFilePreview"
                class="h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
              />
              <span
                v-else
                class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
              >
                <AppIcon name="file" class="h-4 w-4" />
              </span>
              <div class="min-w-0">
                <p class="truncate font-semibold text-text">{{ pendingFile.name }}</p>
                <p class="text-[11px] text-text-muted">{{ formatFileSize(pendingFile.size) }}</p>
              </div>
            </div>
            <button
              type="button"
              class="grid h-6 w-6 shrink-0 place-items-center rounded-full text-text-muted hover:bg-surface hover:text-danger"
              @click="clearPendingFile"
            >
              <AppIcon name="x" class="h-3.5 w-3.5" />
            </button>
          </div>

          <!-- Composer Form -->
          <form
            class="flex items-center gap-1.5 px-3 py-2.5 sm:gap-2 sm:px-4 sm:py-3"
            @submit.prevent="send"
          >
            <input
              ref="fileInput"
              type="file"
              :accept="CHAT_FILE_ACCEPT"
              class="hidden"
              @change="onPickFile"
            />

            <button
              type="button"
              class="grid h-9 w-9 shrink-0 place-items-center rounded-full text-text-muted transition hover:bg-surface-alt hover:text-text"
              :title="t('chat.attachFile')"
              :disabled="sending"
              @click="fileInput?.click()"
            >
              <AppIcon v-if="sending && pendingFile" name="refresh" class="h-4 w-4 animate-spin text-primary" />
              <AppIcon v-else name="paperclip" class="h-5 w-5" />
            </button>

            <button
              type="button"
              class="hidden h-9 w-9 shrink-0 place-items-center rounded-full text-text-muted transition hover:bg-surface-alt hover:text-text sm:grid"
              :title="t('chat.mentionMember')"
              :disabled="sending"
              @click="triggerMentionPicker"
            >
              <AppIcon name="at-sign" class="h-4 w-4" />
            </button>

            <div class="flex min-h-[42px] flex-1 items-center gap-2 rounded-full border border-border/80 bg-surface-alt py-1 pl-4 pr-1.5 transition-all focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/20">
              <input
                ref="draftInput"
                v-model="draft"
                type="text"
                maxlength="2000"
                :placeholder="sending ? t('common.loading') : t('chat.placeholder')"
                :disabled="sending"
                class="w-full bg-transparent py-1 text-sm leading-normal text-text placeholder:text-text-muted focus:outline-none disabled:opacity-50"
                @input="onDraftInput"
                @keydown="onDraftKeydown"
              />

              <button
                type="submit"
                :disabled="(!draft.trim() && !pendingFile) || sending"
                class="grid h-8 w-8 shrink-0 transform place-items-center rounded-full text-white shadow-xs transition-all active:scale-95"
                :style="{ backgroundColor: chat.color || 'var(--tf-color-primary)' }"
                :class="draft.trim() || pendingFile ? 'scale-100 cursor-pointer opacity-100' : 'scale-90 cursor-not-allowed opacity-25'"
                :title="t('chat.send')"
              >
                <AppIcon name="arrow-up" class="h-4 w-4 stroke-[2.5]" />
              </button>
            </div>
          </form>
        </div>

        <p v-else class="border-t border-border px-4 py-2.5 text-center text-xs text-text-muted">
          {{ t('chat.viewerOnly') }}
        </p>
      </template>
    </section>

    <!-- Mobile Backdrop for Details or Thread Drawer -->
    <div
      v-if="activeTeam && (showDetails || activeThreadRoot)"
      class="absolute inset-0 z-20 bg-black/40 lg:hidden"
      @click="showDetails = false; closeThread()"
    />

    <!-- Thread Side Panel (Separate Sub-conversation) -->
    <aside
      v-if="activeTeam && activeThreadRoot"
      class="absolute inset-y-0 right-0 z-30 flex w-full max-w-sm shrink-0 flex-col border-l border-border bg-surface shadow-modal lg:static lg:z-auto lg:w-80 lg:shadow-none xl:w-96"
    >
      <div class="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <div class="flex items-center gap-2">
          <AppIcon name="thread" class="h-4 w-4 text-primary" />
          <h2 class="text-xs font-bold uppercase tracking-wider text-text">{{ t('chat.threadTitle') }}</h2>
          <span class="rounded bg-surface-alt px-1.5 py-0.5 text-[10px] font-semibold text-text-muted">
            {{ activeThreadReplies.length }}
          </span>
        </div>
        <button
          type="button"
          class="grid h-6 w-6 place-items-center rounded-md text-text-muted hover:bg-surface-alt hover:text-text"
          @click="closeThread"
        >
          <AppIcon name="x" class="h-3.5 w-3.5" />
        </button>
      </div>

      <!-- Parent Root Message -->
      <div class="border-b border-border bg-surface-alt/30 p-3">
        <div class="flex items-start gap-2.5">
          <AppAvatar :src="activeThreadRoot.authorAvatar" :name="activeThreadRoot.authorName" size="h-7 w-7" class="shrink-0" />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="truncate text-xs font-bold text-text">{{ activeThreadRoot.authorName }}</span>
              <span class="text-[10px] text-text-muted">{{ timeLabel(activeThreadRoot.createdAt) }}</span>
            </div>
            <p
              v-if="activeThreadRoot.body && !isLegacyImageMessage(activeThreadRoot.body)"
              class="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-text"
            >
              {{ activeThreadRoot.body }}
            </p>
            <p v-else-if="activeThreadRoot.attachmentName" class="mt-1 text-xs text-primary">
              {{ activeThreadRoot.attachmentName }}
            </p>
          </div>
        </div>
      </div>

      <!-- Thread Replies List -->
      <div ref="threadScroller" class="flex-1 space-y-2.5 overflow-y-auto p-3">
        <p v-if="activeThreadReplies.length === 0" class="py-8 text-center text-xs text-text-muted">
          {{ t('chat.threadEmpty') }}
        </p>
        <div
          v-for="r in activeThreadReplies"
          :key="r.id"
          :id="`chat-msg-${r.id}`"
          class="group flex items-start gap-2 rounded-lg p-1.5 transition-colors"
          :class="{ 'bg-primary/15 ring-1 ring-primary/40': highlightedMsgId === r.id }"
        >
          <AppAvatar :src="r.authorAvatar" :name="r.authorName" size="h-6 w-6" class="mt-0.5 shrink-0" />
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="truncate text-xs font-semibold text-text">{{ r.authorName }}</span>
                <span class="shrink-0 text-[10px] text-text-muted">{{ timeLabel(r.createdAt) }}</span>
              </div>
              <div class="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                <button
                  v-if="canCreateTask"
                  type="button"
                  class="rounded p-0.5 text-text-muted hover:text-primary"
                  :title="t('chat.convertToTask')"
                  @click="openConvertToTask(r)"
                >
                  <AppIcon name="check-square" class="h-3 w-3" />
                </button>
                <button
                  v-if="canDeleteMsg(r.userId)"
                  type="button"
                  class="rounded p-0.5 text-text-muted hover:text-danger"
                  :title="t('common.delete')"
                  @click="deleteMsg(r.id)"
                >
                  <AppIcon name="trash" class="h-3 w-3" />
                </button>
              </div>
            </div>

            <template v-if="r.attachmentUrl">
              <a
                v-if="isPreviewableImage(r.attachmentType, r.attachmentName)"
                :href="r.attachmentUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-1 block"
              >
                <img :src="r.attachmentUrl" class="max-h-44 rounded-lg border border-border object-cover" />
              </a>
              <a
                v-else
                :href="r.attachmentUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-1 flex items-center gap-2 rounded-lg border border-border bg-surface-alt px-2.5 py-1.5 text-[11px] text-text hover:border-primary"
              >
                <AppIcon name="file" class="h-3.5 w-3.5 shrink-0 text-primary" />
                <span class="min-w-0 flex-1 truncate font-medium">{{ r.attachmentName }}</span>
                <AppIcon name="download" class="h-3.5 w-3.5 shrink-0 text-primary" />
              </a>
            </template>

            <p
              v-if="r.body"
              class="mt-0.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-text"
            >
              <template v-for="(seg, idx) in parseMessageSegments(r.body, memberNames)" :key="idx">
                <a
                  v-if="seg.kind === 'url'"
                  :href="seg.href"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-primary underline"
                >
                  {{ seg.text }}
                </a>
                <span
                  v-else-if="seg.kind === 'mention'"
                  class="rounded bg-primary/15 px-1 font-semibold text-primary"
                >
                  {{ seg.text }}
                </span>
                <template v-else>{{ seg.text }}</template>
              </template>
            </p>

            <button
              v-if="r.linkedTask"
              type="button"
              class="mt-1 inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"
              @click="taskModal.open(r.linkedTask.id)"
            >
              <AppIcon name="check-square" class="h-3 w-3" />
              <span class="max-w-[160px] truncate">{{ r.linkedTask.title }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Thread Composer -->
      <div v-if="canSend" class="border-t border-border bg-surface p-2.5">
        <div
          v-if="threadPendingFile"
          class="mb-2 flex items-center justify-between gap-2 rounded-lg bg-surface-alt px-2.5 py-1.5 text-[11px]"
        >
          <span class="truncate font-medium text-text">{{ threadPendingFile.name }}</span>
          <button type="button" class="text-text-muted hover:text-danger" @click="threadPendingFile = null">
            <AppIcon name="x" class="h-3.5 w-3.5" />
          </button>
        </div>
        <form class="flex items-center gap-1.5" @submit.prevent="sendThreadReply">
          <input
            ref="threadFileInput"
            type="file"
            :accept="CHAT_FILE_ACCEPT"
            class="hidden"
            @change="onPickThreadFile"
          />
          <button
            type="button"
            class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-text-muted hover:bg-surface-alt hover:text-text"
            :title="t('chat.attachFile')"
            :disabled="threadSending"
            @click="threadFileInput?.click()"
          >
            <AppIcon name="paperclip" class="h-4 w-4" />
          </button>
          <input
            ref="threadInput"
            v-model="threadDraft"
            type="text"
            maxlength="2000"
            :placeholder="t('chat.threadPlaceholder')"
            :disabled="threadSending"
            class="h-9 flex-1 rounded-full border border-border bg-surface-alt px-3 text-xs text-text placeholder:text-text-muted focus:border-primary focus:bg-surface focus:outline-none"
          />
          <button
            type="submit"
            :disabled="(!threadDraft.trim() && !threadPendingFile) || threadSending"
            class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white transition disabled:opacity-30"
            :style="{ backgroundColor: chat.color || 'var(--tf-color-primary)' }"
            :title="t('chat.send')"
          >
            <AppIcon name="arrow-up" class="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </aside>

    <!-- Details Drawer (Overlay on mobile/tablet, side panel on lg+) -->
    <aside
      v-if="activeTeam && showDetails"
      class="absolute inset-y-0 right-0 z-30 flex w-72 shrink-0 flex-col overflow-y-auto border-l border-border bg-surface shadow-modal lg:static lg:z-auto lg:bg-surface-alt/10 lg:shadow-none"
    >
      <div class="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <h2 class="text-xs font-semibold uppercase tracking-wider text-text">{{ t('chat.details') }}</h2>
        <button
          type="button"
          class="grid h-6 w-6 place-items-center rounded-md text-text-muted hover:bg-surface-alt hover:text-text"
          @click="showDetails = false"
        >
          <AppIcon name="x" class="h-3.5 w-3.5" />
        </button>
      </div>

      <div class="space-y-3 p-3">
        <!-- Team card -->
        <div class="border border-border bg-surface p-3 text-center">
          <span
            class="mx-auto grid h-10 w-10 place-items-center rounded-full text-xs font-bold"
            :class="tint(activeTeam.id)"
          >
            {{ initials(activeTeam.name) }}
          </span>
          <p class="mt-2 truncate text-xs font-semibold text-text">{{ activeTeam.name }}</p>
          <p class="text-[11px] text-text-muted">{{ t(`role.${activeTeam.role}`) }}</p>
          <p class="mt-1 text-[10px] text-text-muted">
            {{ t('chat.createdOn', { date: dateLabel(activeTeam.createdAt) }) }}
          </p>
        </div>

        <!-- Pinned Messages -->
        <div class="border border-border bg-surface p-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-semibold text-text">{{ t('chat.pinnedMessages') }}</span>
            <span class="text-[11px] text-text-muted">({{ chat.pinnedMessages.length }})</span>
          </div>
          <p v-if="chat.pinnedMessages.length === 0" class="text-[11px] text-text-muted">
            {{ t('chat.noPinned') }}
          </p>
          <ul v-else class="max-h-40 space-y-1.5 overflow-y-auto pr-1">
            <li v-for="pm in chat.pinnedMessages" :key="pm.id">
              <button
                type="button"
                class="w-full rounded border border-border/60 bg-surface-alt/40 p-2 text-left text-[11px] transition hover:border-primary"
                @click="jumpToMessage(pm.id); showDetails = false"
              >
                <p class="font-semibold text-text">{{ pm.authorName }}</p>
                <p class="line-clamp-2 text-text-muted">{{ previewOf(pm) }}</p>
              </button>
            </li>
          </ul>
        </div>

        <!-- Members -->
        <div class="border border-border bg-surface p-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-semibold text-text">{{ t('chat.members') }}</span>
            <span class="text-[11px] text-text-muted">({{ chat.members.length }})</span>
          </div>
          <ul class="max-h-44 space-y-1.5 overflow-y-auto pr-1">
            <li v-for="m in chat.members" :key="m.id" class="flex items-center gap-2">
              <AppAvatar :src="m.avatar" :name="m.name" size="h-6 w-6" />
              <span class="min-w-0 flex-1 truncate text-xs font-medium text-text">{{ m.name }}</span>
              <span class="text-[10px] text-text-muted">{{ t(`role.${m.role}`) }}</span>
            </li>
          </ul>
        </div>

        <!-- Shared Files -->
        <div class="border border-border bg-surface p-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-semibold text-text">{{ t('chat.sharedFiles') }}</span>
            <span class="text-[11px] text-text-muted">({{ sharedFiles.length }})</span>
          </div>
          <p v-if="sharedFiles.length === 0" class="text-[11px] text-text-muted">
            {{ t('chat.noFiles') }}
          </p>
          <ul v-else class="max-h-40 space-y-1.5 overflow-y-auto pr-1">
            <li v-for="f in sharedFiles" :key="f.id" class="flex items-center gap-2">
              <AppIcon name="file" class="h-3.5 w-3.5 shrink-0 text-primary" />
              <a
                :href="f.attachmentUrl!"
                target="_blank"
                rel="noopener noreferrer"
                class="min-w-0 flex-1 truncate text-xs text-primary hover:underline"
                :title="f.attachmentName!"
              >
                {{ f.attachmentName }}
              </a>
            </li>
          </ul>
        </div>

        <!-- Shared links -->
        <div class="border border-border bg-surface p-3">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-semibold text-text">{{ t('chat.sharedLinks') }}</span>
            <span class="text-[11px] text-text-muted">({{ sharedLinks.length }})</span>
          </div>
          <p v-if="sharedLinks.length === 0" class="text-[11px] text-text-muted">
            {{ t('chat.noLinks') }}
          </p>
          <ul v-else class="max-h-40 space-y-1 overflow-y-auto pr-1">
            <li v-for="link in sharedLinks" :key="link.url" class="flex items-center gap-2">
              <AppIcon name="link" class="h-3 w-3 shrink-0 text-primary" />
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

    <!-- Convert Chat Message to Task Modal -->
    <AppModal :show="!!convertingMsg" max-width="max-w-md" @close="closeConvertModal">
      <div v-if="convertingMsg">
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary text-primary-fg">
              <AppIcon name="check-square" class="h-4 w-4" />
            </span>
            <div>
              <h2 class="text-base font-bold text-text">{{ t('chat.convertToTask') }}</h2>
              <p class="text-[11px] text-text-muted">{{ t('chat.convertToTaskSubtitle') }}</p>
            </div>
          </div>
          <button type="button" class="p-1 text-text-muted hover:text-text" @click="closeConvertModal">
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <div v-if="chat.projects.length === 0" class="py-6 text-center text-xs text-text-muted">
          <p>{{ t('chat.noProjectsForTask') }}</p>
          <NuxtLink
            v-if="activeTeam"
            :to="`/workspaces/${activeTeam.id}`"
            class="mt-2 inline-block font-semibold text-primary hover:underline"
          >
            {{ t('project.create') }} →
          </NuxtLink>
        </div>

        <form v-else class="mt-4 space-y-3" @submit.prevent="submitConvertToTask">
          <div>
            <label class="mb-1 block text-xs font-semibold text-text">
              {{ t('nav.projects') }} <span class="text-danger">*</span>
            </label>
            <AppSelect v-model="taskProjectId" :options="projectOptions" icon="projects" required />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-text">
              {{ t('task.titlePlaceholder') }} <span class="text-danger">*</span>
            </label>
            <input
              v-model="taskTitle"
              type="text"
              required
              maxlength="200"
              class="h-9 w-full border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-hidden"
            />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-text">{{ t('task.description') }}</label>
            <textarea
              v-model="taskDescription"
              rows="3"
              maxlength="2000"
              class="w-full resize-none border border-border bg-surface p-2.5 text-xs text-text focus:border-primary focus:outline-hidden"
            />
          </div>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold text-text">{{ t('task.assignee') }}</label>
              <AppSelect v-model="taskAssigneeId" :options="assigneeOptions" icon="user" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold text-text">{{ t('task.priority') }}</label>
              <AppSelect v-model="taskPriority" :options="priorityOptions" icon="flag" />
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-text">{{ t('task.dueDate') }}</label>
            <AppDatePicker v-model="taskDueDate" :placeholder="t('task.dueDate')" />
          </div>

          <p v-if="convertError" class="border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
            {{ convertError }}
          </p>

          <div class="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-text-muted hover:bg-surface-alt hover:text-text"
              @click="closeConvertModal"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="convertingSaving || !taskTitle.trim() || !taskProjectId"
              class="inline-flex items-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
            >
              <AppIcon name="plus" class="h-3.5 w-3.5" />
              {{ convertingSaving ? t('common.loading') : t('task.create') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>
  </div>
</template>
