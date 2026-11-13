<script setup lang="ts">
import { formatDate as _formatDate, timeAgo as _timeAgo } from '~/utils/dates'
import type { DueStatus } from '~/utils/dates'
import type { TaskStatus } from '~/utils/tasks'

type TaskBucket = 'done' | 'in_progress' | 'pending' | 'due_soon' | 'overdue'

const { t, locale } = useI18n()
const supabase = useSupabaseClient()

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
      recentProjects,
      actTasksRes,
      actProjectsRes
    ] = await Promise.all([
      supabase
        .from('workspace_members')
        .select('workspace_id', { count: 'exact', head: true })
        .eq('user_id', uid),
      supabase.from('projects').select('id', { count: 'exact', head: true }),
      supabase.from('workspace_members').select('user_id', { count: 'exact', head: true }),
      supabase.from('tasks').select('status, due_date, created_at'),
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
        .limit(10),
      supabase
        .from('tasks')
        .select(
          'id, title, created_at, creator:user_profiles!tasks_created_by_fkey (display_name, avatar_url)'
        )
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('projects')
        .select(
          'id, name, created_at, creator:user_profiles!projects_created_by_fkey (display_name, avatar_url)'
        )
        .order('created_at', { ascending: false })
        .limit(10)
    ])

    // Five mutually-exclusive status buckets + tasks-created-per-month map.
    const now = new Date()
    const buckets: Record<TaskBucket, number> = {
      done: 0,
      in_progress: 0,
      pending: 0,
      due_soon: 0,
      overdue: 0
    }
    const monthCount: Record<string, number> = {}
    for (const row of tasksRes.data ?? []) {
      if (row.status === 'done') buckets.done++
      else {
        const due = getDueStatus(row.due_date, now, false)
        if (due === 'overdue') buckets.overdue++
        else if (due === 'due-soon') buckets.due_soon++
        else if (row.status === 'in_progress') buckets.in_progress++
        else buckets.pending++
      }
      const d = new Date(row.created_at)
      const key = `${d.getFullYear()}-${d.getMonth()}`
      monthCount[key] = (monthCount[key] ?? 0) + 1
    }

    // Merge recent tasks + projects into one activity feed.
    const activity = [
      ...(actTasksRes.data ?? []).map((tk) => ({
        id: `t-${tk.id}`,
        at: tk.created_at,
        actor: tk.creator?.display_name ?? null,
        avatar: tk.creator?.avatar_url ?? null,
        verb: 'activity.createdTask',
        title: tk.title,
        link: `/tasks/${tk.id}`
      })),
      ...(actProjectsRes.data ?? []).map((p) => ({
        id: `p-${p.id}`,
        at: p.created_at,
        actor: p.creator?.display_name ?? null,
        avatar: p.creator?.avatar_url ?? null,
        verb: 'activity.createdProject',
        title: p.name,
        link: `/projects/${p.id}`
      }))
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 10)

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
      dueSoon: (dueSoonRes.data ?? []).map((tk) => ({
        ...tk,
        status: isTaskStatus(tk.status) ? tk.status : 'todo'
      })),
      recentProjects: recentProjects.data ?? [],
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
  { key: 'tasks', icon: 'tasks', value: data.value?.counts.tasks ?? 0, tint: 'bg-warning/10 text-warning', to: '/projects' },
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

// --- display helpers ---
const formatDate = (iso?: string | null) => _formatDate(iso, locale.value)
const timeAgo = (iso?: string | null) => _timeAgo(iso, locale.value)

