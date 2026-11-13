<script setup lang="ts">
import type { TaskStatus, TaskPriority } from '~/utils/tasks'
import { timeAgo as _timeAgo } from '~/utils/dates'

const { t, locale } = useI18n()
const supabase = useSupabaseClient()

interface TaskRow {
  id: string
  project_id: string | null
  status: string
  priority: string
  due_date: string | null
  created_at: string
  updated_at: string
}

interface ProjectOption {
  id: string
  name: string
}

export interface WrittenReport {
  id: string
  title: string
  type: 'weekly' | 'daily' | 'project' | 'incident'
  projectId: string | null
  projectName: string | null
  accomplishments: string
  nextSteps: string
  blockers: string
  notes?: string
  authorId: string
  authorName: string
  authorAvatar: string | null
  createdAt: string
}

// ─── Active Tab State ────────────────────────────────────────────────────────
type MainTab = 'analytics' | 'written'
const activeTab = ref<MainTab>('analytics')

// ─── Fetch Tasks & Projects ──────────────────────────────────────────────────
const { data: analyticsData, pending: pendingAnalytics, refresh: refreshAnalytics } = await useAsyncData(
  'reports-analytics',
  async () => {
    const [tasksRes, projectsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('id, project_id, status, priority, due_date, created_at, updated_at'),
      supabase
        .from('projects')
        .select('id, name')
        .order('name', { ascending: true })
    ])
    return {
      tasks: (tasksRes.data ?? []) as TaskRow[],
      projects: (projectsRes.data ?? []) as ProjectOption[],
      fetchedAt: new Date().toISOString()
    }
  },
  { lazy: true }
)

const allTasks = computed(() => analyticsData.value?.tasks ?? [])
const allProjects = computed(() => analyticsData.value?.projects ?? [])

// ─── Fetch Written Reports ───────────────────────────────────────────────────
const { data: writtenReports, pending: pendingWritten, refresh: refreshWritten } = await useAsyncData<WrittenReport[]>(
  'reports-written',
  async () => {
    return await $fetch<WrittenReport[]>('/api/reports')
  },
  { lazy: true, default: () => [] }
)

// Current authenticated user info for report creation
const currentUser = ref<{ id: string; name: string; avatar: string | null }>({
  id: '',
  name: '',
  avatar: null
})

onMounted(async () => {
  const { data: auth } = await supabase.auth.getUser()
  if (auth.user) {
    currentUser.value.id = auth.user.id
    const { data: prof } = await supabase
      .from('user_profiles')
      .select('display_name, avatar_url')
      .eq('id', auth.user.id)
      .single()
    if (prof) {
      currentUser.value.name = prof.display_name || auth.user.email?.split('@')[0] || 'Team Member'
      currentUser.value.avatar = prof.avatar_url
    }
  }
})

// ─── Tab 1: Analytics Controls & Filters ─────────────────────────────────────
type Range = 'month' | '30d' | '90d' | 'all'
const range = ref<Range>('month')
const selectedProject = ref<string>('all')
const now = new Date()

const rangeOptions = computed(() => [
  { value: 'month', label: t('reports.rangeMonth') },
  { value: '30d', label: t('reports.range30') },
  { value: '90d', label: t('reports.range90') },
  { value: 'all', label: t('reports.rangeAll') }
])

const projectOptions = computed(() => [
  { value: 'all', label: t('reports.allProjects') },
  ...allProjects.value.map((p) => ({ value: p.id, label: p.name }))
])

function startOf(r: Range, refDate: Date): Date {
  if (r === 'month') return new Date(refDate.getFullYear(), refDate.getMonth(), 1)
  if (r === '30d') {
    const d = new Date(refDate); d.setDate(d.getDate() - 29); d.setHours(0, 0, 0, 0); return d
  }
  if (r === '90d') {
    const d = new Date(refDate); d.setDate(d.getDate() - 89); d.setHours(0, 0, 0, 0); return d
  }
  return new Date(0)
}
const curStart = computed(() => startOf(range.value, now))
const hasPrev = computed(() => range.value !== 'all')
const prevWindow = computed(() => {
  if (range.value === 'month') {
    return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: curStart.value }
  }
  const len = now.getTime() - curStart.value.getTime()
  return { from: new Date(curStart.value.getTime() - len), to: curStart.value }
})

function inRange(iso: string, from: Date, to: Date) {
  const t2 = new Date(iso).getTime()
  return t2 >= from.getTime() && t2 <= to.getTime()
}

