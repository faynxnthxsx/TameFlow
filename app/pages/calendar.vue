<script setup lang="ts">
import type { TaskStatus } from '~/utils/tasks'
import { TASK_PRIORITIES } from '~/utils/tasks'

const { t, locale } = useI18n()
const supabase = useSupabaseClient()

interface CalTask {
  id: string
  title: string
  priority: string
  status: TaskStatus
  due_date: string
  project_id?: string
  project: { id?: string; name: string | null } | null
}

const { data, refresh } = await useAsyncData(
  'calendar-data',
  async () => {
    const [tasksRes, projectsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('id, title, priority, status, due_date, project_id, project:projects (id, name)')
        .not('due_date', 'is', null)
        .order('due_date', { ascending: true }),
      supabase
        .from('projects')
        .select('id, name')
        .order('name', { ascending: true })
    ])
    return {
      tasks: (tasksRes.data ?? []) as CalTask[],
      projects: projectsRes.data ?? []
    }
  },
  { lazy: true }
)

const cursor = ref(new Date(new Date().getFullYear(), new Date().getMonth(), 1))
const viewMode = ref<'month' | 'list'>('month')
const selectedProject = ref<string>('all')
const selectedStatus = ref<string>('all')
const activeQuickFilter = ref<'all' | 'overdue' | 'dueToday' | 'thisWeek'>('all')

function pad(n: number) {
  return String(n).padStart(2, '0')
}
function dayKey(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const now = new Date()
const todayKey = dayKey(now)
const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())

function daysUntil(due: string) {
  if (!due) return 0
  const datePart = due.split('T')[0]
  const [y, m, d] = datePart.split('-').map(Number)
  return Math.round((new Date(y, m - 1, d).getTime() - startOfToday.getTime()) / 86_400_000)
}

// Filtered tasks based on project, status, and quick-filter toggle
const filteredTasks = computed(() => {
  let list = data.value?.tasks ?? []
  if (selectedProject.value !== 'all') {
    list = list.filter((tk) => tk.project_id === selectedProject.value || tk.project?.id === selectedProject.value)
  }
  if (selectedStatus.value !== 'all') {
    list = list.filter((tk) => tk.status === selectedStatus.value)
  }
  if (activeQuickFilter.value === 'overdue') {
    list = list.filter((tk) => tk.status !== 'done' && daysUntil(tk.due_date) < 0)
  } else if (activeQuickFilter.value === 'dueToday') {
    list = list.filter((tk) => tk.status !== 'done' && daysUntil(tk.due_date) === 0)
  } else if (activeQuickFilter.value === 'thisWeek') {
    list = list.filter((tk) => tk.status !== 'done' && daysUntil(tk.due_date) >= 0 && daysUntil(tk.due_date) <= 7)
  }
  return list
})

// Open tasks among filtered tasks
const filteredOpenTasks = computed(() =>
  filteredTasks.value.filter((tk) => tk.status !== 'done')
)

// Summary counts dynamically based on current project/status filter
const summary = computed(() => {
  let list = data.value?.tasks ?? []
  if (selectedProject.value !== 'all') {
    list = list.filter((tk) => tk.project_id === selectedProject.value || tk.project?.id === selectedProject.value)
  }
  let overdue = 0
  let dueToday = 0
  let thisWeek = 0
  for (const tk of list) {
    if (tk.status === 'done') continue
    const diff = daysUntil(tk.due_date)
    if (diff < 0) overdue++
    else if (diff === 0) dueToday++
    if (diff >= 0 && diff <= 7) thisWeek++
  }
  return { overdue, dueToday, thisWeek }
})

// Auto-jump calendar month when filtering if the current month has 0 tasks but other months do!
watch([selectedProject, selectedStatus, activeQuickFilter], () => {
  if (filteredTasks.value.length === 0) return

  const currentY = cursor.value.getFullYear()
  const currentM = cursor.value.getMonth()
  const hasInCurrentMonth = filteredTasks.value.some((tk) => {
    if (!tk.due_date) return false
    const d = new Date(tk.due_date)
    return d.getFullYear() === currentY && d.getMonth() === currentM
  })

  // If no tasks in currently viewed month, jump to the month of the most recent matching task
  if (!hasInCurrentMonth) {
    const validWithDue = filteredTasks.value
      .filter((t) => t.due_date)
      .sort((a, b) => b.due_date.localeCompare(a.due_date))
    if (validWithDue[0]?.due_date) {
      const d = new Date(validWithDue[0].due_date)
      cursor.value = new Date(d.getFullYear(), d.getMonth(), 1)
    }
  }
})

