<script setup lang="ts">
import { formatDate as _formatDate, getDueStatus } from '~/utils/dates'
import type { DueStatus } from '~/utils/dates'
import type { WorkspaceRole } from '~/utils/permissions'
import { canEditTask, resolveCapabilities } from '~/utils/permissions'
import type { TaskPriority, TaskStatus, TaskType } from '~/utils/tasks'
import {
  groupTasksByStatus,
  isTaskStatus,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TYPES
} from '~/utils/tasks'

const route = useRoute()
const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const toast = useToast()

const projectId = route.params.id as string

interface BoardTask {
  id: string
  title: string
  description: string | null
  status: TaskStatus
  priority: string
  type: TaskType
  due_date: string | null
  created_by: string | null
  assignee_id: string | null
  assignee: { display_name: string | null; avatar_url: string | null } | null
  comment_count: number
  checklist_done: number
  checklist_total: number
}

const { data, pending, error, refresh } = await useAsyncData(
  `project-${projectId}`,
  async () => {
    const projectRes = await supabase
      .from('projects')
      .select('id, name, description, workspace_id, workspace:workspaces (id, name)')
      .eq('id', projectId)
      .single()
    if (projectRes.error) throw projectRes.error
    const project = projectRes.data

    const [tasksRes, membersRes, roleRes, authRes] = await Promise.all([
      supabase
        .from('tasks')
        .select(
          'id, title, description, status, priority, type, due_date, created_by, assignee_id, assignee:user_profiles!tasks_assignee_id_fkey (display_name, avatar_url), comments:task_comments(count), checklist:task_checklist_items(id, is_done)'
        )
        .eq('project_id', projectId)
        .order('created_at', { ascending: true }),
      supabase
        .from('workspace_members')
        .select('user_id, profile:user_profiles (display_name, line_user_id)')
        .eq('workspace_id', project.workspace_id),
      supabase.rpc('workspace_role', { ws_id: project.workspace_id }),
      supabase.auth.getUser()
    ])
    if (tasksRes.error) throw tasksRes.error
    if (membersRes.error) throw membersRes.error
    if (roleRes.error) throw roleRes.error

    const tasks: BoardTask[] = (tasksRes.data ?? []).map((row: any) => ({
      ...row,
      status: isTaskStatus(row.status) ? row.status : 'todo',
      comment_count: row.comments?.[0]?.count ?? 0,
      checklist_done: (row.checklist ?? []).filter((c: any) => c.is_done).length,
      checklist_total: (row.checklist ?? []).length
    }))
    return {
      project,
      tasks,
      members: membersRes.data ?? [],
      role: (roleRes.data ?? null) as WorkspaceRole | null,
      myUserId: authRes.data.user?.id ?? null
    }
  },
  { lazy: true }
)

const capabilities = computed(() =>
  data.value?.role ? resolveCapabilities(data.value.role) : null
)

// --- view & filters ---
const viewMode = ref<'board' | 'list'>('board')
const searchQuery = ref('')
const filterAssignee = ref('')
const filterPriority = ref('')
const hideCompleted = ref(true)
const compactCards = ref(false)
const PAGE_SIZE = 10
const visibleCount = ref<Record<TaskStatus, number>>({
  todo: PAGE_SIZE,
  in_progress: PAGE_SIZE,
  done: PAGE_SIZE
})

const totalTasksCount = computed(() => data.value?.tasks.length ?? 0)
const doneTasksCount = computed(() => (data.value?.tasks ?? []).filter((tk) => tk.status === 'done').length)
const completionPct = computed(() =>
  totalTasksCount.value ? Math.round((doneTasksCount.value / totalTasksCount.value) * 100) : 0
)

const hasActiveFilters = computed(
  () =>
    !!searchQuery.value ||
    !!filterAssignee.value ||
    !!filterPriority.value
)

function clearFilters() {
  searchQuery.value = ''
  filterAssignee.value = ''
  filterPriority.value = ''
}

const filteredTasks = computed(() => {
  let list = data.value?.tasks ?? []
  if (hideCompleted.value) {
    list = list.filter((t) => t.status !== 'done')
  }
  if (searchQuery.value.trim()) {
    const q = searchQuery.value.trim().toLowerCase()
    list = list.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q)
    )
  }
  if (filterAssignee.value) {
    if (filterAssignee.value === 'me') {
      list = list.filter((t) => t.assignee_id === data.value?.myUserId)
    } else if (filterAssignee.value === 'unassigned') {
      list = list.filter((t) => !t.assignee_id)
    } else {
      list = list.filter((t) => t.assignee_id === filterAssignee.value)
    }
  }
  if (filterPriority.value) {
    list = list.filter((t) => t.priority === filterPriority.value)
  }
  return list
})

const columns = computed(() => groupTasksByStatus(filteredTasks.value))

