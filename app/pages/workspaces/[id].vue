<script setup lang="ts">
import { resolveCapabilities, ROLE_BADGE_CLASSES } from '~/utils/permissions'
import type { WorkspaceRole } from '~/utils/permissions'
import { formatDate as _formatDate, initials } from '~/utils/dates'

const route = useRoute()
const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const toast = useToast()
const taskModal = useTaskModal()

const workspaceId = route.params.id as string

const { data, pending, error, refresh } = await useAsyncData(
  `workspace-${workspaceId}`,
  async () => {
    const [
      wsRes,
      membersRes,
      projectsRes,
      linksRes,
      roleRes,
      authRes,
      tasksRes
    ] = await Promise.all([
      supabase
        .from('workspaces')
        .select('id, name, created_at')
        .eq('id', workspaceId)
        .single(),
      supabase
        .from('workspace_members')
        .select('user_id, role, created_at, profile:user_profiles (display_name, avatar_url)')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true }),
      supabase
        .from('projects')
        .select('id, name, description, created_at')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false }),
      supabase
        .from('invite_links')
        .select('id, token, role, created_at')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false }),
      supabase.rpc('workspace_role', { ws_id: workspaceId }),
      supabase.auth.getUser(),
      supabase
        .from('tasks')
        .select('id, project_id, title, status, priority, due_date')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false })
    ])
    if (wsRes.error) throw wsRes.error
    if (membersRes.error) throw membersRes.error
    if (projectsRes.error) throw projectsRes.error
    if (roleRes.error) throw roleRes.error

    const allTasks = tasksRes.data ?? []
    const taskCount = allTasks.length
    const doneCount = allTasks.filter((tk) => tk.status === 'done').length

    const byProject = new Map<
      string,
      {
        total: number
        todo: number
        inProgress: number
        done: number
        previewTasks: typeof allTasks
      }
    >()
    for (const tk of allTasks) {
      const c = byProject.get(tk.project_id) ?? {
        total: 0,
        todo: 0,
        inProgress: 0,
        done: 0,
        previewTasks: []
      }
      c.total++
      if (tk.status === 'done') c.done++
      else if (tk.status === 'in_progress') c.inProgress++
      else c.todo++
      if (c.previewTasks.length < 3) {
        c.previewTasks.push(tk)
      }
      byProject.set(tk.project_id, c)
    }

    const projectsWithStats = (projectsRes.data ?? []).map((p) => {
      const c = byProject.get(p.id) ?? {
        total: 0,
        todo: 0,
        inProgress: 0,
        done: 0,
        previewTasks: []
      }
      const pct = c.total ? Math.round((c.done / c.total) * 100) : 0
      return {
        ...p,
        total: c.total,
        todo: c.todo,
        inProgress: c.inProgress,
        done: c.done,
        pct,
        previewTasks: c.previewTasks
      }
    })

    return {
      workspace: wsRes.data,
      members: membersRes.data ?? [],
      projects: projectsWithStats,
      links: linksRes.data ?? [],
      myRole: (roleRes.data ?? null) as WorkspaceRole | null,
      myUserId: authRes.data.user?.id ?? null,
      taskCount,
      doneCount,
      progress: taskCount ? Math.round((doneCount / taskCount) * 100) : 0
    }
  },
  { lazy: true }
)

watch(taskModal.refreshTrigger, () => refresh())

const capabilities = computed(() =>
  data.value?.myRole ? resolveCapabilities(data.value.myRole) : null
)

const projectSearch = ref('')
const statusFilter = ref<'all' | 'active' | 'done'>('all')

const filteredProjects = computed(() => {
  let list = data.value?.projects ?? []
  if (statusFilter.value === 'active') {
    list = list.filter((p) => p.total === 0 || p.done < p.total)
  } else if (statusFilter.value === 'done') {
    list = list.filter((p) => p.total > 0 && p.done === p.total)
  }
  const q = projectSearch.value.trim().toLowerCase()
  if (!q) return list
  return list.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.description ?? '').toLowerCase().includes(q)
  )
})

// --- Members & Invite Modal ---
const showMembersModal = ref(false)
const membersModalTab = ref<'members' | 'invites'>('members')

function openMembersModal(tab: 'members' | 'invites' = 'members') {
  membersModalTab.value = tab
  showMembersModal.value = true
}

// --- Edit Workspace Name Modal ---
const showEditWsModal = ref(false)
const editWsName = ref('')
const savingWs = ref(false)

