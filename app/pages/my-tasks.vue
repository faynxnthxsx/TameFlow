<script setup lang="ts">
import { formatDate as _formatDate, getDueStatus } from '~/utils/dates'
import type { DueStatus } from '~/utils/dates'
import type { WorkspaceRole } from '~/utils/permissions'
import { canEditTask } from '~/utils/permissions'
import {
  isTaskStatus,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus
} from '~/utils/tasks'

const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const toast = useToast()
const taskModal = useTaskModal()

interface MyTaskRow {
  id: string
  title: string
  description: string
  status: TaskStatus
  priority: TaskPriority
  due_date: string | null
  created_by: string | null
  assignee_id: string | null
  project_id: string
  workspace_id: string
  updated_at: string
  project: { id: string; name: string } | null
  workspace: { id: string; name: string } | null
  checklist_done: number
  checklist_total: number
  myRole: WorkspaceRole | null
}

const { data, pending, refresh } = await useAsyncData(
  'my-tasks-page',
  async () => {
    const { data: auth } = await supabase.auth.getUser()
    const uid = auth.user?.id ?? null
    if (!uid) return { uid: null, tasks: [] as MyTaskRow[] }

    const [tasksRes, rolesRes] = await Promise.all([
      supabase
        .from('tasks')
        .select(
          'id, title, description, status, priority, due_date, created_by, assignee_id, project_id, workspace_id, updated_at, project:projects (id, name), workspace:workspaces (id, name), checklist:task_checklist_items(id, is_done)'
        )
        .eq('assignee_id', uid)
        .order('due_date', { ascending: true, nullsFirst: false }),
      supabase
        .from('workspace_members')
        .select('workspace_id, role')
        .eq('user_id', uid)
    ])

    const roleMap = new Map<string, WorkspaceRole>()
    for (const r of rolesRes.data ?? []) {
      roleMap.set(r.workspace_id, r.role as WorkspaceRole)
    }

    const tasks: MyTaskRow[] = (tasksRes.data ?? []).map((row: any) => ({
      id: row.id,
      title: row.title,
      description: row.description ?? '',
      status: isTaskStatus(row.status) ? row.status : 'todo',
      priority: (row.priority as TaskPriority) ?? 'medium',
      due_date: row.due_date ?? null,
      created_by: row.created_by ?? null,
      assignee_id: row.assignee_id ?? null,
      project_id: row.project_id,
      workspace_id: row.workspace_id,
      updated_at: row.updated_at,
      project: row.project ?? null,
      workspace: row.workspace ?? null,
      checklist_done: (row.checklist ?? []).filter((c: any) => c.is_done).length,
      checklist_total: (row.checklist ?? []).length,
      myRole: roleMap.get(row.workspace_id) ?? null
    }))

    return { uid, tasks }
  },
  { lazy: true }
)

watch(taskModal.refreshTrigger, () => refresh())

type TabKey = 'open' | 'overdue' | 'due_soon' | 'in_progress' | 'done' | 'all'
const activeTab = ref<TabKey>('open')
const search = ref('')
const filterWorkspace = ref('all')
const filterPriority = ref('all')
const sortBy = ref<'due' | 'priority' | 'updated'>('due')

const allTasks = computed(() => data.value?.tasks ?? [])
const myUid = computed(() => data.value?.uid ?? null)

function dueOf(tk: MyTaskRow): DueStatus {
  return getDueStatus(tk.due_date, new Date(), tk.status === 'done')
}

const summary = computed(() => {
  const list = allTasks.value
  let open = 0
  let overdue = 0
  let dueSoon = 0
  let inProgress = 0
  let done = 0
  for (const tk of list) {
    if (tk.status === 'done') {
      done++
      continue
    }
    open++
    if (tk.status === 'in_progress') inProgress++
    const ds = dueOf(tk)
    if (ds === 'overdue') overdue++
    else if (ds === 'due-soon') dueSoon++
  }
  return { total: list.length, open, overdue, dueSoon, inProgress, done }
})

const tabs = computed<{ key: TabKey; label: string; count: number }[]>(() => [
  { key: 'open', label: t('myTasks.tabOpen'), count: summary.value.open },
  { key: 'overdue', label: t('dashboard.overdue'), count: summary.value.overdue },
  { key: 'due_soon', label: t('dashboard.dueSoon'), count: summary.value.dueSoon },
  { key: 'in_progress', label: t('taskStatus.in_progress'), count: summary.value.inProgress },
  { key: 'done', label: t('taskStatus.done'), count: summary.value.done },
  { key: 'all', label: t('project.tabAll'), count: summary.value.total }
])