// Option lists
const statusOptions = computed(() =>
  TASK_STATUSES.map((s) => ({ value: s, label: t(`taskStatus.${s}`) }))
)
const priorityOptions = computed(() =>
  TASK_PRIORITIES.map((p) => ({ value: p, label: t(`taskPriority.${p}`) }))
)
const typeOptions = computed(() =>
  TASK_TYPES.map((ty) => ({ value: ty, label: t(`taskType.${ty}`) }))
)
const assigneeOptions = computed(() => [
  { value: '', label: t('task.unassigned') },
  ...(data.value?.members ?? []).map((m) => ({
    value: m.user_id,
    label: m.profile?.display_name ?? '—'
  }))
])

const filterAssigneeOptions = computed(() => [
  { value: '', label: t('task.filterAll') },
  { value: 'me', label: t('task.filterMyTasks') },
  { value: 'unassigned', label: t('task.filterUnassigned') },
  ...(data.value?.members ?? []).map((m) => ({
    value: m.user_id,
    label: m.profile?.display_name ?? '—'
  }))
])

const filterPriorityOptions = computed(() => [
  { value: '', label: t('task.filterAllPriorities') },
  ...priorityOptions.value
])

// --- Full Create Form Modal ---
const showForm = ref(false)
const titleInput = ref<HTMLInputElement | null>(null)
const newTitle = ref('')
const newDescription = ref('')
const newPriority = ref<TaskPriority>('medium')
const newType = ref<TaskType>('other')
const newDueDate = ref('')
const newAssignee = ref('')
const newStatus = ref<TaskStatus>('todo')
const creating = ref(false)
const errorMsg = ref('')

function openForm(defaultStatus: TaskStatus = 'todo') {
  newStatus.value = defaultStatus
  showForm.value = true
  nextTick(() => titleInput.value?.focus())
}

function cancelForm() {
  showForm.value = false
  newTitle.value = ''
  newDescription.value = ''
  newPriority.value = 'medium'
  newType.value = 'other'
  newDueDate.value = ''
  newAssignee.value = ''
  newStatus.value = 'todo'
  errorMsg.value = ''
}

async function createTask() {
  const title = newTitle.value.trim()
  if (!title) return
  creating.value = true
  errorMsg.value = ''
  const { error: insertError } = await supabase.from('tasks').insert({
    project_id: projectId,
    title,
    description: newDescription.value.trim() || '',
    priority: newPriority.value,
    type: newType.value,
    due_date: newDueDate.value || null,
    assignee_id: newAssignee.value || null,
    status: newStatus.value,
    created_by: data.value?.myUserId
  })
  creating.value = false
  if (insertError) {
    errorMsg.value = t('error.generic')
    return
  }

  if (newAssignee.value) {
    $fetch('/api/line/notify', {
      method: 'POST',
      body: {
        assigneeId: newAssignee.value,
        taskTitle: title,
        projectName: data.value?.project.name,
        projectId: projectId
      }
    }).catch((e) => console.error('Failed to notify assignee:', e))
  }

  cancelForm()
  toast.success(t('task.createdSuccess'))
  await refresh()
}

// --- card actions ---
function canMove(task: BoardTask) {
  const d = data.value
  if (!d?.role || !d?.myUserId) return false
  const isOwnTask = Boolean(task.created_by && task.created_by === d.myUserId)
  const isAssignedTask = Boolean(task.assignee_id && task.assignee_id === d.myUserId)
  return canEditTask(d.role, isOwnTask, isAssignedTask)
}

async function moveTask(task: BoardTask, status: TaskStatus) {
  if (!canMove(task) || task.status === status) return
  errorMsg.value = ''
  const prevStatus = task.status
  task.status = status
  const { error: updateError } = await supabase
    .from('tasks')
    .update({ status })
    .eq('id', task.id)
  if (updateError) {
    task.status = prevStatus
    errorMsg.value = t('error.generic')
    return
  }
}

// --- Drag & Drop ---
const draggedTask = ref<BoardTask | null>(null)
const dragOverStatus = ref<TaskStatus | null>(null)
const activeMenuTaskId = ref<string | null>(null)

if (import.meta.client) {
  useEventListener('click', () => {
    activeMenuTaskId.value = null
  })
}

function onDragStart(event: DragEvent, task: BoardTask) {
  if (!canMove(task)) {
    event.preventDefault()
    return
  }
  draggedTask.value = task
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', task.id)
  }
}

function onDragEnd() {
  draggedTask.value = null
  dragOverStatus.value = null
}

function onDragOver(event: DragEvent, status: TaskStatus) {
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move'
  }
  if (dragOverStatus.value !== status) {
    dragOverStatus.value = status
  }
}

function onDragLeave(event: DragEvent, status: TaskStatus) {
  const related = event.relatedTarget as Node | null
  const currentTarget = event.currentTarget as Node | null
  if (currentTarget && related && currentTarget.contains(related)) {
    return
  }
  if (dragOverStatus.value === status) {
    dragOverStatus.value = null
  }
}