const STATUS_ORDER: TaskStatus[] = ['todo', 'in_progress', 'done']
const STATUS_COLOR: Record<TaskStatus, string> = {
  todo: 'var(--tf-color-text-muted)',
  in_progress: 'var(--tf-color-primary)',
  done: 'var(--tf-color-success)'
}
const PRIORITY_ORDER: TaskPriority[] = ['low', 'medium', 'high', 'critical']
const PRIORITY_COLOR: Record<TaskPriority, string> = {
  low: 'var(--tf-color-priority-low)',
  medium: 'var(--tf-color-priority-medium)',
  high: 'var(--tf-color-priority-high)',
  critical: 'var(--tf-color-priority-critical)'
}

function computeMetrics(rows: TaskRow[]) {
  const byStatus: Record<TaskStatus, number> = { todo: 0, in_progress: 0, done: 0 }
  const byPriority: Record<TaskPriority, number> = { low: 0, medium: 0, high: 0, critical: 0 }
  let overdue = 0
  for (const tk of rows) {
    if (isTaskStatus(tk.status)) byStatus[tk.status]++
    if (isTaskPriority(tk.priority)) byPriority[tk.priority]++
    if (getDueStatus(tk.due_date, now, tk.status === 'done') === 'overdue') overdue++
  }
  const total = rows.length
  return { total, done: byStatus.done, overdue, rate: total ? Math.round((byStatus.done / total) * 100) : 0, byStatus, byPriority }
}

// Tasks filtered by project first
const projectFilteredTasks = computed(() => {
  if (selectedProject.value === 'all') return allTasks.value
  return allTasks.value.filter((tk) => tk.project_id === selectedProject.value)
})

const curRows = computed(() =>
  range.value === 'all'
    ? projectFilteredTasks.value
    : projectFilteredTasks.value.filter((r) => inRange(r.created_at, curStart.value, now))
)
const cur = computed(() => computeMetrics(curRows.value))
const prev = computed(() =>
  computeMetrics(projectFilteredTasks.value.filter((r) => inRange(r.created_at, prevWindow.value.from, prevWindow.value.to)))
)

const deltas = computed(() => ({
  total: cur.value.total - prev.value.total,
  done: cur.value.done - prev.value.done,
  rate: cur.value.rate - prev.value.rate,
  overdue: cur.value.overdue - prev.value.overdue
}))

const tiles = computed(() => [
  { key: 'totalTasks', value: cur.value.total, delta: deltas.value.total, icon: 'tasks', tint: 'bg-primary/10 text-primary' },
  { key: 'completed', value: cur.value.done, delta: deltas.value.done, icon: 'check', tint: 'bg-success/10 text-success' },
  { key: 'completionRate', value: `${cur.value.rate}%`, delta: deltas.value.rate, suffix: '%', icon: 'trending-up', tint: 'bg-info/10 text-info' },
  { key: 'overdue', value: cur.value.overdue, delta: deltas.value.overdue, icon: 'clock', tint: 'bg-danger/10 text-danger' }
])

// Status Donut
const statusDonut = computed(() => {
  const bs = cur.value.byStatus
  const total = cur.value.total
  if (!total) return 'conic-gradient(var(--tf-color-surface-alt) 0deg 360deg)'
  let acc = 0
  const parts = STATUS_ORDER.map((s) => {
    const from = (acc / total) * 360
    acc += bs[s]
    const to = (acc / total) * 360
    return `${STATUS_COLOR[s]} ${from}deg ${to}deg`
  })
  return `conic-gradient(${parts.join(', ')})`
})
function statusPct(s: TaskStatus) {
  return cur.value.total ? Math.round((cur.value.byStatus[s] / cur.value.total) * 100) : 0
}
const priorityMax = computed(() => Math.max(1, ...PRIORITY_ORDER.map((p) => cur.value.byPriority[p])))

// Daily Chart
const localKey = (d: Date) => d.toLocaleDateString('en-CA')
const dayMaps = computed(() => {
  const created = new Map<string, number>()
  const done = new Map<string, number>()
  for (const tk of projectFilteredTasks.value) {
    const ck = localKey(new Date(tk.created_at))
    created.set(ck, (created.get(ck) ?? 0) + 1)
    if (tk.status === 'done' && tk.updated_at) {
      const dk = localKey(new Date(tk.updated_at))
      done.set(dk, (done.get(dk) ?? 0) + 1)
    }
  }
  return { created, done }
})

const chartStart = computed(() => {
  if (range.value === 'all') {
    const d = new Date(now); d.setDate(d.getDate() - 29); return d
  }
  return curStart.value
})

const chart = computed(() => {
  const days: { key: string; date: Date; created: number; done: number }[] = []
  const d = new Date(chartStart.value.getFullYear(), chartStart.value.getMonth(), chartStart.value.getDate())
  const last = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  while (d <= last) {
    const k = localKey(d)
    days.push({ key: k, date: new Date(d), created: dayMaps.value.created.get(k) ?? 0, done: dayMaps.value.done.get(k) ?? 0 })
    d.setDate(d.getDate() + 1)
  }
  const dailyMax = Math.max(1, ...days.map((x) => Math.max(x.created, x.done)))
  const step = Math.max(1, Math.ceil(days.length / 8))
  return { days, dailyMax, step }
})