function openEditWsModal() {
  editWsName.value = data.value?.workspace.name ?? ''
  showEditWsModal.value = true
}

async function saveWorkspaceName() {
  const name = editWsName.value.trim()
  if (!name) return
  savingWs.value = true
  const { error: updateErr } = await supabase
    .from('workspaces')
    .update({ name })
    .eq('id', workspaceId)
  savingWs.value = false
  if (updateErr) {
    toast.error(t('error.generic'))
    return
  }
  showEditWsModal.value = false
  toast.success(t('workspace.nameSaved'))
  await refresh()
}

// --- Create Project Modal ---
const showProjectForm = ref(false)
const projectName = ref('')
const projectDescription = ref('')
const projectNameInput = ref<HTMLInputElement | null>(null)
const creatingProject = ref(false)
const projectError = ref('')

function openProjectForm() {
  showProjectForm.value = true
  projectError.value = ''
  nextTick(() => projectNameInput.value?.focus())
}

function cancelProjectForm() {
  showProjectForm.value = false
  projectName.value = ''
  projectDescription.value = ''
  projectError.value = ''
}

async function createProject() {
  const name = projectName.value.trim()
  if (!name) return
  creatingProject.value = true
  projectError.value = ''
  const { data: created, error: insertError } = await supabase
    .from('projects')
    .insert({
      workspace_id: workspaceId,
      name,
      description: projectDescription.value.trim(),
      created_by: data.value?.myUserId
    })
    .select('id')
    .single()
  creatingProject.value = false
  if (insertError || !created) {
    projectError.value = t('error.generic')
    return
  }
  cancelProjectForm()
  toast.success(t('project.createdSuccess'))
  await refresh()
  await navigateTo(`/projects/${created.id}`)
}

// --- Invite Links ---
const INVITABLE_ROLES = ['admin', 'member', 'viewer'] as const
const linkRole = ref<(typeof INVITABLE_ROLES)[number]>('member')
const creatingLink = ref(false)
const linkError = ref('')
const copiedToken = ref<string | null>(null)

const siteOrigin = useRequestURL().origin
function linkUrl(token: string) {
  return `${siteOrigin}/join/${token}`
}

async function createLink() {
  creatingLink.value = true
  linkError.value = ''
  const { error: insertError } = await supabase.from('invite_links').insert({
    workspace_id: workspaceId,
    role: linkRole.value,
    created_by: data.value?.myUserId
  })
  creatingLink.value = false
  if (insertError) {
    linkError.value = t('error.generic')
    return
  }
  toast.success(t('workspace.linkCreated'))
  await refresh()
}

async function copyLink(token: string) {
  try {
    await navigator.clipboard.writeText(linkUrl(token))
    copiedToken.value = token
    toast.success(t('invite.copied'))
    setTimeout(() => {
      if (copiedToken.value === token) copiedToken.value = null
    }, 2000)
  } catch {
    // Clipboard may be blocked
  }
}

async function deleteLink(id: string) {
  const { error: deleteError } = await supabase.from('invite_links').delete().eq('id', id)
  if (!deleteError) await refresh()
}

