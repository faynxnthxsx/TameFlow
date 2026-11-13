<script setup lang="ts">
import { formatDate as _formatDate, initials } from '~/utils/dates'
import { ROLE_BADGE_CLASSES } from '~/utils/permissions'

const { t, locale } = useI18n()
const store = useWorkspacesStore()
const toast = useToast()

const search = ref('')
const newName = ref('')
const creating = ref(false)
const showForm = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)
const view = ref<'grid' | 'list'>('grid')

function openForm() {
  showForm.value = true
  nextTick(() => nameInput.value?.focus())
}

function cancelForm() {
  showForm.value = false
  newName.value = ''
}

const { pending } = await useAsyncData(
  'workspaces',
  async () => {
    await store.fetchWorkspaces()
    return true
  },
  { lazy: true }
)

async function create() {
  const name = newName.value.trim()
  if (!name) return
  creating.value = true
  try {
    const id = await store.createWorkspace(name)
    newName.value = ''
    showForm.value = false
    toast.success('สร้างทีมสำเร็จ')
    await navigateTo(`/workspaces/${id}`)
  } catch {
    toast.error(t('error.generic'))
  } finally {
    creating.value = false
  }
}

const formatDate = (iso?: string | null) => _formatDate(iso, locale.value)

const filteredWorkspaces = computed(() => {
  const list = store.workspaces ?? []
  if (!search.value.trim()) return list
  const q = search.value.trim().toLowerCase()
  return list.filter((w) => w.name.toLowerCase().includes(q))
})
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <!-- Header + Controls in one clean row -->
    <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div>
        <div class="flex items-center gap-2.5">
          <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('workspace.listTitle') }}</h1>
          <span
            v-if="store.loaded && store.workspaces.length"
            class="border border-primary/20 bg-primary/10 px-2 py-0.2 text-xs font-bold text-primary"
          >
            {{ store.workspaces.length }}
          </span>
        </div>
        <p class="mt-0.5 text-xs text-text-muted">{{ t('workspace.subtitle') }}</p>
      </div>

      <!-- Search + View Toggle + Create Team Button -->
      <div class="flex flex-wrap items-center gap-2">
        <div v-if="store.workspaces.length > 1" class="relative w-48 sm:w-60">
          <AppIcon name="search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            v-model="search"
            type="text"
            placeholder="ค้นหาชื่อทีม..."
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

        <div v-if="store.workspaces.length > 0" class="flex items-center border border-border bg-surface p-0.5">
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

        <button
          type="button"
          class="inline-flex h-9 items-center gap-1.5 border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-fg shadow-card transition hover:bg-primary-hover"
          @click="openForm"
        >
          <AppIcon name="plus" class="h-3.5 w-3.5" />
          {{ t('workspace.create') }}
        </button>
      </div>
    </div>

    <!-- Loading -->
    <p v-if="pending && !store.loaded" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

    <!-- Empty State -->
    <div
      v-else-if="store.workspaces.length === 0"
      class="mt-4 flex flex-col items-center gap-3 border border-dashed border-border bg-surface/50 p-12 text-center"
    >
      <span class="grid h-12 w-12 place-items-center bg-primary/10 text-primary">
        <AppIcon name="workspace" class="h-6 w-6" />
      </span>
      <p class="font-semibold text-text">{{ t('workspace.empty') }}</p>
      <button
        type="button"
        class="mt-2 inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-fg shadow-card transition hover:bg-primary-hover"
        @click="openForm"
      >
        <AppIcon name="plus" class="h-3.5 w-3.5" />
        {{ t('workspace.create') }}
      </button>
    </div>

    <!-- Search No Result -->
    <div
      v-else-if="filteredWorkspaces.length === 0"
      class="mt-4 border border-dashed border-border bg-surface/50 p-12 text-center text-text-muted"
    >
      <AppIcon name="search" class="mx-auto mb-2 h-8 w-8 text-text-muted/40" />
      <p class="font-semibold text-text">ไม่พบทีมที่ตรงกับ "{{ search }}"</p>
      <button
        type="button"
        class="mt-2 border border-border bg-surface px-3 py-1.5 text-xs text-text hover:bg-surface-alt"
        @click="search = ''"
      >
        ล้างคำค้นหา
      </button>
    </div>

    <!-- Grid View (Clean, Uncluttered Cards) -->
    <div v-else-if="view === 'grid'" class="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
      <NuxtLink
        v-for="ws in filteredWorkspaces"
        :key="ws.id"
        :to="`/workspaces/${ws.id}`"
        class="group flex flex-col justify-between border border-border bg-surface p-4 shadow-card transition hover:border-primary/60 hover:shadow-md"
      >
        <div>
          <!-- Card Header: Avatar + Name + Role -->
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="grid h-10 w-10 shrink-0 place-items-center bg-primary/10 text-sm font-bold text-primary">
                {{ initials(ws.name) }}
              </span>
              <div class="min-w-0">
                <h2 class="truncate text-sm font-bold text-text transition group-hover:text-primary">
                  {{ ws.name }}
                </h2>
                <p class="text-[11px] text-text-muted">
                  {{ t('workspace.createdAt') }} {{ formatDate(ws.createdAt) }}
                </p>
              </div>
            </div>

            <span
              class="shrink-0 border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
              :class="ROLE_BADGE_CLASSES[ws.role]"
            >
              {{ t(`role.${ws.role}`) }}
            </span>
          </div>

          <!-- Inline Metrics Pills (Single clean row, no redundant boxes) -->
          <div class="mt-4 flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <span class="inline-flex items-center gap-1.5 bg-surface-alt/70 px-2.5 py-1">
              <AppIcon name="projects" class="h-3.5 w-3.5 text-primary" />
              <strong class="text-text">{{ ws.projectCount }}</strong> {{ t('workspace.projects') }}
            </span>
            <span class="inline-flex items-center gap-1.5 bg-surface-alt/70 px-2.5 py-1">
              <AppIcon name="members" class="h-3.5 w-3.5 text-brand-accent" />
              <strong class="text-text">{{ ws.memberCount }}</strong> {{ t('workspace.members') }}
            </span>
            <span class="inline-flex items-center gap-1.5 bg-surface-alt/70 px-2.5 py-1">
              <AppIcon name="tasks" class="h-3.5 w-3.5 text-success" />
              <strong class="text-text">{{ ws.taskCount }}</strong> {{ t('workspace.tasks') }}
            </span>
          </div>
        </div>

        <!-- Bottom: Progress + Action Link -->
        <div class="mt-4 border-t border-border/60 pt-3">
          <div class="flex items-center justify-between text-[11px]">
            <span class="text-text-muted">{{ t('workspace.progress') }}</span>
            <span class="font-bold text-primary">{{ ws.progress }}%</span>
          </div>
          <div class="mt-1.5 h-1.5 w-full bg-surface-alt overflow-hidden">
            <div
              class="h-full bg-primary transition-all"
              :style="{ width: `${ws.progress}%` }"
            />
          </div>
          <div class="mt-2.5 flex items-center justify-end text-[11px]">
            <span class="font-semibold text-primary transition group-hover:translate-x-0.5">
              จัดการทีม →
            </span>
          </div>
        </div>
      </NuxtLink>
    </div>

    <!-- List View (Compact Rows) -->
    <div v-else class="mt-4 space-y-2">
      <NuxtLink
        v-for="ws in filteredWorkspaces"
        :key="ws.id"
        :to="`/workspaces/${ws.id}`"
        class="group flex flex-wrap items-center justify-between gap-4 border border-border bg-surface p-3.5 shadow-card transition hover:border-primary/60 hover:bg-surface-alt/30"
      >
        <div class="flex min-w-0 items-center gap-3">
          <span class="grid h-9 w-9 shrink-0 place-items-center bg-primary/10 text-xs font-bold text-primary">
            {{ initials(ws.name) }}
          </span>
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h2 class="truncate text-sm font-bold text-text group-hover:text-primary">{{ ws.name }}</h2>
              <span
                class="border px-1.5 py-0.2 text-[10px] font-semibold uppercase tracking-wider"
                :class="ROLE_BADGE_CLASSES[ws.role]"
              >
                {{ t(`role.${ws.role}`) }}
              </span>
            </div>
            <p class="mt-0.5 text-xs text-text-muted">
              {{ ws.projectCount }} {{ t('workspace.projects') }} · {{ ws.memberCount }} {{ t('workspace.members') }} · {{ ws.taskCount }} {{ t('workspace.tasks') }}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-5">
          <div class="w-32 hidden sm:block">
            <div class="flex items-center justify-between text-[11px] text-text-muted mb-1">
              <span>{{ t('workspace.progress') }}</span>
              <span class="font-bold text-text">{{ ws.progress }}%</span>
            </div>
            <div class="h-1.5 w-full bg-surface-alt">
              <div class="h-full bg-primary" :style="{ width: `${ws.progress}%` }" />
            </div>
          </div>

          <span class="text-xs font-semibold text-primary transition group-hover:translate-x-0.5">
            จัดการทีม →
          </span>
        </div>
      </NuxtLink>
    </div>

    <!-- Create Team Modal -->
    <AppModal :show="showForm" max-width="max-w-md" @close="cancelForm">
      <div>
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 place-items-center bg-primary text-primary-fg">
              <AppIcon name="workspace" class="h-4 w-4" />
            </span>
            <h2 class="text-base font-bold text-text">{{ t('workspace.create') }}</h2>
          </div>
          <button
            type="button"
            class="p-1 text-text-muted transition hover:text-text"
            @click="cancelForm"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <form class="mt-4 space-y-4" @submit.prevent="create">
          <div>
            <label class="block text-xs font-semibold text-text">
              {{ t('workspace.namePlaceholder') }} <span class="text-danger">*</span>
            </label>
            <input
              ref="nameInput"
              v-model="newName"
              type="text"
              required
              maxlength="80"
              :placeholder="t('workspace.namePlaceholder')"
              class="mt-1 h-9 w-full border border-border bg-surface px-3 text-xs text-text placeholder:text-text-muted/60 focus:border-primary focus:outline-hidden"
              @keyup.esc="cancelForm"
            />
          </div>

          <div class="flex justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              class="border border-border px-3.5 py-1.5 text-xs font-medium text-text-muted transition hover:bg-surface-alt hover:text-text"
              @click="cancelForm"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="creating || !newName.trim()"
              class="inline-flex items-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-fg shadow-card transition hover:bg-primary-hover disabled:opacity-60"
            >
              <AppIcon name="plus" class="h-3.5 w-3.5" :class="creating ? 'animate-spin' : ''" />
              {{ creating ? t('common.loading') : t('workspace.create') }}
            </button>
          </div>
        </form>
      </div>
    </AppModal>
  </div>
</template>
