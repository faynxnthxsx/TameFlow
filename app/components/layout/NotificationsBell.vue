<script setup lang="ts">
import type { RealtimeChannel } from '@supabase/supabase-js'
import { timeAgo } from '~/utils/dates'

const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const user = useSupabaseUser()
const router = useRouter()
const taskModal = useTaskModal()

interface Invite {
  id: string
  workspace_name: string
  role: string
  created_at: string
}

type NotificationType =
  | 'task_assigned'
  | 'task_comment'
  | 'task_due_soon'
  | 'task_overdue'
  | 'chat_mention'
  | 'chat_reply'

interface AppNotification {
  id: string
  type: NotificationType
  task_id: string | null
  workspace_id: string | null
  chat_message_id: string | null
  title: string
  body: string
  read_at: string | null
  created_at: string
}

const invitations = ref<Invite[]>([])
const notifications = ref<AppNotification[]>([])
const open = ref(false)
const root = ref<HTMLElement | null>(null)
onClickOutside(root, () => (open.value = false))

const userId = computed(() => (user.value?.id ?? (user.value as { sub?: string } | null)?.sub) as string | undefined)

async function loadInvites() {
  const { data } = await supabase.rpc('my_invitations')
  invitations.value = (data ?? []) as Invite[]
}

async function loadNotifications() {
  const { data, error } = await supabase
    .from('notifications')
    .select('id, type, task_id, workspace_id, chat_message_id, title, body, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(30)
  if (error) {
    // Graceful fallback before new migration is applied
    const fb = await supabase
      .from('notifications')
      .select('id, type, task_id, workspace_id, title, body, read_at, created_at')
      .order('created_at', { ascending: false })
      .limit(30)
    notifications.value = (fb.data ?? []) as AppNotification[]
    return
  }
  notifications.value = (data ?? []) as AppNotification[]
}

async function load() {
  await Promise.all([loadInvites(), loadNotifications()])
}

let channel: RealtimeChannel | null = null

onMounted(async () => {
  // Create due-soon / overdue rows for my assigned tasks (idempotent).
  await supabase.rpc('refresh_due_notifications')
  await load()
})

watch(
  userId,
  (id) => {
    if (channel) {
      supabase.removeChannel(channel)
      channel = null
    }
    if (!id || !import.meta.client) return
    channel = supabase
      .channel(`notifications:${id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${id}` },
        () => loadNotifications()
      )
      .subscribe()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (channel) supabase.removeChannel(channel)
})

watch(open, (o) => {
  if (o) load()
})

const unreadCount = computed(() => notifications.value.filter((n) => !n.read_at).length)
const count = computed(() => invitations.value.length + unreadCount.value)
const isEmpty = computed(() => invitations.value.length === 0 && notifications.value.length === 0)

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(locale.value, { day: 'numeric', month: 'short' })
}

const ROLE_BADGE: Record<string, string> = {
  admin: 'bg-info/10 text-info',
  member: 'bg-surface-alt text-text',
  viewer: 'bg-surface-alt text-text-muted'
}

const TYPE_STYLE: Record<
  NotificationType,
  { icon: 'user' | 'chat' | 'calendar' | 'at-sign' | 'reply'; cls: string }
> = {
  task_assigned: { icon: 'user', cls: 'bg-primary/10 text-primary' },
  task_comment: { icon: 'chat', cls: 'bg-info/10 text-info' },
  task_due_soon: { icon: 'calendar', cls: 'bg-warning/10 text-warning' },
  task_overdue: { icon: 'calendar', cls: 'bg-danger/10 text-danger' },
  chat_mention: { icon: 'at-sign', cls: 'bg-brand-accent/10 text-brand-accent' },
  chat_reply: { icon: 'reply', cls: 'bg-info/10 text-info' }
}

async function markRead(n: AppNotification) {
  if (n.read_at) return
  n.read_at = new Date().toISOString()
  await supabase.from('notifications').update({ read_at: n.read_at }).eq('id', n.id)
}

async function markAllRead() {
  const now = new Date().toISOString()
  notifications.value.forEach((n) => {
    if (!n.read_at) n.read_at = now
  })
  await supabase.from('notifications').update({ read_at: now }).is('read_at', null)
}

async function openNotification(n: AppNotification) {
  open.value = false
  await markRead(n)
  if (n.task_id) {
    taskModal.open(n.task_id)
  } else if (n.workspace_id && (n.type === 'chat_mention' || n.type === 'chat_reply')) {
    router.push({
      path: '/chat',
      query: n.chat_message_id
        ? { team: n.workspace_id, msg: n.chat_message_id }
        : { team: n.workspace_id }
    })
  }
}
</script>

