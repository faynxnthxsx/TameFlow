<script setup lang="ts">
import { resolveCapabilities, ROLE_BADGE_CLASSES } from '~/utils/permissions'
import type { WorkspaceRole } from '~/utils/permissions'

const { t } = useI18n()
const route = useRoute()
const supabase = useSupabaseClient()

const ASSIGNABLE_ROLES = ['admin', 'member', 'viewer'] as const

interface MemberRow {
  workspace_id: string
  user_id: string
  role: WorkspaceRole
  workspace: { name: string } | null
  profile: { display_name: string | null; avatar_url: string | null } | null
}

const { data, pending, refresh } = await useAsyncData(
  'all-members',
  async () => {
    const { data: auth } = await supabase.auth.getUser()
    const uid = auth.user?.id ?? null

    const [membersRes, tasksRes] = await Promise.all([
      supabase
        .from('workspace_members')
        .select(
          'workspace_id, user_id, role, workspace:workspaces (name), profile:user_profiles (display_name, avatar_url)'
        )
        .order('created_at', { ascending: true }),
      supabase
        .from('tasks')
        .select('assignee_id, status')
        .neq('status', 'done')
    ])

    const rows = (membersRes.data ?? []) as MemberRow[]

    // Map active tasks count per user
    const taskCountMap = new Map<string, number>()
    for (const tk of tasksRes.data ?? []) {
      if (tk.assignee_id) {
        taskCountMap.set(tk.assignee_id, (taskCountMap.get(tk.assignee_id) ?? 0) + 1)
      }
    }

    // My role per workspace
    const myRole = new Map<string, WorkspaceRole>()
    for (const r of rows) {
      if (r.user_id === uid) myRole.set(r.workspace_id, r.role)
    }

    // Group rows by workspace
    const byWs = new Map<
      string,
      { workspaceId: string; workspaceName: string; myRole: WorkspaceRole | null; members: MemberRow[] }
    >()
    for (const r of rows) {
      const g = byWs.get(r.workspace_id) ?? {
        workspaceId: r.workspace_id,
        workspaceName: r.workspace?.name ?? '—',
        myRole: myRole.get(r.workspace_id) ?? null,
        members: []
      }
      g.members.push(r)
      byWs.set(r.workspace_id, g)
    }

    return {
      uid,
      groups: [...byWs.values()],
      taskCounts: Object.fromEntries(taskCountMap)
    }
  },
  { lazy: true }
)

const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
const roleFilter = ref('all')

watch(
  () => route.query.q,
  (q) => {
    if (typeof q === 'string') search.value = q
  }
)

const roleFilterOptions = computed(() => [
  { value: 'all', label: t('members.allRoles') },
  { value: 'owner', label: t('role.owner') },
  { value: 'admin', label: t('role.admin') },
  { value: 'member', label: t('role.member') },
  { value: 'viewer', label: t('role.viewer') }
])

const totals = computed(() => {
  const groups = data.value?.groups ?? []
  const uniqueUsers = new Set<string>()
  for (const g of groups) {
    for (const m of g.members) uniqueUsers.add(m.user_id)
  }
  return {
    teams: groups.length,
    members: uniqueUsers.size,
    totalAssignments: groups.reduce((n, g) => n + g.members.length, 0)
  }
})

// Filtered groups based on search and role
const filteredGroups = computed(() => {
  if (!data.value) return []
  const q = search.value.trim().toLowerCase()
  const rFilter = roleFilter.value

  return data.value.groups
    .map((group) => {
      const matchedMembers = group.members.filter((m) => {
        const matchesRole = rFilter === 'all' || m.role === rFilter
        const name = (m.profile?.display_name || '').toLowerCase()
        const wsName = group.workspaceName.toLowerCase()
        const matchesQuery = !q || name.includes(q) || wsName.includes(q)
        return matchesRole && matchesQuery
      })
      return {
        ...group,
        members: matchedMembers
      }
    })
    .filter((group) => group.members.length > 0)
})

const roleOptions = computed(() =>
  ASSIGNABLE_ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))
)

function canManage(role: WorkspaceRole | null) {
  if (!role) return false
  return resolveCapabilities(role).manageMembers
}

async function changeRole(m: MemberRow, role: string) {
  const { error } = await supabase
    .from('workspace_members')
    .update({ role })
    .eq('workspace_id', m.workspace_id)
    .eq('user_id', m.user_id)
  if (!error) await refresh()
}

