<script setup lang="ts">
const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const toast = useToast()

type ProjStatus = 'active' | 'not_started' | 'done'

const { data, pending, refresh } = await useAsyncData(
  'all-projects',
  async () => {
    const [projectsRes, tasksRes, workspacesRes, authRes] = await Promise.all([
      supabase
        .from('projects')
        .select('id, name, description, created_at, updated_at, workspace_id, workspace:workspaces (id, name)')
        .order('created_at', { ascending: false }),
      supabase.from('tasks').select('project_id, status'),
      supabase.from('workspaces').select('id, name').order('created_at', { ascending: true }),
      supabase.auth.getUser()
    ])
    const projects = projectsRes.data ?? []
    const workspaces = workspacesRes.data ?? []

    const counts = new Map<string, { total: number; done: number }>()
    for (const tk of tasksRes.data ?? []) {
      const c = counts.get(tk.project_id) ?? { total: 0, done: 0 }
      c.total++
      if (tk.status === 'done') c.done++
      counts.set(tk.project_id, c)
    }

    return {
      myUserId: authRes.data.user?.id ?? null,
      workspaces,
      projects: projects.map((p) => {
        const c = counts.get(p.id) ?? { total: 0, done: 0 }
        const pct = c.total ? Math.round((c.done / c.total) * 100) : 0
        const status: ProjStatus =
          c.total > 0 && c.done === c.total ? 'done' : c.done === 0 ? 'not_started' : 'active'
        return {
          ...p,
          total: c.total,
          done: c.done,
          pct,
          status
        }
      })
    }
  },
  { lazy: true }
)

// --- filter / sort / paginate state ---
const search = ref('')
const tab = ref<'all' | ProjStatus>('all')
const workspaceFilter = ref('all')
const sort = ref('recent')
const view = ref<'grid' | 'list'>('grid')
const page = ref(1)
const PAGE_SIZE = 9

const all = computed(() => data.value?.projects ?? [])
const workspaces = computed(() => data.value?.workspaces ?? [])

const stats = computed(() => ({
  total: all.value.length,
  active: all.value.filter((p) => p.status === 'active').length,
  done: all.value.filter((p) => p.status === 'done').length,
  notStarted: all.value.filter((p) => p.status === 'not_started').length
}))

const tabs = computed(() => [
  { key: 'all' as const, label: t('project.tabAll'), count: stats.value.total },
  { key: 'active' as const, label: t('project.tabActive'), count: stats.value.active },
  { key: 'not_started' as const, label: t('project.tabNotStarted'), count: stats.value.notStarted },
  { key: 'done' as const, label: t('project.tabDone'), count: stats.value.done }
])

const workspaceOptions = computed(() => [
  { value: 'all', label: t('project.allTeams') },
  ...workspaces.value.map((w) => ({ value: w.id, label: w.name }))
])

const sortOptions = computed(() => [
  { value: 'recent', label: t('project.sortRecent') },
  { value: 'progress', label: t('project.sortProgress') },
  { value: 'name', label: t('project.sortName') }
])

const filtered = computed(() => {
  let list = all.value
  if (tab.value !== 'all') list = list.filter((p) => p.status === tab.value)
  if (workspaceFilter.value !== 'all') {
    list = list.filter((p) => (p.workspace?.id ?? p.workspace_id) === workspaceFilter.value)
  }
  const q = search.value.trim().toLowerCase()
  if (q) {
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q) ||
        (p.workspace?.name ?? '').toLowerCase().includes(q)
    )
  }
  const sorted = [...list]
  if (sort.value === 'progress') sorted.sort((a, b) => b.pct - a.pct)
  else if (sort.value === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name))
  else sorted.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
  return sorted
})

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)))
const paged = computed(() => filtered.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
const rangeFrom = computed(() => (filtered.value.length === 0 ? 0 : (page.value - 1) * PAGE_SIZE + 1))
const rangeTo = computed(() => Math.min(page.value * PAGE_SIZE, filtered.value.length))

watch([tab, workspaceFilter, search, sort], () => (page.value = 1))
watch(pageCount, (n) => {
  if (page.value > n) page.value = n
})

const STATUS_BADGE: Record<ProjStatus, string> = {
  active: 'border-info/30 bg-info/10 text-info',
  not_started: 'border-border bg-surface-alt text-text-muted',
  done: 'border-success/30 bg-success/10 text-success'
}

function statusLabel(s: ProjStatus) {
  return s === 'active'
    ? t('project.tabActive')
    : s === 'done'
      ? t('project.tabDone')
      : t('project.tabNotStarted')
}

function letter(name: string) {
  return (name.trim()[0] ?? 'P').toUpperCase()
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(locale.value, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  })
}