const formatDate = (iso?: string | null) => _formatDate(iso, locale.value)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <p v-if="pending && !data" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

    <template v-else-if="error || !data">
      <div class="border border-border bg-surface p-8 text-center shadow-card">
        <p class="text-sm text-text-muted">{{ t('error.notFound') }}</p>
        <NuxtLink to="/workspaces" class="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
          <AppIcon name="chevron-left" class="h-3.5 w-3.5" />
          {{ t('common.back') }}
        </NuxtLink>
      </div>
    </template>

    <template v-else>
      <!-- ===================================================== -->
      <!-- COMPACT WORKSPACE HEADER (Focus on Projects & Tasks)  -->
      <!-- ===================================================== -->
      <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div class="flex items-center gap-3.5 min-w-0">
          <span class="grid h-11 w-11 shrink-0 place-items-center bg-primary/10 text-base font-bold text-primary">
            {{ initials(data.workspace.name) }}
          </span>
          <div class="min-w-0">
            <div class="flex items-center gap-2 text-xs text-text-muted">
              <NuxtLink
                to="/workspaces"
                class="inline-flex items-center gap-1 font-medium transition hover:text-primary"
              >
                <AppIcon name="chevron-left" class="h-3.5 w-3.5" />
                {{ t('nav.workspaces') }}
              </NuxtLink>
              <span>·</span>
              <span>{{ data.projects.length }} {{ t('workspace.projects') }}</span>
              <span>·</span>
              <span>{{ t('project.completedLabel') }} {{ data.doneCount }}/{{ data.taskCount }} {{ t('workspace.tasks') }} ({{ data.progress }}%)</span>
            </div>

            <div class="mt-0.5 flex flex-wrap items-center gap-2">
              <h1 class="truncate text-xl font-bold text-text sm:text-2xl">{{ data.workspace.name }}</h1>
              <span
                v-if="data.myRole"
                class="shrink-0 border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                :class="ROLE_BADGE_CLASSES[data.myRole]"
              >
                {{ t(`role.${data.myRole}`) }}
              </span>
              <button
                v-if="data.myRole === 'owner' || data.myRole === 'admin'"
                type="button"
                class="p-1 text-text-muted transition hover:text-primary"
                :title="t('workspace.editName')"
                @click="openEditWsModal"
              >
                <AppIcon name="settings" class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        <!-- Right Actions: Members Modal Button + Create Project Button -->
        <div class="flex flex-wrap items-center gap-2">
          <!-- Members Button (Opens Modal with Member Avatar Preview) -->
          <button
            type="button"
            class="inline-flex h-9 items-center gap-2 border border-border bg-surface px-3 text-xs font-semibold text-text shadow-xs transition hover:border-primary/50 hover:bg-surface-alt"
            @click="openMembersModal('members')"
          >
            <div class="flex -space-x-1.5 overflow-hidden">
              <AppAvatar
                v-for="m in data.members.slice(0, 3)"
                :key="m.user_id"
                :src="m.profile?.avatar_url"
                :name="m.profile?.display_name"
                size="h-5 w-5"
                class="ring-1 ring-surface"
              />
            </div>
            <span>{{ t('workspace.members') }} ({{ data.members.length }})</span>
          </button>

          <!-- Quick Invite Button (Managers) -->
          <button
            v-if="capabilities?.manageMembers"
            type="button"
            class="inline-flex h-9 items-center gap-1.5 border border-border bg-surface px-3 text-xs font-semibold text-text shadow-xs transition hover:border-primary/50 hover:bg-surface-alt"
            @click="openMembersModal('invites')"
          >
            <AppIcon name="user-plus" class="h-3.5 w-3.5 text-primary" />
            <span>{{ t('invite.send') }}</span>
          </button>

          <!-- Create Project Button -->
          <button
            v-if="capabilities?.manageProjects"
            type="button"
            class="inline-flex h-9 items-center gap-1.5 bg-primary px-3.5 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover"
            @click="openProjectForm"
          >
            <AppIcon name="plus" class="h-3.5 w-3.5" />
            <span>{{ t('project.create') }}</span>
          </button>
        </div>
      </div>

      <!-- ===================================================== -->
      <!-- PROJECTS & TASKS FILTER BAR                           -->
      <!-- ===================================================== -->
      <div class="mt-4 flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-2.5 shadow-card">
        <div class="flex flex-wrap items-center gap-1">
          <button
            type="button"
            class="px-3 py-1.5 text-xs font-semibold transition"
            :class="statusFilter === 'all' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:bg-surface-alt hover:text-text'"
            @click="statusFilter = 'all'"
          >
            {{ t('workspace.allProjects') }} ({{ data.projects.length }})
          </button>
          <button
            type="button"
            class="px-3 py-1.5 text-xs font-semibold transition"
            :class="statusFilter === 'active' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:bg-surface-alt hover:text-text'"
            @click="statusFilter = 'active'"
          >
            {{ t('project.tabActive') }} ({{ data.projects.filter(p => p.total === 0 || p.done < p.total).length }})
          </button>
          <button
            type="button"
            class="px-3 py-1.5 text-xs font-semibold transition"
            :class="statusFilter === 'done' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:bg-surface-alt hover:text-text'"
            @click="statusFilter = 'done'"
          >
            {{ t('project.tabDone') }} ({{ data.projects.filter(p => p.total > 0 && p.done === p.total).length }})
          </button>
        </div>

        <div class="relative w-full sm:w-64">
          <AppIcon name="search" class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          <input
            v-model="projectSearch"
            type="text"
            :placeholder="t('project.searchPlaceholder')"
            class="h-8 w-full border border-border bg-surface pl-8 pr-7 text-xs text-text placeholder:text-text-muted/60 focus:border-primary focus:outline-hidden"
          />
          <button
            v-if="projectSearch"
            type="button"
            class="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text"
            @click="projectSearch = ''"
          >
            <AppIcon name="x" class="h-3 w-3" />
          </button>
        </div>
      </div>

      <!-- ===================================================== -->
      <!-- PROJECTS & TASKS WORKSPACE HUB                        -->
      <!-- ===================================================== -->
      <div
        v-if="filteredProjects.length === 0"
        class="mt-4 border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
      >
        <AppIcon name="projects" class="mx-auto mb-2 h-8 w-8 text-text-muted/40" />
        <p class="font-semibold text-text">
          {{ data.projects.length === 0 ? t('project.empty') : t('project.emptyFiltered') }}
        </p>
        <button
          v-if="data.projects.length === 0 && capabilities?.manageProjects"
          type="button"
          class="mt-3 inline-flex items-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-fg"
          @click="openProjectForm"
        >
          <AppIcon name="plus" class="h-3.5 w-3.5" />
          {{ t('project.create') }}
        </button>
      </div>

      <div v-else class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div
          v-for="project in filteredProjects"
          :key="project.id"
          class="flex flex-col justify-between border border-border bg-surface p-4 shadow-card transition hover:border-primary/50"
        >
          <div>
            <!-- Project Card Header -->
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="grid h-9 w-9 shrink-0 place-items-center bg-primary/10 text-primary">
                  <AppIcon name="projects" class="h-4 w-4" />
                </span>
                <div class="min-w-0">
                  <NuxtLink
                    :to="`/projects/${project.id}`"
                    class="truncate block text-sm font-bold text-text transition hover:text-primary"
                  >
                    {{ project.name }}
                  </NuxtLink>
                  <p v-if="project.description" class="truncate text-xs text-text-muted">
                    {{ project.description }}
                  </p>
                </div>
              </div>

              <NuxtLink
                :to="`/projects/${project.id}`"
                class="shrink-0 border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-fg"
              >
                {{ t('project.openBoard') }} →
              </NuxtLink>
            </div>

            <!-- Progress + Status Counts -->
            <div class="mt-3.5 flex items-center justify-between gap-3 text-[11px]">
              <div class="flex flex-wrap items-center gap-3 text-text-muted">
                <span class="inline-flex items-center gap-1">
                  <span class="h-2 w-2 rounded-full bg-info" />
                  {{ t('taskStatus.todo') }} {{ project.todo }}
                </span>
                <span class="inline-flex items-center gap-1">
                  <span class="h-2 w-2 rounded-full bg-warning" />
                  {{ t('taskStatus.in_progress') }} {{ project.inProgress }}
                </span>
                <span class="inline-flex items-center gap-1">
                  <span class="h-2 w-2 rounded-full bg-success" />
                  {{ t('taskStatus.done') }} {{ project.done }}
                </span>
              </div>
              <span class="font-bold text-primary">{{ project.pct }}%</span>
            </div>
            <div class="mt-1.5 h-1.5 w-full bg-surface-alt overflow-hidden">
              <div class="h-full bg-primary transition-all" :style="{ width: `${project.pct}%` }" />
            </div>

            <!-- Recent Tasks Preview inside Project Card (Click to open 2-col TaskDetail Modal!) -->
            <div class="mt-3.5 border-t border-border/60 pt-2.5">
              <div v-if="project.previewTasks.length === 0" class="py-2 text-center text-xs text-text-muted">
                {{ t('project.noTasksYet') }}
              </div>
              <ul v-else class="divide-y divide-border/50">
                <li
                  v-for="tk in project.previewTasks"
                  :key="tk.id"
                  class="flex items-center justify-between gap-2 py-1.5 text-xs cursor-pointer transition hover:bg-surface-alt/50 px-1.5 -mx-1.5"
                  @click="taskModal.open(tk.id)"
                >
                  <div class="flex min-w-0 items-center gap-2">
                    <AppIcon
                      :name="tk.status === 'done' ? 'check-circle' : tk.status === 'in_progress' ? 'play' : 'circle'"
                      class="h-3.5 w-3.5 shrink-0"
                      :class="tk.status === 'done' ? 'text-success' : tk.status === 'in_progress' ? 'text-warning' : 'text-info'"
                    />
                    <span
                      class="truncate font-medium"
                      :class="tk.status === 'done' ? 'line-through text-text-muted' : 'text-text hover:text-primary'"
                    >
                      {{ tk.title }}
                    </span>
                  </div>
                  <span v-if="tk.due_date" class="shrink-0 text-[10px] text-text-muted">
                    {{ formatDate(tk.due_date) }}
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <!-- Footer Link if more than 3 tasks -->
          <div v-if="project.total > 3" class="mt-2 pt-2 border-t border-border/40 text-right">
            <NuxtLink
              :to="`/projects/${project.id}`"
              class="text-[11px] font-semibold text-text-muted hover:text-primary"
            >
              {{ t('project.viewAllTasksCount', { count: project.total }) }} →
            </NuxtLink>
          </div>
        </div>
      </div>
    </template>

    <!-- ===================================================== -->
    <!-- MODAL 1: MEMBERS & INVITE LINKS                       -->
    <!-- ===================================================== -->
    <AppModal :show="showMembersModal" max-width="max-w-lg" @close="showMembersModal = false">
      <div v-if="data">
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary/10 text-primary">
              <AppIcon name="members" class="h-4 w-4" />
            </span>
            <div>
              <h2 class="text-base font-bold text-text">{{ data.workspace.name }}</h2>
              <p class="text-[11px] text-text-muted">{{ t('workspace.membersAndInvites') }}</p>
            </div>
          </div>
          <button
            type="button"
            class="p-1 text-text-muted transition hover:text-text"
            @click="showMembersModal = false"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <!-- Sub-tabs inside modal if manager -->
        <div v-if="capabilities?.manageMembers" class="mt-3 flex gap-1 border-b border-border pb-2.5">
          <button
            type="button"
            class="px-3 py-1 text-xs font-semibold transition"
            :class="membersModalTab === 'members' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:bg-surface-alt hover:text-text'"
            @click="membersModalTab = 'members'"
          >
            {{ t('workspace.membersListTab', { count: data.members.length }) }}
          </button>
          <button
            type="button"
            class="px-3 py-1 text-xs font-semibold transition"
            :class="membersModalTab === 'invites' ? 'bg-primary text-primary-fg' : 'text-text-muted hover:bg-surface-alt hover:text-text'"
            @click="membersModalTab = 'invites'"
          >
            {{ t('workspace.inviteLinksTab', { count: data.links.length }) }}
          </button>
        </div>

        <!-- Tab: Members List -->
        <div v-if="membersModalTab === 'members'" class="mt-3 max-h-80 overflow-y-auto divide-y divide-border">
          <div
            v-for="member in data.members"
            :key="member.user_id"
            class="flex items-center justify-between py-2.5"
          >
            <div class="flex min-w-0 items-center gap-3">
              <AppAvatar
                :src="member.profile?.avatar_url"
                :name="member.profile?.display_name"
                size="h-8 w-8"
              />
              <div class="min-w-0">
                <p class="truncate text-xs font-bold text-text">
                  {{ member.profile?.display_name ?? '—' }}
                  <span v-if="member.user_id === data.myUserId" class="ml-1 font-normal text-primary">
                    ({{ t('workspace.you') }})
                  </span>
                </p>
                <p class="text-[11px] text-text-muted">
                  {{ t('workspace.joinedAt') }} {{ formatDate(member.created_at) }}
                </p>
              </div>
            </div>
            <span
              class="shrink-0 border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
              :class="ROLE_BADGE_CLASSES[member.role]"
            >
              {{ t(`role.${member.role}`) }}
            </span>
          </div>
        </div>

        <!-- Tab: Invite Links -->
        <div v-else-if="capabilities?.manageMembers" class="mt-3">
          <form class="flex items-end gap-2" @submit.prevent="createLink">
            <div class="flex-1">
              <label class="mb-1 block text-xs font-semibold text-text">{{ t('invite.roleLabel') }}</label>
              <select
                v-model="linkRole"
                class="h-9 w-full border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-hidden"
              >
                <option v-for="r in INVITABLE_ROLES" :key="r" :value="r">
                  {{ t(`role.${r}`) }}
                </option>
              </select>
            </div>
            <button
              type="submit"
              :disabled="creatingLink"
              class="inline-flex h-9 items-center gap-1.5 bg-primary px-3.5 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
            >
              <AppIcon name="plus" class="h-3.5 w-3.5" />
              {{ creatingLink ? t('common.loading') : t('invite.createLink') }}
            </button>
          </form>
          <p v-if="linkError" class="mt-2 text-xs text-danger">{{ linkError }}</p>

          <div class="mt-4 max-h-60 overflow-y-auto space-y-2">
            <p v-if="data.links.length === 0" class="border border-dashed border-border p-6 text-center text-xs text-text-muted">
              {{ t('invite.linksEmpty') }}
            </p>
            <div
              v-for="link in data.links"
              :key="link.id"
              class="flex items-center gap-2 border border-border bg-surface-alt/40 p-2.5"
            >
              <span
                class="shrink-0 border px-1.5 py-0.2 text-[10px] font-semibold uppercase"
                :class="ROLE_BADGE_CLASSES[link.role]"
              >
                {{ t(`role.${link.role}`) }}
              </span>
              <span class="min-w-0 flex-1 truncate text-xs text-text-muted font-mono">{{ linkUrl(link.token) }}</span>
              <button
                type="button"
                class="shrink-0 border border-border bg-surface px-2.5 py-1 text-xs font-semibold transition hover:bg-surface-alt"
                :class="copiedToken === link.token ? 'text-success border-success/40' : 'text-text'"
                @click="copyLink(link.token)"
              >
                {{ copiedToken === link.token ? t('invite.copied') : t('invite.copyLink') }}
              </button>
              <button
                type="button"
                class="shrink-0 p-1 text-text-muted transition hover:bg-danger/10 hover:text-danger"
                :title="t('invite.revoke')"
                @click="deleteLink(link.id)"
              >
                <AppIcon name="trash" class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </AppModal>

    <!-- ===================================================== -->
    <!-- MODAL 2: EDIT WORKSPACE NAME                          -->
    <!-- ===================================================== -->
    <AppModal :show="showEditWsModal" max-width="max-w-sm" @close="showEditWsModal = false">
      <div>
        <div class="flex items-center justify-between border-b border-border pb-3">
          <h2 class="text-base font-bold text-text">{{ t('workspace.editName') }}</h2>
          <button type="button" class="p-1 text-text-muted hover:text-text" @click="showEditWsModal = false">
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>
        <form class="mt-4 space-y-3.5" @submit.prevent="saveWorkspaceName">
          <div>
            <label class="mb-1 block text-xs font-semibold text-text">{{ t('workspace.namePlaceholder') }} <span class="text-danger">*</span></label>
            <input
              v-model="editWsName"
              type="text"
              required
              maxlength="80"
              class="h-9 w-full border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-hidden"
            />
          </div>
          <div class="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border px-3.5 py-1.5 text-xs font-medium text-text-muted hover:bg-surface-alt"
              @click="showEditWsModal = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="savingWs || !editWsName.trim()"
              class="bg-primary px-4 py-1.5 text-xs font-semibold text-primary-fg hover:bg-primary-hover disabled:opacity-50"
            >
              {{ savingWs ? t('common.loading') : t('common.save') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>

    <!-- ===================================================== -->
    <!-- MODAL 3: CREATE PROJECT                               -->
    <!-- ===================================================== -->
    <AppModal :show="showProjectForm" max-width="max-w-md" @close="cancelProjectForm">
      <div>
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary text-primary-fg">
              <AppIcon name="projects" class="h-4 w-4" />
            </span>
            <div>
              <h2 class="text-base font-bold text-text">{{ t('project.create') }}</h2>
              <p class="text-[11px] text-text-muted">{{ data?.workspace.name }}</p>
            </div>
          </div>
          <button
            type="button"
            class="p-1 text-text-muted transition hover:text-text"
            @click="cancelProjectForm"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <form class="mt-4 space-y-3.5" @submit.prevent="createProject">
          <div>
            <label class="mb-1 block text-xs font-semibold text-text">
              {{ t('project.namePlaceholder') }} <span class="text-danger">*</span>
            </label>
            <input
              ref="projectNameInput"
              v-model="projectName"
              type="text"
              required
              maxlength="80"
              :placeholder="t('project.namePlaceholder')"
              class="h-9 w-full border border-border bg-surface px-3 text-xs text-text focus:border-primary focus:outline-hidden"
              @keyup.esc="cancelProjectForm"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs font-semibold text-text">{{ t('project.descriptionPlaceholder') }}</label>
            <textarea
              v-model="projectDescription"
              rows="3"
              maxlength="500"
              :placeholder="t('project.descriptionPlaceholder')"
              class="w-full border border-border bg-surface p-2.5 text-xs text-text focus:border-primary focus:outline-hidden resize-none"
            />
          </div>
          <p v-if="projectError" class="text-xs text-danger">{{ projectError }}</p>

          <div class="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border px-3.5 py-1.5 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
              @click="cancelProjectForm"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="creatingProject || !projectName.trim()"
              class="inline-flex items-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
            >
              <AppIcon name="plus" class="h-3.5 w-3.5" />
              {{ creatingProject ? t('common.loading') : t('project.create') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>
  </div>
</template>
