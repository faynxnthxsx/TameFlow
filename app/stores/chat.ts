import type { RealtimeChannel } from '@supabase/supabase-js'
import type { WorkspaceRole } from '~/utils/permissions'
import { CHAT_MAX_FILE_SIZE, sanitizeFileName } from '~/utils/chat'

export interface ChatReplyPreview {
  id: string
  authorName: string
  body: string
  attachmentName: string | null
}

export interface ChatLinkedTask {
  id: string
  title: string
  status: string
}

export interface ChatAttachmentInput {
  url: string
  name: string
  type: string
  size: number
}

export interface ChatMessage {
  id: string
  workspaceId: string
  userId: string
  body: string
  createdAt: string
  updatedAt?: string | null
  authorName: string
  authorAvatar: string | null
  replyToId: string | null
  replyPreview: ChatReplyPreview | null
  threadRootId: string | null
  isPinned: boolean
  pinnedAt: string | null
  pinnedBy: string | null
  attachmentUrl: string | null
  attachmentName: string | null
  attachmentType: string | null
  attachmentSize: number | null
  mentions: string[]
  linkedTaskId: string | null
  linkedTask: ChatLinkedTask | null
}

export interface ChatMember {
  id: string
  name: string
  avatar: string | null
  role: WorkspaceRole
}

export interface ChatProjectOption {
  id: string
  name: string
}

export interface SendMessagePayload {
  body: string
  replyToId?: string | null
  threadRootId?: string | null
  mentions?: string[]
  attachment?: ChatAttachmentInput | null
}

export const DEFAULT_CHAT_COLOR = '#2563eb'

export const CHAT_COLORS = [
  '#2563eb', // blue
  '#3b82f6', // sky
  '#0891b2', // teal
  '#06b6d4', // cyan
  '#16a34a', // green
  '#65a30d', // lime
  '#ca8a04', // gold
  '#ea580c', // orange
  '#dc2626', // red
  '#e11d48', // rose
  '#db2777', // pink
  '#c026d3', // fuchsia
  '#7c3aed', // purple
  '#4f46e5', // indigo
  '#475569' // slate
]

interface RawChatRow {
  id: string
  workspace_id: string
  user_id: string
  body: string
  created_at: string
  updated_at?: string | null
  reply_to_id?: string | null
  thread_root_id?: string | null
  is_pinned?: boolean | null
  pinned_at?: string | null
  pinned_by?: string | null
  attachment_url?: string | null
  attachment_name?: string | null
  attachment_type?: string | null
  attachment_size?: number | null
  mentions?: string[] | null
  linked_task_id?: string | null
  author: { display_name: string | null; avatar_url: string | null } | null
  linked_task?: { id: string; title: string; status: string } | null
}

