<script setup lang="ts">
import { timeAgo as _timeAgo, formatDate as _formatDate } from '~/utils/dates'
import type { WorkspaceRole } from '~/utils/permissions'
import { canEditTask, resolveCapabilities } from '~/utils/permissions'
import type { TaskPriority, TaskStatus } from '~/utils/tasks'
import {
  isTaskPriority,
  isTaskStatus
} from '~/utils/tasks'
import { checklistCompletionPct } from '~/utils/checklist'

const props = defineProps<{ taskId: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const { t, locale } = useI18n()
const supabase = useSupabaseClient()
const router = useRouter()

const { data, pending, error, refresh } = await useAsyncData(
  `task-${props.taskId}`,
  async () => {
    const taskRes = await supabase
      .from('tasks')
      .select(
        'id, title, description, status, priority, due_date, assignee_id, source_chat_message_id, created_by, created_at, project_id, workspace_id, project:projects (name), assignee:user_profiles!tasks_assignee_id_fkey (display_name, avatar_url), creator:user_profiles!tasks_created_by_fkey (display_name)'
      )
      .eq('id', props.taskId)
      .single()
    if (taskRes.error) throw taskRes.error
    const task = taskRes.data

    const [membersRes, roleRes, checklistRes, commentsRes, authRes] =
      await Promise.all([
        supabase
          .from('workspace_members')
          .select('user_id, profile:user_profiles (display_name)')
          .eq('workspace_id', task.workspace_id),
        supabase.rpc('workspace_role', { ws_id: task.workspace_id }),
        supabase
          .from('task_checklist_items')
          .select('id, content, is_done, created_at')
          .eq('task_id', props.taskId)
          .order('created_at', { ascending: true }),
        supabase
          .from('task_comments')
          .select(
            'id, body, created_at, author_id, author:user_profiles!task_comments_author_id_fkey (display_name, avatar_url)'
          )
          .eq('task_id', props.taskId)
          .order('created_at', { ascending: true }),
        supabase.auth.getUser()
      ])
    if (membersRes.error) throw membersRes.error
    if (roleRes.error) throw roleRes.error
    if (checklistRes.error) throw checklistRes.error
    if (commentsRes.error) throw commentsRes.error

    return {
      task: {
        ...task,
        status: isTaskStatus(task.status) ? task.status : 'todo'
      },
      members: membersRes.data ?? [],
      role: (roleRes.data ?? null) as WorkspaceRole | null,
      checklist: checklistRes.data ?? [],
      comments: commentsRes.data ?? [],
      myUserId: authRes.data.user?.id ?? null
    }
  },
  { lazy: true }
)

const capabilities = computed(() =>
  data.value?.role ? resolveCapabilities(data.value.role) : null
)

const canEdit = computed(() => {
  const d = data.value
  if (!d?.role || !d?.myUserId) return false
  const isOwnTask = Boolean(d.task.created_by && d.task.created_by === d.myUserId)
  const isAssignedTask = Boolean(d.task.assignee_id && d.task.assignee_id === d.myUserId)
  return canEditTask(d.role, isOwnTask, isAssignedTask)
})

function openSourceChat() {
  const task = data.value?.task
  if (!task?.source_chat_message_id) return
  emit('close')
  router.push({
    path: '/chat',
    query: { team: task.workspace_id, msg: task.source_chat_message_id }
  })
}

// --- Notice & Toast ---
const savedNotice = ref('')
let noticeTimer: ReturnType<typeof setTimeout> | null = null

function showSavedNotice(msg = t('task.saved')) {
  savedNotice.value = msg
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    savedNotice.value = ''
  }, 2500)
}

// --- Checklist ---
const checklistPct = computed(() =>
  checklistCompletionPct(data.value?.checklist ?? [])
)
const checklistDone = computed(
  () => (data.value?.checklist ?? []).filter((item) => item.is_done).length
)

