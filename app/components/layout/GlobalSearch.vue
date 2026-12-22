<script setup lang="ts">
import {
  buildSearchSnippet,
  deduplicateSearchMembers,
  filterMembers,
  filterProjects,
  filterWorkspaces,
  type SearchMemberItem,
  type SearchProjectItem,
  type SearchWorkspaceItem
} from '~/utils/search'
import { formatFileSize } from '~/utils/chat'

const { t } = useI18n()
const supabase = useSupabaseClient()
const router = useRouter()
const taskModal = useTaskModal()

const query = ref('')
const open = ref(false)
const mobileOpen = ref(false)
const searchingRemote = ref(false)
const root = ref<HTMLElement | null>(null)
const desktopInput = ref<HTMLInputElement | null>(null)
const mobileInput = ref<HTMLInputElement | null>(null)

onClickOutside(root, () => (open.value = false))

// Cached lightweight indexes (loaded once on mount)
const workspaces = ref<SearchWorkspaceItem[]>([])
const projects = ref<SearchProjectItem[]>([])
const members = ref<SearchMemberItem[]>([])

// Live debounced results for tasks & chat messages
interface TaskResult {
  id: string
  title: string
  status: string
  projectName: string
}
interface ChatResult {
  id: string
  workspaceId: string
  workspaceName: string
  body: string
  authorName: string
}
interface FileResult {
  id: string
  workspaceId: string
  workspaceName: string
  name: string
  url: string
  size: number | null
  authorName: string
}

const taskResults = ref<TaskResult[]>([])
const chatResults = ref<ChatResult[]>([])
const fileResults = ref<FileResult[]>([])

let loaded = false
async function loadBaseIndex() {
  if (loaded) return
  loaded = true
  const [wRes, pRes, mRes] = await Promise.all([
    supabase.from('workspaces').select('id, name'),
    supabase.from('projects').select('id, name, workspace:workspaces (name)'),
    supabase
      .from('workspace_members')
      .select('user_id, workspace:workspaces (name), profile:user_profiles (display_name, avatar_url)')
  ])
  workspaces.value = (wRes.data ?? []).map((w) => ({ id: w.id, name: w.name }))
  projects.value = (pRes.data ?? []).map((p: any) => ({
    id: p.id,
    name: p.name,
    workspaceName: p.workspace?.name ?? ''
  }))
  members.value = deduplicateSearchMembers(
    (mRes.data ?? []).map((row: any) => ({
      userId: row.user_id,
      name: row.profile?.display_name ?? null,
      avatar: row.profile?.avatar_url ?? null,
      workspaceName: row.workspace?.name ?? null
    }))
  )
}

onMounted(loadBaseIndex)

// Ctrl+K / Cmd+K global shortcut
if (import.meta.client) {
  useEventListener('keydown', (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      if (window.innerWidth < 640) {
        mobileOpen.value = true
        nextTick(() => mobileInput.value?.focus())
      } else {
        open.value = true
        nextTick(() => desktopInput.value?.focus())
      }
    } else if (e.key === 'Escape') {
      open.value = false
      mobileOpen.value = false
    }
  })
}

const q = computed(() => query.value.trim())
const wsResults = computed(() => filterWorkspaces(workspaces.value, q.value))
const projResults = computed(() => filterProjects(projects.value, q.value))
const memberResults = computed(() => filterMembers(members.value, q.value))

// Debounced live search on tasks and chat messages
let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchSeq = 0