function dayShort(date: Date) {
  return date.toLocaleDateString(locale.value, { day: 'numeric', month: 'short' })
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function exportCsv() {
  const header = ['status', 'priority', 'due_date', 'created_at']
  const lines = [header.join(',')]
  for (const r of curRows.value) lines.push([r.status, r.priority, r.due_date ?? '', r.created_at].join(','))
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `teamflow-report-${range.value}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

// ─── Tab 2: Written Reports Controls & Logic ─────────────────────────────────
const writtenSearch = ref('')
const writtenTypeFilter = ref<string>('all')
const writtenProjectFilter = ref<string>('all')

const writtenTypeOptions = computed(() => [
  { value: 'all', label: t('reports.allTypes') },
  { value: 'weekly', label: t('reports.typeWeekly') },
  { value: 'daily', label: t('reports.typeDaily') },
  { value: 'project', label: t('reports.typeProject') },
  { value: 'incident', label: t('reports.typeIncident') }
])

const TYPE_BADGE_STYLE: Record<string, { label: string; class: string }> = {
  weekly: { label: 'reports.typeWeekly', class: 'bg-primary/10 text-primary border-primary/20' },
  daily: { label: 'reports.typeDaily', class: 'bg-info/10 text-info border-info/20' },
  project: { label: 'reports.typeProject', class: 'bg-brand-accent/10 text-brand-accent border-brand-accent/20' },
  incident: { label: 'reports.typeIncident', class: 'bg-danger/10 text-danger border-danger/20' }
}

const filteredWrittenReports = computed(() => {
  let list = writtenReports.value ?? []
  if (writtenTypeFilter.value !== 'all') {
    list = list.filter((r) => r.type === writtenTypeFilter.value)
  }
  if (writtenProjectFilter.value !== 'all') {
    list = list.filter((r) => r.projectId === writtenProjectFilter.value)
  }
  if (writtenSearch.value.trim()) {
    const q = writtenSearch.value.trim().toLowerCase()
    list = list.filter((r) =>
      r.title.toLowerCase().includes(q) ||
      r.accomplishments.toLowerCase().includes(q) ||
      r.nextSteps.toLowerCase().includes(q) ||
      r.blockers.toLowerCase().includes(q) ||
      (r.projectName && r.projectName.toLowerCase().includes(q)) ||
      r.authorName.toLowerCase().includes(q)
    )
  }
  return list
})

// Modal & Form State
const isModalOpen = ref(false)
const isSubmitting = ref(false)
const formError = ref<string | null>(null)

const reportForm = reactive({
  title: '',
  type: 'weekly' as WrittenReport['type'],
  projectId: '' as string,
  accomplishments: '',
  nextSteps: '',
  blockers: '',
  notes: ''
})

function openNewReportModal() {
  reportForm.title = ''
  reportForm.type = 'weekly'
  reportForm.projectId = allProjects.value[0]?.id || ''
  reportForm.accomplishments = ''
  reportForm.nextSteps = ''
  reportForm.blockers = ''
  reportForm.notes = ''
  formError.value = null
  isModalOpen.value = true
}

async function submitNewReport() {
  if (!reportForm.title.trim() || !reportForm.accomplishments.trim()) {
    formError.value = 'กรุณาระบุหัวข้อรายงานและสิ่งที่ทำเสร็จแล้ว'
    return
  }
  isSubmitting.value = true
  formError.value = null

  try {
    const matchedProject = allProjects.value.find((p) => p.id === reportForm.projectId)
    await $fetch('/api/reports', {
      method: 'POST',
      body: {
        title: reportForm.title.trim(),
        type: reportForm.type,
        projectId: matchedProject ? matchedProject.id : null,
        projectName: matchedProject ? matchedProject.name : null,
        accomplishments: reportForm.accomplishments.trim(),
        nextSteps: reportForm.nextSteps.trim(),
        blockers: reportForm.blockers.trim(),
        notes: reportForm.notes.trim(),
        authorId: currentUser.value.id || 'anon',
        authorName: currentUser.value.name || 'Team Member',
        authorAvatar: currentUser.value.avatar
      }
    })
    await refreshWritten()
    isModalOpen.value = false
  } catch (err: any) {
    formError.value = err?.data?.statusMessage || err?.message || 'เกิดข้อผิดพลาดในการบันทึกรายงาน'
  } finally {
    isSubmitting.value = false
  }
}

// Delete Report
const reportToDelete = ref<string | null>(null)
const isDeleting = ref(false)

async function confirmDeleteReport() {
  if (!reportToDelete.value) return
  isDeleting.value = true
  try {
    await $fetch(`/api/reports/${reportToDelete.value}`, { method: 'DELETE' })
    await refreshWritten()
    reportToDelete.value = null
  } catch (err) {
    console.error('Failed to delete report:', err)
  } finally {
    isDeleting.value = false
  }
}

const timeAgo = (iso: string) => _timeAgo(iso, locale.value)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- Header with Title & Main Tabs -->
    <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('nav.reports') }}</h1>
        <p class="mt-0.5 text-xs text-text-muted">{{ t('reports.subtitle') }}</p>
      </div>

      <!-- Dual Tab Switcher -->
      <div class="flex items-center gap-1 border border-border bg-surface p-1">
        <button
          type="button"
          class="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition"
          :class="activeTab === 'analytics' ? 'bg-primary text-primary-fg shadow-xs' : 'text-text-muted hover:text-text'"
          @click="activeTab = 'analytics'"
        >
          <AppIcon name="reports" class="h-3.5 w-3.5" />
          {{ t('reports.tabAnalytics') }}
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition"
          :class="activeTab === 'written' ? 'bg-primary text-primary-fg shadow-xs' : 'text-text-muted hover:text-text'"
          @click="activeTab = 'written'"
        >
          <AppIcon name="tasks" class="h-3.5 w-3.5" />
          {{ t('reports.tabWritten') }}
          <span
            v-if="writtenReports && writtenReports.length"
            class="px-1.5 py-0.2 text-[10px] font-bold"
            :class="activeTab === 'written' ? 'bg-white/20 text-white' : 'bg-surface-alt text-text-muted'"
          >
            {{ writtenReports.length }}
          </span>
        </button>
      </div>
    </div>

    <!-- ═══════════════════════════════════════════════════════════════════════ -->
    <!-- TAB 1: ANALYTICS & METRICS -->
    <!-- ═══════════════════════════════════════════════════════════════════════ -->
    <div v-if="activeTab === 'analytics'" class="mt-4 space-y-4">
      <!-- Filter Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-3 shadow-card">
        <div class="flex flex-wrap items-center gap-2">
          <!-- Project Filter -->
          <div class="w-44">
            <AppSelect v-model="selectedProject" :options="projectOptions" icon="projects" />
          </div>
          <!-- Date Range Filter -->
          <div class="w-36">
            <AppSelect v-model="range" :options="rangeOptions" icon="calendar" />
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text shadow-card transition hover:bg-surface-alt"
            @click="exportCsv"
          >
            <AppIcon name="reports" class="h-3.5 w-3.5" />
            {{ t('reports.export') }}
          </button>
          <button
            type="button"
            class="border border-border bg-surface p-2 text-text-muted transition hover:bg-surface-alt hover:text-text"
            :title="t('reports.refresh')"
            @click="refreshAnalytics()"
          >
            <AppIcon name="refresh" class="h-3.5 w-3.5" :class="pendingAnalytics ? 'animate-spin' : ''" />
          </button>
        </div>
      </div>

      <p v-if="pendingAnalytics" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

      <div
        v-else-if="allTasks.length === 0"
        class="border border-dashed border-border p-12 text-center text-text-muted"
      >
        <AppIcon name="reports" class="mx-auto mb-2 h-8 w-8 text-text-muted/40" />
        {{ t('reports.empty') }}
      </div>

      <template v-else>
        <!-- Stat Tiles (Unified Single Strip) -->
        <div class="grid grid-cols-2 divide-x divide-y sm:divide-y-0 divide-border border border-border bg-surface sm:grid-cols-4">
          <div
            v-for="tile in tiles"
            :key="tile.key"
            class="p-3 flex flex-col justify-between"
          >
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-text-muted">{{ t(`reports.${tile.key}`) }}</span>
              <span class="grid h-8 w-8 place-items-center" :class="tile.tint">
                <AppIcon :name="tile.icon" class="h-4 w-4" />
              </span>
            </div>
            <div>
              <p class="mt-1 text-xl font-bold tracking-tight text-text">{{ tile.value }}</p>
              <p v-if="hasPrev" class="mt-0.5 flex items-center gap-1 text-[11px]">
                <span :class="tile.delta >= 0 ? 'text-success' : 'text-danger'">
                  {{ tile.delta >= 0 ? '▲ +' : '▼ ' }}{{ tile.delta }}{{ tile.suffix ?? '' }}
                </span>
                <span class="text-text-muted">{{ t('reports.fromPrev') }}</span>
              </p>
            </div>
          </div>
        </div>

        <!-- Middle Row: Status Donut + Priority Breakdown -->
        <div class="grid gap-3 lg:grid-cols-2">
          <!-- Status Donut -->
          <section class="border border-border bg-surface p-4 shadow-card">
            <h2 class="text-sm font-semibold text-text">{{ t('reports.byStatus') }}</h2>
            <div class="mt-4 flex flex-wrap items-center gap-6">
              <div
                class="relative grid h-32 w-32 shrink-0 place-items-center rounded-full"
                :style="{ background: statusDonut }"
              >
                <div class="grid h-20 w-20 place-items-center rounded-full bg-surface text-center">
                  <div>
                    <p class="text-xl font-bold text-text">{{ cur.total }}</p>
                    <p class="text-[10px] text-text-muted">{{ t('reports.totalTasks') }}</p>
                  </div>
                </div>
              </div>
              <ul class="min-w-[10rem] flex-1 space-y-2.5">
                <li v-for="s in STATUS_ORDER" :key="s" class="flex items-center gap-2 text-xs">
                  <span class="h-2 w-2 shrink-0" :style="{ background: STATUS_COLOR[s] }" />
                  <span class="flex-1 text-text">{{ t(`taskStatus.${s}`) }}</span>
                  <span class="font-medium text-text-muted">{{ cur.byStatus[s] }} ({{ statusPct(s) }}%)</span>
                </li>
              </ul>
            </div>
          </section>

          <!-- Priority Breakdown -->
          <section class="border border-border bg-surface p-4 shadow-card">
            <h2 class="text-sm font-semibold text-text">{{ t('reports.byPriority') }}</h2>
            <ul class="mt-4 space-y-3">
              <li v-for="p in PRIORITY_ORDER" :key="p">
                <div class="mb-1 flex items-center gap-2 text-xs">
                  <span class="h-2 w-2 shrink-0" :style="{ background: PRIORITY_COLOR[p] }" />
                  <span class="flex-1 text-text">{{ t(`taskPriority.${p}`) }}</span>
                  <span class="font-medium text-text-muted">{{ cur.byPriority[p] }}</span>
                </div>
                <div class="h-1.5 w-full bg-surface-alt">
                  <div
                    class="h-full transition-all"
                    :style="`width:${(cur.byPriority[p] / priorityMax) * 100}%;background:${PRIORITY_COLOR[p]}`"
                  />
                </div>
              </li>
            </ul>
          </section>
        </div>

        <!-- Bottom Row: Daily Activity Chart + Summary -->
        <div class="grid gap-3 lg:grid-cols-3">
          <!-- Daily Chart -->
          <section class="border border-border bg-surface p-4 shadow-card lg:col-span-2">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <h2 class="text-sm font-semibold text-text">{{ t('reports.dailyReport') }}</h2>
              <div class="flex items-center gap-4 text-[11px]">
                <span class="flex items-center gap-1.5 text-text-muted">
                  <span class="h-2 w-2 bg-primary" />{{ t('reports.seriesCreated') }}
                </span>
                <span class="flex items-center gap-1.5 text-text-muted">
                  <span class="h-2 w-2 bg-success" />{{ t('reports.seriesDone') }}
                </span>
              </div>
            </div>

            <div class="mt-4 flex gap-2.5">
              <div class="flex h-44 flex-col justify-between text-right text-[10px] leading-none text-text-muted">
                <span>{{ chart.dailyMax }}</span>
                <span>{{ Math.round(chart.dailyMax / 2) }}</span>
                <span>0</span>
              </div>
              <div class="relative h-44 flex-1">
                <div class="pointer-events-none absolute inset-0 flex flex-col justify-between">
                  <span class="border-t border-dashed border-border/60" />
                  <span class="border-t border-dashed border-border/60" />
                  <span class="border-t border-border" />
                </div>
                <div class="relative flex h-full items-end gap-0.5">
                  <div
                    v-for="day in chart.days"
                    :key="day.key"
                    class="group flex h-full flex-1 flex-col items-center justify-end"
                  >
                    <div class="flex w-full flex-1 items-end justify-center gap-0.5 pb-px">
                      <div
                        class="w-[44%] max-w-[16px] bg-primary transition group-hover:opacity-75"
                        :style="`height:${(day.created / chart.dailyMax) * 100}%`"
                        :title="`${dayShort(day.date)} · ${t('reports.seriesCreated')}: ${day.created}`"
                      />
                      <div
                        class="w-[44%] max-w-[16px] bg-success transition group-hover:opacity-75"
                        :style="`height:${(day.done / chart.dailyMax) * 100}%`"
                        :title="`${dayShort(day.date)} · ${t('reports.seriesDone')}: ${day.done}`"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="mt-1.5 flex gap-0.5 pl-6">
              <div v-for="(day, i) in chart.days" :key="`l-${day.key}`" class="flex-1 text-center">
                <span v-if="i % chart.step === 0 || i === chart.days.length - 1" class="text-[9px] text-text-muted">
                  {{ dayShort(day.date) }}
                </span>
              </div>
            </div>
          </section>

          <!-- Overall Summary -->
          <section class="flex flex-col justify-between border border-border bg-surface p-4 shadow-card">
            <div>
              <h2 class="text-sm font-semibold text-text">{{ t('reports.summaryTitle') }}</h2>
              <ul class="mt-3.5 space-y-2.5 text-xs">
                <li class="flex items-center gap-2">
                  <span class="grid h-6 w-6 place-items-center bg-primary/10 text-primary"><AppIcon name="tasks" class="h-3.5 w-3.5" /></span>
                  <span class="flex-1 text-text-muted">{{ t('reports.created') }}</span>
                  <span class="font-bold text-text">{{ cur.total }}</span>
                </li>
                <li class="flex items-center gap-2">
                  <span class="grid h-6 w-6 place-items-center bg-success/10 text-success"><AppIcon name="check" class="h-3.5 w-3.5" /></span>
                  <span class="flex-1 text-text-muted">{{ t('taskStatus.done') }}</span>
                  <span class="font-bold text-text">{{ cur.done }}</span>
                </li>
                <li class="flex items-center gap-2">
                  <span class="grid h-6 w-6 place-items-center bg-info/10 text-info"><AppIcon name="activity" class="h-3.5 w-3.5" /></span>
                  <span class="flex-1 text-text-muted">{{ t('taskStatus.in_progress') }}</span>
                  <span class="font-bold text-text">{{ cur.byStatus.in_progress }}</span>
                </li>
                <li class="flex items-center gap-2">
                  <span class="grid h-6 w-6 place-items-center bg-danger/10 text-danger"><AppIcon name="clock" class="h-3.5 w-3.5" /></span>
                  <span class="flex-1 text-text-muted">{{ t('reports.overdue') }}</span>
                  <span class="font-bold text-text">{{ cur.overdue }}</span>
                </li>
              </ul>
            </div>

            <div class="mt-4 border-t border-border pt-3 text-[11px] text-text-muted">
              <span>{{ t('reports.lastUpdated') }}: {{ analyticsData ? formatDateTime(analyticsData.fetchedAt) : '' }}</span>
            </div>
          </section>
        </div>
      </template>
    </div>

    <!-- ═══════════════════════════════════════════════════════════════════════ -->
    <!-- TAB 2: WRITTEN STATUS REPORTS (ทีมอัปเดตงาน) -->
    <!-- ═══════════════════════════════════════════════════════════════════════ -->
    <div v-else-if="activeTab === 'written'" class="mt-4 space-y-4">
      <!-- Action & Filter Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-3 shadow-card">
        <div class="flex flex-1 flex-wrap items-center gap-2">
          <!-- Search input -->
          <div class="relative min-w-[12rem] flex-1 sm:max-w-xs">
            <AppIcon name="search" class="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              v-model="writtenSearch"
              type="text"
              :placeholder="t('reports.searchReports')"
              class="h-8.5 w-full border border-border bg-surface pl-8 pr-3 text-xs text-text placeholder-text-muted/60 focus:border-primary focus:outline-hidden"
            />
          </div>

          <!-- Type filter -->
          <div class="w-36">
            <AppSelect v-model="writtenTypeFilter" :options="writtenTypeOptions" icon="tasks" />
          </div>

          <!-- Project filter -->
          <div class="w-44">
            <AppSelect v-model="writtenProjectFilter" :options="projectOptions" icon="projects" />
          </div>
        </div>

        <!-- + New Report Button -->
        <button
          type="button"
          class="inline-flex items-center gap-1.5 border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90"
          @click="openNewReportModal"
        >
          <AppIcon name="plus" class="h-3.5 w-3.5" />
          {{ t('reports.newReport') }}
        </button>
      </div>

      <!-- Loading / Empty -->
      <p v-if="pendingWritten" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

      <div
        v-else-if="filteredWrittenReports.length === 0"
        class="border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
      >
        <AppIcon name="tasks" class="mx-auto mb-2 h-8 w-8 text-text-muted/40" />
        <p class="font-semibold text-text">{{ t('reports.writtenEmpty') }}</p>
        <p class="mt-1 text-xs text-text-muted">{{ t('reports.writtenEmptySub') }}</p>
        <button
          type="button"
          class="mt-4 inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90"
          @click="openNewReportModal"
        >
          <AppIcon name="plus" class="h-3.5 w-3.5" />
          {{ t('reports.newReport') }}
        </button>
      </div>

      <!-- Feed of Written Reports -->
      <div v-else class="space-y-3.5">
        <article
          v-for="rep in filteredWrittenReports"
          :key="rep.id"
          class="border border-border bg-surface p-4 shadow-card transition hover:border-primary/40"
        >
          <!-- Report Header -->
          <div class="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
            <div class="flex items-center gap-2.5">
              <AppAvatar :src="rep.authorAvatar" :name="rep.authorName" size="h-7 w-7" />
              <div>
                <p class="text-xs font-semibold text-text">{{ rep.authorName }}</p>
                <p class="text-[10px] text-text-muted">{{ timeAgo(rep.createdAt) }} · {{ formatDateTime(rep.createdAt) }}</p>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <!-- Type Badge -->
              <span
                class="border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                :class="TYPE_BADGE_STYLE[rep.type]?.class || 'bg-surface-alt text-text-muted border-border'"
              >
                {{ t(TYPE_BADGE_STYLE[rep.type]?.label || 'reports.typeWeekly') }}
              </span>

              <!-- Project Tag -->
              <span
                v-if="rep.projectName"
                class="inline-flex items-center gap-1 border border-border bg-surface-alt px-2 py-0.5 text-[10px] text-text"
              >
                <AppIcon name="projects" class="h-3 w-3 text-text-muted" />
                {{ rep.projectName }}
              </span>

              <!-- Delete Button -->
              <button
                type="button"
                class="p-1 text-text-muted transition hover:bg-danger/10 hover:text-danger"
                :title="t('reports.deleteReport')"
                @click="reportToDelete = rep.id"
              >
                <AppIcon name="trash" class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <!-- Report Title -->
          <h3 class="mt-3 text-sm font-bold text-text">{{ rep.title }}</h3>

          <!-- 3-Column Structured Breakdown -->
          <div class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <!-- Accomplishments (Done) -->
            <div class="border-l-2 border-success bg-success/5 p-2.5">
              <p class="text-[11px] font-bold uppercase tracking-wider text-success">
                ✓ {{ t('reports.accomplishments') }}
              </p>
              <div class="mt-1 whitespace-pre-line text-xs leading-relaxed text-text">
                {{ rep.accomplishments }}
              </div>
            </div>

            <!-- Next Steps (Planned) -->
            <div class="border-l-2 border-primary bg-primary/5 p-2.5">
              <p class="text-[11px] font-bold uppercase tracking-wider text-primary">
                → {{ t('reports.nextSteps') }}
              </p>
              <div class="mt-1 whitespace-pre-line text-xs leading-relaxed text-text">
                {{ rep.nextSteps || '—' }}
              </div>
            </div>

            <!-- Blockers & Risks -->
            <div
              class="border-l-2 p-2.5 sm:col-span-2 lg:col-span-1"
              :class="rep.blockers ? 'border-danger bg-danger/5' : 'border-border bg-surface-alt/40'"
            >
              <p
                class="text-[11px] font-bold uppercase tracking-wider"
                :class="rep.blockers ? 'text-danger' : 'text-text-muted'"
              >
                ⚠ {{ t('reports.blockers') }}
              </p>
              <div
                class="mt-1 whitespace-pre-line text-xs leading-relaxed"
                :class="rep.blockers ? 'text-danger font-medium' : 'text-text-muted'"
              >
                {{ rep.blockers || 'ไม่มีปัญหาติดขัด (No blockers)' }}
              </div>
            </div>
          </div>

          <!-- Optional Notes -->
          <div v-if="rep.notes" class="mt-2.5 border-t border-border/60 pt-2 text-xs text-text-muted">
            <span class="font-semibold text-text">{{ t('reports.notes') }}:</span> {{ rep.notes }}
          </div>
        </article>
      </div>
    </div>

    <!-- ═══════════════════════════════════════════════════════════════════════ -->
    <!-- NEW REPORT MODAL -->
    <!-- ═══════════════════════════════════════════════════════════════════════ -->
    <AppModal :show="isModalOpen" max-width="max-w-2xl" @close="isModalOpen = false">
      <div class="p-1">
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-7 w-7 place-items-center bg-primary/10 text-primary">
              <AppIcon name="tasks" class="h-4 w-4" />
            </span>
            <h2 class="text-base font-bold text-text">{{ t('reports.newReport') }}</h2>
          </div>
          <button
            type="button"
            class="p-1 text-text-muted transition hover:text-text"
            @click="isModalOpen = false"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <form class="mt-4 space-y-3.5" @submit.prevent="submitNewReport">
          <!-- Error banner -->
          <div v-if="formError" class="border border-danger/30 bg-danger/10 p-2.5 text-xs text-danger">
            {{ formError }}
          </div>

          <!-- Title -->
          <div>
            <label class="block text-xs font-semibold text-text">
              {{ t('reports.reportTitle') }} <span class="text-danger">*</span>
            </label>
            <input
              v-model="reportForm.title"
              type="text"
              required
              :placeholder="t('reports.reportTitlePlaceholder')"
              class="mt-1 h-9 w-full border border-border bg-surface px-3 text-xs text-text placeholder-text-muted/60 focus:border-primary focus:outline-hidden"
            />
          </div>

          <!-- Grid: Type & Project -->
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="block text-xs font-semibold text-text">{{ t('reports.filterType') }}</label>
              <div class="mt-1">
                <AppSelect
                  v-model="reportForm.type"
                  :options="[
                    { value: 'weekly', label: t('reports.typeWeekly') },
                    { value: 'daily', label: t('reports.typeDaily') },
                    { value: 'project', label: t('reports.typeProject') },
                    { value: 'incident', label: t('reports.typeIncident') }
                  ]"
                  icon="tasks"
                />
              </div>
            </div>

            <div>
              <label class="block text-xs font-semibold text-text">{{ t('reports.filterProject') }}</label>
              <div class="mt-1">
                <AppSelect
                  v-model="reportForm.projectId"
                  :options="projectOptions"
                  icon="projects"
                />
              </div>
            </div>
          </div>

          <!-- Section 1: Accomplishments -->
          <div>
            <label class="block text-xs font-semibold text-text">
              ✓ {{ t('reports.accomplishments') }} <span class="text-danger">*</span>
            </label>
            <textarea
              v-model="reportForm.accomplishments"
              required
              rows="3"
              :placeholder="t('reports.accomplishmentsPlaceholder')"
              class="mt-1 w-full border border-border bg-surface p-2.5 text-xs text-text placeholder-text-muted/60 focus:border-primary focus:outline-hidden"
            />
          </div>

          <!-- Section 2: Next Steps -->
          <div>
            <label class="block text-xs font-semibold text-text">
              → {{ t('reports.nextSteps') }}
            </label>
            <textarea
              v-model="reportForm.nextSteps"
              rows="2"
              :placeholder="t('reports.nextStepsPlaceholder')"
              class="mt-1 w-full border border-border bg-surface p-2.5 text-xs text-text placeholder-text-muted/60 focus:border-primary focus:outline-hidden"
            />
          </div>

          <!-- Section 3: Blockers & Risks -->
          <div>
            <label class="block text-xs font-semibold text-text">
              ⚠ {{ t('reports.blockers') }}
            </label>
            <textarea
              v-model="reportForm.blockers"
              rows="2"
              :placeholder="t('reports.blockersPlaceholder')"
              class="mt-1 w-full border border-border bg-surface p-2.5 text-xs text-text placeholder-text-muted/60 focus:border-primary focus:outline-hidden"
            />
          </div>

          <!-- Section 4: Notes -->
          <div>
            <label class="block text-xs font-semibold text-text">
              {{ t('reports.notes') }}
            </label>
            <input
              v-model="reportForm.notes"
              type="text"
              :placeholder="t('reports.notesPlaceholder')"
              class="mt-1 h-8 w-full border border-border bg-surface px-3 text-xs text-text placeholder-text-muted/60 focus:border-primary focus:outline-hidden"
            />
          </div>

          <!-- Footer Actions -->
          <div class="flex items-center justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border px-3.5 py-1.5 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
              @click="isModalOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="isSubmitting"
              class="inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-1.5 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90 disabled:opacity-60"
            >
              <AppIcon name="check" class="h-3.5 w-3.5" :class="isSubmitting ? 'animate-spin' : ''" />
              {{ isSubmitting ? t('common.loading') : t('reports.publishReport') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>

    <!-- Delete Confirmation Modal -->
    <AppModal :show="!!reportToDelete" max-width="max-w-sm" @close="reportToDelete = null">
      <div v-if="reportToDelete" class="text-center">
        <span class="mx-auto grid h-12 w-12 place-items-center bg-danger/10 text-danger">
          <AppIcon name="trash" class="h-6 w-6" />
        </span>
        <h3 class="mt-3 text-sm font-bold text-text">{{ t('reports.deleteReport') }}</h3>
        <p class="mt-1 text-xs text-text-muted">{{ t('reports.deleteConfirm') }}</p>

        <div class="mt-4 flex gap-2">
          <button
            type="button"
            class="flex-1 border border-border px-3 py-1.5 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
            @click="reportToDelete = null"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            type="button"
            :disabled="isDeleting"
            class="flex-1 border border-danger bg-danger px-3 py-1.5 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90 disabled:opacity-60"
            @click="confirmDeleteReport"
          >
            {{ isDeleting ? t('common.loading') : t('reports.deleteReport') }}
          </button>
        </div>
      </div>
    </AppModal>
  </div>
</template>
