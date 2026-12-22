<script setup lang="ts">
import { timeAgo as _timeAgo } from '~/utils/dates'

const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const router = useRouter()
const taskModal = useTaskModal()

type ActivityAction =
  | 'project_created'
  | 'task_created'
  | 'task_status_changed'
  | 'task_assigned'
  | 'task_completed'
  | 'task_commented'
  | 'chat_to_task'
  | 'member_joined'
  | 'member_role_changed'

interface FeedItem {
  id: string
  action: ActivityAction
  kind: 'task' | 'project' | 'member'
  at: string
  title: string
  detail: string | null
  status: string | null
  team: string | null
  tag: string | null
  actorName: string | null
  actorAvatar: string | null
  actorId: string | null
  assigneeId: string | null
  complete: boolean
  link: string
  taskId: string | null
}

function buildDetail(action: ActivityAction, meta: Record<string, any> | null): string | null {
  if (!meta) return null
  if (action === 'task_status_changed' && meta.from_status && meta.to_status) {
    return `${t(`taskStatus.${meta.from_status}`)} → ${t(`taskStatus.${meta.to_status}`)}`
  }
  if (action === 'task_assigned' && meta.assignee_name) {
    return `→ ${meta.assignee_name}`
  }
  if (action === 'task_commented' && meta.snippet) {
    return `"${meta.snippet}"`
  }
  if (action === 'member_role_changed' && meta.from_role && meta.to_role) {
    return `${t(`role.${meta.from_role}`)} → ${t(`role.${meta.to_role}`)}`
  }
  if (action === 'member_joined' && meta.role) {
    return t(`role.${meta.role}`)
  }
  return null
}

const { data, pending, refresh } = await useAsyncData(
  'activity-feed',
  async () => {
    const { data: auth } = await supabase.auth.getUser()
    const myId = auth.user?.id ?? null

    // Primary: unified activity_logs table
    const logRes = await supabase
      .from('activity_logs')
      .select(
        'id, workspace_id, actor_id, action, entity_type, entity_id, title, metadata, created_at, workspace:workspaces (name), actor:user_profiles!activity_logs_actor_id_fkey (display_name, avatar_url)'
      )
      .order('created_at', { ascending: false })
      .limit(150)

    if (!logRes.error && logRes.data) {
      const items: FeedItem[] = (logRes.data as any[]).map((row) => {
        const action = row.action as ActivityAction
        const meta = (row.metadata ?? {}) as Record<string, any>
        const kind: FeedItem['kind'] =
          row.entity_type === 'project'
            ? 'project'
            : row.entity_type === 'member'
              ? 'member'
              : 'task'
        const status = typeof meta.status === 'string' ? meta.status : null
        const complete = action === 'task_completed' || status === 'done'
        const link =
          kind === 'project' && row.entity_id
            ? `/projects/${row.entity_id}`
            : kind === 'member'
              ? '/members'
              : row.entity_id
                ? `/tasks/${row.entity_id}`
                : '/'
        return {
          id: row.id,
          action,
          kind,
          at: row.created_at,
          title: row.title || '—',
          detail: buildDetail(action, meta),
          status,
          team: row.workspace?.name ?? null,
          tag: typeof meta.project_name === 'string' ? meta.project_name : null,
          actorName: row.actor?.display_name ?? null,
          actorAvatar: row.actor?.avatar_url ?? null,
          actorId: row.actor_id ?? null,
          assigneeId: typeof meta.assignee_id === 'string' ? meta.assignee_id : null,
          complete,
          link,
          taskId: kind === 'task' ? row.entity_id : null
        }
      })
      return { myId, items }
    }

    // Fallback when activity_logs migration has not been pushed yet
    const [tasksRes, projectsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select(
          'id, title, status, created_at, created_by, assignee_id, project:projects (name, workspace:workspaces (name)), creator:user_profiles!tasks_created_by_fkey (display_name, avatar_url)'
        )
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('projects')
        .select(
          'id, name, created_at, created_by, workspace:workspaces (name), creator:user_profiles!projects_created_by_fkey (display_name, avatar_url)'
        )
        .order('created_at', { ascending: false })
        .limit(100)
    ])

    const items: FeedItem[] = [
      ...(tasksRes.data ?? []).map((tk: any): FeedItem => ({
        id: `t-${tk.id}`,
        action: tk.status === 'done' ? 'task_completed' : 'task_created',
        kind: 'task',
        at: tk.created_at,
        title: tk.title,
        detail: null,
        status: tk.status,
        team: tk.project?.workspace?.name ?? null,
        tag: tk.project?.name ?? null,
        actorName: tk.creator?.display_name || null,
        actorAvatar: tk.creator?.avatar_url ?? null,
        actorId: tk.created_by,
        assigneeId: tk.assignee_id,
        complete: tk.status === 'done',
        link: `/tasks/${tk.id}`,
        taskId: tk.id
      })),
      ...(projectsRes.data ?? []).map((p: any): FeedItem => ({
        id: `p-${p.id}`,
        action: 'project_created',
        kind: 'project',
        at: p.created_at,
        title: p.name,
        detail: null,
        status: null,
        team: p.workspace?.name ?? null,
        tag: null,
        actorName: p.creator?.display_name || null,
        actorAvatar: p.creator?.avatar_url ?? null,
        actorId: p.created_by,
        assigneeId: null,
        complete: false,
        link: `/projects/${p.id}`,
        taskId: null
      }))
    ].sort((a, b) => b.at.localeCompare(a.at))

    return { myId, items }
  },
  { lazy: true }
)