const pendingItems = computed(() =>
  (data.value?.checklist ?? []).filter((item) => !item.is_done)
)
const completedItems = computed(() =>
  (data.value?.checklist ?? []).filter((item) => item.is_done)
)
const showCompletedSteps = ref(false)

const newItem = ref('')
const addingItem = ref(false)

async function addItem() {
  if (!canEdit.value) return
  const content = newItem.value.trim()
  if (!content) return
  addingItem.value = true
  errorMsg.value = ''
  const { error: insertError } = await supabase
    .from('task_checklist_items')
    .insert({ task_id: props.taskId, content })
  addingItem.value = false
  if (insertError) {
    errorMsg.value = t('error.generic')
    return
  }
  newItem.value = ''
  await refresh()
}

async function toggleItem(item: { id: string; is_done: boolean }) {
  if (!canEdit.value) return
  const next = !item.is_done
  item.is_done = next
  const { error: updateError } = await supabase
    .from('task_checklist_items')
    .update({ is_done: next })
    .eq('id', item.id)
  if (updateError) {
    item.is_done = !next
    errorMsg.value = t('error.generic')
  } else {
    showSavedNotice(t('task.saved'))
    await refresh()
  }
}

async function deleteItem(item: { id: string }) {
  if (!canEdit.value) return
  const { error: deleteError } = await supabase
    .from('task_checklist_items')
    .delete()
    .eq('id', item.id)
  if (deleteError) {
    errorMsg.value = t('error.generic')
    return
  }
  await refresh()
}

// --- Comments ---
const canComment = computed(() => capabilities.value?.createTask ?? false)
const newComment = ref('')
const posting = ref(false)

function canDeleteComment(c: { author_id: string }) {
  return (
    c.author_id === data.value?.myUserId ||
    (capabilities.value?.deleteTask ?? false)
  )
}

async function addComment() {
  const body = newComment.value.trim()
  const authorId = data.value?.myUserId
  if (!body || !authorId) return
  posting.value = true
  errorMsg.value = ''
  const { error: insertError } = await supabase
    .from('task_comments')
    .insert({ task_id: props.taskId, author_id: authorId, body })
  posting.value = false
  if (insertError) {
    errorMsg.value = t('error.generic')
    return
  }
  newComment.value = ''
  showSavedNotice(t('task.commentSent'))
  await refresh()
}

async function deleteComment(id: string) {
  const { error: deleteError } = await supabase
    .from('task_comments')
    .delete()
    .eq('id', id)
  if (deleteError) {
    errorMsg.value = t('error.generic')
    return
  }
  await refresh()
}

// --- Edit Form & Auto-Save ---
const editTitle = ref('')
const editDescription = ref('')
const editStatus = ref<TaskStatus>('todo')
const editPriority = ref<TaskPriority>('medium')
const editDueDate = ref('')
const editAssignee = ref('')
const saving = ref(false)
const errorMsg = ref('')

watch(
  () => data.value?.task,
  (task) => {
    if (task) {
      editTitle.value = task.title
      editDescription.value = task.description || ''
      editStatus.value = task.status
      editPriority.value = isTaskPriority(task.priority)
        ? task.priority
        : 'medium'
      editDueDate.value = task.due_date ?? ''
      editAssignee.value = task.assignee_id ?? ''
    }
  },
  { immediate: true }
)

const isDirty = computed(() => {
  const task = data.value?.task
  if (!task) return false
  return (
    editTitle.value.trim() !== task.title ||
    editDescription.value.trim() !== (task.description || '')
  )
})

function revertTextEdits() {
  const task = data.value?.task
  if (task) {
    editTitle.value = task.title
    editDescription.value = task.description || ''
  }
}

