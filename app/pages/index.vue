<script setup lang="ts">
import { calcPct, formatDate as _formatDate, getDueStatus, timeAgo as _timeAgo } from '~/utils/dates'
import type { DueStatus } from '~/utils/dates'
import { isTaskStatus, type TaskStatus } from '~/utils/tasks'

type TaskBucket = 'done' | 'in_progress' | 'pending' | 'due_soon' | 'overdue'

const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const router = useRouter()

interface DashboardProject {
  id: string
  name: string
  workspaceName: string
  total: number
  done: number
  overdue: number
  pct: number
}

interface BacklogTask {
  id: string
  title: string
  status: TaskStatus
  priority: string
  due_date: string | null
  projectName: string
  dueStatus: DueStatus
}

interface DashboardActivity {
  id: string
  at: string
  actor: string | null
  avatar: string | null
  verbKey: string
  title: string
  taskId: string | null
  link: string
}

const { data, pending, refresh } = await useAsyncData(
  'dashboard',
  async () => {
    const { data: auth } = await supabase.auth.getUser()
    const uid = auth.user?.id ?? ''
    const name =
      (uid
        ? (
            await supabase
              .from('user_profiles')
              .select('display_name')
              .eq('id', uid)
              .single()
          ).data?.display_name
        : null) ||
      auth.user?.email?.split('@')[0] ||
      'there'

    const [
      myWs,
      projectsCount,
      membersCount,
      tasksRes,
      dueSoonRes,
      recentProjectsRes,
      myOpenTasksRes,
      actLogsRes
    ] = await Promise.all([
      supabase
        .from('workspace_members')
        .select('workspace_id', { count: 'exact', head: true })
        .eq('user_id', uid),
      supabase.from('projects').select('id', { count: 'exact', head: true }),
      supabase.from('workspace_members').select('user_id', { count: 'exact', head: true }),
      supabase.from('tasks').select('project_id, status, due_date, created_at'),
      supabase
        .from('tasks')
        .select('id, title, due_date, status, project:projects (name)')
        .neq('status', 'done')
        .not('due_date', 'is', null)
        .order('due_date', { ascending: true })
        .limit(10),
      supabase
        .from('projects')
        .select('id, name, created_at, workspace:workspaces (name)')
        .order('created_at', { ascending: false })
        .limit(12),
      uid
        ? supabase
            .from('tasks')
            .select('id, title, status, priority, due_date, project:projects (name)')
            .eq('assignee_id', uid)
            .neq('status', 'done')
            .order('due_date', { ascending: true, nullsFirst: false })
            .limit(12)
        : Promise.resolve({ data: [] as any[], error: null }),
      supabase
        .from('activity_logs')
        .select(
          'id, action, entity_type, entity_id, title, created_at, actor:user_profiles!activity_logs_actor_id_fkey (display_name, avatar_url)'
        )
        .order('created_at', { ascending: false })
        .limit(8)
    ])

    const now = new Date()
    const buckets: Record<TaskBucket, number> = {
      done: 0,
      in_progress: 0,
      pending: 0,
      due_soon: 0,
      overdue: 0
    }
    const monthCount: Record<string, number> = {}
    const projectStats = new Map<string, { total: number; done: number; overdue: number }>()

    for (const row of tasksRes.data ?? []) {
      const ps = projectStats.get(row.project_id) ?? { total: 0, done: 0, overdue: 0 }
      ps.total++
      if (row.status === 'done') {
        buckets.done++
        ps.done++
      } else {
        const due = getDueStatus(row.due_date, now, false)
        if (due === 'overdue') {
          buckets.overdue++
          ps.overdue++
        } else if (due === 'due-soon') buckets.due_soon++
        else if (row.status === 'in_progress') buckets.in_progress++
        else buckets.pending++
      }
      projectStats.set(row.project_id, ps)

      const d = new Date(row.created_at)
      const key = `${d.getFullYear()}-${d.getMonth()}`
      monthCount[key] = (monthCount[key] ?? 0) + 1
    }

    // Project progress list (recent projects enriched with completion %)
    const projectProgress: DashboardProject[] = (recentProjectsRes.data ?? []).map((p: any) => {
      const st = projectStats.get(p.id) ?? { total: 0, done: 0, overdue: 0 }
      return {
        id: p.id,
        name: p.name,
        workspaceName: p.workspace?.name ?? '',
        total: st.total,
        done: st.done,
        overdue: st.overdue,
        pct: calcPct(st.done, st.total)
      }
    })

    // My backlog & overdue tasks (overdue first, then due soon, then upcoming)
    const DUE_ORDER: Record<DueStatus, number> = {
      overdue: 0,
      'due-soon': 1,
      upcoming: 2,
      none: 3
    }
    const myBacklog: BacklogTask[] = (myOpenTasksRes.data ?? [])
      .map((tk: any) => {
        const status = isTaskStatus(tk.status) ? tk.status : 'todo'
        return {
          id: tk.id,
          title: tk.title,
          status,
          priority: tk.priority ?? 'medium',
          due_date: tk.due_date ?? null,
          projectName: tk.project?.name ?? '',
          dueStatus: getDueStatus(tk.due_date, now, false)
        }
      })
      .sort((a, b) => {
        const diff = DUE_ORDER[a.dueStatus] - DUE_ORDER[b.dueStatus]
        if (diff !== 0) return diff
        if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date)
        return a.due_date ? -1 : 1
      })

    // Recent activity from activity_logs (with fallback if table not migrated yet)
    let activity: DashboardActivity[] = []
    if (!actLogsRes.error && actLogsRes.data) {
      activity = (actLogsRes.data as any[]).map((row) => ({
        id: row.id,
        at: row.created_at,
        actor: row.actor?.display_name ?? null,
        avatar: row.actor?.avatar_url ?? null,
        verbKey: `activity.actions.${row.action}`,
        title: row.title || '—',
        taskId: row.entity_type === 'task' ? row.entity_id : null,
        link:
          row.entity_type === 'project' && row.entity_id
            ? `/projects/${row.entity_id}`
            : row.entity_type === 'member'
              ? '/members'
              : row.entity_id
                ? `/tasks/${row.entity_id}`
                : '/activity'
      }))
    } else {
      const [actTasksRes, actProjectsRes] = await Promise.all([
        supabase
          .from('tasks')
          .select(
            'id, title, created_at, creator:user_profiles!tasks_created_by_fkey (display_name, avatar_url)'
          )
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('projects')
          .select(
            'id, name, created_at, creator:user_profiles!projects_created_by_fkey (display_name, avatar_url)'
          )
          .order('created_at', { ascending: false })
          .limit(6)
      ])
      activity = [
        ...(actTasksRes.data ?? []).map((tk: any) => ({
          id: `t-${tk.id}`,
          at: tk.created_at,
          actor: tk.creator?.display_name ?? null,
          avatar: tk.creator?.avatar_url ?? null,
          verbKey: 'activity.createdTask',
          title: tk.title,
          taskId: tk.id,
          link: `/tasks/${tk.id}`
        })),
        ...(actProjectsRes.data ?? []).map((p: any) => ({
          id: `p-${p.id}`,
          at: p.created_at,
          actor: p.creator?.display_name ?? null,
          avatar: p.creator?.avatar_url ?? null,
          verbKey: 'activity.createdProject',
          title: p.name,
          taskId: null,
          link: `/projects/${p.id}`
        }))
      ]
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 8)
    }

    return {
      name,
      counts: {
        workspaces: myWs.count ?? 0,
        projects: projectsCount.count ?? 0,
        tasks: (tasksRes.data ?? []).length,
        members: membersCount.count ?? 0
      },
      buckets,
      monthCount,
      dueSoon: (dueSoonRes.data ?? []).map((tk: any) => ({
        ...tk,
        status: isTaskStatus(tk.status) ? tk.status : 'todo'
      })),
      projectProgress,
      myBacklog,
      activity
    }
  },
  { lazy: true }
)