watch(q, (term) => {
  if (searchTimer) clearTimeout(searchTimer)
  if (term.length < 2) {
    taskResults.value = []
    chatResults.value = []
    fileResults.value = []
    searchingRemote.value = false
    return
  }

  searchingRemote.value = true
  const seq = ++searchSeq
  searchTimer = setTimeout(async () => {
    try {
      const pattern = `%${term.replace(/[%_]/g, '\\$&')}%`
      const [tRes, cRes, fRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, title, status, project:projects (name)')
          .or(`title.ilike.${pattern},description.ilike.${pattern}`)
          .order('updated_at', { ascending: false })
          .limit(6),
        supabase
          .from('chat_messages')
          .select(
            'id, workspace_id, body, workspace:workspaces (name), author:user_profiles!chat_messages_user_id_fkey (display_name)'
          )
          .ilike('body', pattern)
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('chat_messages')
          .select(
            'id, workspace_id, attachment_name, attachment_url, attachment_size, workspace:workspaces (name), author:user_profiles!chat_messages_user_id_fkey (display_name)'
          )
          .not('attachment_url', 'is', null)
          .ilike('attachment_name', pattern)
          .order('created_at', { ascending: false })
          .limit(5)
      ])

      if (seq !== searchSeq) return
      taskResults.value = (tRes.data ?? []).map((row: any) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        projectName: row.project?.name ?? ''
      }))
      chatResults.value = (cRes.data ?? []).map((row: any) => ({
        id: row.id,
        workspaceId: row.workspace_id,
        workspaceName: row.workspace?.name ?? '',
        body: row.body ?? '',
        authorName: row.author?.display_name ?? 'User'
      }))
      fileResults.value = fRes.error
        ? []
        : (fRes.data ?? [])
            .filter((row: any) => row.attachment_url && row.attachment_name)
            .map((row: any) => ({
              id: row.id,
              workspaceId: row.workspace_id,
              workspaceName: row.workspace?.name ?? '',
              name: row.attachment_name,
              url: row.attachment_url,
              size: row.attachment_size ?? null,
              authorName: row.author?.display_name ?? 'User'
            }))
    } finally {
      if (seq === searchSeq) searchingRemote.value = false
    }
  }, 220)
})

const hasResults = computed(
  () =>
    wsResults.value.length > 0 ||
    projResults.value.length > 0 ||
    taskResults.value.length > 0 ||
    chatResults.value.length > 0 ||
    fileResults.value.length > 0 ||
    memberResults.value.length > 0
)

function closeAll() {
  open.value = false
  mobileOpen.value = false
  query.value = ''
}

function openTask(id: string) {
  closeAll()
  taskModal.open(id)
}

function openChatMsg(workspaceId: string, msgId: string) {
  closeAll()
  router.push({ path: '/chat', query: { team: workspaceId, msg: msgId } })
}

function openMember(name: string) {
  closeAll()
  router.push({ path: '/members', query: { q: name } })
}
</script>