// --- Quick Create Project Modal ---
const showCreateModal = ref(false)
const newProjName = ref('')
const newProjDesc = ref('')
const newProjWorkspaceId = ref('')
const creatingProj = ref(false)
const createProjError = ref('')
const projNameInput = ref<HTMLInputElement | null>(null)

function openCreateModal() {
  newProjName.value = ''
  newProjDesc.value = ''
  createProjError.value = ''
  newProjWorkspaceId.value =
    workspaceFilter.value !== 'all'
      ? workspaceFilter.value
      : (workspaces.value[0]?.id ?? '')
  showCreateModal.value = true
  nextTick(() => projNameInput.value?.focus())
}

function closeCreateModal() {
  showCreateModal.value = false
  createProjError.value = ''
}

async function createProject() {
  const name = newProjName.value.trim()
  if (!name || !newProjWorkspaceId.value) return
  creatingProj.value = true
  createProjError.value = ''
  const { data: created, error: insertError } = await supabase
    .from('projects')
    .insert({
      workspace_id: newProjWorkspaceId.value,
      name,
      description: newProjDesc.value.trim(),
      created_by: data.value?.myUserId
    })
    .select('id')
    .single()
  creatingProj.value = false
  if (insertError || !created) {
    createProjError.value = t('error.generic')
    return
  }
  closeCreateModal()
  toast.success(t('project.createdSuccess'))
  await refresh()
  await navigateTo(`/projects/${created.id}`)
}
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('nav.projects') }}</h1>
        <p class="mt-0.5 text-xs text-text-muted">{{ t('project.listSubtitle') }}</p>
      </div>

      <button
        v-if="workspaces.length"
        type="button"
        class="inline-flex items-center gap-1.5 border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-fg shadow-card transition hover:bg-primary-hover"
        @click="openCreateModal"
      >
        <AppIcon name="plus" class="h-3.5 w-3.5" />
        {{ t('project.create') }}
      </button>
    </div>

    <p v-if="pending && !data" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

    <template v-else>
      <!-- Unified Toolbar: Status Tabs + Search + Team Filter + Sort + View -->
      <div class="mt-4 flex flex-col gap-3 border border-border bg-surface p-3 shadow-card">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <!-- Status Filter Tabs (Acts as both summary counts & filter) -->
          <div class="flex flex-wrap gap-1">
            <button
              v-for="tb in tabs"
              :key="tb.key"
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition"
              :class="tab === tb.key ? 'bg-primary text-primary-fg shadow-xs' : 'bg-surface-alt/60 text-text-muted hover:bg-surface-alt hover:text-text'"
              @click="tab = tb.key"
            >
              <span>{{ tb.label }}</span>
              <span
                class="px-1.5 py-0.2 text-[10px] font-bold"
                :class="tab === tb.key ? 'bg-black/15 text-primary-fg' : 'bg-surface text-text-muted'"
              >
                {{ tb.count }}
              </span>
            </button>
          </div>

          <!-- Search + Filters + View Toggle -->
          <div class="flex flex-1 flex-wrap items-center justify-end gap-2 min-w-[240px]">
            <!-- Search Input -->
            <div class="relative flex-1 min-w-[180px] sm:max-w-xs">
              <AppIcon name="search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                v-model="search"
                type="text"
                :placeholder="t('project.searchPlaceholder')"
                class="h-9 w-full border border-border bg-surface pl-9 pr-8 text-xs text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden"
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

            <!-- Team Filter (only when user belongs to > 1 team) -->
            <div v-if="workspaces.length > 1" class="w-36 sm:w-40">
              <AppSelect v-model="workspaceFilter" :options="workspaceOptions" icon="workspace" />
            </div>

            <!-- Sort -->
            <div class="w-36">
              <AppSelect v-model="sort" :options="sortOptions" icon="reports" />
            </div>

            <!-- Grid / List Toggle -->
            <div class="flex border border-border bg-surface p-0.5">
              <button
                type="button"
                :title="t('workspace.gridView')"
                class="grid h-8 w-8 place-items-center transition"
                :class="view === 'grid' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
                @click="view = 'grid'"
              >
                <AppIcon name="dashboard" class="h-4 w-4" />
              </button>
              <button
                type="button"
                :title="t('workspace.listView')"
                class="grid h-8 w-8 place-items-center transition"
                :class="view === 'list' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:text-text'"
                @click="view = 'list'"
              >
                <AppIcon name="menu" class="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Empty -->
      <div
        v-if="filtered.length === 0"
        class="mt-4 border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
      >
        <AppIcon name="projects" class="mx-auto mb-2 h-8 w-8 text-text-muted/40" />
        <p class="font-semibold text-text">
          {{ all.length === 0 ? t('project.empty') : t('project.emptyFiltered') }}
        </p>
        <button
          v-if="search || tab !== 'all' || workspaceFilter !== 'all'"
          type="button"
          class="mt-3 border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text hover:bg-surface-alt"
          @click="search = ''; tab = 'all'; workspaceFilter = 'all'"
        >
          {{ t('common.clear') }}
        </button>
      </div>

      <!-- Grid View (Clean, Balanced Cards) -->
      <div v-else-if="view === 'grid'" class="mt-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink
          v-for="p in paged"
          :key="p.id"
          :to="`/projects/${p.id}`"
          class="group flex flex-col justify-between border border-border bg-surface p-4 shadow-card transition hover:border-primary/60 hover:shadow-md"
        >
          <div>
            <!-- Card Header -->
            <div class="flex items-start justify-between gap-2.5">
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="grid h-9 w-9 shrink-0 place-items-center bg-primary/10 text-xs font-bold text-primary">
                  {{ letter(p.name) }}
                </span>
                <div class="min-w-0">
                  <h2 class="truncate text-sm font-bold text-text transition group-hover:text-primary">{{ p.name }}</h2>
                  <p class="truncate text-[11px] text-text-muted">{{ p.workspace?.name || '—' }}</p>
                </div>
              </div>

              <span
                class="border px-2 py-0.5 text-[10px] font-semibold shrink-0"
                :class="STATUS_BADGE[p.status]"
              >
                {{ statusLabel(p.status) }}
              </span>
            </div>

            <!-- Description -->
            <p v-if="p.description" class="mt-3 line-clamp-2 text-xs text-text-muted leading-relaxed">
              {{ p.description }}
            </p>
          </div>

          <!-- Single Unified Bottom Section: Progress + Meta -->
          <div class="mt-4 border-t border-border/60 pt-3">
            <div class="flex items-center justify-between text-[11px]">
              <span class="text-text-muted">
                {{ t('project.completedLabel') }} <strong class="text-text">{{ p.done }}/{{ p.total }}</strong> {{ t('workspace.tasks') }}
              </span>
              <span class="font-bold text-primary">{{ p.pct }}%</span>
            </div>
            <div class="mt-1.5 h-1.5 w-full bg-surface-alt overflow-hidden">
              <div
                class="h-full bg-primary transition-all"
                :style="`width: ${p.pct}%`"
              />
            </div>
            <div class="mt-2.5 flex items-center justify-between text-[11px] text-text-muted">
              <span>{{ formatDate(p.updated_at ?? p.created_at) }}</span>
              <span class="font-semibold text-primary transition group-hover:translate-x-0.5">
                {{ t('project.openBoard') }} →
              </span>
            </div>
          </div>
        </NuxtLink>
      </div>

      <!-- List View (Compact Rows) -->
      <div v-else class="mt-4 space-y-2">
        <NuxtLink
          v-for="p in paged"
          :key="p.id"
          :to="`/projects/${p.id}`"
          class="group flex flex-wrap items-center justify-between gap-4 border border-border bg-surface p-3.5 shadow-card transition hover:border-primary/60 hover:bg-surface-alt/30"
        >
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <span class="grid h-9 w-9 shrink-0 place-items-center bg-primary/10 text-xs font-bold text-primary">
              {{ letter(p.name) }}
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="truncate text-sm font-bold text-text group-hover:text-primary">{{ p.name }}</h2>
                <span class="bg-surface-alt px-2 py-0.5 text-[10px] font-medium text-text-muted">
                  {{ p.workspace?.name }}
                </span>
                <span
                  class="border px-1.5 py-0.2 text-[10px] font-semibold"
                  :class="STATUS_BADGE[p.status]"
                >
                  {{ statusLabel(p.status) }}
                </span>
              </div>
              <p v-if="p.description" class="mt-0.5 truncate text-xs text-text-muted">
                {{ p.description }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-5">
            <div class="w-36 hidden sm:block">
              <div class="flex items-center justify-between text-[11px] text-text-muted mb-1">
                <span>{{ p.done }}/{{ p.total }} {{ t('workspace.tasks') }}</span>
                <span class="font-bold text-text">{{ p.pct }}%</span>
              </div>
              <div class="h-1.5 w-full bg-surface-alt">
                <div class="h-full bg-primary" :style="`width: ${p.pct}%`" />
              </div>
            </div>

            <span class="text-xs font-semibold text-primary transition group-hover:translate-x-0.5">
              {{ t('project.openBoard') }} →
            </span>
          </div>
        </NuxtLink>
      </div>

      <!-- Pagination -->
      <div
        v-if="pageCount > 1"
        class="mt-4 flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-3 shadow-card"
      >
        <p class="text-xs text-text-muted">
          {{ t('project.showing', { from: rangeFrom, to: rangeTo, total: filtered.length }) }}
        </p>
        <div class="flex items-center gap-1">
          <button
            type="button"
            :disabled="page === 1"
            class="grid h-8 w-8 place-items-center border border-border text-text-muted transition hover:text-text disabled:opacity-40"
            @click="page--"
          >
            <AppIcon name="chevron-left" class="h-3.5 w-3.5" />
          </button>
          <button
            v-for="n in pageCount"
            :key="n"
            type="button"
            class="grid h-8 min-w-8 place-items-center border px-2 text-xs font-semibold transition"
            :class="n === page
              ? 'border-primary bg-primary text-primary-fg'
              : 'border-border text-text-muted hover:text-text'"
            @click="page = n"
          >
            {{ n }}
          </button>
          <button
            type="button"
            :disabled="page === pageCount"
            class="grid h-8 w-8 place-items-center border border-border text-text-muted transition hover:text-text disabled:opacity-40"
            @click="page++"
          >
            <AppIcon name="chevron-right" class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </template>

    <!-- Create Project Modal -->
    <AppModal :show="showCreateModal" max-width="max-w-md" @close="closeCreateModal">
      <div>
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary text-primary-fg">
              <AppIcon name="projects" class="h-4 w-4" />
            </span>
            <div>
              <h2 class="text-base font-bold text-text">{{ t('project.create') }}</h2>
              <p class="text-[11px] text-text-muted">{{ t('project.createSubtitle') }}</p>
            </div>
          </div>
          <button type="button" class="p-1 text-text-muted hover:text-text" @click="closeCreateModal">
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <form class="mt-4 space-y-3.5" @submit.prevent="createProject">
          <div>
            <label class="mb-1 block text-xs font-semibold text-text">
              {{ t('project.selectWorkspace') }} <span class="text-danger">*</span>
            </label>
            <select
              v-model="newProjWorkspaceId"
              required
              class="h-9 w-full border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-hidden"
            >
              <option v-for="w in workspaces" :key="w.id" :value="w.id">
                {{ w.name }}
              </option>
            </select>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-text">
              {{ t('project.namePlaceholder') }} <span class="text-danger">*</span>
            </label>
            <input
              ref="projNameInput"
              v-model="newProjName"
              type="text"
              required
              maxlength="80"
              :placeholder="t('project.namePlaceholder')"
              class="h-9 w-full border border-border bg-surface px-3 text-xs text-text placeholder:text-text-muted/60 focus:border-primary focus:outline-hidden"
              @keyup.esc="closeCreateModal"
            />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-text">
              {{ t('project.descriptionPlaceholder') }}
            </label>
            <textarea
              v-model="newProjDesc"
              rows="3"
              maxlength="500"
              :placeholder="t('project.descriptionPlaceholder')"
              class="w-full border border-border bg-surface p-2.5 text-xs text-text placeholder:text-text-muted/60 focus:border-primary focus:outline-hidden resize-none"
            />
          </div>

          <p v-if="createProjError" class="border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
            {{ createProjError }}
          </p>

          <div class="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-text-muted hover:bg-surface-alt hover:text-text"
              @click="closeCreateModal"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="creatingProj || !newProjName.trim() || !newProjWorkspaceId"
              class="inline-flex items-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
            >
              <AppIcon name="plus" class="h-3.5 w-3.5" />
              {{ creatingProj ? t('common.loading') : t('project.create') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>
  </div>
</template>