async function onDrop(event: DragEvent, targetStatus: TaskStatus) {
  event.preventDefault()
  const task = draggedTask.value
  draggedTask.value = null
  dragOverStatus.value = null

  if (!task || task.status === targetStatus) return
  await moveTask(task, targetStatus)
}

const taskToDelete = ref<BoardTask | null>(null)
const deleting = ref(false)

function askDelete(task: BoardTask) {
  taskToDelete.value = task
}

async function confirmDelete() {
  const task = taskToDelete.value
  if (!task) return
  deleting.value = true
  errorMsg.value = ''
  const { error: deleteError } = await supabase
    .from('tasks')
    .delete()
    .eq('id', task.id)
  deleting.value = false
  if (deleteError) {
    errorMsg.value = t('error.generic')
    return
  }
  taskToDelete.value = null
  await refresh()
}

const taskModal = useTaskModal()
watch(taskModal.refreshTrigger, () => refresh())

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

// Left border accent color on task cards based on priority
const PRIORITY_LEFT_BORDER: Record<string, string> = {
  low: 'border-l-[3px] border-l-success',
  medium: 'border-l-[3px] border-l-warning',
  high: 'border-l-[3px] border-l-danger',
  critical: 'border-l-[3px] border-l-priority-critical'
}

// Column header top accent & badge styling
const COLUMN_THEME: Record<
  TaskStatus,
  {
    topBorder: string
    headerBg: string
    badge: string
    dot: string
  }