const today = computed(() =>
  new Date().toLocaleDateString(locale.value, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
)

const stats = computed(() => [
  { key: 'workspaces', icon: 'workspace', value: data.value?.counts.workspaces ?? 0, tint: 'bg-primary/10 text-primary', to: '/workspaces' },
  { key: 'projects', icon: 'projects', value: data.value?.counts.projects ?? 0, tint: 'bg-success/10 text-success', to: '/projects' },
  { key: 'tasks', icon: 'tasks', value: data.value?.counts.tasks ?? 0, tint: 'bg-warning/10 text-warning', to: '/my-tasks' },
  { key: 'members', icon: 'members', value: data.value?.counts.members ?? 0, tint: 'bg-brand-accent/10 text-brand-accent', to: '/members' }
] as const)

// --- donut (5 buckets) ---
const BUCKET_META: { key: TaskBucket; color: string; label: string }[] = [
  { key: 'done', color: 'var(--tf-color-success)', label: 'taskStatus.done' },
  { key: 'in_progress', color: 'var(--tf-color-primary)', label: 'taskStatus.in_progress' },
  { key: 'pending', color: 'var(--tf-color-status-pending)', label: 'dashboard.pending' },
  { key: 'due_soon', color: 'var(--tf-color-status-duesoon)', label: 'dashboard.dueSoon' },
  { key: 'overdue', color: 'var(--tf-color-danger)', label: 'dashboard.overdue' }
]

function bucketTotal() {
  const b = data.value?.buckets
  return b ? BUCKET_META.reduce((s, m) => s + b[m.key], 0) : 0
}

const donut = computed(() => {
  const b = data.value?.buckets
  const total = bucketTotal()
  if (!b || total === 0) return { style: 'background: var(--tf-color-surface-alt);', total: 0 }
  let acc = 0
  const stops = BUCKET_META.filter((m) => b[m.key] > 0).map((m) => {
    const start = (acc / total) * 100
    acc += b[m.key]
    const end = (acc / total) * 100
    return `${m.color} ${start}% ${end}%`
  })
  return { style: `background: conic-gradient(${stops.join(', ')});`, total }
})

function bucketPct(key: TaskBucket) {
  const b = data.value?.buckets
  const total = bucketTotal()
  return total ? Math.round((b![key] / total) * 100) : 0
}

// --- monthly line chart (last 8 months) ---
const CHART_W = 320
const CHART_H = 110
const PAD = 8

const monthly = computed(() => {
  const mc = data.value?.monthCount ?? {}
  const now = new Date()
  const out: { label: string; count: number }[] = []
  for (let i = 7; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    out.push({
      label: d.toLocaleDateString(locale.value, { month: 'short' }),
      count: mc[`${d.getFullYear()}-${d.getMonth()}`] ?? 0
    })
  }
  return out
})

const chartPoints = computed(() => {
  const m = monthly.value
  const max = Math.max(1, ...m.map((d) => d.count))
  const innerW = CHART_W - PAD * 2
  const innerH = CHART_H - PAD * 2
  const stepX = innerW / Math.max(1, m.length - 1)
  return m.map((d, i) => ({
    ...d,
    x: PAD + i * stepX,
    y: PAD + innerH * (1 - d.count / max)
  }))
})

const linePath = computed(() =>
  chartPoints.value.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
)
const areaPath = computed(() => {
  const pts = chartPoints.value
  if (!pts.length) return ''
  const bottom = CHART_H - PAD
  const mid = pts.map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  return `M${pts[0].x.toFixed(1)} ${bottom} ${mid} L${pts[pts.length - 1].x.toFixed(1)} ${bottom} Z`
})

const myOverdueCount = computed(
  () => (data.value?.myBacklog ?? []).filter((tk) => tk.dueStatus === 'overdue').length
)

const formatDate = (iso?: string | null) => _formatDate(iso, locale.value)
const timeAgo = (iso?: string | null) => _timeAgo(iso, locale.value)

const DUE_CLASSES: Record<DueStatus, string> = {
  overdue: 'text-danger font-semibold',
  'due-soon': 'text-warning font-semibold',
  upcoming: 'text-text-muted',
  none: 'text-text-muted'
}

const STATUS_COLOR: Record<TaskStatus, string> = {
  done: 'var(--tf-color-success)',
  in_progress: 'var(--tf-color-primary)',
  todo: 'var(--tf-color-status-pending)'
}

const taskModal = useTaskModal()
watch(taskModal.refreshTrigger, () => refresh())

function openActivity(item: DashboardActivity) {
  if (item.taskId) taskModal.open(item.taskId)
  else router.push(item.link)
}
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- Header -->
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 class="text-xl font-bold text-text sm:text-2xl">{{ t('nav.dashboard') }}</h1>
        <p class="text-xs text-text-muted sm:text-sm">{{ t('dashboard.welcome') }}</p>
      </div>
      <p class="text-xs text-text-muted sm:text-sm">{{ today }}</p>
    </div>

    <!-- Stat cards -->
    <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <NuxtLink
        v-for="stat in stats"
        :key="stat.key"
        :to="stat.to"
        class="group flex items-center justify-between border border-border bg-surface p-3.5 shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/50 hover:bg-surface-alt/40"
      >
        <div class="flex min-w-0 items-center gap-3">
          <div class="grid h-10 w-10 shrink-0 place-items-center" :class="stat.tint">
            <AppIcon :name="stat.icon" class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-xs text-text-muted">{{ t(`dashboard.stats.${stat.key}`) }}</p>
            <p class="text-xl font-bold text-text transition-colors group-hover:text-primary">{{ stat.value }}</p>
          </div>
        </div>
        <AppIcon name="chevron-right" class="h-4 w-4 shrink-0 text-text-muted/40 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary" />
      </NuxtLink>
    </div>

    <!-- Task overview + monthly line chart -->
    <div class="mt-3.5 grid gap-3 lg:grid-cols-2">
      <section class="border border-border bg-surface p-4 shadow-card">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.taskOverview') }}</h2>
          <NuxtLink to="/projects" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            <span>{{ t('dashboard.viewAll') }}</span>
            <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
          </NuxtLink>
        </div>
        <div class="mt-4 flex flex-col items-center gap-5 sm:flex-row">
          <NuxtLink
            to="/projects"
            class="group relative grid h-32 w-32 shrink-0 place-items-center rounded-full transition-transform hover:scale-105"
            :style="donut.style"
            :title="t('dashboard.taskOverview')"
          >
            <div class="grid h-20 w-20 place-items-center rounded-full bg-surface text-center shadow-xs transition group-hover:bg-surface-alt">
              <div>
                <p class="text-xl font-bold text-text group-hover:text-primary">{{ donut.total }}</p>
                <p class="text-[11px] text-text-muted">{{ t('dashboard.stats.tasks') }}</p>
              </div>
            </div>
          </NuxtLink>
          <ul class="w-full flex-1 space-y-1">
            <li v-for="m in BUCKET_META" :key="m.key">
              <NuxtLink
                to="/projects"
                class="group flex items-center gap-2.5 px-2 py-1 text-xs transition-colors hover:bg-surface-alt"
              >
                <span class="h-2.5 w-2.5 shrink-0" :style="`background:${m.color}`" />
                <span class="flex-1 text-text transition-colors group-hover:text-primary">{{ t(m.label) }}</span>
                <span class="font-semibold text-text">{{ data?.buckets[m.key] ?? 0 }}</span>
                <span class="w-10 text-right text-text-muted">{{ bucketPct(m.key) }}%</span>
                <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 transition-colors group-hover:text-primary" />
              </NuxtLink>
            </li>
          </ul>
        </div>
      </section>

      <section class="border border-border bg-surface p-4 shadow-card">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.monthlyTasks') }}</h2>
          <NuxtLink to="/reports" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            <span>{{ t('dashboard.viewAll') }}</span>
            <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
          </NuxtLink>
        </div>
        <NuxtLink to="/reports" class="group mt-3 block text-primary transition-opacity hover:opacity-90">
          <svg :viewBox="`0 0 ${CHART_W} ${CHART_H}`" class="h-32 w-full overflow-visible">
            <path :d="areaPath" fill="currentColor" fill-opacity="0.10" />
            <path
              :d="linePath"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="square"
              stroke-linejoin="miter"
            />
            <rect
              v-for="p in chartPoints"
              :key="p.label"
              :x="p.x - 3"
              :y="p.y - 3"
              width="6"
              height="6"
              fill="var(--tf-color-surface)"
              stroke="currentColor"
              stroke-width="2"
            />
          </svg>
          <div class="mt-2 flex justify-between px-1 text-[10px] text-text-muted">
            <span v-for="p in chartPoints" :key="p.label">{{ p.label }}</span>
          </div>
        </NuxtLink>
      </section>
    </div>

    <!-- Project Progress + My Backlog & Overdue -->
    <div class="mt-3.5 grid gap-3 lg:grid-cols-2">
      <!-- Project Progress -->
      <section class="flex flex-col justify-between border border-border bg-surface p-4 shadow-card">
        <div>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.projectProgress') }}</h2>
            <NuxtLink to="/projects" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <span>{{ t('dashboard.viewAll') }}</span>
              <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
            </NuxtLink>
          </div>
          <p v-if="pending && !data" class="mt-3 text-xs text-text-muted">{{ t('common.loading') }}</p>
          <p
            v-else-if="!data || data.projectProgress.length === 0"
            class="mt-3 border border-dashed border-border p-4 text-center text-xs text-text-muted"
          >
            {{ t('dashboard.noProjects') }}
          </p>
          <ul v-else class="mt-3 space-y-2.5">
            <li v-for="p in data.projectProgress.slice(0, 4)" :key="p.id">
              <NuxtLink
                :to="`/projects/${p.id}`"
                class="group block border border-border/70 bg-surface-alt/20 p-2.5 transition hover:border-primary/60 hover:bg-surface-alt/40"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <p class="truncate text-xs font-semibold text-text group-hover:text-primary">{{ p.name }}</p>
                    <p class="truncate text-[11px] text-text-muted">{{ p.workspaceName }}</p>
                  </div>
                  <div class="flex shrink-0 items-center gap-2 text-[11px]">
                    <span
                      v-if="p.overdue > 0"
                      class="border border-danger/30 bg-danger/10 px-1.5 py-0.2 text-[10px] font-semibold text-danger"
                    >
                      {{ p.overdue }} {{ t('dashboard.overdue') }}
                    </span>
                    <span class="font-bold text-primary">{{ p.pct }}%</span>
                  </div>
                </div>
                <div class="mt-2 h-1.5 w-full overflow-hidden bg-surface-alt">
                  <div
                    class="h-full transition-all"
                    :class="p.pct === 100 ? 'bg-success' : 'bg-primary'"
                    :style="{ width: `${p.pct}%` }"
                  />
                </div>
                <p class="mt-1 text-[10px] text-text-muted">
                  {{ p.done }}/{{ p.total }} {{ t('workspace.tasks') }} · {{ p.total - p.done }} {{ t('dashboard.remaining') }}
                </p>
              </NuxtLink>
            </li>
          </ul>
        </div>
      </section>

      <!-- My Backlog & Overdue Tasks -->
      <section class="flex flex-col justify-between border border-border bg-surface p-4 shadow-card">
        <div>
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.myBacklog') }}</h2>
              <span
                v-if="myOverdueCount > 0"
                class="border border-danger/30 bg-danger/10 px-1.5 py-0.2 text-[10px] font-bold text-danger"
              >
                {{ myOverdueCount }} {{ t('dashboard.overdue') }}
              </span>
            </div>
            <NuxtLink to="/my-tasks" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <span>{{ t('dashboard.viewAll') }}</span>
              <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
            </NuxtLink>
          </div>
          <p v-if="pending && !data" class="mt-3 text-xs text-text-muted">{{ t('common.loading') }}</p>
          <p
            v-else-if="!data || data.myBacklog.length === 0"
            class="mt-3 border border-dashed border-border p-4 text-center text-xs text-text-muted"
          >
            {{ t('dashboard.noMyTasks') }}
          </p>
          <ul v-else class="mt-3 space-y-1.5">
            <li v-for="tk in data.myBacklog.slice(0, 5)" :key="tk.id">
              <button
                type="button"
                class="group flex w-full items-center gap-2.5 border border-border/60 bg-surface-alt/20 px-2.5 py-2 text-left transition hover:border-primary/50 hover:bg-surface-alt/50"
                @click="taskModal.open(tk.id)"
              >
                <span class="h-2 w-2 shrink-0" :style="`background:${STATUS_COLOR[tk.status]}`" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-xs font-medium text-text group-hover:text-primary">{{ tk.title }}</span>
                  <span class="block truncate text-[11px] text-text-muted">
                    {{ tk.projectName }} · {{ t(`taskStatus.${tk.status}`) }}
                  </span>
                </span>
                <span
                  v-if="tk.due_date"
                  class="shrink-0 text-[11px]"
                  :class="DUE_CLASSES[tk.dueStatus]"
                >
                  {{ formatDate(tk.due_date) }}
                </span>
                <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 group-hover:text-primary" />
              </button>
            </li>
          </ul>
        </div>
        <NuxtLink
          v-if="(data?.myBacklog ?? []).length > 5"
          to="/my-tasks"
          class="mt-2.5 flex items-center justify-center gap-1 border-t border-border/60 pt-2 text-xs font-medium text-primary hover:underline"
        >
          <span>{{ t('dashboard.viewAll') }} ({{ data.myBacklog.length }})</span>
          <AppIcon name="chevron-right" class="h-3 w-3" />
        </NuxtLink>
      </section>
    </div>

    <!-- Deadlines + Recent Activity -->
    <div class="mt-3.5 grid gap-3 lg:grid-cols-2">
      <!-- Upcoming deadlines -->
      <section class="flex flex-col justify-between border border-border bg-surface p-4 shadow-card">
        <div>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.deadlines') }}</h2>
            <NuxtLink to="/calendar" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <span>{{ t('dashboard.viewAll') }}</span>
              <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
            </NuxtLink>
          </div>
          <p v-if="pending && !data" class="mt-3 text-xs text-text-muted">{{ t('common.loading') }}</p>
          <p
            v-else-if="!data || data.dueSoon.length === 0"
            class="mt-3 border border-dashed border-border p-4 text-center text-xs text-text-muted"
          >
            {{ t('dashboard.noDueSoon') }}
          </p>
          <ul v-else class="mt-3 space-y-1">
            <li v-for="tk in data.dueSoon.slice(0, 4)" :key="tk.id">
              <button
                type="button"
                class="group flex w-full items-center gap-2.5 px-2 py-1.5 text-left transition-colors hover:bg-surface-alt"
                @click="taskModal.open(tk.id)"
              >
                <span class="h-2 w-2 shrink-0" :style="`background:${STATUS_COLOR[tk.status]}`" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-xs font-medium text-text transition-colors group-hover:text-primary">{{ tk.title }}</span>
                  <span class="block truncate text-[11px] text-text-muted">{{ tk.project?.name }}</span>
                </span>
                <span
                  class="shrink-0 text-[11px]"
                  :class="DUE_CLASSES[getDueStatus(tk.due_date, new Date(), false)]"
                >
                  {{ tk.due_date ? formatDate(tk.due_date) : '' }}
                </span>
                <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 transition-colors group-hover:text-primary" />
              </button>
            </li>
          </ul>
        </div>
        <NuxtLink
          v-if="(data?.dueSoon ?? []).length > 4"
          to="/calendar"
          class="mt-2.5 flex items-center justify-center gap-1 border-t border-border/60 pt-2 text-xs font-medium text-primary hover:underline"
        >
          <span>{{ t('dashboard.viewAll') }} ({{ data.dueSoon.length }})</span>
          <AppIcon name="chevron-right" class="h-3 w-3" />
        </NuxtLink>
      </section>

      <!-- Recent activity -->
      <section class="flex flex-col justify-between border border-border bg-surface p-4 shadow-card">
        <div>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.recentActivity') }}</h2>
            <NuxtLink to="/activity" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <span>{{ t('dashboard.viewAll') }}</span>
              <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
            </NuxtLink>
          </div>
          <p
            v-if="!pending && (!data || data.activity.length === 0)"
            class="mt-3 border border-dashed border-border p-4 text-center text-xs text-text-muted"
          >
            {{ t('activity.empty') }}
          </p>
          <ul v-else class="mt-3 space-y-2">
            <li v-for="item in (data?.activity ?? []).slice(0, 4)" :key="item.id">
              <button
                type="button"
                class="group flex w-full items-start gap-2.5 px-1 py-1 text-left transition-colors hover:bg-surface-alt"
                @click="openActivity(item)"
              >
                <AppAvatar :src="item.avatar" :name="item.actor ?? '?'" size="h-7 w-7" />
                <div class="min-w-0 flex-1">
                  <p class="text-xs text-text">
                    <span class="font-medium transition-colors group-hover:text-primary">{{ item.actor ?? '—' }}</span>
                    <span class="text-text-muted"> {{ t(item.verbKey) }} </span>
                    <span class="font-medium transition-colors group-hover:text-primary">{{ item.title }}</span>
                  </p>
                  <p class="text-[10px] text-text-muted">{{ timeAgo(item.at) }}</p>
                </div>
                <AppIcon name="chevron-right" class="h-3 w-3 shrink-0 self-center text-text-muted/30 transition-colors group-hover:text-primary" />
              </button>
            </li>
          </ul>
        </div>
        <NuxtLink
          v-if="(data?.activity ?? []).length > 4"
          to="/activity"
          class="mt-2.5 flex items-center justify-center gap-1 border-t border-border/60 pt-2 text-xs font-medium text-primary hover:underline"
        >
          <span>{{ t('dashboard.viewAll') }} ({{ data.activity.length }})</span>
          <AppIcon name="chevron-right" class="h-3 w-3" />
        </NuxtLink>
      </section>
    </div>
  </div>
</template>