// Filter status feedback
const isFiltered = computed(() =>
  selectedProject.value !== 'all' || selectedStatus.value !== 'all' || activeQuickFilter.value !== 'all'
)

const tasksInCurrentMonthCount = computed(() => {
  const currentY = cursor.value.getFullYear()
  const currentM = cursor.value.getMonth()
  return filteredTasks.value.filter((tk) => {
    if (!tk.due_date) return false
    const d = new Date(tk.due_date)
    return d.getFullYear() === currentY && d.getMonth() === currentM
  }).length
})

const filterInfoText = computed(() => {
  if (!isFiltered.value) return ''
  const total = filteredTasks.value.length
  if (total === 0) return t('calendar.noMatch')
  if (viewMode.value === 'list') return t('calendar.foundInList', { total })
  return t('calendar.foundInMonth', {
    total,
    month: monthLabel.value,
    inMonth: tasksInCurrentMonthCount.value
  })
})

function resetFilters() {
  selectedProject.value = 'all'
  selectedStatus.value = 'all'
  activeQuickFilter.value = 'all'
  goToday()
}

// Map of tasks by date key
const tasksByDay = computed(() => {
  const map: Record<string, CalTask[]> = {}
  for (const tk of filteredTasks.value) {
    if (!tk.due_date) continue
    const key = tk.due_date.split('T')[0]
    ;(map[key] ??= []).push(tk)
  }
  return map
})

const monthLabel = computed(() =>
  cursor.value.toLocaleDateString(locale.value, { month: 'long', year: 'numeric' })
)

const weekdays = computed(() =>
  Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 7 + i).toLocaleDateString(locale.value, { weekday: 'short' })
  )
)

const cells = computed<(Date | null)[]>(() => {
  const y = cursor.value.getFullYear()
  const m = cursor.value.getMonth()
  const lead = new Date(y, m, 1).getDay()
  const days = new Date(y, m + 1, 0).getDate()
  const out: (Date | null)[] = Array.from({ length: lead }, () => null)
  for (let d = 1; d <= days; d++) out.push(new Date(y, m, d))
  return out
})

function prevMonth() {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() - 1, 1)
}
function nextMonth() {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + 1, 1)
}
function goToday() {
  cursor.value = new Date(now.getFullYear(), now.getMonth(), 1)
}
function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(locale.value, { day: 'numeric', month: 'short' })
}

const PRIORITY_DOT: Record<string, string> = {
  low: 'var(--tf-color-priority-low)',
  medium: 'var(--tf-color-priority-medium)',
  high: 'var(--tf-color-priority-high)',
  critical: 'var(--tf-color-priority-critical)'
}

const statCards = computed(() => [
  { key: 'overdue' as const, label: t('calendar.overdue'), value: summary.value.overdue, icon: 'clock', tint: 'bg-danger/10 text-danger' },
  { key: 'dueToday' as const, label: t('calendar.dueToday'), value: summary.value.dueToday, icon: 'calendar', tint: 'bg-primary/10 text-primary' },
  { key: 'thisWeek' as const, label: t('calendar.thisWeek'), value: summary.value.thisWeek, icon: 'activity', tint: 'bg-warning/10 text-warning' }
])

function toggleQuickFilter(key: 'overdue' | 'dueToday' | 'thisWeek') {
  activeQuickFilter.value = activeQuickFilter.value === key ? 'all' : key
}

// Upcoming deadlines: based on filtered tasks so it reacts immediately to filters!
const upcoming = computed(() =>
  [...filteredOpenTasks.value].sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 4)
)

// Grouped tasks for List View (Agenda)
const groupedListTasks = computed(() => {
  const groups: { dateKey: string; label: string; tasks: CalTask[] }[] = []
  const sorted = [...filteredTasks.value].sort((a, b) => a.due_date.localeCompare(b.due_date))
  let currentKey = ''
  let currentGroup: CalTask[] = []

  for (const tk of sorted) {
    const key = tk.due_date.split('T')[0]
    if (key !== currentKey) {
      if (currentKey && currentGroup.length) {
        groups.push({
          dateKey: currentKey,
          label: formatGroupDate(currentKey),
          tasks: currentGroup
        })
      }
      currentKey = key
      currentGroup = [tk]
    } else {
      currentGroup.push(tk)
    }
  }
  if (currentKey && currentGroup.length) {
    groups.push({
      dateKey: currentKey,
      label: formatGroupDate(currentKey),
      tasks: currentGroup
    })
  }
  return groups
})