> = {
  todo: {
    topBorder: 'border-t-[3px] border-t-info',
    headerBg: 'bg-info/5',
    badge: 'border-info/30 bg-info/15 text-info',
    dot: 'bg-info'
  },
  in_progress: {
    topBorder: 'border-t-[3px] border-t-warning',
    headerBg: 'bg-warning/5',
    badge: 'border-warning/30 bg-warning/15 text-warning',
    dot: 'bg-warning'
  },
  done: {
    topBorder: 'border-t-[3px] border-t-success',
    headerBg: 'bg-success/5',
    badge: 'border-success/30 bg-success/15 text-success',
    dot: 'bg-success'
  }
}
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <p v-if="pending && !data" class="py-12 text-center text-sm text-text-muted">
      {{ t('common.loading') }}
    </p>

    <template v-else-if="error || !data">
      <div class="border border-border bg-surface p-8 text-center shadow-card">
        <p class="text-sm text-text-muted">{{ t('error.notFound') }}</p>
        <NuxtLink
          to="/projects"
          class="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary hover:underline"
        >
          <AppIcon name="chevron-left" class="h-3.5 w-3.5" />
          {{ t('common.back') }}
        </NuxtLink>
      </div>
    </template>

    <template v-else>
      <div>
        <!-- Compact Header + Inline Progress -->
        <div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 text-xs text-text-muted">
              <NuxtLink
                to="/projects"
                class="inline-flex items-center gap-1 font-medium transition hover:text-primary"
              >
                <AppIcon name="chevron-left" class="h-3.5 w-3.5" />
                {{ t('nav.projects') }}
              </NuxtLink>
              <template v-if="data.project.workspace?.name">
                <span>/</span>
                <NuxtLink
                  :to="`/workspaces/${data.project.workspace_id}`"
                  class="font-medium transition hover:text-primary"
                >
                  {{ data.project.workspace.name }}
                </NuxtLink>
              </template>
            </div>

            <div class="mt-1 flex flex-wrap items-center gap-3">
              <h1 class="text-2xl font-bold tracking-tight text-text">{{ data.project.name }}</h1>
              <!-- Inline Progress Pill -->
              <div class="flex items-center gap-2 border border-border bg-surface px-2.5 py-1 text-xs">
                <span class="text-text-muted">
                  {{ t('task.completedLabel') }} <strong class="text-text">{{ doneTasksCount }}/{{ totalTasksCount }}</strong>
                </span>
                <div class="h-1.5 w-16 bg-surface-alt overflow-hidden">
                  <div class="h-full bg-primary transition-all" :style="{ width: `${completionPct}%` }" />
                </div>
                <span class="font-bold text-primary">{{ completionPct }}%</span>
              </div>
            </div>

            <p v-if="data.project.description" class="mt-1 max-w-2xl text-xs text-text-muted leading-relaxed">
              {{ data.project.description }}
            </p>
          </div>

          <button
            v-if="capabilities?.createTask"
            type="button"
            class="inline-flex h-9 items-center gap-1.5 bg-primary px-4 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover"
            @click="openForm('todo')"
          >
            <AppIcon name="plus" class="h-3.5 w-3.5" />
            {{ t('task.create') }}
          </button>
        </div>

        <p v-if="errorMsg" class="mt-3 border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          {{ errorMsg }}
        </p>

        <!-- Unified Filter, Search & View Mode Toolbar -->
        <div class="mt-4 flex flex-wrap items-center justify-between gap-2.5 border border-border bg-surface p-2.5 shadow-card">
          <!-- Search Input -->
          <div class="relative flex-1 min-w-[200px] sm:max-w-xs">
            <AppIcon
              name="search"
              class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
            />
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('task.searchPlaceholder')"
              class="h-9 w-full border border-border bg-surface pl-9 pr-8 text-xs text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center text-text-muted hover:text-text"
              @click="searchQuery = ''"
            >
              <AppIcon name="x" class="h-3.5 w-3.5" />
            </button>
          </div>

          <!-- Filters & Board/List Toggle -->
          <div class="flex flex-wrap items-center gap-2">
            <div class="w-36 sm:w-40">
              <AppSelect
                v-model="filterAssignee"
                :options="filterAssigneeOptions"
                icon="user"
              />
            </div>
            <div class="w-36 sm:w-40">
              <AppSelect
                v-model="filterPriority"
                :options="filterPriorityOptions"
                icon="flag"
              />
            </div>

            <button
              type="button"
              class="inline-flex h-9 items-center gap-1.5 border px-2.5 text-xs font-medium transition"
              :class="hideCompleted ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
              @click="hideCompleted = !hideCompleted"
            >
              <AppIcon :name="hideCompleted ? 'check-circle' : 'circle'" class="h-3.5 w-3.5" />
              <span class="hidden sm:inline">{{ hideCompleted ? t('task.showCompletedTasks') : t('task.hideCompletedTasks') }}</span>
            </button>

            <button
              type="button"
              class="inline-flex h-9 items-center gap-1.5 border px-2.5 text-xs font-medium transition"
              :class="compactCards ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
              :title="t('task.compactCardsTitle')"
              @click="compactCards = !compactCards"
            >
              <AppIcon name="list" class="h-3.5 w-3.5" />
              <span class="hidden sm:inline">{{ t('task.compactCards') }}</span>
            </button>

            <button
              v-if="hasActiveFilters"
              type="button"
              class="inline-flex h-9 items-center gap-1 border border-border bg-surface px-2.5 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
              @click="clearFilters"
            >
              <AppIcon name="x" class="h-3.5 w-3.5" />
              {{ t('task.clearFilters') }}
            </button>

            <!-- Board / List View Toggle -->
            <div class="flex items-center border border-border bg-surface p-0.5">
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1 px-2.5 text-xs font-semibold transition"
                :class="viewMode === 'board' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
                @click="viewMode = 'board'"
              >
                <AppIcon name="dashboard" class="h-3.5 w-3.5" />
                <span>{{ t('task.viewBoard') }}</span>
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1 px-2.5 text-xs font-semibold transition"
                :class="viewMode === 'list' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
                @click="viewMode = 'list'"
              >
                <AppIcon name="list" class="h-3.5 w-3.5" />
                <span>{{ t('task.viewList') }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- ======================================================= -->
        <!-- VIEW 1: MODERN LINEAR / NOTION KANBAN BOARD             -->
        <!-- ======================================================= -->
        <div v-if="viewMode === 'board'" class="mt-4 flex gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:items-start md:overflow-visible md:pb-0">
          <section
            v-for="status in TASK_STATUSES"
            :key="status"
            class="flex min-w-[280px] flex-1 flex-col border border-border bg-surface-alt/30 shadow-card transition-all md:min-w-0"
            :class="[
              COLUMN_THEME[status].topBorder,
              dragOverStatus === status && draggedTask?.status !== status
                ? 'ring-2 ring-primary bg-primary/10'
                : ''
            ]"
            @dragover.prevent="onDragOver($event, status)"
            @dragleave="onDragLeave($event, status)"
            @drop="onDrop($event, status)"
          >
            <!-- Color-Coded Column Header -->
            <div
              class="flex items-center justify-between border-b border-border px-3.5 py-2.5"
              :class="COLUMN_THEME[status].headerBg"
            >
              <h2 class="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-text">
                <span class="h-2.5 w-2.5 rounded-full" :class="COLUMN_THEME[status].dot" />
                <span>{{ t(`taskStatus.${status}`) }}</span>
                <span
                  class="border px-1.5 py-0.2 text-[11px] font-bold"
                  :class="COLUMN_THEME[status].badge"
                >
                  {{ columns[status].length }}
                </span>
              </h2>

              <button
                v-if="capabilities?.createTask"
                type="button"
                class="inline-flex items-center gap-1 border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-text-muted transition hover:border-primary/50 hover:text-primary"
                :title="t('task.addToColumn', { status: t(`taskStatus.${status}`) })"
                @click="openForm(status)"
              >
                <AppIcon name="plus" class="h-3 w-3" />
                <span>{{ t('task.add') }}</span>
              </button>
            </div>

            <!-- Column Body -->
            <div class="flex flex-col gap-2.5 p-3 min-h-[340px]">
              <!-- Drop Target Indicator -->
              <div
                v-if="dragOverStatus === status && draggedTask?.status !== status"
                class="border-2 border-dashed border-primary bg-primary/15 py-3 text-center text-xs font-bold text-primary transition-all"
              >
                {{ t('task.dropHere', { status: t(`taskStatus.${status}`) }) }}
              </div>

              <!-- Empty Column State -->
              <div
                v-if="columns[status].length === 0"
                class="my-auto border border-dashed border-border/80 bg-surface/40 p-6 text-center text-xs text-text-muted"
              >
                <template v-if="status === 'done' && hideCompleted">
                  <p class="font-semibold text-text">{{ t('task.hideCompletedTasks') }}</p>
                  <button
                    type="button"
                    class="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    @click="hideCompleted = false"
                  >
                    {{ t('task.showCompletedTasks') }} →
                  </button>
                </template>
                <template v-else>
                  <p>{{ t('task.emptyColumn') }}</p>
                </template>
              </div>

              <!-- Task Cards -->
              <div v-else class="flex flex-col gap-2.5">
                <article
                  v-for="task in columns[status].slice(0, visibleCount[status])"
                  :key="task.id"
                  :draggable="canMove(task)"
                  class="group relative border border-border bg-surface p-3 shadow-card transition-all"
                  :class="[
                    task.status === 'done'
                      ? 'border-l-[3px] border-l-success opacity-80 hover:opacity-100'
                      : (PRIORITY_LEFT_BORDER[task.priority] ?? 'border-l-[3px] border-l-primary'),
                    canMove(task) ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                    draggedTask?.id === task.id
                      ? 'opacity-30 scale-[0.98] border-dashed border-primary ring-2 ring-primary/40'
                      : 'hover:border-primary/60 hover:shadow-md'
                  ]"
                  @dragstart="onDragStart($event, task)"
                  @dragend="onDragEnd"
                  @click="taskModal.open(task.id)"
                >
                  <!-- Top Row: Title + Menu -->
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex items-start gap-2 min-w-0 flex-1">
                      <AppIcon
                        v-if="task.status === 'done'"
                        name="check-circle"
                        class="mt-0.5 h-3.5 w-3.5 shrink-0 text-success"
                      />
                      <div class="min-w-0 flex-1">
                        <h3
                          class="text-xs font-bold transition-colors group-hover:text-primary line-clamp-2 leading-snug"
                          :class="task.status === 'done' ? 'line-through text-text-muted' : 'text-text'"
                        >
                          {{ task.title }}
                        </h3>
                        <p
                          v-if="task.description && !compactCards"
                          class="mt-1 text-[11px] text-text-muted line-clamp-2 leading-relaxed"
                        >
                          {{ task.description }}
                        </p>
                      </div>
                    </div>

                    <!-- More Menu -->
                    <div class="relative shrink-0 flex items-center" @click.stop>
                      <button
                        v-if="canMove(task) || capabilities?.deleteTask"
                        type="button"
                        class="grid h-6 w-6 place-items-center text-text-muted/70 transition hover:bg-surface-alt hover:text-text"
                        :title="t('task.moreOptions')"
                        @click="activeMenuTaskId = activeMenuTaskId === task.id ? null : task.id"
                      >
                        <AppIcon name="more-horizontal" class="h-3.5 w-3.5" />
                      </button>

                      <div
                        v-if="activeMenuTaskId === task.id"
                        class="absolute right-0 top-full z-30 mt-1 w-44 border border-border bg-surface p-1 shadow-lg text-xs"
                      >
                        <p class="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                          {{ t('task.moveStatus') }}
                        </p>
                        <button
                          v-for="s in TASK_STATUSES"
                          :key="s"
                          type="button"
                          :disabled="task.status === s"
                          class="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs transition hover:bg-surface-alt disabled:opacity-40"
                          @click="moveTask(task, s); activeMenuTaskId = null"
                        >
                          <span class="h-2 w-2 rounded-full" :class="COLUMN_THEME[s].dot" />
                          <span class="flex-1">{{ t(`taskStatus.${s}`) }}</span>
                          <span v-if="task.status === s" class="text-[10px] text-primary font-bold">✓</span>
                        </button>
                        <template v-if="capabilities?.deleteTask">
                          <hr class="my-1 border-border" />
                          <button
                            type="button"
                            class="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs text-danger hover:bg-danger/10 transition"
                            @click="askDelete(task); activeMenuTaskId = null"
                          >
                            <AppIcon name="trash" class="h-3 w-3" />
                            <span>{{ t('common.delete') }}</span>
                          </button>
                        </template>
                      </div>
                    </div>
                  </div>

                  <!-- Middle Row: Priority, Checklist, Comments, Due Date -->
                  <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span
                      class="border px-1.5 py-0.2 text-[10px] font-semibold"
                      :class="PRIORITY_BADGE_CLASSES[task.priority] ?? 'border-border text-text-muted'"
                    >
                      {{ t(`taskPriority.${task.priority}`) }}
                    </span>

                    <span
                      v-if="task.checklist_total > 0 && !compactCards"
                      class="inline-flex items-center gap-1 border px-1.5 py-0.2 text-[10px] font-semibold"
                      :class="task.checklist_done === task.checklist_total ? 'border-success/30 bg-success/10 text-success' : 'border-border bg-surface-alt text-text-muted'"
                    >
                      <AppIcon name="check" class="h-2.5 w-2.5" />
                      {{ task.checklist_done }}/{{ task.checklist_total }}
                    </span>

                    <span
                      v-if="task.comment_count > 0 && !compactCards"
                      class="inline-flex items-center gap-1 border border-primary/20 bg-primary/10 px-1.5 py-0.2 text-[10px] font-bold text-primary"
                    >
                      <AppIcon name="chat" class="h-2.5 w-2.5" />
                      {{ task.comment_count }}
                    </span>

                    <AppAvatar
                      v-if="compactCards && task.assignee"
                      :src="task.assignee.avatar_url"
                      :name="task.assignee.display_name"
                      size="h-5 w-5"
                    />

                    <span
                      v-if="task.due_date"
                      class="inline-flex items-center gap-1 text-[10px] ml-auto"
                      :class="DUE_CLASSES[getDueStatus(task.due_date, new Date(), task.status === 'done')]"
                    >
                      <AppIcon name="calendar" class="h-3 w-3 opacity-70" />
                      {{ formatDate(task.due_date) }}
                    </span>
                  </div>

                  <!-- Bottom Row: Assignee + One-Click Quick Status Action Button -->
                  <div v-if="!compactCards" class="mt-2.5 flex items-center justify-between gap-2 border-t border-border/50 pt-2">
                    <div v-if="task.assignee" class="flex items-center gap-1.5 min-w-0 text-text-muted">
                      <AppAvatar
                        :src="task.assignee.avatar_url"
                        :name="task.assignee.display_name"
                        size="h-5 w-5"
                      />
                      <span class="truncate max-w-[100px] text-[11px] font-medium">{{ task.assignee.display_name }}</span>
                    </div>
                    <span v-else class="text-[11px] text-text-muted/60">
                      {{ t('task.unassigned') }}
                    </span>

                    <!-- One-Click Quick Move Buttons (Stop propagation so it doesn't open modal) -->
                    <div v-if="canMove(task)" class="flex items-center gap-1 shrink-0" @click.stop>
                      <button
                        v-if="task.status === 'todo'"
                        type="button"
                        class="inline-flex items-center gap-1 border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-bold text-warning transition hover:bg-warning hover:text-primary-fg"
                        @click="moveTask(task, 'in_progress')"
                      >
                        <AppIcon name="play" class="h-2.5 w-2.5" />
                        <span>{{ t('task.startWork') }}</span>
                      </button>

                      <template v-else-if="task.status === 'in_progress'">
                        <button
                          type="button"
                          class="border border-border bg-surface-alt px-1.5 py-0.5 text-[10px] text-text-muted transition hover:text-text"
                          :title="t('task.moveBackTodo')"
                          @click="moveTask(task, 'todo')"
                        >
                          ←
                        </button>
                        <button
                          type="button"
                          class="inline-flex items-center gap-1 border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success transition hover:bg-success hover:text-primary-fg"
                          @click="moveTask(task, 'done')"
                        >
                          <AppIcon name="check" class="h-2.5 w-2.5" />
                          <span>{{ t('task.markDone') }}</span>
                        </button>
                      </template>

                      <button
                        v-else-if="task.status === 'done'"
                        type="button"
                        class="border border-border bg-surface-alt px-2 py-0.5 text-[10px] font-medium text-text-muted transition hover:text-text"
                        @click="moveTask(task, 'in_progress')"
                      >
                        ↩ {{ t('task.resumeWork') }}
                      </button>
                    </div>
                  </div>
                </article>

                <div
                  v-if="columns[status].length > PAGE_SIZE"
                  class="flex items-center gap-2"
                >
                  <button
                    v-if="visibleCount[status] < columns[status].length"
                    type="button"
                    class="flex-1 border border-border bg-surface py-1.5 text-center text-xs font-semibold text-text-muted transition hover:bg-surface-alt hover:text-text"
                    @click="visibleCount[status] += PAGE_SIZE"
                  >
                    {{ t('task.loadMoreCount', { shown: Math.min(visibleCount[status], columns[status].length), total: columns[status].length }) }}
                  </button>
                  <button
                    v-if="visibleCount[status] > PAGE_SIZE"
                    type="button"
                    class="border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text-muted transition hover:bg-surface-alt hover:text-text"
                    @click="visibleCount[status] = PAGE_SIZE"
                  >
                    {{ t('task.collapse') }}
                  </button>
                </div>
              </div>

            </div>
          </section>
        </div>

        <!-- ======================================================= -->
        <!-- VIEW 2: LIST VIEW (Fast Status Management)              -->
        <!-- ======================================================= -->
        <div v-else class="mt-4 border border-border bg-surface shadow-card">
          <div
            v-if="filteredTasks.length === 0"
            class="p-12 text-center text-xs text-text-muted"
          >
            {{ t('task.emptyColumn') }}
          </div>

          <div v-else class="divide-y divide-border">
            <div
              v-for="task in filteredTasks"
              :key="task.id"
              class="group flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-surface-alt/40 cursor-pointer"
              @click="taskModal.open(task.id)"
            >
              <div class="flex min-w-0 flex-1 items-center gap-3">
                <div @click.stop>
                  <select
                    v-if="canMove(task)"
                    :value="task.status"
                    class="h-7 border px-2 text-[11px] font-semibold focus:border-primary focus:outline-hidden"
                    :class="
                      task.status === 'done'
                        ? 'border-success/40 bg-success/10 text-success'
                        : task.status === 'in_progress'
                          ? 'border-warning/40 bg-warning/10 text-warning'
                          : 'border-info/40 bg-info/10 text-info'
                    "
                    @change="moveTask(task, ($event.target as HTMLSelectElement).value as TaskStatus)"
                  >
                    <option v-for="s in TASK_STATUSES" :key="s" :value="s" class="bg-surface text-text">
                      {{ t(`taskStatus.${s}`) }}
                    </option>
                  </select>
                  <span
                    v-else
                    class="inline-flex h-7 items-center border px-2.5 text-[11px] font-semibold"
                    :class="
                      task.status === 'done'
                        ? 'border-success/40 bg-success/10 text-success'
                        : task.status === 'in_progress'
                          ? 'border-warning/40 bg-warning/10 text-warning'
                          : 'border-info/40 bg-info/10 text-info'
                    "
                  >
                    {{ t(`taskStatus.${task.status}`) }}
                  </span>
                </div>

                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3
                      class="truncate text-xs font-bold transition group-hover:text-primary"
                      :class="task.status === 'done' ? 'line-through text-text-muted' : 'text-text'"
                    >
                      {{ task.title }}
                    </h3>
                    <span
                      class="border px-1.5 py-0.2 text-[10px] font-semibold"
                      :class="PRIORITY_BADGE_CLASSES[task.priority] ?? 'border-border text-text-muted'"
                    >
                      {{ t(`taskPriority.${task.priority}`) }}
                    </span>
                    <span
                      v-if="task.checklist_total > 0"
                      class="inline-flex items-center gap-1 border border-border bg-surface-alt px-1.5 py-0.2 text-[10px] text-text-muted"
                    >
                      <AppIcon name="check" class="h-2.5 w-2.5" />
                      {{ task.checklist_done }}/{{ task.checklist_total }}
                    </span>
                    <span
                      v-if="task.comment_count > 0"
                      class="inline-flex items-center gap-1 border border-primary/20 bg-primary/10 px-1.5 py-0.2 text-[10px] font-bold text-primary"
                    >
                      <AppIcon name="chat" class="h-2.5 w-2.5" />
                      {{ task.comment_count }}
                    </span>
                  </div>
                </div>
              </div>

              <div class="flex items-center gap-4 text-xs">
                <span
                  v-if="task.due_date"
                  class="inline-flex items-center gap-1 text-[11px]"
                  :class="DUE_CLASSES[getDueStatus(task.due_date, new Date(), task.status === 'done')]"
                >
                  <AppIcon name="calendar" class="h-3 w-3 opacity-70" />
                  {{ formatDate(task.due_date) }}
                </span>

                <div v-if="task.assignee" class="flex items-center gap-1.5 text-text-muted">
                  <AppAvatar
                    :src="task.assignee.avatar_url"
                    :name="task.assignee.display_name"
                    size="h-5 w-5"
                  />
                  <span class="hidden sm:inline max-w-[100px] truncate text-[11px]">{{ task.assignee.display_name }}</span>
                </div>
                <span v-else class="hidden sm:inline text-[11px] text-text-muted/60">
                  {{ t('task.unassigned') }}
                </span>

                <button
                  v-if="capabilities?.deleteTask"
                  type="button"
                  class="p-1 text-text-muted transition hover:text-danger"
                  :title="t('common.delete')"
                  @click.stop="askDelete(task)"
                >
                  <AppIcon name="trash" class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Create Task Modal -->
    <AppModal :show="showForm" max-width="max-w-xl" @close="cancelForm">
      <div>
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary text-primary-fg shadow-xs">
              <AppIcon name="plus" class="h-4 w-4" />
            </span>
            <div>
              <h2 class="text-base font-bold text-text">{{ t('task.create') }}</h2>
              <p class="text-[11px] text-text-muted">{{ data?.project?.name }}</p>
            </div>
          </div>
          <button
            type="button"
            class="p-1 text-text-muted hover:text-text transition"
            @click="cancelForm"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <form class="mt-3.5 space-y-3" @submit.prevent="createTask">
          <div class="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2.5">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
                {{ t('task.titleLabel') }} <span class="text-danger">*</span>
              </label>
              <input
                ref="titleInput"
                v-model="newTitle"
                type="text"
                maxlength="200"
                :placeholder="t('task.titleExample')"
                class="h-9 w-full border border-border bg-surface px-2.5 text-xs text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden"
                @keyup.esc="cancelForm"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
                {{ t('task.type') }}
              </label>
              <AppSelect
                v-model="newType"
                :options="typeOptions"
              />
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
              {{ t('task.description') }}
            </label>
            <textarea
              v-model="newDescription"
              rows="2"
              maxlength="1000"
              :placeholder="t('task.descriptionPlaceholder')"
              class="w-full border border-border bg-surface p-2 text-xs text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden resize-none"
            ></textarea>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
                {{ t('task.assignee') }}
              </label>
              <AppSelect
                v-model="newAssignee"
                :options="assigneeOptions"
                :placeholder="t('task.unassigned')"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
                {{ t('task.dueDate') }}
              </label>
              <AppDatePicker v-model="newDueDate" :placeholder="t('task.dueDatePlaceholder')" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
                {{ t('task.status') }}
              </label>
              <AppSelect
                v-model="newStatus"
                :options="statusOptions"
              />
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wider text-text">
              {{ t('task.priority') }}
            </label>
            <div class="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                class="h-8 border text-xs font-semibold uppercase tracking-wider transition"
                :class="newPriority === 'low' ? 'border-success bg-success/10 text-success' : 'border-border text-text-muted hover:bg-surface-alt'"
                @click="newPriority = 'low'"
              >
                {{ t('taskPriority.low') }}
              </button>
              <button
                type="button"
                class="h-8 border text-xs font-semibold uppercase tracking-wider transition"
                :class="newPriority === 'medium' ? 'border-warning bg-warning/10 text-warning' : 'border-border text-text-muted hover:bg-surface-alt'"
                @click="newPriority = 'medium'"
              >
                {{ t('taskPriority.medium') }}
              </button>
              <button
                type="button"
                class="h-8 border text-xs font-semibold uppercase tracking-wider transition"
                :class="newPriority === 'high' ? 'border-danger bg-danger/10 text-danger' : 'border-border text-text-muted hover:bg-surface-alt'"
                @click="newPriority = 'high'"
              >
                {{ t('taskPriority.high') }}
              </button>
              <button
                type="button"
                class="h-8 border text-xs font-semibold uppercase tracking-wider transition"
                :class="newPriority === 'critical' ? 'border-priority-critical bg-priority-critical/10 text-priority-critical' : 'border-border text-text-muted hover:bg-surface-alt'"
                @click="newPriority = 'critical'"
              >
                {{ t('taskPriority.critical') }}
              </button>
            </div>
          </div>

          <p v-if="errorMsg" class="border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
            {{ errorMsg }}
          </p>

          <div class="mt-3 flex items-center justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border bg-surface px-4 py-2 text-xs font-semibold uppercase tracking-wider text-text-muted transition hover:bg-surface-alt hover:text-text"
              @click="cancelForm"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="creating || !newTitle.trim()"
              class="inline-flex items-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold uppercase tracking-wider text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
            >
              <AppIcon name="plus" class="h-3.5 w-3.5" />
              <span>{{ creating ? t('common.loading') : t('task.create') }}</span>
            </button>
          </div>
        </form>
      </div>
    </AppModal>

    <!-- Delete task confirmation modal -->
    <AppModal :show="!!taskToDelete" max-width="max-w-sm" @close="taskToDelete = null">
      <div v-if="taskToDelete" class="text-center">
        <span class="mx-auto grid h-12 w-12 place-items-center bg-danger/10 text-danger">
          <AppIcon name="trash" class="h-6 w-6" />
        </span>
        <h2 class="mt-3 text-base font-bold text-text">{{ t('task.deleteTitle') }}</h2>
        <p class="mt-1.5 text-xs text-text-muted leading-relaxed">
          {{ t('task.deleteConfirm', { title: taskToDelete.title }) }}
        </p>
        <div class="mt-5 flex justify-center gap-2">
          <button
            type="button"
            class="flex-1 border border-border bg-surface px-4 py-2 text-xs font-semibold uppercase tracking-wider text-text-muted transition hover:bg-surface-alt hover:text-text"
            @click="taskToDelete = null"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            type="button"
            :disabled="deleting"
            class="flex-1 inline-flex items-center justify-center gap-1.5 bg-danger px-4 py-2 text-xs font-semibold uppercase tracking-wider text-primary-fg shadow-xs transition hover:opacity-90 disabled:opacity-50"
            @click="confirmDelete"
          >
            <AppIcon name="trash" class="h-3.5 w-3.5" />
            {{ deleting ? t('common.loading') : t('common.delete') }}
          </button>
        </div>
      </div>
    </AppModal>
  </div>
</template>