async function saveTextChanges() {
  if (!canEdit.value) return
  const title = editTitle.value.trim()
  if (!title) return
  saving.value = true
  errorMsg.value = ''
  const { error: updateError } = await supabase
    .from('tasks')
    .update({
      title,
      description: editDescription.value.trim()
    })
    .eq('id', props.taskId)
  saving.value = false
  if (updateError) {
    errorMsg.value = t('error.generic')
    return
  }
  showSavedNotice(t('task.saved'))
  await refresh()
}

async function updateStatus(nextStatus: TaskStatus) {
  if (!canEdit.value || editStatus.value === nextStatus) return
  editStatus.value = nextStatus
  saving.value = true
  errorMsg.value = ''
  const { error: updateError } = await supabase
    .from('tasks')
    .update({ status: nextStatus })
    .eq('id', props.taskId)
  saving.value = false
  if (updateError) {
    errorMsg.value = t('error.generic')
    return
  }
  showSavedNotice(t('task.statusUpdated'))
  await refresh()
}

async function updatePriority(nextPriority: TaskPriority) {
  if (!canEdit.value || editPriority.value === nextPriority) return
  editPriority.value = nextPriority
  saving.value = true
  errorMsg.value = ''
  const { error: updateError } = await supabase
    .from('tasks')
    .update({ priority: nextPriority })
    .eq('id', props.taskId)
  saving.value = false
  if (updateError) {
    errorMsg.value = t('error.generic')
    return
  }
  showSavedNotice(t('task.priorityUpdated'))
  await refresh()
}

async function updateAssignee(newAssignee: string) {
  if (!canEdit.value || editAssignee.value === newAssignee) return
  editAssignee.value = newAssignee
  saving.value = true
  errorMsg.value = ''
  const { error: updateError } = await supabase
    .from('tasks')
    .update({ assignee_id: newAssignee || null })
    .eq('id', props.taskId)
  saving.value = false
  if (updateError) {
    errorMsg.value = t('error.generic')
    return
  }
  showSavedNotice(t('task.assigneeUpdated'))
  await refresh()
}

async function updateDueDate(newDueDate: string) {
  if (!canEdit.value || editDueDate.value === newDueDate) return
  editDueDate.value = newDueDate
  saving.value = true
  errorMsg.value = ''
  const { error: updateError } = await supabase
    .from('tasks')
    .update({ due_date: newDueDate || null })
    .eq('id', props.taskId)
  saving.value = false
  if (updateError) {
    errorMsg.value = t('error.generic')
    return
  }
  showSavedNotice(t('task.dueDateUpdated'))
  await refresh()
}

async function deleteTask() {
  const task = data.value?.task
  if (!task) return
  if (!window.confirm(t('task.deleteConfirm', { title: task.title }))) return
  errorMsg.value = ''
  const { error: deleteError } = await supabase
    .from('tasks')
    .delete()
    .eq('id', props.taskId)
  if (deleteError) {
    errorMsg.value = t('error.generic')
    return
  }
  emit('close')
}

const timeAgo = (iso?: string | null) => _timeAgo(iso, locale.value)
const formatDate = (iso?: string | null) => _formatDate(iso, locale.value)
</script>