const DUE_CLASSES: Record<DueStatus, string> = {
  overdue: 'text-danger font-medium',
  'due-soon': 'text-warning font-medium',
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

    <!-- Stat cards: all clickable, rectangular, compact -->
    <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <NuxtLink
        v-for="stat in stats"
        :key="stat.key"
        :to="stat.to"
        class="group flex items-center justify-between border border-border bg-surface p-3.5 shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/50 hover:bg-surface-alt/40"
      >
        <div class="flex items-center gap-3 min-w-0">
          <div class="grid h-10 w-10 shrink-0 place-items-center" :class="stat.tint">
            <AppIcon :name="stat.icon" class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-xs text-text-muted">{{ t(`dashboard.stats.${stat.key}`) }}</p>
            <p class="text-xl font-bold text-text group-hover:text-primary transition-colors">{{ stat.value }}</p>
          </div>
        </div>
        <AppIcon name="chevron-right" class="h-4 w-4 shrink-0 text-text-muted/40 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary" />
      </NuxtLink>
    </div>

    <!-- Task overview + monthly line chart -->
    <div class="mt-3.5 grid gap-3 lg:grid-cols-2">
      <!-- Task overview card -->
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
                <span class="flex-1 text-text group-hover:text-primary transition-colors">{{ t(m.label) }}</span>
                <span class="font-semibold text-text">{{ data?.buckets[m.key] ?? 0 }}</span>
                <span class="w-10 text-right text-text-muted">{{ bucketPct(m.key) }}%</span>
                <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 group-hover:text-primary transition-colors" />
              </NuxtLink>
            </li>
          </ul>
        </div>
      </section>

      <!-- Monthly tasks card -->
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

    <!-- Deadlines / recent projects / activity (showing 3-4 items max + view all) -->
    <div class="mt-3.5 grid gap-3 lg:grid-cols-3">
      <!-- Upcoming deadlines -->
      <section class="border border-border bg-surface p-4 shadow-card flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.deadlines') }}</h2>
            <NuxtLink to="/calendar" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <span>{{ t('dashboard.viewAll') }}</span>
              <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
            </NuxtLink>
          </div>
          <p v-if="pending" class="mt-3 text-xs text-text-muted">{{ t('common.loading') }}</p>
          <p
            v-else-if="!data || data.dueSoon.length === 0"
            class="mt-3 border border-dashed border-border p-4 text-center text-xs text-text-muted"
          >
            {{ t('dashboard.noDueSoon') }}
          </p>
          <ul v-else class="mt-3 space-y-1">
            <li v-for="tk in data.dueSoon.slice(0, 3)" :key="tk.id">
              <button
                type="button"
                @click="taskModal.open(tk.id)"
                class="group flex w-full items-center gap-2.5 px-2 py-1.5 text-left transition-colors hover:bg-surface-alt"
              >
                <span class="h-2 w-2 shrink-0" :style="`background:${STATUS_COLOR[tk.status]}`" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-xs font-medium text-text group-hover:text-primary transition-colors">{{ tk.title }}</span>
                  <span class="block truncate text-[11px] text-text-muted">{{ tk.project?.name }}</span>
                </span>
                <span
                  class="shrink-0 text-[11px]"
                  :class="DUE_CLASSES[getDueStatus(tk.due_date, new Date(), false)]"
                >
                  {{ tk.due_date ? formatDate(tk.due_date) : '' }}
                </span>
                <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 group-hover:text-primary transition-colors" />
              </button>
            </li>
          </ul>
        </div>
        <NuxtLink
          v-if="(data?.dueSoon ?? []).length > 3"
          to="/calendar"
          class="mt-2.5 flex items-center justify-center gap-1 border-t border-border/60 pt-2 text-xs font-medium text-primary hover:underline"
        >
          <span>{{ t('dashboard.viewAll') }} ({{ data.dueSoon.length }})</span>
          <AppIcon name="chevron-right" class="h-3 w-3" />
        </NuxtLink>
      </section>

      <!-- Recent projects -->
      <section class="border border-border bg-surface p-4 shadow-card flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-text sm:text-base">{{ t('dashboard.recentProjects') }}</h2>
            <NuxtLink to="/projects" class="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <span>{{ t('dashboard.viewAll') }}</span>
              <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
            </NuxtLink>
          </div>
          <p
            v-if="!pending && (!data || data.recentProjects.length === 0)"
            class="mt-3 border border-dashed border-border p-4 text-center text-xs text-text-muted"
          >
            {{ t('dashboard.noProjects') }}
          </p>
          <ul v-else class="mt-3 space-y-1">
            <li v-for="p in (data?.recentProjects ?? []).slice(0, 3)" :key="p.id">
              <NuxtLink :to="`/projects/${p.id}`" class="group flex items-center gap-2.5 px-2 py-1.5 hover:bg-surface-alt transition-colors">
                <span class="grid h-8 w-8 shrink-0 place-items-center bg-primary/10 text-primary">
                  <AppIcon name="projects" class="h-4 w-4" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-xs font-medium text-text group-hover:text-primary transition-colors">{{ p.name }}</span>
                  <span class="block truncate text-[11px] text-text-muted">{{ p.workspace?.name }}</span>
                </span>
                <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 group-hover:text-primary transition-colors" />
              </NuxtLink>
            </li>
          </ul>
        </div>
        <NuxtLink
          v-if="(data?.recentProjects ?? []).length > 3"
          to="/projects"
          class="mt-2.5 flex items-center justify-center gap-1 border-t border-border/60 pt-2 text-xs font-medium text-primary hover:underline"
        >
          <span>{{ t('dashboard.viewAll') }} ({{ data.recentProjects.length }})</span>
          <AppIcon name="chevron-right" class="h-3 w-3" />
        </NuxtLink>
      </section>

      <!-- Recent activity -->
      <section class="border border-border bg-surface p-4 shadow-card flex flex-col justify-between">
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
            <li v-for="item in (data?.activity ?? []).slice(0, 3)" :key="item.id">
              <NuxtLink :to="item.link" class="group flex items-start gap-2.5 px-1 py-1 hover:bg-surface-alt transition-colors">
                <AppAvatar :src="item.avatar" :name="item.actor ?? '?'" size="h-7 w-7" />
                <div class="min-w-0 flex-1">
                  <p class="text-xs text-text">
                    <span class="font-medium group-hover:text-primary transition-colors">{{ item.actor ?? '—' }}</span>
                    <span class="text-text-muted"> {{ t(item.verb) }} </span>
                    <span class="font-medium group-hover:text-primary transition-colors">{{ item.title }}</span>
                  </p>
                  <p class="text-[10px] text-text-muted">{{ timeAgo(item.at) }}</p>
                </div>
                <AppIcon name="chevron-right" class="h-3 w-3 text-text-muted/30 group-hover:text-primary transition-colors shrink-0 self-center" />
              </NuxtLink>
            </li>
          </ul>
        </div>
        <NuxtLink
          v-if="(data?.activity ?? []).length > 3"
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