// Remove member modal
const memberToRemove = ref<{ m: MemberRow; workspaceName: string } | null>(null)
const removing = ref(false)

function askRemove(m: MemberRow, workspaceName: string) {
  memberToRemove.value = { m, workspaceName }
}

async function confirmRemove() {
  const target = memberToRemove.value
  if (!target) return
  removing.value = true
  const { error } = await supabase
    .from('workspace_members')
    .delete()
    .eq('workspace_id', target.m.workspace_id)
    .eq('user_id', target.m.user_id)
  removing.value = false
  if (!error) {
    memberToRemove.value = null
    await refresh()
  }
}

function getActiveTasks(userId: string): number {
  return data.value?.taskCounts?.[userId] ?? 0
}
</script>

<template>
  <div class="mx-auto max-w-5xl">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('nav.members') }}</h1>
        <p class="mt-0.5 text-xs text-text-muted">{{ t('members.subtitle') }}</p>
      </div>

      <!-- Action & Stats Summary -->
      <div class="flex flex-wrap items-center gap-2">
        <NuxtLink
          to="/invitations"
          class="inline-flex items-center gap-1.5 border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90"
        >
          <AppIcon name="plus" class="h-3.5 w-3.5" />
          {{ t('members.inviteButton') }}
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

    <!-- Quick Stats Cards (Compact & Square) -->
    <div v-if="data && data.groups.length" class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div class="border border-border bg-surface p-3.5 shadow-card">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-text-muted">{{ t('members.totalTeams') }}</span>
          <span class="grid h-7 w-7 place-items-center bg-primary/10 text-primary">
            <AppIcon name="workspace" class="h-3.5 w-3.5" />
          </span>
        </div>
        <p class="mt-1 text-2xl font-bold tracking-tight text-text">{{ totals.teams }}</p>
      </div>

      <div class="border border-border bg-surface p-3.5 shadow-card">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-text-muted">{{ t('members.totalMembers') }}</span>
          <span class="grid h-7 w-7 place-items-center bg-brand-accent/10 text-brand-accent">
            <AppIcon name="members" class="h-3.5 w-3.5" />
          </span>
        </div>
        <p class="mt-1 text-2xl font-bold tracking-tight text-text">{{ totals.members }}</p>
      </div>

      <div class="col-span-2 border border-border bg-surface p-3.5 shadow-card sm:col-span-1">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-text-muted">{{ t('members.totalRoles') }}</span>
          <span class="grid h-7 w-7 place-items-center bg-success/10 text-success">
            <AppIcon name="check" class="h-3.5 w-3.5" />
          </span>
        </div>
        <p class="mt-1 text-2xl font-bold tracking-tight text-text">{{ totals.totalAssignments }}</p>
      </div>
    </div>

    <!-- Filter & Search Bar -->
    <div class="mt-4 flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-3 shadow-card">
      <!-- Search Member Input (Proper Height & Modern Styling) -->
      <div class="relative min-w-[14rem] flex-1 sm:max-w-md">
        <AppIcon name="search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
        <input
          v-model="search"
          type="text"
          :placeholder="t('members.searchPlaceholder')"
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

      <!-- Role Filter Dropdown -->
      <div class="w-40">
        <AppSelect v-model="roleFilter" :options="roleFilterOptions" icon="user" />
      </div>
    </div>

    <!-- Loading / Empty -->
    <p v-if="pending" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

    <div
      v-else-if="!data || data.groups.length === 0"
      class="mt-4 border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
    >
      <AppIcon name="members" class="mx-auto mb-2 h-8 w-8 text-text-muted/40" />
      <p class="font-semibold text-text">{{ t('members.empty') }}</p>
    </div>

    <div
      v-else-if="filteredGroups.length === 0"
      class="mt-4 border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
    >
      <AppIcon name="search" class="mx-auto mb-2 h-8 w-8 text-text-muted/40" />
      <p class="font-semibold text-text">{{ t('members.noMatch') }}</p>
      <button
        type="button"
        class="mt-2 border border-border px-3 py-1.5 text-xs text-text hover:bg-surface-alt"
        @click="search = ''; roleFilter = 'all'"
      >
        {{ t('members.resetFilters') }}
      </button>
    </div>

    <!-- Member Groups by Workspace -->
    <div v-else class="mt-4 space-y-4">
      <section
        v-for="group in filteredGroups"
        :key="group.workspaceId"
        class="border border-border bg-surface shadow-card"
      >
        <!-- Group Header -->
        <div class="flex items-center justify-between gap-2 border-b border-border bg-surface-alt/30 px-4 py-2.5">
          <NuxtLink
            :to="`/workspaces/${group.workspaceId}`"
            class="flex items-center gap-2 text-xs font-bold text-text transition hover:text-primary"
          >
            <AppIcon name="workspace" class="h-3.5 w-3.5 text-text-muted" />
            <span>{{ group.workspaceName }}</span>
            <span class="border border-border bg-surface px-1.5 py-0.2 text-[10px] font-semibold text-text-muted">
              {{ group.members.length }}
            </span>
          </NuxtLink>

          <span v-if="canManage(group.myRole)" class="text-[11px] font-medium text-primary">
            ✓ {{ t('members.managed') }}
          </span>
        </div>

        <!-- Members List -->
        <ul class="divide-y divide-border">
          <li
            v-for="m in group.members"
            :key="m.user_id"
            class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-surface-alt/20"
          >
            <!-- Member Identity & Status -->
            <div class="flex min-w-0 items-center gap-3">
              <AppAvatar
                :src="m.profile?.avatar_url"
                :name="m.profile?.display_name"
                size="h-8 w-8"
              />
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <p class="truncate text-xs font-semibold text-text">
                    {{ m.profile?.display_name ?? '—' }}
                  </p>
                  <span v-if="m.user_id === data.uid" class="border border-primary/20 bg-primary/10 px-1 py-0.2 text-[9px] font-semibold text-primary">
                    {{ t('workspace.you') }}
                  </span>
                </div>

                <!-- Active Tasks Count Badge -->
                <p class="mt-0.5 flex items-center gap-1.5 text-[11px] text-text-muted">
                  <span class="inline-flex items-center gap-1">
                    <AppIcon name="tasks" class="h-3 w-3 text-text-muted" />
                    {{ t('members.activeTasks') }}:
                    <strong class="font-bold" :class="getActiveTasks(m.user_id) > 0 ? 'text-primary' : 'text-text-muted'">
                      {{ getActiveTasks(m.user_id) }}
                    </strong>
                  </span>
                </p>
              </div>
            </div>

            <!-- Role Management / Badge -->
            <div class="flex items-center gap-2">
              <template v-if="canManage(group.myRole) && m.role !== 'owner'">
                <div class="w-32">
                  <AppSelect
                    :model-value="m.role"
                    :options="roleOptions"
                    @update:model-value="changeRole(m, $event)"
                  />
                </div>
                <button
                  type="button"
                  class="border border-border p-2 text-text-muted transition hover:border-danger/30 hover:bg-danger/10 hover:text-danger"
                  :aria-label="t('members.remove')"
                  :title="t('members.remove')"
                  @click="askRemove(m, group.workspaceName)"
                >
                  <AppIcon name="trash" class="h-3.5 w-3.5" />
                </button>
              </template>

              <span
                v-else
                class="border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                :class="ROLE_BADGE_CLASSES[m.role]"
              >
                {{ t(`role.${m.role}`) }}
              </span>
            </div>
          </li>
        </ul>
      </section>
    </div>

    <!-- Remove Member Modal -->
    <AppModal :show="!!memberToRemove" max-width="max-w-sm" @close="memberToRemove = null">
      <div v-if="memberToRemove" class="text-center">
        <span class="mx-auto grid h-12 w-12 place-items-center bg-danger/10 text-danger">
          <AppIcon name="trash" class="h-6 w-6" />
        </span>
        <h2 class="mt-3 text-base font-bold text-text">{{ t('members.removeTitle') }}</h2>
        <p class="mt-1.5 text-xs leading-relaxed text-text-muted">
          {{ t('members.removeConfirm', {
            name: memberToRemove.m.profile?.display_name ?? '—',
            workspace: memberToRemove.workspaceName
          }) }}
        </p>
        <div class="mt-5 flex gap-2">
          <button
            type="button"
            class="flex-1 border border-border px-3 py-1.5 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
            @click="memberToRemove = null"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            type="button"
            :disabled="removing"
            class="inline-flex flex-1 items-center justify-center gap-1.5 border border-danger bg-danger px-3 py-1.5 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90 disabled:opacity-60"
            @click="confirmRemove"
          >
            <AppIcon name="trash" class="h-3.5 w-3.5" />
            {{ removing ? t('common.loading') : t('members.remove') }}
          </button>
        </div>
      </div>
    </AppModal>
  </div>
</template>