const workspaceOptions = computed(() => {
  const map = new Map<string, string>()
  for (const tk of allTasks.value) {
    if (tk.workspace?.id && tk.workspace?.name) {
      map.set(tk.workspace.id, tk.workspace.name)
    }
  }
  return [
    { value: 'all', label: t('activity.allTeams') },
    ...[...map.entries()].map(([value, label]) => ({ value, label }))
  ]
})

const priorityOptions = computed(() => [
  { value: 'all', label: t('task.filterAllPriorities') },
  ...TASK_PRIORITIES.map((p) => ({ value: p, label: t(`taskPriority.${p}`) }))
])

const sortOptions = computed(() => [
  { value: 'due', label: t('myTasks.sortDue') },
  { value: 'priority', label: t('myTasks.sortPriority') },
  { value: 'updated', label: t('myTasks.sortUpdated') }
])

const PRIORITY_RANK: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3
}

const filteredTasks = computed(() => {
  let list = allTasks.value

  if (activeTab.value === 'open') {
    list = list.filter((tk) => tk.status !== 'done')
  } else if (activeTab.value === 'overdue') {
    list = list.filter((tk) => dueOf(tk) === 'overdue')
  } else if (activeTab.value === 'due_soon') {
    list = list.filter((tk) => dueOf(tk) === 'due-soon')
  } else if (activeTab.value === 'in_progress') {
    list = list.filter((tk) => tk.status === 'in_progress')
  } else if (activeTab.value === 'done') {
    list = list.filter((tk) => tk.status === 'done')
  }

  if (filterWorkspace.value !== 'all') {
    list = list.filter((tk) => tk.workspace_id === filterWorkspace.value)
  }
  if (filterPriority.value !== 'all') {
    list = list.filter((tk) => tk.priority === filterPriority.value)
  }

  const q = search.value.trim().toLowerCase()
  if (q) {
    list = list.filter(
      (tk) =>
        tk.title.toLowerCase().includes(q) ||
        tk.description.toLowerCase().includes(q) ||
        (tk.project?.name ?? '').toLowerCase().includes(q) ||
        (tk.workspace?.name ?? '').toLowerCase().includes(q)
    )
  }

  return [...list].sort((a, b) => {
    if (sortBy.value === 'priority') {
      return (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9)
    }
    if (sortBy.value === 'updated') {
      return b.updated_at.localeCompare(a.updated_at)
    }
    // Sort by due_date ascending (nulls last)
    if (!a.due_date && !b.due_date) return b.updated_at.localeCompare(a.updated_at)
    if (!a.due_date) return 1
    if (!b.due_date) return -1
    return a.due_date.localeCompare(b.due_date)
  })
})

function canUpdate(tk: MyTaskRow) {
  if (!tk.myRole || !myUid.value) return false
  const isOwn = Boolean(tk.created_by && tk.created_by === myUid.value)
  const isAssigned = Boolean(tk.assignee_id && tk.assignee_id === myUid.value)
  return canEditTask(tk.myRole, isOwn, isAssigned)
}

async function updateStatus(tk: MyTaskRow, status: TaskStatus) {
  if (!canUpdate(tk) || tk.status === status) return
  const prev = tk.status
  tk.status = status
  const { error } = await supabase
    .from('tasks')
    .update({ status })
    .eq('id', tk.id)
  if (error) {
    tk.status = prev
    toast.error(t('error.generic'))
    return
  }
  toast.success(t('task.saved'))
}

async function toggleDone(tk: MyTaskRow) {
  const next: TaskStatus = tk.status === 'done' ? 'todo' : 'done'
  await updateStatus(tk, next)
}

const formatDate = (iso?: string | null) => _formatDate(iso, locale.value)

const DUE_CLASSES: Record<DueStatus, string> = {
  overdue: 'text-danger font-semibold',
  'due-soon': 'text-warning font-semibold',
  upcoming: 'text-text-muted',
  none: 'text-text-muted'
}

const PRIORITY_BADGE_CLASSES: Record<string, string> = {
  low: 'border-success/30 bg-success/10 text-success',
  medium: 'border-warning/30 bg-warning/10 text-warning',
  high: 'border-danger/30 bg-danger/10 text-danger',
  critical: 'border-priority-critical/30 bg-priority-critical/10 text-priority-critical'
}