function formatGroupDate(key: string) {
  if (key === todayKey) return `${t('calendar.today')} (${formatDate(key)})`
  const diff = daysUntil(key)
  if (diff === 1) return `${t('calendar.tomorrow')} (${formatDate(key)})`
  if (diff < 0) return `${t('calendar.overdueDays', { days: Math.abs(diff) })} (${formatDate(key)})`
  return formatDate(key)
}

// --- task creation ---
const showForm = ref(false)
const titleInput = ref<HTMLInputElement | null>(null)
const newTitle = ref('')
const newProjectId = ref('')
const newDueDate = ref('')
const newPriority = ref<string>('medium')
const creating = ref(false)
const errorMsg = ref('')

const projectOptions = computed(() =>
  (data.value?.projects ?? []).map((p) => ({ value: p.id, label: p.name }))
)

const projectFilterOptions = computed(() => [
  { value: 'all', label: t('calendar.allProjects') },
  ...(data.value?.projects ?? []).map((p) => ({ value: p.id, label: p.name }))
])

const statusFilterOptions = computed(() => [
  { value: 'all', label: t('calendar.allStatuses') },
  { value: 'todo', label: t('taskStatus.todo') },
  { value: 'in_progress', label: t('taskStatus.in_progress') },
  { value: 'done', label: t('taskStatus.done') }
])

const priorityOptions = computed(() =>
  TASK_PRIORITIES.map((p) => ({ value: p, label: t(`taskPriority.${p}`) }))
)

function openCreateForm(date?: Date) {
  if (!data.value?.projects?.length) {
    alert(t('error.generic') || 'No projects available.')
    return
  }
  newDueDate.value = date ? dayKey(date) : dayKey(new Date())
  newProjectId.value = projectOptions.value[0]?.value ?? ''
  newPriority.value = 'medium'
  newTitle.value = ''
  errorMsg.value = ''
  showForm.value = true
  nextTick(() => titleInput.value?.focus())
}

function cancelForm() {
  showForm.value = false
  newTitle.value = ''
  errorMsg.value = ''
}

async function createTask() {
  const title = newTitle.value.trim()
  if (!title || !newProjectId.value) return
  creating.value = true
  errorMsg.value = ''
  const { data: auth } = await supabase.auth.getUser()
  const myUserId = auth.user?.id
  const { error: insertError } = await supabase.from('tasks').insert({
    project_id: newProjectId.value,
    title,
    priority: newPriority.value,
    type: 'other',
    due_date: newDueDate.value || null,
    created_by: myUserId
  })
  creating.value = false
  if (insertError) {
    errorMsg.value = t('error.generic')
    return
  }
  cancelForm()
  await refresh()
}