const allItems = computed(() => data.value?.items ?? [])
const myId = computed(() => data.value?.myId ?? null)

type FilterMode = 'all' | 'open' | 'done' | 'project' | 'assigned' | 'created'
const activeFilter = ref<FilterMode>('all')
const search = ref('')
const team = ref('all')
const sort = ref<'newest' | 'oldest'>('newest')
const view = ref<'list' | 'grid'>('list')
const shown = ref(12)
const PAGE = 12

function isMine(i: FeedItem) {
  return !!myId.value && i.actorId === myId.value
}
function assignedToMe(i: FeedItem) {
  return !!myId.value && i.kind === 'task' && i.assigneeId === myId.value
}

const teamOptions = computed(() => {
  const names = [...new Set(allItems.value.map((i) => i.team).filter(Boolean) as string[])]
  return [
    { value: 'all', label: t('activity.allTeams') },
    ...names.map((n) => ({ value: n, label: n }))
  ]
})

const sortOptions = computed(() => [
  { value: 'newest', label: t('activity.sortNewest') },
  { value: 'oldest', label: t('activity.sortOldest') }
])

const counts = computed(() => ({
  all: allItems.value.length,
  open: allItems.value.filter((i) => i.kind === 'task' && !i.complete).length,
  done: allItems.value.filter((i) => i.complete).length,
  project: allItems.value.filter((i) => i.kind === 'project').length,
  assigned: allItems.value.filter(assignedToMe).length,
  created: allItems.value.filter(isMine).length
}))

const filterTabs = computed<{ key: FilterMode; label: string; count: number; icon: string }[]>(() => [
  { key: 'all', label: t('activity.tabAll'), count: counts.value.all, icon: 'activity' },
  { key: 'open', label: t('activity.tabOpen'), count: counts.value.open, icon: 'clock' },
  { key: 'done', label: t('activity.tabDone'), count: counts.value.done, icon: 'check' },
  { key: 'project', label: t('activity.tabProject'), count: counts.value.project, icon: 'projects' },
  { key: 'assigned', label: t('activity.tabAssigned'), count: counts.value.assigned, icon: 'user' },
  { key: 'created', label: t('activity.tabCreated'), count: counts.value.created, icon: 'plus' }
])