<template>
  <div ref="root" class="relative">
    <button
      type="button"
      class="relative grid h-9 w-9 place-items-center rounded-lg text-text-muted transition hover:bg-surface-alt hover:text-text"
      :class="{ 'bg-surface-alt text-text': open }"
      :aria-label="t('nav.notifications')"
      @click="open = !open"
    >
      <AppIcon name="bell" class="h-5 w-5" />
      <span
        v-if="count"
        class="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-primary-fg ring-2 ring-navbar-bg"
      >
        {{ count > 99 ? '99+' : count }}
      </span>
    </button>

    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="open"
        class="absolute right-0 z-20 mt-2 w-80 overflow-hidden rounded-xl border border-border bg-surface shadow-modal"
      >
        <div class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 class="text-sm font-semibold text-text">{{ t('notifications.title') }}</h3>
          <button
            v-if="unreadCount"
            type="button"
            class="text-xs font-medium text-primary hover:underline"
            @click="markAllRead"
          >
            {{ t('notifications.markAllRead') }}
          </button>
        </div>

        <div v-if="isEmpty" class="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <span class="grid h-11 w-11 place-items-center rounded-full bg-success/10 text-success">
            <AppIcon name="check" class="h-5 w-5" />
          </span>
          <p class="text-sm text-text-muted">{{ t('notifications.empty') }}</p>
        </div>

        <div v-else class="max-h-96 overflow-auto">
          <!-- Pending invitations -->
          <template v-if="invitations.length">
            <p class="px-4 pb-1 pt-3 text-xs font-medium uppercase tracking-wide text-text-muted">
              {{ t('notifications.invitationsHeading') }}
            </p>
            <ul class="px-2 pb-1">
              <li v-for="inv in invitations" :key="inv.id">
                <NuxtLink
                  to="/invitations"
                  class="flex items-start gap-3 rounded-lg p-2 transition hover:bg-surface-alt"
                  @click="open = false"
                >
                  <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <AppIcon name="mail" class="h-4 w-4" />
                  </span>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-medium text-text">{{ inv.workspace_name }}</p>
                    <p class="mt-0.5 flex items-center gap-1.5 text-xs text-text-muted">
                      {{ t('invite.invitedAs') }}
                      <span class="rounded-full px-1.5 py-0.5 font-medium" :class="ROLE_BADGE[inv.role]">
                        {{ t(`role.${inv.role}`) }}
                      </span>
                    </p>
                  </div>
                  <span class="shrink-0 text-xs text-text-muted">{{ formatDate(inv.created_at) }}</span>
                </NuxtLink>
              </li>
            </ul>
          </template>

          <!-- Task activity -->
          <template v-if="notifications.length">
            <p class="px-4 pb-1 pt-3 text-xs font-medium uppercase tracking-wide text-text-muted">
              {{ t('notifications.activityHeading') }}
            </p>
            <ul class="px-2 pb-2">
              <li v-for="n in notifications" :key="n.id">
                <button
                  type="button"
                  class="flex w-full items-start gap-3 rounded-lg p-2 text-left transition hover:bg-surface-alt"
                  @click="openNotification(n)"
                >
                  <span
                    class="grid h-9 w-9 shrink-0 place-items-center rounded-lg"
                    :class="TYPE_STYLE[n.type].cls"
                  >
                    <AppIcon :name="TYPE_STYLE[n.type].icon" class="h-4 w-4" />
                  </span>
                  <div class="min-w-0 flex-1">
                    <p class="text-xs text-text-muted" :class="{ 'font-semibold text-text': !n.read_at }">
                      {{ t(`notifications.${n.type}`) }}
                    </p>
                    <p class="truncate text-sm font-medium text-text">{{ n.title }}</p>
                    <p
                      v-if="(n.type === 'task_comment' || n.type === 'chat_mention' || n.type === 'chat_reply') && n.body"
                      class="mt-0.5 truncate text-xs text-text-muted"
                    >
                      {{ n.body }}
                    </p>
                    <p v-else-if="n.type === 'task_due_soon' || n.type === 'task_overdue'" class="mt-0.5 text-xs text-text-muted">
                      {{ formatDate(n.body) }}
                    </p>
                  </div>
                  <div class="flex shrink-0 flex-col items-end gap-1.5">
                    <span class="text-[11px] text-text-muted">{{ timeAgo(n.created_at, locale) }}</span>
                    <span v-if="!n.read_at" class="h-2 w-2 rounded-full bg-primary" />
                  </div>
                </button>
              </li>
            </ul>
          </template>
        </div>

        <NuxtLink
          v-if="invitations.length"
          to="/invitations"
          class="block border-t border-border px-4 py-2.5 text-center text-sm font-medium text-primary transition hover:bg-surface-alt"
          @click="open = false"
        >
          {{ t('notifications.viewAll') }}
        </NuxtLink>
      </div>
    </Transition>
  </div>
</template>