export const useChatStore = defineStore('chat', () => {
  const supabase = useSupabaseClient()

  const messages = ref<ChatMessage[]>([])
  const members = ref<ChatMember[]>([])
  const projects = ref<ChatProjectOption[]>([])
  const color = ref<string>(DEFAULT_CHAT_COLOR)
  const loading = ref(false)
  let channel: RealtimeChannel | null = null

  const pinnedMessages = computed(() =>
    messages.value
      .filter((m) => m.isPinned)
      .sort((a, b) => (b.pinnedAt ?? b.createdAt).localeCompare(a.pinnedAt ?? a.createdAt))
  )

  const rootMessages = computed(() => messages.value.filter((m) => !m.threadRootId))

  const threadRepliesByRoot = computed(() => {
    const map = new Map<string, ChatMessage[]>()
    for (const m of messages.value) {
      if (!m.threadRootId) continue
      const list = map.get(m.threadRootId) ?? []
      list.push(m)
      map.set(m.threadRootId, list)
    }
    return map
  })

  function mapRows(rows: RawChatRow[]): ChatMessage[] {
    const mapped: ChatMessage[] = rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      userId: row.user_id,
      body: row.body ?? '',
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? null,
      authorName: row.author?.display_name || 'User',
      authorAvatar: row.author?.avatar_url ?? null,
      replyToId: row.reply_to_id ?? null,
      replyPreview: null,
      threadRootId: row.thread_root_id ?? null,
      isPinned: Boolean(row.is_pinned),
      pinnedAt: row.pinned_at ?? null,
      pinnedBy: row.pinned_by ?? null,
      attachmentUrl: row.attachment_url ?? null,
      attachmentName: row.attachment_name ?? null,
      attachmentType: row.attachment_type ?? null,
      attachmentSize: row.attachment_size ?? null,
      mentions: Array.isArray(row.mentions) ? row.mentions : [],
      linkedTaskId: row.linked_task_id ?? null,
      linkedTask: row.linked_task
        ? {
            id: row.linked_task.id,
            title: row.linked_task.title,
            status: row.linked_task.status
          }
        : null
    }))

    const byId = new Map<string, ChatMessage>()
    for (const m of mapped) byId.set(m.id, m)
    for (const m of mapped) {
      if (m.replyToId) {
        const parent = byId.get(m.replyToId)
        if (parent) {
          m.replyPreview = {
            id: parent.id,
            authorName: parent.authorName,
            body: parent.body,
            attachmentName: parent.attachmentName
          }
        }
      }
    }
    return mapped
  }

  async function fetchMessages(workspaceId: string) {
    loading.value = true
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select(
          'id, workspace_id, user_id, body, created_at, updated_at, reply_to_id, thread_root_id, is_pinned, pinned_at, pinned_by, attachment_url, attachment_name, attachment_type, attachment_size, mentions, linked_task_id, author:user_profiles!chat_messages_user_id_fkey (display_name, avatar_url), linked_task:tasks!chat_messages_linked_task_id_fkey (id, title, status)'
        )
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true })
        .limit(400)

      if (error) {
        // Fallback for environments where the new migration has not been pushed yet.
        const fallback = await supabase
          .from('chat_messages')
          .select('id, workspace_id, user_id, body, created_at, author:user_profiles (display_name, avatar_url)')
          .eq('workspace_id', workspaceId)
          .order('created_at', { ascending: true })
          .limit(200)
        if (fallback.error) throw fallback.error
        messages.value = mapRows((fallback.data ?? []) as unknown as RawChatRow[])
        return
      }
      messages.value = mapRows((data ?? []) as unknown as RawChatRow[])
    } finally {
      loading.value = false
    }
  }

  async function sendMessage(workspaceId: string, input: string | SendMessagePayload) {
    const payload: SendMessagePayload =
      typeof input === 'string' ? { body: input } : input
    const trimmed = (payload.body ?? '').trim()
    if (!trimmed && !payload.attachment) return

    const { data: auth } = await supabase.auth.getUser()
    const uid = auth.user?.id
    if (!uid) return

    const row: Record<string, unknown> = {
      workspace_id: workspaceId,
      user_id: uid,
      body: trimmed
    }
    if (payload.replyToId) row.reply_to_id = payload.replyToId
    if (payload.threadRootId) row.thread_root_id = payload.threadRootId
    if (payload.mentions && payload.mentions.length > 0) row.mentions = payload.mentions
    if (payload.attachment) {
      row.attachment_url = payload.attachment.url
      row.attachment_name = payload.attachment.name
      row.attachment_type = payload.attachment.type
      row.attachment_size = payload.attachment.size
    }

    const { error } = await supabase.from('chat_messages').insert(row as never)
    if (error) throw error
    await fetchMessages(workspaceId)
  }

  async function uploadAttachment(
    workspaceId: string,
    file: File
  ): Promise<ChatAttachmentInput> {
    if (file.size > CHAT_MAX_FILE_SIZE) {
      throw new Error('FILE_TOO_LARGE')
    }
    const { data: auth } = await supabase.auth.getUser()
    const uid = auth.user?.id
    if (!uid) throw new Error('UNAUTHENTICATED')

    const safeName = sanitizeFileName(file.name)
    const rand = Math.random().toString(36).slice(2, 8)
    const path = `${workspaceId}/${uid}/${Date.now()}-${rand}-${safeName}`

    const { error: uploadError } = await supabase.storage
      .from('chat-attachments')
      .upload(path, file, { contentType: file.type || 'application/octet-stream' })

    if (uploadError) throw uploadError

    const {
      data: { publicUrl }
    } = supabase.storage.from('chat-attachments').getPublicUrl(path)

    return {
      url: publicUrl,
      name: file.name,
      type: file.type || 'application/octet-stream',
      size: file.size
    }
  }

  async function updateMessage(messageId: string, newBody: string) {
    const trimmed = newBody.trim()
    if (!trimmed) return

    const msg = messages.value.find((m) => m.id === messageId)
    if (msg) {
      msg.body = trimmed
      msg.updatedAt = new Date().toISOString()
    }

    const { error } = await supabase
      .from('chat_messages')
      .update({ body: trimmed })
      .eq('id', messageId)
    if (error) throw error
  }

  async function togglePinMessage(messageId: string, nextPinned: boolean) {
    const msg = messages.value.find((m) => m.id === messageId)
    const prevPinned = msg?.isPinned ?? false
    const prevPinnedAt = msg?.pinnedAt ?? null
    if (msg) {
      msg.isPinned = nextPinned
      msg.pinnedAt = nextPinned ? new Date().toISOString() : null
    }

    const { error } = await supabase
      .from('chat_messages')
      .update({ is_pinned: nextPinned })
      .eq('id', messageId)
    if (error) {
      if (msg) {
        msg.isPinned = prevPinned
        msg.pinnedAt = prevPinnedAt
      }
      throw error
    }
  }

  async function linkTaskToMessage(
    messageId: string,
    task: ChatLinkedTask
  ) {
    const msg = messages.value.find((m) => m.id === messageId)
    if (msg) {
      msg.linkedTaskId = task.id
      msg.linkedTask = task
    }

    const { error } = await supabase
      .from('chat_messages')
      .update({ linked_task_id: task.id })
      .eq('id', messageId)
    if (error) throw error
  }

  async function deleteMessage(messageId: string) {
    messages.value = messages.value.filter((m) => m.id !== messageId)
    const { error } = await supabase
      .from('chat_messages')
      .delete()
      .eq('id', messageId)
    if (error) throw error
  }

  async function fetchMembers(workspaceId: string) {
    const { data, error } = await supabase
      .from('workspace_members')
      .select('role, member:user_profiles (id, display_name, avatar_url)')
      .eq('workspace_id', workspaceId)
    if (error) throw error
    members.value = (data ?? [])
      .filter((row: { member: unknown }) => row.member !== null)
      .map(
        (row: {
          role: string
          member: { id: string; display_name: string | null; avatar_url: string | null }
        }) => ({
          id: row.member.id,
          name: row.member.display_name || 'User',
          avatar: row.member.avatar_url ?? null,
          role: row.role as WorkspaceRole
        })
      )
  }

  async function fetchWorkspaceProjects(workspaceId: string) {
    const { data, error } = await supabase
      .from('projects')
      .select('id, name')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
    if (error) throw error
    projects.value = (data ?? []) as ChatProjectOption[]
  }

  async function fetchColor(workspaceId: string) {
    const { data } = await supabase
      .from('workspace_chat_settings')
      .select('color')
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    color.value = data?.color ?? DEFAULT_CHAT_COLOR
  }

  async function setColor(workspaceId: string, next: string) {
    color.value = next
    const { error } = await supabase
      .from('workspace_chat_settings')
      .upsert({ workspace_id: workspaceId, color: next }, { onConflict: 'workspace_id' })
    if (error) throw error
  }

  function subscribe(workspaceId: string) {
    unsubscribe()
    channel = supabase
      .channel(`chat:${workspaceId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chat_messages',
          filter: `workspace_id=eq.${workspaceId}`
        },
        () => {
          fetchMessages(workspaceId)
        }
      )
      .subscribe()
  }

  function unsubscribe() {
    if (channel) {
      supabase.removeChannel(channel)
      channel = null
    }
  }

  function reset() {
    messages.value = []
    members.value = []
    projects.value = []
    color.value = DEFAULT_CHAT_COLOR
  }

  return {
    messages,
    rootMessages,
    threadRepliesByRoot,
    pinnedMessages,
    members,
    projects,
    color,
    loading,
    fetchMessages,
    fetchMembers,
    fetchWorkspaceProjects,
    sendMessage,
    uploadAttachment,
    updateMessage,
    togglePinMessage,
    linkTaskToMessage,
    deleteMessage,
    fetchColor,
    setColor,
    subscribe,
    unsubscribe,
    reset
  }
})