const filtered = computed(() => {
  let list = allItems.value

  if (activeFilter.value === 'open') {
    list = list.filter((i) => i.kind === 'task' && !i.complete)
  } else if (activeFilter.value === 'done') {
    list = list.filter((i) => i.complete)
  } else if (activeFilter.value === 'project') {
    list = list.filter((i) => i.kind === 'project')
  } else if (activeFilter.value === 'assigned') {
    list = list.filter(assignedToMe)
  } else if (activeFilter.value === 'created') {
    list = list.filter(isMine)
  }

  if (team.value !== 'all') {
    list = list.filter((i) => i.team === team.value)
  }

  if (search.value.trim()) {
    const q = search.value.trim().toLowerCase()
    list = list.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        (i.detail && i.detail.toLowerCase().includes(q)) ||
        (i.actorName && i.actorName.toLowerCase().includes(q)) ||
        (i.tag && i.tag.toLowerCase().includes(q)) ||
        (i.team && i.team.toLowerCase().includes(q))
    )
  }

  return [...list].sort((a, b) =>
    sort.value === 'oldest' ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)
  )
})

const visible = computed(() => filtered.value.slice(0, shown.value))
const hasMore = computed(() => filtered.value.length > shown.value)

watch([activeFilter, team, sort, search], () => (shown.value = PAGE))

function bucketLabel(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  if (isSameDay) return t('activity.today')

  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  if (isYesterday) return t('activity.yesterday')

  return d.toLocaleDateString(locale.value, { day: 'numeric', month: 'long', year: 'numeric' })
}

const groups = computed(() => {
  const out: { label: string; items: FeedItem[] }[] = []
  for (const item of visible.value) {
    const label = bucketLabel(item.at)
    const last = out[out.length - 1]
    if (last && last.label === label) last.items.push(item)
    else out.push({ label, items: [item] })
  }
  return out
})

const ACTION_STYLE: Record<ActivityAction, { icon: string; tint: string; badge: string }> = {
  project_created: {
    icon: 'projects',
    tint: 'bg-brand-accent/10 text-brand-accent',
    badge: 'border-brand-accent/30 bg-brand-accent/10 text-brand-accent'
  },
  task_created: {
    icon: 'tasks',
    tint: 'bg-primary/10 text-primary',
    badge: 'border-primary/30 bg-primary/10 text-primary'
  },
  chat_to_task: {
    icon: 'chat',
    tint: 'bg-info/10 text-info',
    badge: 'border-info/30 bg-info/10 text-info'
  },
  task_status_changed: {
    icon: 'play',
    tint: 'bg-warning/10 text-warning',
    badge: 'border-warning/30 bg-warning/10 text-warning'
  },
  task_assigned: {
    icon: 'user',
    tint: 'bg-primary/10 text-primary',
    badge: 'border-primary/30 bg-primary/10 text-primary'
  },
  task_completed: {
    icon: 'check',
    tint: 'bg-success/10 text-success',
    badge: 'border-success/30 bg-success/10 text-success'
  },
  task_commented: {
    icon: 'chat',
    tint: 'bg-info/10 text-info',
    badge: 'border-info/30 bg-info/10 text-info'
  },
  member_joined: {
    icon: 'user-plus',
    tint: 'bg-success/10 text-success',
    badge: 'border-success/30 bg-success/10 text-success'
  },
  member_role_changed: {
    icon: 'members',
    tint: 'bg-warning/10 text-warning',
    badge: 'border-warning/30 bg-warning/10 text-warning'
  }
}

const timeAgo = (iso?: string | null) => _timeAgo(iso, locale.value)

function handleItemClick(item: FeedItem) {
  if (item.kind === 'task' && item.taskId) {
    taskModal.open(item.taskId)
  } else {
    router.push(item.link)
  }
}