const STATUS_SELECT_OPTIONS = computed(() =>
  TASK_STATUSES.map((s) => ({ value: s, label: t(`taskStatus.${s}`) }))
)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('myTasks.title') }}</h1>
        <p class="mt-0.5 text-xs text-text-muted">{{ t('myTasks.subtitle') }}</p>
      </div>
      <div class="flex items-center gap-2">
        <NuxtLink
          to="/projects"
          class="inline-flex h-9 items-center gap-1.5 border border-border bg-surface px-3 text-xs font-semibold text-text transition hover:border-primary/50 hover:text-primary"
        >
          <AppIcon name="projects" class="h-3.5 w-3.5" />
          <span>{{ t('nav.projects') }}</span>
        </NuxtLink>
        <button
          type="button"
          class="border border-border bg-surface p-2 text-text-muted transition hover:bg-surface-alt hover:text-text"
          :title="t('reports.refresh')"
          @click="refresh()"
        >
          <AppIcon name="refresh" class="h-4 w-4" :class="pending ? 'animate-spin' : ''" />
        </button>
      </div>
    </div>

    <!-- Summary Cards -->
    <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <button
        type="button"
        class="border border-border bg-surface p-3.5 text-left shadow-card transition hover:border-primary/50"
        :class="{ 'ring-1 ring-primary': activeTab === 'open' }"
        @click="activeTab = 'open'"
      >
        <p class="text-xs text-text-muted">{{ t('myTasks.tabOpen') }}</p>
        <p class="mt-1 text-2xl font-bold text-text">{{ summary.open }}</p>
      </button>
      <button
        type="button"
        class="border border-border bg-surface p-3.5 text-left shadow-card transition hover:border-danger/50"
        :class="{ 'ring-1 ring-danger': activeTab === 'overdue' }"
        @click="activeTab = 'overdue'"
      >
        <p class="text-xs text-danger">{{ t('dashboard.overdue') }}</p>
        <p class="mt-1 text-2xl font-bold text-danger">{{ summary.overdue }}</p>
      </button>
      <button
        type="button"
        class="border border-border bg-surface p-3.5 text-left shadow-card transition hover:border-warning/50"
        :class="{ 'ring-1 ring-warning': activeTab === 'due_soon' }"
        @click="activeTab = 'due_soon'"
      >
        <p class="text-xs text-warning">{{ t('dashboard.dueSoon') }}</p>
        <p class="mt-1 text-2xl font-bold text-warning">{{ summary.dueSoon }}</p>
      </button>
      <button
        type="button"
        class="border border-border bg-surface p-3.5 text-left shadow-card transition hover:border-success/50"
        :class="{ 'ring-1 ring-success': activeTab === 'done' }"
        @click="activeTab = 'done'"
      >
        <p class="text-xs text-success">{{ t('taskStatus.done') }}</p>
        <p class="mt-1 text-2xl font-bold text-success">{{ summary.done }}</p>
      </button>
    </div>

    <!-- Filter & Search Bar -->
    <div class="mt-4 flex flex-col gap-3 border border-border bg-surface p-3 shadow-card">
      <div class="flex flex-wrap gap-1">
        <button
          v-for="tb in tabs"
          :key="tb.key"
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition"
          :class="activeTab === tb.key ? 'bg-primary text-primary-fg shadow-xs' : 'bg-surface-alt/60 text-text-muted hover:bg-surface-alt hover:text-text'"
          @click="activeTab = tb.key"
        >
          <span>{{ tb.label }}</span>
          <span
            class="px-1.5 py-0.2 text-[10px] font-bold"
            :class="activeTab === tb.key ? 'bg-black/15 text-primary-fg' : 'bg-surface text-text-muted'"
          >
            {{ tb.count }}
          </span>
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div class="relative min-w-[180px] flex-1 sm:max-w-xs">
          <AppIcon name="search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            v-model="search"
            type="text"
            :placeholder="t('task.searchPlaceholder')"
            class="h-9 w-full border border-border bg-surface pl-9 pr-8 text-xs text-text placeholder:text-text-muted/60 focus:border-primary focus:outline-hidden"
          />
          <button
            v-if="search"
            type="button"
            class="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center text-text-muted hover:text-text"
            @click="search = ''"
          >
            <AppIcon name="x" class="h-3.5 w-3.5" />
          </button>
        </div>

        <div v-if="workspaceOptions.length > 2" class="w-40">
          <AppSelect v-model="filterWorkspace" :options="workspaceOptions" icon="workspace" />
        </div>
        <div class="w-36">
          <AppSelect v-model="filterPriority" :options="priorityOptions" icon="flag" />
        </div>
        <div class="w-40">
          <AppSelect v-model="sortBy" :options="sortOptions" icon="reports" />
        </div>
      </div>
    </div>

    <!-- Task List -->
    <p v-if="pending && !data" class="py-12 text-center text-sm text-text-muted">
      {{ t('common.loading') }}
    </p>

    <div
      v-else-if="filteredTasks.length === 0"
      class="mt-4 flex flex-col items-center gap-2 border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
    >
      <AppIcon name="check-square" class="h-8 w-8 text-text-muted/40" />
      <p class="font-semibold text-text">
        {{ allTasks.length === 0 ? t('dashboard.noMyTasks') : t('myTasks.emptyFiltered') }}
      </p>
      <button
        v-if="activeTab !== 'all' || search || filterWorkspace !== 'all' || filterPriority !== 'all'"
        type="button"
        class="mt-2 border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text hover:bg-surface-alt"
        @click="activeTab = 'all'; search = ''; filterWorkspace = 'all'; filterPriority = 'all'"
      >
        {{ t('task.clearFilters') }}
      </button>
    </div>

    <ul v-else class="mt-4 space-y-2">
      <li
        v-for="tk in filteredTasks"
        :key="tk.id"
        class="group flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-3.5 shadow-card transition hover:border-primary/60"
      >
        <div class="flex min-w-0 flex-1 items-start gap-3">
          <button
            type="button"
            :disabled="!canUpdate(tk)"
            class="mt-0.5 shrink-0 text-text-muted transition hover:text-success disabled:cursor-not-allowed disabled:opacity-50"
            :title="t('taskStatus.done')"
            @click="toggleDone(tk)"
          >
            <AppIcon
              :name="tk.status === 'done' ? 'check-circle' : tk.status === 'in_progress' ? 'play' : 'circle'"
              class="h-4 w-4"
              :class="tk.status === 'done' ? 'text-success' : tk.status === 'in_progress' ? 'text-warning' : 'text-info'"
            />
          </button>

          <button
            type="button"
            class="min-w-0 flex-1 text-left"
            @click="taskModal.open(tk.id)"
          >
            <p
              class="truncate text-sm font-semibold transition group-hover:text-primary"
              :class="tk.status === 'done' ? 'text-text-muted line-through' : 'text-text'"
            >
              {{ tk.title }}
            </p>
            <div class="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
              <span v-if="tk.workspace?.name" class="truncate">{{ tk.workspace.name }}</span>
              <span v-if="tk.project?.name" class="inline-flex items-center gap-1 border border-border bg-surface-alt px-1.5 py-0.2 text-text">
                <AppIcon name="projects" class="h-3 w-3 text-text-muted" />
                {{ tk.project.name }}
              </span>
              <span
                v-if="tk.checklist_total > 0"
                class="inline-flex items-center gap-1 border border-border bg-surface-alt px-1.5 py-0.2"
              >
                <AppIcon name="check" class="h-2.5 w-2.5" />
                {{ tk.checklist_done }}/{{ tk.checklist_total }}
              </span>
            </div>
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span
            class="border px-2 py-0.5 text-[10px] font-semibold"
            :class="PRIORITY_BADGE_CLASSES[tk.priority] ?? 'border-border text-text-muted'"
          >
            {{ t(`taskPriority.${tk.priority}`) }}
          </span>

          <span
            v-if="tk.due_date"
            class="inline-flex items-center gap-1 text-xs"
            :class="DUE_CLASSES[dueOf(tk)]"
          >
            <AppIcon name="calendar" class="h-3.5 w-3.5 opacity-70" />
            {{ formatDate(tk.due_date) }}
          </span>

          <div v-if="canUpdate(tk)" class="w-36">
            <AppSelect
              :model-value="tk.status"
              :options="STATUS_SELECT_OPTIONS"
              @update:model-value="updateStatus(tk, $event as TaskStatus)"
            />
          </div>
          <span
            v-else
            class="border border-border bg-surface-alt px-2 py-1 text-[11px] font-medium text-text-muted"
          >
            {{ t(`taskStatus.${tk.status}`) }}
          </span>
        </div>
      </li>
    </ul>
  </div>
</template>
