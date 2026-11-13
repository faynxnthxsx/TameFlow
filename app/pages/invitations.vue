<script setup lang="ts">
const { t, locale } = useI18n()
const supabase = useSupabaseClient()

const { data, pending, refresh } = await useAsyncData(
  'my-invitations',
  async () => {
    const { data, error } = await supabase.rpc('my_invitations')
    if (error) throw error
    return data ?? []
  },
  { lazy: true }
)

const busyId = ref<string | null>(null)
const errorMsg = ref('')
const showFaq = ref(false)

// "Join with an invite link" box — accepts a full /join/<token> URL or a bare token
const joinInput = ref('')
function parseToken(raw: string) {
  const s = raw.trim()
  const m = s.match(/\/join\/([^/?#\s]+)/)
  if (m) return m[1]
  return s.split(/[/?#]/).filter(Boolean).pop() ?? s
}
function goToLink() {
  const token = parseToken(joinInput.value)
  if (!token) return
  navigateTo(`/join/${encodeURIComponent(token)}`)
}

async function accept(id: string) {
  busyId.value = id
  errorMsg.value = ''
  const { data: workspaceId, error } = await supabase.rpc('accept_invitation', {
    invitation_id: id
  })
  busyId.value = null
  if (error) {
    errorMsg.value = t('error.generic')
    return
  }
  await navigateTo(`/workspaces/${workspaceId}`)
}

async function decline(id: string) {
  busyId.value = id
  errorMsg.value = ''
  const { error } = await supabase.rpc('decline_invitation', { invitation_id: id })
  busyId.value = null
  if (error) {
    errorMsg.value = t('error.generic')
    return
  }
  await refresh()
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', year: 'numeric' })
}

const ROLE_BADGE_CLASSES: Record<string, string> = {
  owner: 'border-primary/30 bg-primary/10 text-primary',
  admin: 'border-info/30 bg-info/10 text-info',
  member: 'border-border bg-surface-alt text-text',
  viewer: 'border-border bg-surface-alt text-text-muted'
}

const STEPS = [
  { icon: 'link', tint: 'bg-primary/10 text-primary', key: 'step1' },
  { icon: 'check', tint: 'bg-success/10 text-success', key: 'step2' },
  { icon: 'members', tint: 'bg-brand-accent/10 text-brand-accent', key: 'step3' }
] as const
</script>

<template>
  <div class="mx-auto max-w-5xl">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div>
        <div class="flex items-center gap-2.5">
          <h1 class="text-2xl font-bold tracking-tight text-text">{{ t('invite.myTitle') }}</h1>
          <span
            v-if="data && data.length"
            class="border border-primary/20 bg-primary/10 px-2 py-0.2 text-xs font-bold text-primary"
          >
            {{ data.length }}
          </span>
        </div>
        <p class="mt-0.5 text-xs text-text-muted">{{ t('invite.mySubtitle') }}</p>
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text shadow-card transition hover:bg-surface-alt"
          @click="showFaq = true"
        >
          <AppIcon name="help" class="h-3.5 w-3.5 text-text-muted" />
          {{ t('invite.faq') }}
        </button>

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

    <!-- Join with an Invite Link (Square, Compact Box) -->
    <div class="mt-4 border border-border bg-surface p-4 shadow-card">
      <div class="flex items-center gap-2.5">
        <span class="grid h-8 w-8 shrink-0 place-items-center bg-primary/10 text-primary">
          <AppIcon name="link" class="h-4 w-4" />
        </span>
        <div class="min-w-0">
          <p class="text-xs font-bold text-text">{{ t('invite.joinByLinkTitle') }}</p>
          <p class="text-[11px] text-text-muted">{{ t('invite.joinByLinkSubtitle') }}</p>
        </div>
      </div>

      <form class="mt-3 flex flex-col gap-2 sm:flex-row" @submit.prevent="goToLink">
        <div class="relative min-w-0 flex-1">
          <AppIcon name="link" class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          <input
            v-model="joinInput"
            type="text"
            :placeholder="t('invite.joinByLinkPlaceholder')"
            class="h-10 w-full border border-border bg-surface pl-9 pr-3 text-sm text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden"
          />
        </div>
        <button
          type="submit"
          :disabled="!joinInput.trim()"
          class="inline-flex shrink-0 items-center justify-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90 disabled:opacity-60"
        >
          <AppIcon name="plus" class="h-3.5 w-3.5" />
          {{ t('invite.joinByLinkButton') }}
        </button>
      </form>
    </div>

    <!-- Error message banner -->
    <div v-if="errorMsg" class="mt-3 border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
      {{ errorMsg }}
    </div>

    <!-- Loading -->
    <p v-if="pending" class="py-12 text-center text-sm text-text-muted">{{ t('common.loading') }}</p>

    <template v-else>
      <!-- Empty State -->
      <div
        v-if="!data || data.length === 0"
        class="mt-4 flex flex-col items-center gap-3 border border-dashed border-border bg-surface/50 p-12 text-center"
      >
        <span class="grid h-12 w-12 place-items-center bg-primary/10 text-primary">
          <AppIcon name="mail" class="h-6 w-6" />
        </span>
        <h2 class="text-sm font-bold text-text">{{ t('invite.emptyTitle') }}</h2>
        <p class="max-w-md text-xs text-text-muted">{{ t('invite.emptySubtitle') }}</p>

        <NuxtLink
          to="/workspaces"
          class="mt-2 inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90"
        >
          <AppIcon name="workspace" class="h-3.5 w-3.5" />
          {{ t('invite.createOwn') }}
        </NuxtLink>
      </div>

      <!-- Invitation List (Square, Compact Cards) -->
      <div v-else class="mt-4 space-y-3">
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">
          คำเชิญที่รอการตอบรับ (Pending Invitations)
        </p>

        <ul class="space-y-2.5">
          <li
            v-for="invite in data"
            :key="invite.id"
            class="flex flex-wrap items-center justify-between gap-3 border border-border bg-surface p-3.5 shadow-card transition hover:border-primary/50"
          >
            <!-- Team Info & Role -->
            <div class="flex items-center gap-3">
              <span class="grid h-9 w-9 shrink-0 place-items-center border border-border bg-primary/10 text-primary">
                <AppIcon name="mail" class="h-4 w-4" />
              </span>
              <div>
                <p class="text-xs font-bold text-text">{{ invite.workspace_name }}</p>
                <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                  <span>{{ t('invite.invitedAs') }}</span>
                  <span
                    class="border px-1.5 py-0.2 text-[9px] font-semibold uppercase tracking-wider"
                    :class="ROLE_BADGE_CLASSES[invite.role]"
                  >
                    {{ t(`role.${invite.role}`) }}
                  </span>
                  <span>· ได้รับเมื่อ {{ formatDate(invite.created_at) }}</span>
                </div>
              </div>
            </div>

            <!-- Action buttons -->
            <div class="flex items-center gap-2">
              <button
                type="button"
                :disabled="busyId === invite.id"
                class="inline-flex items-center gap-1 border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-fg shadow-card transition hover:opacity-90 disabled:opacity-60"
                @click="accept(invite.id)"
              >
                <AppIcon name="check" class="h-3.5 w-3.5" />
                {{ busyId === invite.id ? t('common.loading') : t('invite.accept') }}
              </button>
              <button
                type="button"
                :disabled="busyId === invite.id"
                class="border border-border px-3 py-1.5 text-xs font-medium text-text-muted transition hover:border-danger/30 hover:bg-danger/10 hover:text-danger disabled:opacity-60"
                @click="decline(invite.id)"
              >
                {{ t('invite.decline') }}
              </button>
            </div>
          </li>
        </ul>
      </div>
    </template>

    <!-- FAQ / How it works Modal -->
    <AppModal :show="showFaq" max-width="max-w-md" @close="showFaq = false">
      <div class="p-1">
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2">
            <span class="grid h-7 w-7 place-items-center bg-primary/10 text-primary">
              <AppIcon name="help" class="h-4 w-4" />
            </span>
            <h2 class="text-base font-bold text-text">{{ t('invite.howTitle') }}</h2>
          </div>
          <button
            type="button"
            class="p-1 text-text-muted transition hover:text-text"
            @click="showFaq = false"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>

        <div class="mt-4 space-y-4">
          <div v-for="(step, i) in STEPS" :key="step.key" class="flex gap-3">
            <span
              class="grid h-8 w-8 shrink-0 place-items-center border border-border"
              :class="step.tint"
            >
              <AppIcon :name="step.icon" class="h-4 w-4" />
            </span>
            <div>
              <p class="text-xs font-bold text-text">
                {{ i + 1 }}. {{ t(`invite.${step.key}Title`) }}
              </p>
              <p class="mt-0.5 text-xs text-text-muted">{{ t(`invite.${step.key}Desc`) }}</p>
            </div>
          </div>
        </div>

        <div class="mt-6 flex justify-end border-t border-border pt-3">
          <button
            type="button"
            class="border border-border px-4 py-1.5 text-xs font-medium text-text hover:bg-surface-alt"
            @click="showFaq = false"
          >
            {{ t('common.close', 'ปิด') }}
          </button>
        </div>
      </div>
    </AppModal>
  </div>
</template>