watch(taskModal.refreshTrigger, () => refresh())
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('nav.activity') }}</h1>
        <p class="mt-0.5 text-xs text-text-muted">{{ t('activity.subtitle') }}</p>
      </div>

      <div class="flex items-center gap-2">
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

    <!-- Search & Control Toolbar -->
    <div class="mt-4 flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-3 shadow-card">
      <div class="relative min-w-[14rem] flex-1 sm:max-w-md">
        <AppIcon name="search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
        <input
          v-model="search"
          type="text"
          :placeholder="t('activity.searchPlaceholder')"
          class="h-10 w-full border border-border bg-surface pl-9 pr-9 text-sm text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden"
        />
        <button
          v-if="search"
          type="button"
          class="absolute right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center text-text-muted hover:text-text"
          :title="t('common.clear')"
          @click="search = ''"
        >
          <AppIcon name="x" class="h-3.5 w-3.5" />
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div class="w-36">
          <AppSelect v-model="team" :options="teamOptions" icon="workspace" />
        </div>
        <div class="w-36 sm:w-40">
          <AppSelect v-model="sort" :options="sortOptions" icon="reports" />
        </div>

        <div class="flex border border-border bg-surface p-0.5">
          <button
            type="button"
            :title="t('workspace.listView')"
            class="grid h-9 w-9 place-items-center transition"
            :class="view === 'list' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
            @click="view = 'list'"
          >
            <AppIcon name="menu" class="h-4 w-4" />
          </button>
          <button
            type="button"
            :title="t('workspace.gridView')"
            class="grid h-9 w-9 place-items-center transition"
            :class="view === 'grid' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
            @click="view = 'grid'"
          >
            <AppIcon name="dashboard" class="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>

    <!-- Filter Tabs -->
    <div class="mt-3 flex flex-wrap gap-1 border border-border bg-surface p-1 shadow-card">
      <button
        v-for="f in filterTabs"
        :key="f.key"
        type="button"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition"
        :class="activeFilter === f.key ? 'bg-primary text-primary-fg shadow-xs' : 'text-text-muted hover:bg-surface-alt hover:text-text'"
        @click="activeFilter = f.key"
      >
        <AppIcon :name="f.icon as any" class="h-3.5 w-3.5" />
        <span>{{ f.label }}</span>
        <span
          class="px-1.5 py-0.2 text-[10px] font-bold"
          :class="activeFilter === f.key ? 'bg-white/20 text-white' : 'bg-surface-alt text-text-muted'"
        >
          {{ f.count }}
        </span>
      </button>
    </div>

    <!-- Filter Status Banner -->
    <div
      v-if="activeFilter !== 'all' || team !== 'all' || search"
      class="mt-2.5 flex flex-wrap items-center justify-between gap-2 border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs text-primary"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-semibold">{{ t('activity.filterLabel') }}:</span>
        <span class="rounded bg-primary/10 px-1.5 py-0.5 font-bold">
          {{ filterTabs.find((tb) => tb.key === activeFilter)?.label }}
        </span>
        <span v-if="team !== 'all'" class="rounded bg-primary/10 px-1.5 py-0.5">
          {{ t('activity.teamLabel') }}: {{ team }}
        </span>
        <span v-if="search" class="rounded bg-primary/10 px-1.5 py-0.5">
          {{ t('activity.searchLabel') }}: "{{ search }}"
        </span>
        <span class="text-text-muted">
          {{ t('activity.matchesCount', { filtered: filtered.length, total: allItems.length }) }}
        </span>
      </div>

      <button
        type="button"
        class="font-semibold underline hover:text-primary-hover"
        @click="activeFilter = 'all'; team = 'all'; search = ''"
      >
        {{ t('activity.resetAllFilters') }}
      </button>
    </div>

    <p v-if="pending" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

    <div
      v-else-if="filtered.length === 0"
      class="mt-4 flex flex-col items-center gap-2 border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
    >
      <AppIcon name="activity" class="h-8 w-8 text-text-muted/40" />
      <p class="font-semibold text-text">
        {{ allItems.length === 0 ? t('activity.empty') : t('activity.emptyFiltered') }}
      </p>
      <p class="text-xs text-text-muted">{{ t('activity.emptyHint') }}</p>
      <button
        type="button"
        class="mt-2 border border-border px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-alt"
        @click="search = ''; activeFilter = 'all'; team = 'all'"
      >
        {{ t('activity.showAll') }}
      </button>
    </div>

    <!-- Feed Content -->
    <div v-else class="mt-4 space-y-4">
      <section v-for="group in groups" :key="group.label">
        <div class="mb-2 flex items-center gap-2">
          <span class="h-1.5 w-1.5 bg-primary" />
          <h2 class="text-xs font-bold uppercase tracking-wider text-text-muted">{{ group.label }}</h2>
        </div>

        <!-- List View -->
        <ul v-if="view === 'list'" class="space-y-2">
          <li
            v-for="item in group.items"
            :key="item.id"
            class="group flex cursor-pointer items-center gap-3 border border-border bg-surface p-3 shadow-card transition hover:border-primary hover:bg-surface-alt/30"
            @click="handleItemClick(item)"
          >
            <span
              class="grid h-8 w-8 shrink-0 place-items-center"
              :class="ACTION_STYLE[item.action].tint"
            >
              <AppIcon :name="ACTION_STYLE[item.action].icon as any" class="h-4 w-4" />
            </span>

            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="border px-1.5 py-0.2 text-[10px] font-bold"
                  :class="ACTION_STYLE[item.action].badge"
                >
                  {{ t(`activity.actions.${item.action}`) }}
                </span>

                <span class="truncate text-xs font-bold text-text group-hover:text-primary">
                  {{ item.title }}
                </span>
              </div>

              <p v-if="item.detail" class="mt-0.5 truncate text-[11px] text-text-muted">
                {{ item.detail }}
              </p>

              <div class="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                <span v-if="item.team" class="truncate">{{ item.team }}</span>
                <span
                  v-if="item.tag"
                  class="inline-flex items-center gap-1 border border-border bg-surface-alt px-1.5 py-0.2 text-text"
                >
                  <AppIcon name="projects" class="h-3 w-3 text-text-muted" />
                  {{ item.tag }}
                </span>
                <span class="text-[10px] text-text-muted/80 sm:hidden">
                  {{ item.actorName ?? '—' }} · {{ timeAgo(item.at) }}
                </span>
              </div>
            </div>

            <div class="hidden shrink-0 items-center gap-2 sm:flex">
              <AppAvatar :src="item.actorAvatar" :name="item.actorName" size="h-6 w-6" />
              <div class="text-right">
                <p class="max-w-[8rem] truncate text-xs font-medium text-text">{{ item.actorName ?? '—' }}</p>
                <p class="text-[10px] text-text-muted">{{ timeAgo(item.at) }}</p>
              </div>
            </div>
          </li>
        </ul>

        <!-- Grid View -->
        <div v-else class="grid gap-2.5 sm:grid-cols-2">
          <div
            v-for="item in group.items"
            :key="item.id"
            class="group flex cursor-pointer flex-col gap-2 border border-border bg-surface p-3 text-left shadow-card transition hover:border-primary hover:bg-surface-alt/30"
            @click="handleItemClick(item)"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <span
                  class="grid h-6 w-6 place-items-center"
                  :class="ACTION_STYLE[item.action].tint"
                >
                  <AppIcon :name="ACTION_STYLE[item.action].icon as any" class="h-3.5 w-3.5" />
                </span>
                <span
                  class="border px-1.5 py-0.2 text-[9px] font-bold"
                  :class="ACTION_STYLE[item.action].badge"
                >
                  {{ t(`activity.actions.${item.action}`) }}
                </span>
              </div>
              <span class="text-[10px] text-text-muted">{{ timeAgo(item.at) }}</span>
            </div>

            <p class="truncate text-xs font-bold text-text group-hover:text-primary">{{ item.title }}</p>
            <p v-if="item.detail" class="truncate text-[11px] text-text-muted">{{ item.detail }}</p>

            <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
              <span v-if="item.team" class="truncate">{{ item.team }}</span>
              <span v-if="item.tag" class="inline-flex items-center gap-1 border border-border bg-surface-alt px-1.5 py-0.2 text-text">
                <AppIcon name="projects" class="h-3 w-3" />{{ item.tag }}
              </span>
            </div>

            <div class="mt-auto flex items-center justify-between border-t border-border/50 pt-2 text-[11px] text-text-muted">
              <span class="truncate">{{ item.actorName ?? '—' }}</span>
              <span class="text-[10px] text-primary">{{ t('activity.clickToView') }} →</span>
            </div>
          </div>
        </div>
      </section>

      <div v-if="hasMore" class="pt-2 text-center">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 border border-border bg-surface px-4 py-2 text-xs font-semibold text-primary shadow-card transition hover:bg-surface-alt"
          @click="shown += PAGE"
        >
          {{ t('activity.loadMore') }}
          <AppIcon name="chevron-down" class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  </div>
</template>