<template>
  <div class="flex flex-col max-h-[90dvh]">
    <p v-if="pending && !data" class="py-12 text-center text-sm text-text-muted">
      {{ t('common.loading') }}
    </p>

    <template v-else-if="error || !data">
      <div class="p-8 text-center">
        <p class="text-sm text-text-muted">{{ t('error.notFound') }}</p>
        <button
          type="button"
          class="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary hover:underline"
          @click="$emit('close')"
        >
          {{ t('common.close') }}
        </button>
      </div>
    </template>

    <template v-else>
      <!-- ============================================== -->
      <!-- MODAL HEADER BAR                               -->
      <!-- ============================================== -->
      <div class="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-5 py-3">
        <!-- Left: Project Breadcrumb -->
        <div class="flex items-center gap-2 min-w-0">
          <span class="grid h-6 w-6 shrink-0 place-items-center bg-primary/10 text-primary">
            <AppIcon name="projects" class="h-3.5 w-3.5" />
          </span>
          <span class="truncate text-xs font-bold uppercase tracking-wider text-text-muted">
            {{ data.task.project?.name }}
          </span>
          <button
            v-if="data.task.source_chat_message_id"
            type="button"
            class="inline-flex shrink-0 items-center gap-1 border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary transition hover:bg-primary/15"
            @click="openSourceChat"
          >
            <AppIcon name="chat" class="h-3 w-3" />
            <span>{{ t('task.fromChatMessage') }}</span>
          </button>
        </div>

        <!-- Right: Save Status / Actions / Close -->
        <div class="flex items-center gap-2 shrink-0">
          <span
            v-if="!canEdit"
            class="inline-flex items-center gap-1 border border-border bg-surface-alt px-2.5 py-0.5 text-[11px] font-semibold text-text-muted"
            :title="t('task.viewOnlyHint')"
          >
            <AppIcon name="info" class="h-3 w-3" />
            <span>{{ t('task.viewOnly') }}</span>
          </span>

          <transition name="fade">
            <span
              v-if="savedNotice"
              class="inline-flex items-center gap-1 border border-success/30 bg-success/10 px-2 py-0.5 text-xs font-bold text-success"
            >
              <AppIcon name="check" class="h-3 w-3" />
              {{ savedNotice }}
            </span>
          </transition>

          <div v-if="canEdit && isDirty" class="flex items-center gap-1.5">
            <button
              type="button"
              class="border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-text-muted hover:bg-surface-alt transition"
              @click="revertTextEdits"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="button"
              :disabled="saving || !editTitle.trim()"
              class="inline-flex items-center gap-1 bg-primary px-3 py-1 text-xs font-semibold text-primary-fg shadow-xs hover:bg-primary-hover disabled:opacity-50 transition"
              @click="saveTextChanges"
            >
              <AppIcon name="check" class="h-3.5 w-3.5" />
              {{ saving ? t('task.saving') : t('task.saveChanges') }}
            </button>
          </div>

          <button
            type="button"
            class="grid h-7 w-7 place-items-center text-text-muted transition hover:bg-surface-alt hover:text-text"
            :title="t('common.close')"
            @click="$emit('close')"
          >
            <AppIcon name="x" class="h-4 w-4" />
          </button>
        </div>
      </div>

      <!-- ============================================== -->
      <!-- 2-COLUMN BODY (Trello / Linear Style)          -->
      <!-- ============================================== -->
      <div class="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[1fr_280px]">
        <!-- LEFT COLUMN: Title, Description, Checklist, Comments -->
        <div class="space-y-6 p-5 lg:overflow-y-auto">
          <!-- 1. Title & Description -->
          <div>
            <input
              v-if="canEdit"
              v-model="editTitle"
              type="text"
              maxlength="200"
              :placeholder="t('task.titlePlaceholder')"
              class="w-full border-b border-transparent bg-transparent pb-1 text-lg font-bold text-text placeholder:text-text-muted/60 transition hover:border-border focus:border-primary focus:outline-hidden"
              @blur="isDirty && saveTextChanges()"
            />
            <h1 v-else class="pb-1 text-lg font-bold text-text">
              {{ data.task.title }}
            </h1>

            <div class="mt-3">
              <label class="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-text-muted">
                {{ t('task.description') }}
              </label>
              <textarea
                v-if="canEdit"
                v-model="editDescription"
                rows="3"
                maxlength="2000"
                :placeholder="t('task.descriptionPlaceholder')"
                class="w-full border border-border bg-surface-alt/20 p-2.5 text-xs text-text placeholder:text-text-muted/60 transition focus:border-primary focus:bg-surface focus:outline-hidden resize-y"
                @blur="isDirty && saveTextChanges()"
              />
              <div
                v-else
                class="min-h-[60px] whitespace-pre-wrap border border-border bg-surface-alt/20 p-2.5 text-xs leading-relaxed"
                :class="data.task.description ? 'text-text' : 'text-text-muted italic'"
              >
                {{ data.task.description || t('task.noDescription') }}
              </div>
            </div>
          </div>

          <!-- 2. Checklist (ขั้นตอนงานย่อย) -->
          <div class="border-t border-border pt-5">
            <div class="flex items-center justify-between gap-3">
              <h2 class="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-text">
                <AppIcon name="check" class="h-3.5 w-3.5 text-primary" />
                {{ t('task.checklistTitle') }}
              </h2>
              <span v-if="data.checklist.length" class="text-xs font-bold text-primary">
                {{ checklistDone }}/{{ data.checklist.length }} ({{ checklistPct }}%)
              </span>
            </div>

            <!-- Progress Bar -->
            <div v-if="data.checklist.length" class="mt-2 h-1.5 w-full bg-surface-alt overflow-hidden">
              <div
                class="h-full bg-primary transition-all duration-300"
                :style="`width: ${checklistPct}%`"
              />
            </div>

            <!-- Add step input -->
            <form v-if="canEdit" class="mt-3 flex gap-1.5" @submit.prevent="addItem">
              <input
                v-model="newItem"
                type="text"
                maxlength="200"
                :placeholder="t('task.checklistPlaceholder')"
                class="h-8 flex-1 border border-border bg-surface px-2.5 text-xs text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden"
              />
              <button
                type="submit"
                :disabled="addingItem || !newItem.trim()"
                class="inline-flex h-8 items-center gap-1 bg-primary px-3 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
              >
                <AppIcon name="plus" class="h-3.5 w-3.5" />
                <span>{{ t('task.add') }}</span>
              </button>
            </form>

            <!-- Active Pending Steps -->
            <div class="mt-2.5">
              <ul v-if="pendingItems.length" class="flex flex-col gap-1.5">
                <li
                  v-for="item in pendingItems"
                  :key="item.id"
                  class="group flex items-center gap-2.5 border border-border/80 bg-surface px-2.5 py-2 transition"
                  :class="canEdit ? 'hover:border-primary/50' : ''"
                >
                  <input
                    v-if="canEdit"
                    type="checkbox"
                    :checked="item.is_done"
                    class="h-4 w-4 shrink-0 rounded-none border-border text-primary focus:ring-0 cursor-pointer"
                    @change="toggleItem(item)"
                  />
                  <AppIcon v-else name="circle" class="h-3.5 w-3.5 shrink-0 text-text-muted" />
                  <span class="flex-1 text-xs text-text font-medium leading-relaxed">
                    {{ item.content }}
                  </span>
                  <button
                    v-if="canEdit"
                    type="button"
                    class="p-1 text-text-muted opacity-0 transition group-hover:opacity-100 hover:text-danger"
                    :title="t('common.delete')"
                    @click="deleteItem(item)"
                  >
                    <AppIcon name="x" class="h-3 w-3" />
                  </button>
                </li>
              </ul>

              <div
                v-else-if="data.checklist.length > 0 && pendingItems.length === 0"
                class="border border-success/30 bg-success/5 p-2.5 text-center text-xs font-semibold text-success"
              >
                {{ t('task.allStepsDone') }}
              </div>

              <p v-else class="text-xs text-text-muted py-1">
                {{ t('task.checklistEmpty') }}
              </p>
            </div>

            <!-- Completed Steps (Collapsible) -->
            <div v-if="completedItems.length > 0" class="mt-2.5">
              <button
                type="button"
                class="flex items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-text transition"
                @click="showCompletedSteps = !showCompletedSteps"
              >
                <AppIcon :name="showCompletedSteps ? 'chevron-down' : 'chevron-right'" class="h-3.5 w-3.5 text-success" />
                <span>
                  {{ showCompletedSteps ? t('task.hideCompletedSteps') : t('task.showCompletedSteps') }}
                  ({{ completedItems.length }})
                </span>
              </button>

              <ul v-if="showCompletedSteps" class="mt-2 flex flex-col gap-1.5">
                <li
                  v-for="item in completedItems"
                  :key="item.id"
                  class="group flex items-center gap-2.5 border border-border/50 bg-surface-alt/30 px-2.5 py-1.5 opacity-75 transition"
                  :class="canEdit ? 'hover:opacity-100' : ''"
                >
                  <input
                    v-if="canEdit"
                    type="checkbox"
                    :checked="true"
                    class="h-4 w-4 shrink-0 rounded-none border-border text-primary focus:ring-0 cursor-pointer"
                    @change="toggleItem(item)"
                  />
                  <AppIcon v-else name="check-circle" class="h-3.5 w-3.5 shrink-0 text-success" />
                  <span class="flex-1 text-xs text-text-muted line-through">
                    {{ item.content }}
                  </span>
                  <button
                    v-if="canEdit"
                    type="button"
                    class="p-1 text-text-muted opacity-0 transition group-hover:opacity-100 hover:text-danger"
                    :title="t('common.delete')"
                    @click="deleteItem(item)"
                  >
                    <AppIcon name="x" class="h-3 w-3" />
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <!-- 3. Comments (ความคิดเห็น) -->
          <div class="border-t border-border pt-5">
            <h2 class="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-text">
              <AppIcon name="chat" class="h-3.5 w-3.5 text-primary" />
              {{ t('task.comments') }}
              <span v-if="data.comments.length" class="border border-primary/20 bg-primary/10 px-1.5 text-[10px] font-bold text-primary">
                {{ data.comments.length }}
              </span>
            </h2>

            <!-- New Comment Input Box -->
            <form v-if="canComment" class="mt-3" @submit.prevent="addComment">
              <div class="flex gap-2">
                <input
                  v-model="newComment"
                  type="text"
                  maxlength="2000"
                  :placeholder="t('task.commentPlaceholder')"
                  class="h-9 flex-1 border border-border bg-surface px-3 text-xs text-text placeholder:text-text-muted/60 transition focus:border-primary focus:outline-hidden"
                />
                <button
                  type="submit"
                  :disabled="posting || !newComment.trim()"
                  class="inline-flex h-9 items-center gap-1.5 bg-primary px-3.5 text-xs font-semibold text-primary-fg shadow-xs transition hover:bg-primary-hover disabled:opacity-50"
                >
                  {{ posting ? t('task.saving') : t('task.sendComment') }}
                </button>
              </div>
            </form>

            <!-- Comments Thread -->
            <div class="mt-3 space-y-2.5">
              <div
                v-for="c in data.comments"
                :key="c.id"
                class="border border-border bg-surface-alt/30 p-3"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <AppAvatar
                      :src="c.author?.avatar_url"
                      :name="c.author?.display_name"
                      size="h-5 w-5"
                    />
                    <span class="text-xs font-bold text-text">
                      {{ c.author?.display_name ?? '—' }}
                    </span>
                    <span class="text-[10px] text-text-muted">
                      {{ timeAgo(c.created_at) }}
                    </span>
                  </div>

                  <button
                    v-if="canDeleteComment(c)"
                    type="button"
                    class="p-1 text-text-muted hover:text-danger transition"
                    :title="t('common.delete')"
                    @click="deleteComment(c.id)"
                  >
                    <AppIcon name="trash" class="h-3 w-3" />
                  </button>
                </div>

                <p class="mt-1.5 whitespace-pre-wrap text-xs text-text leading-relaxed pl-7">
                  {{ c.body }}
                </p>
              </div>

              <p v-if="data.comments.length === 0" class="py-2 text-xs text-text-muted">
                {{ t('task.noComments') }}
              </p>
            </div>
          </div>

          <p v-if="errorMsg" class="border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
            {{ errorMsg }}
          </p>
        </div>

        <!-- RIGHT SIDEBAR COLUMN: Status, Priority, Assignee, Due Date, Actions -->
        <aside class="flex flex-col justify-between border-t border-border bg-surface-alt/25 p-5 lg:border-l lg:border-t-0">
          <div class="space-y-4">
            <!-- Status -->
            <div>
              <label class="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-text-muted">
                {{ t('task.status') }}
              </label>
              <div v-if="canEdit" class="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  class="flex h-8 items-center gap-2 border px-3 text-xs font-semibold transition"
                  :class="editStatus === 'todo' ? 'border-info bg-info/15 text-info font-bold' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
                  @click="updateStatus('todo')"
                >
                  <AppIcon name="circle" class="h-3.5 w-3.5" />
                  <span class="flex-1 text-left">{{ t('taskStatus.todo') }}</span>
                  <span v-if="editStatus === 'todo'" class="text-xs">✓</span>
                </button>
                <button
                  type="button"
                  class="flex h-8 items-center gap-2 border px-3 text-xs font-semibold transition"
                  :class="editStatus === 'in_progress' ? 'border-warning bg-warning/15 text-warning font-bold' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
                  @click="updateStatus('in_progress')"
                >
                  <AppIcon name="play" class="h-3.5 w-3.5" />
                  <span class="flex-1 text-left">{{ t('taskStatus.in_progress') }}</span>
                  <span v-if="editStatus === 'in_progress'" class="text-xs">✓</span>
                </button>
                <button
                  type="button"
                  class="flex h-8 items-center gap-2 border px-3 text-xs font-semibold transition"
                  :class="editStatus === 'done' ? 'border-success bg-success/15 text-success font-bold' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
                  @click="updateStatus('done')"
                >
                  <AppIcon name="check-circle" class="h-3.5 w-3.5" />
                  <span class="flex-1 text-left">{{ t('taskStatus.done') }}</span>
                  <span v-if="editStatus === 'done'" class="text-xs">✓</span>
                </button>
              </div>
              <div
                v-else
                class="flex h-9 items-center gap-2 border px-3 text-xs font-bold"
                :class="
                  editStatus === 'done'
                    ? 'border-success/40 bg-success/10 text-success'
                    : editStatus === 'in_progress'
                      ? 'border-warning/40 bg-warning/10 text-warning'
                      : 'border-info/40 bg-info/10 text-info'
                "
              >
                <AppIcon
                  :name="editStatus === 'done' ? 'check-circle' : editStatus === 'in_progress' ? 'play' : 'circle'"
                  class="h-3.5 w-3.5"
                />
                <span>{{ t(`taskStatus.${editStatus}`) }}</span>
              </div>
            </div>

            <!-- Priority -->
            <div>
              <label class="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-text-muted">
                {{ t('task.priority') }}
              </label>
              <div v-if="canEdit" class="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  class="h-8 border text-xs font-semibold transition"
                  :class="editPriority === 'low' ? 'border-success bg-success/15 text-success font-bold' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
                  @click="updatePriority('low')"
                >
                  {{ t('taskPriority.low') }}
                </button>
                <button
                  type="button"
                  class="h-8 border text-xs font-semibold transition"
                  :class="editPriority === 'medium' ? 'border-warning bg-warning/15 text-warning font-bold' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
                  @click="updatePriority('medium')"
                >
                  {{ t('taskPriority.medium') }}
                </button>
                <button
                  type="button"
                  class="h-8 border text-xs font-semibold transition"
                  :class="editPriority === 'high' ? 'border-danger bg-danger/15 text-danger font-bold' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
                  @click="updatePriority('high')"
                >
                  {{ t('taskPriority.high') }}
                </button>
                <button
                  type="button"
                  class="h-8 border text-xs font-semibold transition"
                  :class="editPriority === 'critical' ? 'border-priority-critical bg-priority-critical/15 text-priority-critical font-bold' : 'border-border bg-surface text-text-muted hover:bg-surface-alt hover:text-text'"
                  @click="updatePriority('critical')"
                >
                  {{ t('taskPriority.critical') }}
                </button>
              </div>
              <div
                v-else
                class="flex h-9 items-center border px-3 text-xs font-bold"
                :class="
                  editPriority === 'critical'
                    ? 'border-priority-critical/40 bg-priority-critical/10 text-priority-critical'
                    : editPriority === 'high'
                      ? 'border-danger/40 bg-danger/10 text-danger'
                      : editPriority === 'medium'
                        ? 'border-warning/40 bg-warning/10 text-warning'
                        : 'border-success/40 bg-success/10 text-success'
                "
              >
                {{ t(`taskPriority.${editPriority}`) }}
              </div>
            </div>

            <!-- Assignee -->
            <div>
              <label class="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-text-muted">
                <AppIcon name="user" class="h-3 w-3" />
                {{ t('task.assignee') }}
              </label>
              <select
                v-if="canEdit"
                :value="editAssignee"
                class="h-9 w-full border border-border bg-surface px-2.5 text-xs text-text transition focus:border-primary focus:outline-hidden"
                @change="updateAssignee(($event.target as HTMLSelectElement).value)"
              >
                <option value="">{{ t('task.unassigned') }}</option>
                <option v-for="m in data.members" :key="m.user_id" :value="m.user_id">
                  {{ m.profile?.display_name ?? '—' }}
                </option>
              </select>
              <div
                v-else
                class="flex h-9 items-center gap-2 border border-border bg-surface px-2.5 text-xs text-text"
              >
                <template v-if="data.task.assignee">
                  <AppAvatar
                    :src="data.task.assignee.avatar_url"
                    :name="data.task.assignee.display_name"
                    size="h-5 w-5"
                  />
                  <span class="truncate font-medium">{{ data.task.assignee.display_name }}</span>
                </template>
                <span v-else class="text-text-muted">{{ t('task.unassigned') }}</span>
              </div>
            </div>

            <!-- Due Date -->
            <div>
              <label class="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-text-muted">
                <AppIcon name="calendar" class="h-3 w-3" />
                {{ t('task.dueDate') }}
              </label>
              <AppDatePicker
                v-if="canEdit"
                :model-value="editDueDate"
                :placeholder="t('task.dueDatePlaceholder')"
                @update:model-value="updateDueDate($event)"
              />
              <div
                v-else
                class="flex h-9 items-center border border-border bg-surface px-2.5 text-xs"
                :class="data.task.due_date ? 'text-text font-medium' : 'text-text-muted'"
              >
                {{ data.task.due_date ? formatDate(data.task.due_date) : t('task.noDueDate') }}
              </div>
            </div>
          </div>

          <!-- Metadata & Delete Button at bottom of Sidebar -->
          <div class="mt-6 space-y-3 border-t border-border pt-4 text-[11px] text-text-muted">
            <div class="space-y-1">
              <div class="flex items-center justify-between">
                <span>{{ t('task.createdBy') }}</span>
                <strong class="text-text">{{ data.task.creator?.display_name ?? '—' }}</strong>
              </div>
              <div class="flex items-center justify-between">
                <span>{{ t('task.createdDate') }}</span>
                <span>{{ formatDate(data.task.created_at) }}</span>
              </div>
            </div>

            <button
              v-if="capabilities?.deleteTask"
              type="button"
              class="flex w-full items-center justify-center gap-1.5 border border-danger/30 bg-danger/10 py-2 text-xs font-semibold text-danger transition hover:bg-danger hover:text-white"
              @click="deleteTask"
            >
              <AppIcon name="trash" class="h-3.5 w-3.5" />
              <span>{{ t('common.delete') }}</span>
            </button>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