<template>
  <div ref="root" class="relative flex flex-1 items-center sm:max-w-md">
    <!-- Mobile Search Trigger Button -->
    <button
      type="button"
      class="grid h-9 w-9 place-items-center rounded-lg text-text-muted transition hover:bg-surface-alt hover:text-text sm:hidden"
      :aria-label="t('common.search')"
      @click="mobileOpen = true; nextTick(() => mobileInput?.focus())"
    >
      <AppIcon name="search" class="h-5 w-5" />
    </button>

    <!-- Desktop Search Input -->
    <div class="relative hidden w-full items-center sm:flex">
      <AppIcon name="search" class="pointer-events-none absolute left-3 h-4 w-4 text-text-muted" />
      <input
        ref="desktopInput"
        v-model="query"
        type="text"
        :placeholder="t('search.placeholder')"
        class="h-9 w-full rounded-lg border border-border bg-surface-alt pl-9 pr-14 text-sm text-text placeholder:text-text-muted focus:border-primary focus:bg-surface focus:outline-none"
        @focus="open = true"
      />
      <button
        v-if="query"
        type="button"
        class="absolute right-2.5 grid h-5 w-5 place-items-center text-text-muted hover:text-text"
        @click="query = ''"
      >
        <AppIcon name="x" class="h-3.5 w-3.5" />
      </button>
      <kbd
        v-else
        class="pointer-events-none absolute right-2.5 hidden rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-text-muted md:inline"
      >
        Ctrl K
      </kbd>
    </div>

    <!-- Desktop Dropdown -->
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="open"
        class="absolute left-0 right-0 top-full z-30 mt-2 hidden max-h-[75dvh] overflow-y-auto rounded-xl border border-border bg-surface py-1 shadow-modal sm:block"
      >
        <p v-if="!q" class="px-4 py-3 text-xs text-text-muted">{{ t('search.hint') }}</p>
        <p v-else-if="searchingRemote && !hasResults" class="px-4 py-3 text-xs text-text-muted">
          {{ t('common.loading') }}
        </p>
        <p v-else-if="!hasResults" class="px-4 py-3 text-xs text-text-muted">
          {{ t('search.noResults') }}
        </p>

        <template v-else>
          <!-- Tasks -->
          <template v-if="taskResults.length">
            <p class="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {{ t('search.tasks') }}
            </p>
            <button
              v-for="tk in taskResults"
              :key="tk.id"
              type="button"
              class="mx-1 flex w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-alt"
              @click="openTask(tk.id)"
            >
              <span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-warning/10 text-warning">
                <AppIcon name="tasks" class="h-4 w-4" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-text">{{ tk.title }}</span>
                <span class="block truncate text-[11px] text-text-muted">{{ tk.projectName }}</span>
              </span>
              <span class="shrink-0 text-[10px] font-medium text-text-muted">
                {{ t(`taskStatus.${tk.status}`) }}
              </span>
            </button>
          </template>

          <!-- Chat Messages -->
          <template v-if="chatResults.length">
            <p class="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {{ t('search.messages') }}
            </p>
            <button
              v-for="msg in chatResults"
              :key="msg.id"
              type="button"
              class="mx-1 flex w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-alt"
              @click="openChatMsg(msg.workspaceId, msg.id)"
            >
              <span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-info/10 text-info">
                <AppIcon name="chat" class="h-4 w-4" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-xs text-text">{{ buildSearchSnippet(msg.body, q) }}</span>
                <span class="block truncate text-[11px] text-text-muted">
                  {{ msg.authorName }} · {{ msg.workspaceName }}
                </span>
              </span>
            </button>
          </template>

          <!-- Shared Files -->
          <template v-if="fileResults.length">
            <p class="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {{ t('search.files') }}
            </p>
            <div
              v-for="f in fileResults"
              :key="`file-${f.id}`"
              class="mx-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition hover:bg-surface-alt"
            >
              <button
                type="button"
                class="flex min-w-0 flex-1 items-center gap-3 text-left"
                @click="openChatMsg(f.workspaceId, f.id)"
              >
                <span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-accent/10 text-brand-accent">
                  <AppIcon name="file" class="h-4 w-4" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-xs font-medium text-text">{{ f.name }}</span>
                  <span class="block truncate text-[11px] text-text-muted">
                    {{ formatFileSize(f.size) }} · {{ f.workspaceName }}
                  </span>
                </span>
              </button>
              <a
                :href="f.url"
                target="_blank"
                rel="noopener noreferrer"
                class="grid h-7 w-7 shrink-0 place-items-center rounded-md text-text-muted hover:bg-surface hover:text-primary"
                :title="t('chat.attachmentLabel')"
                @click="closeAll"
              >
                <AppIcon name="download" class="h-3.5 w-3.5" />
              </a>
            </div>
          </template>

          <!-- Projects -->
          <template v-if="projResults.length">
            <p class="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {{ t('search.projects') }}
            </p>
            <NuxtLink
              v-for="p in projResults"
              :key="p.id"
              :to="`/projects/${p.id}`"
              class="mx-1 flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition hover:bg-surface-alt"
              @click="closeAll"
            >
              <span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-success/10 text-success">
                <AppIcon name="projects" class="h-4 w-4" />
              </span>
              <span class="min-w-0 flex-1 truncate text-text">{{ p.name }}</span>
              <span class="shrink-0 truncate text-xs text-text-muted">{{ p.workspaceName }}</span>
            </NuxtLink>
          </template>

          <!-- Workspaces -->
          <template v-if="wsResults.length">
            <p class="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {{ t('search.workspaces') }}
            </p>
            <NuxtLink
              v-for="ws in wsResults"
              :key="ws.id"
              :to="`/workspaces/${ws.id}`"
              class="mx-1 flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition hover:bg-surface-alt"
              @click="closeAll"
            >
              <span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <AppIcon name="workspace" class="h-4 w-4" />
              </span>
              <span class="truncate text-text">{{ ws.name }}</span>
            </NuxtLink>
          </template>

          <!-- Members -->
          <template v-if="memberResults.length">
            <p class="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {{ t('search.members') }}
            </p>
            <button
              v-for="m in memberResults"
              :key="m.id"
              type="button"
              class="mx-1 flex w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-alt"
              @click="openMember(m.name)"
            >
              <AppAvatar :src="m.avatar" :name="m.name" size="h-7 w-7" />
              <span class="min-w-0 flex-1 truncate text-text">{{ m.name }}</span>
              <span class="shrink-0 truncate text-xs text-text-muted">
                {{ m.workspaceNames.slice(0, 2).join(', ') }}
              </span>
            </button>
          </template>
        </template>
      </div>
    </Transition>

    <!-- Mobile Fullscreen Search Modal -->
    <Teleport to="body">
      <div
        v-if="mobileOpen"
        class="fixed inset-0 z-50 flex flex-col bg-surface sm:hidden"
      >
        <div class="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <AppIcon name="search" class="h-4 w-4 shrink-0 text-text-muted" />
          <input
            ref="mobileInput"
            v-model="query"
            type="text"
            :placeholder="t('search.placeholder')"
            class="h-9 flex-1 bg-transparent text-sm text-text placeholder:text-text-muted focus:outline-none"
          />
          <button
            type="button"
            class="px-2 py-1 text-xs font-semibold text-primary"
            @click="closeAll"
          >
            {{ t('common.close') }}
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-2">
          <p v-if="!q" class="px-3 py-6 text-center text-xs text-text-muted">{{ t('search.hint') }}</p>
          <p v-else-if="searchingRemote && !hasResults" class="px-3 py-6 text-center text-xs text-text-muted">
            {{ t('common.loading') }}
          </p>
          <p v-else-if="!hasResults" class="px-3 py-6 text-center text-xs text-text-muted">
            {{ t('search.noResults') }}
          </p>

          <template v-else>
            <template v-if="taskResults.length">
              <p class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-text-muted">{{ t('search.tasks') }}</p>
              <button
                v-for="tk in taskResults"
                :key="tk.id"
                type="button"
                class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-surface-alt"
                @click="openTask(tk.id)"
              >
                <AppIcon name="tasks" class="h-4 w-4 shrink-0 text-warning" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-text">{{ tk.title }}</span>
                  <span class="block truncate text-[11px] text-text-muted">{{ tk.projectName }}</span>
                </span>
              </button>
            </template>

            <template v-if="chatResults.length">
              <p class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-text-muted">{{ t('search.messages') }}</p>
              <button
                v-for="msg in chatResults"
                :key="msg.id"
                type="button"
                class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-surface-alt"
                @click="openChatMsg(msg.workspaceId, msg.id)"
              >
                <AppIcon name="chat" class="h-4 w-4 shrink-0 text-info" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-xs text-text">{{ buildSearchSnippet(msg.body, q) }}</span>
                  <span class="block truncate text-[11px] text-text-muted">{{ msg.authorName }} · {{ msg.workspaceName }}</span>
                </span>
              </button>
            </template>

            <template v-if="fileResults.length">
              <p class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-text-muted">{{ t('search.files') }}</p>
              <div
                v-for="f in fileResults"
                :key="`m-file-${f.id}`"
                class="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm hover:bg-surface-alt"
              >
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center gap-3 text-left"
                  @click="openChatMsg(f.workspaceId, f.id)"
                >
                  <AppIcon name="file" class="h-4 w-4 shrink-0 text-brand-accent" />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-xs font-medium text-text">{{ f.name }}</span>
                    <span class="block truncate text-[11px] text-text-muted">{{ formatFileSize(f.size) }} · {{ f.workspaceName }}</span>
                  </span>
                </button>
                <a
                  :href="f.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="p-1 text-primary"
                  @click="closeAll"
                >
                  <AppIcon name="download" class="h-4 w-4" />
                </a>
              </div>
            </template>

            <template v-if="projResults.length">
              <p class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-text-muted">{{ t('search.projects') }}</p>
              <NuxtLink
                v-for="p in projResults"
                :key="p.id"
                :to="`/projects/${p.id}`"
                class="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-surface-alt"
                @click="closeAll"
              >
                <AppIcon name="projects" class="h-4 w-4 shrink-0 text-success" />
                <span class="min-w-0 flex-1 truncate text-text">{{ p.name }}</span>
                <span class="text-xs text-text-muted">{{ p.workspaceName }}</span>
              </NuxtLink>
            </template>

            <template v-if="wsResults.length">
              <p class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-text-muted">{{ t('search.workspaces') }}</p>
              <NuxtLink
                v-for="ws in wsResults"
                :key="ws.id"
                :to="`/workspaces/${ws.id}`"
                class="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-surface-alt"
                @click="closeAll"
              >
                <AppIcon name="workspace" class="h-4 w-4 shrink-0 text-primary" />
                <span class="truncate text-text">{{ ws.name }}</span>
              </NuxtLink>
            </template>

            <template v-if="memberResults.length">
              <p class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-text-muted">{{ t('search.members') }}</p>
              <button
                v-for="m in memberResults"
                :key="m.id"
                type="button"
                class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-surface-alt"
                @click="openMember(m.name)"
              >
                <AppAvatar :src="m.avatar" :name="m.name" size="h-6 w-6" />
                <span class="min-w-0 flex-1 truncate text-text">{{ m.name }}</span>
              </button>
            </template>
          </template>
        </div>
      </div>
    </Teleport>
  </div>
</template>