const taskModal = useTaskModal()
watch(taskModal.refreshTrigger, () => refresh())
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-bold text-text sm:text-2xl">{{ t('nav.calendar') }}</h1>
        <p class="mt-0.5 text-xs text-text-muted sm:text-sm">{{ t('calendar.subtitle') }}</p>
      </div>

      <!-- Action buttons & Navigation -->
      <div class="flex flex-wrap items-center gap-2">
        <!-- View mode toggle (Month / List) -->
        <div class="flex items-center border border-border bg-surface p-0.5">
          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition-colors"
            :class="viewMode === 'month' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
            @click="viewMode = 'month'"
          >
            <AppIcon name="calendar" class="h-3.5 w-3.5" />
            <span>{{ t('calendar.viewMonth') }}</span>
          </button>
          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition-colors"
            :class="viewMode === 'list' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
            @click="viewMode = 'list'"
          >
            <AppIcon name="list" class="h-3.5 w-3.5" />
            <span>{{ t('calendar.viewList') }}</span>
          </button>
        </div>

        <!-- Month Navigation (if in Month view) -->
        <div v-if="viewMode === 'month'" class="flex items-center gap-1">
          <button
            type="button"
            class="border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
            @click="goToday"
          >
            {{ t('calendar.today') }}
          </button>
          <button
            type="button"
            class="grid h-7 w-7 place-items-center border border-border bg-surface text-text-muted transition hover:bg-surface-alt hover:text-text"
            aria-label="previous month"
            @click="prevMonth"
          >
            <AppIcon name="chevron-left" class="h-3.5 w-3.5" />
          </button>
          <span class="w-32 text-center text-xs font-bold text-text sm:text-sm">{{ monthLabel }}</span>
          <button
            type="button"
            class="grid h-7 w-7 place-items-center border border-border bg-surface text-text-muted transition hover:bg-surface-alt hover:text-text"
            aria-label="next month"
            @click="nextMonth"
          >
            <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
          </button>
        </div>

        <!-- Quick Add Task button -->
        <button
          type="button"
          class="flex items-center gap-1.5 border border-primary bg-primary px-3 py-1 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover"
          @click="openCreateForm()"
        >
          <AppIcon name="plus" class="h-3.5 w-3.5" />
          <span>{{ t('task.create') }}</span>
        </button>
      </div>
    </div>

    <!-- Filters Bar (Project, Status, Clear QuickFilter) -->
    <div class="mt-3.5 border border-border bg-surface p-2.5 shadow-card">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs font-semibold text-text-muted">{{ t('calendar.filters') }}:</span>
          
          <!-- Project Filter -->
          <div class="w-44">
            <AppSelect v-model="selectedProject" :options="projectFilterOptions" icon="projects" />
          </div>

          <!-- Status Filter -->
          <div class="w-48">
            <AppSelect v-model="selectedStatus" :options="statusFilterOptions" icon="tasks" />
          </div>

          <button
            v-if="isFiltered"
            type="button"
            class="border border-border px-2 py-0.5 text-xs text-text-muted hover:text-danger hover:border-danger transition-colors"
            @click="resetFilters"
          >
            {{ t('calendar.clearFilters') }}
          </button>
        </div>

        <!-- Quick filter active indicator badge -->
        <div v-if="activeQuickFilter !== 'all'" class="flex items-center gap-1.5 text-xs text-primary font-medium">
          <span>● {{ t('calendar.filteringBy') }}: {{ t(`calendar.${activeQuickFilter}`) }}</span>
        </div>
      </div>

      <!-- Filter Result Banner: Helps user clearly understand what was matched! -->
      <div v-if="filterInfoText" class="mt-2 flex items-center justify-between border-t border-border/50 pt-2 text-xs">
        <span class="font-medium" :class="filteredTasks.length === 0 ? 'text-danger' : 'text-primary'">
          {{ filterInfoText }}
        </span>
        <button
          v-if="viewMode === 'month' && filteredTasks.length > 0 && tasksInCurrentMonthCount === 0"
          type="button"
          class="font-semibold text-primary underline hover:opacity-80"
          @click="viewMode = 'list'"
        >
          {{ t('calendar.switchToList') }} &rarr;
        </button>
      </div>
    </div>

    <div class="mt-3.5 grid gap-3 lg:grid-cols-3">
      <!-- Main Content (Calendar Month View or List View) -->
      <div class="lg:col-span-2">
        <!-- MONTH VIEW -->
        <div
          v-if="viewMode === 'month'"
          class="overflow-x-auto border border-border bg-surface shadow-card"
        >
          <div class="min-w-[600px]">
          <!-- Weekday Headers -->
          <div class="grid grid-cols-7 border-b border-border bg-surface-alt">
            <div
              v-for="wd in weekdays"
              :key="wd"
              class="py-2 text-center text-xs font-bold uppercase tracking-wider text-text-muted"
            >
              {{ wd }}
            </div>
          </div>

          <!-- Date Cells Grid -->
          <div class="grid grid-cols-7">
            <div
              v-for="(cell, i) in cells"
              :key="i"
              class="group relative min-h-[102px] border-b border-r border-border p-1.5 transition-colors [&:nth-child(7n)]:border-r-0"
              :class="[
                cell ? 'cursor-pointer hover:bg-surface-alt/30' : 'bg-surface-alt/20',
                cell && (i % 7 === 0 || i % 7 === 6) ? 'bg-surface-alt/10' : '',
                cell && dayKey(cell) === todayKey ? 'bg-primary/5 ring-1 ring-inset ring-primary/30' : ''
              ]"
              @click="cell ? openCreateForm(cell) : undefined"
            >
              <template v-if="cell">
                <div class="mb-1.5 flex items-center justify-between">
                  <!-- Date Badge -->
                  <span
                    class="px-1.5 py-0.5 text-xs font-bold leading-none"
                    :class="
                      dayKey(cell) === todayKey
                        ? 'bg-primary text-primary-fg shadow-xs'
                        : 'text-text-muted group-hover:text-text'
                    "
                  >
                    {{ cell.getDate() }}
                  </span>

                  <!-- Overdue Indicator or Hover (+) icon -->
                  <div class="flex items-center gap-1.5">
                    <span
                      v-if="daysUntil(dayKey(cell)) < 0 && (tasksByDay[dayKey(cell)] ?? []).some(tk => tk.status !== 'done')"
                      class="h-1.5 w-1.5 bg-danger"
                      title="มีงานที่เลยกำหนด"
                    />
                    <span
                      class="opacity-0 group-hover:opacity-100 text-[10px] font-semibold text-primary transition-opacity inline-flex items-center gap-0.5"
                      title="คลิกเพื่อเพิ่มงาน"
                    >
                      <AppIcon name="plus" class="h-3 w-3" />
                    </span>
                  </div>
                </div>

                <!-- Tasks inside cell (Sleek Modern Task Chips) -->
                <div class="flex flex-col gap-1">
                  <button
                    type="button"
                    v-for="tk in (tasksByDay[dayKey(cell)] ?? []).slice(0, 3)"
                    :key="tk.id"
                    @click.stop="taskModal.open(tk.id)"
                    class="group/item flex items-center gap-1.5 truncate border px-1.5 py-0.5 text-[11px] font-medium transition hover:shadow-xs hover:border-primary/60 text-left"
                    :style="`border-left-width: 3px; border-left-color: ${PRIORITY_DOT[tk.priority]};`"
                    :class="[
                      tk.status === 'done'
                        ? 'border-border/50 bg-surface-alt/40 text-text-muted line-through opacity-75'
                        : tk.status === 'in_progress'
                          ? 'border-warning/30 bg-warning/5 text-text hover:bg-warning/10'
                          : 'border-border bg-surface text-text hover:bg-surface-alt'
                    ]"
                    :title="`${tk.title} (${tk.project?.name || ''})`"
                  >
                    <!-- Status Icon -->
                    <AppIcon
                      v-if="tk.status === 'done'"
                      name="check-circle"
                      class="h-2.5 w-2.5 shrink-0 text-success"
                    />
                    <AppIcon
                      v-else-if="tk.status === 'in_progress'"
                      name="play"
                      class="h-2.5 w-2.5 shrink-0 text-warning"
                    />
                    <AppIcon
                      v-else
                      name="circle"
                      class="h-2.5 w-2.5 shrink-0 text-text-muted/60"
                    />
                    <span class="truncate flex-1">{{ tk.title }}</span>
                  </button>

                  <!-- +N more badge -->
                  <span
                    v-if="(tasksByDay[dayKey(cell)] ?? []).length > 3"
                    class="self-start border border-primary/20 bg-primary/10 px-1 py-0.2 text-[10px] font-bold text-primary"
                  >
                    {{ t('calendar.moreCount', { count: (tasksByDay[dayKey(cell)] ?? []).length - 3 }) }}
                  </span>
                </div>
              </template>
            </div>
          </div>
          </div>
        </div>

        <!-- LIST / AGENDA VIEW -->
        <div
          v-else
          class="border border-border bg-surface p-4 shadow-card"
        >
          <div class="flex items-center justify-between border-b border-border pb-3">
            <h2 class="text-sm font-bold text-text sm:text-base">{{ t('calendar.agendaTitle') }}</h2>
            <span class="text-xs text-text-muted">{{ filteredTasks.length }} {{ t('calendar.tasksUnit') }}</span>
          </div>

          <div v-if="groupedListTasks.length === 0" class="py-12 text-center text-xs text-text-muted">
            {{ isFiltered ? t('calendar.noMatch') : t('calendar.empty') }}
          </div>

          <div v-else class="mt-3 space-y-4">
            <div
              v-for="grp in groupedListTasks"
              :key="grp.dateKey"
              class="border-b border-border/60 pb-3 last:border-b-0"
            >
              <!-- Date Header -->
              <div class="flex items-center gap-2 mb-2">
                <span
                  class="h-2 w-2"
                  :class="daysUntil(grp.dateKey) < 0 ? 'bg-danger' : grp.dateKey === todayKey ? 'bg-primary' : 'bg-text-muted'"
                />
                <span class="text-xs font-bold text-text">{{ grp.label }}</span>
                <span class="text-[10px] text-text-muted">({{ grp.tasks.length }} {{ t('calendar.tasksUnit') }})</span>
              </div>

              <!-- Tasks List -->
              <ul class="space-y-1.5 pl-4">
                <li v-for="tk in grp.tasks" :key="tk.id">
                  <button
                    type="button"
                    @click="taskModal.open(tk.id)"
                    class="group flex w-full items-center justify-between border-l-2 bg-surface-alt px-3 py-2 text-left transition hover:bg-surface hover:shadow-xs"
                    :style="`border-color:${PRIORITY_DOT[tk.priority]}`"
                  >
                    <div class="min-w-0 flex-1 pr-2">
                      <p
                        class="truncate text-xs font-medium text-text group-hover:text-primary transition-colors"
                        :class="tk.status === 'done' ? 'line-through text-text-muted' : ''"
                      >
                        {{ tk.title }}
                      </p>
                      <p class="truncate text-[10px] text-text-muted">{{ tk.project?.name || t('calendar.noProject') }}</p>
                    </div>

                    <div class="flex items-center gap-2 shrink-0">
                      <span
                        class="px-1.5 py-0.5 text-[10px] font-medium"
                        :class="tk.status === 'done' ? 'bg-success/10 text-success' : tk.status === 'in_progress' ? 'bg-primary/10 text-primary' : 'bg-surface text-text-muted'"
                      >
                        {{ t(`taskStatus.${tk.status}`) }}
                      </span>
                      <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/40 group-hover:text-primary transition-colors" />
                    </div>
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <!-- Side rail (Stats, Upcoming Deadlines, Priority Legend) -->
      <div class="flex flex-col gap-3">
        <!-- Quick Filter Stat Cards (Clickable to Filter) -->
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="card in statCards"
            :key="card.key"
            type="button"
            class="group border border-border bg-surface p-2.5 shadow-card text-left transition-all hover:-translate-y-0.5 hover:border-primary/50"
            :class="activeQuickFilter === card.key ? 'border-primary ring-1 ring-primary bg-primary/5' : ''"
            @click="toggleQuickFilter(card.key)"
            :title="`คลิกเพื่อกรองงาน: ${card.label}`"
          >
            <div class="flex items-center justify-between">
              <span class="grid h-7 w-7 place-items-center" :class="card.tint">
                <AppIcon :name="card.icon" class="h-3.5 w-3.5" />
              </span>
              <span v-if="activeQuickFilter === card.key" class="text-[10px] font-bold text-primary">● กรอง</span>
            </div>
            <p class="mt-2 text-lg font-bold text-text group-hover:text-primary transition-colors">{{ card.value }}</p>
            <p class="truncate text-[11px] leading-tight text-text-muted">{{ card.label }}</p>
          </button>
        </div>

        <!-- Upcoming deadlines: Directly reacts to current filter -->
        <div class="border border-border bg-surface p-3.5 shadow-card flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between border-b border-border pb-2">
              <h2 class="text-xs font-bold text-text uppercase tracking-wider">{{ t('calendar.upcoming') }}</h2>
              <span class="text-[11px] text-text-muted">{{ filteredOpenTasks.length }} {{ t('calendar.tasksUnit') }}</span>
            </div>

            <p v-if="upcoming.length === 0" class="py-6 text-center text-xs text-text-muted">
              {{ isFiltered ? t('calendar.noMatch') : t('calendar.noUpcoming') }}
            </p>

            <ul v-else class="mt-2 space-y-1">
              <li v-for="tk in upcoming" :key="tk.id">
                <button
                  type="button"
                  @click="taskModal.open(tk.id)"
                  class="group flex w-full items-center gap-2 px-1.5 py-1.5 text-left transition hover:bg-surface-alt"
                >
                  <span
                    class="h-2 w-2 shrink-0"
                    :style="`background:${PRIORITY_DOT[tk.priority]}`"
                  />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-xs font-medium text-text group-hover:text-primary transition-colors">{{ tk.title }}</p>
                    <p class="truncate text-[10px] text-text-muted">{{ tk.project?.name }}</p>
                  </div>
                  <span
                    class="shrink-0 text-[10px] font-semibold"
                    :class="daysUntil(tk.due_date) < 0 ? 'text-danger' : 'text-text-muted'"
                  >
                    {{ formatDate(tk.due_date) }}
                  </span>
                  <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 group-hover:text-primary transition-colors" />
                </button>
              </li>
            </ul>
          </div>

          <!-- View all footer if more than 4 tasks -->
          <button
            v-if="filteredOpenTasks.length > 4"
            type="button"
            class="mt-2.5 flex items-center justify-center gap-1 border-t border-border/60 pt-2 text-xs font-medium text-primary hover:underline w-full"
            @click="viewMode = 'list'"
          >
            <span>{{ t('calendar.viewAllInList', { count: filteredOpenTasks.length }) }}</span>
            <AppIcon name="chevron-right" class="h-3 w-3" />
          </button>
        </div>

        <!-- Priority legend -->
        <div class="border border-border bg-surface p-3.5 shadow-card">
          <h2 class="text-xs font-bold text-text uppercase tracking-wider border-b border-border pb-2">{{ t('calendar.legend') }}</h2>
          <div class="mt-2.5 grid grid-cols-2 gap-2">
            <span
              v-for="p in TASK_PRIORITIES"
              :key="p"
              class="flex items-center gap-1.5 text-xs text-text-muted"
            >
              <span class="h-2 w-2 shrink-0" :style="`background:${PRIORITY_DOT[p]}`" />
              <span>{{ t(`taskPriority.${p}`) }}</span>
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Create task modal (Sharp Rectangular Style) -->
    <Teleport to="body">
      <div v-if="showForm" class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="absolute inset-0 bg-black/60 backdrop-blur-sm" @click="cancelForm" />
        <div class="relative w-full max-w-sm border border-border bg-surface p-5 shadow-modal">
          <div class="flex items-start justify-between gap-4 border-b border-border pb-2.5">
            <h2 class="text-base font-bold text-text">{{ t('task.create') }}</h2>
            <button
              type="button"
              class="p-1 text-text-muted transition hover:bg-surface-alt hover:text-text"
              @click="cancelForm"
            >
              <AppIcon name="x" class="h-4 w-4" />
            </button>
          </div>
          <form class="mt-3.5 flex flex-col gap-3" @submit.prevent="createTask">
            <div>
              <label class="mb-1 block text-xs font-medium text-text">{{ t('task.titlePlaceholder') }}</label>
              <input
                ref="titleInput"
                v-model="newTitle"
                type="text"
                maxlength="200"
                required
                class="w-full border border-border bg-surface px-3 py-1.5 text-xs text-text focus:border-primary focus:outline-none"
                @keyup.esc="cancelForm"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-text">{{ t('nav.projects') }}</label>
              <AppSelect
                v-model="newProjectId"
                :options="projectOptions"
                required
              />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="mb-1 block text-xs font-medium text-text">{{ t('task.dueDate') }}</label>
                <AppDatePicker
                  v-model="newDueDate"
                  :placeholder="t('task.dueDatePlaceholder')"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-text">{{ t('task.priority') }}</label>
                <AppSelect
                  v-model="newPriority"
                  :options="priorityOptions"
                  icon="tasks"
                />
              </div>
            </div>
            <p v-if="errorMsg" class="text-xs text-danger">{{ errorMsg }}</p>
            <div class="mt-2 flex justify-end gap-2 border-t border-border pt-3">
              <button
                type="button"
                class="border border-border px-3 py-1.5 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
                @click="cancelForm"
              >
                {{ t('common.cancel') }}
              </button>
              <button
                type="submit"
                :disabled="creating || !newTitle.trim() || !newProjectId"
                class="inline-flex items-center gap-1.5 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-60"
              >
                <AppIcon name="plus" class="h-3.5 w-3.5" />
                <span>{{ creating ? t('common.loading') : t('task.create') }}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </Teleport>
  </div>
</template>
