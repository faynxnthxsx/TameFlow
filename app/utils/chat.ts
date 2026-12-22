export const CHAT_MAX_FILE_SIZE = 10 * 1024 * 1024 // 10 MB

export const CHAT_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
] as const

export const CHAT_FILE_ACCEPT =
  'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip'

export interface ChatMentionMember {
  id: string
  name: string
}

export interface MessageSegment {
  kind: 'text' | 'mention' | 'url'
  text: string
  href?: string
}

export function isLegacyImageMessage(body: string): boolean {
  return body.startsWith('![image](') && body.endsWith(')')
}

export function extractLegacyImageUrl(body: string): string {
  return body.slice(9, -1)
}

export function isPreviewableImage(
  mimeType?: string | null,
  fileName?: string | null
): boolean {
  if (mimeType && mimeType.startsWith('image/')) return true
  if (!fileName) return false
  return /\.(png|jpe?g|gif|webp)$/i.test(fileName)
}

export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^\w.\-() ]+/g, '_')
    .replace(/\s+/g, '_')
  return cleaned.slice(0, 80) || 'file'
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Extract unique user IDs mentioned via `@Display Name` in a chat message.
 * Matches longest display names first so names sharing a prefix resolve accurately.
 */
export function extractMentionedUserIds(
  body: string,
  members: ChatMentionMember[]
): string[] {
  if (!body || !members.length) return []
  const sorted = [...members]
    .filter((m) => m.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length)

  const found = new Set<string>()
  let remaining = body.toLowerCase()
  for (const m of sorted) {
    const token = `@${m.name.trim().toLowerCase()}`
    let idx = remaining.indexOf(token)
    while (idx !== -1) {
      const before = idx === 0 ? ' ' : remaining[idx - 1]
      const after = remaining[idx + token.length] ?? ' '
      const boundaryBefore = /[\s([{"']/.test(before)
      const boundaryAfter = /[\s.,!?:;)\]}"']/.test(after)
      if (boundaryBefore && boundaryAfter) {
        found.add(m.id)
        remaining =
          remaining.slice(0, idx) +
          ' '.repeat(token.length) +
          remaining.slice(idx + token.length)
      }
      idx = remaining.indexOf(token, idx + token.length)
    }
  }
  return [...found]
}

/**
 * Find an in-progress `@query` mention right before the caret for autocomplete.
 */
export function findActiveMentionQuery(
  text: string,
  cursorPos: number
): { query: string; startIndex: number } | null {
  const before = text.slice(0, cursorPos)
  const at = before.lastIndexOf('@')
  if (at === -1) return null
  if (at > 0 && !/[\s([{"']/.test(before[at - 1])) return null
  const query = before.slice(at + 1)
  if (query.length > 40 || /\n/.test(query)) return null
  return { query, startIndex: at }
}

/**
 * Tokenize a message body into safe renderable segments (plain text, @mentions, URLs)
 * without ever using v-html.
 */
export function parseMessageSegments(
  body: string,
  memberNames: string[]
): MessageSegment[] {
  if (!body) return []

  const names = [...new Set(memberNames.map((n) => n.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)

  const urlPattern = 'https?:\\/\\/[^\\s<>()\\[\\]]+'
  const mentionPattern = names.length
    ? `@(?:${names.map(escapeRegExp).join('|')})(?=$|[\\s.,!?:;)\\]}"'])`
    : null

  const combined = new RegExp(
    mentionPattern ? `(${urlPattern}|${mentionPattern})` : `(${urlPattern})`,
    'gi'
  )

  const segments: MessageSegment[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = combined.exec(body)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', text: body.slice(lastIndex, match.index) })
    }
    const raw = match[0]
    if (/^https?:\/\//i.test(raw)) {
      const cleaned = raw.replace(/[.,)\]]+$/, '')
      const trailing = raw.slice(cleaned.length)
      segments.push({ kind: 'url', text: cleaned, href: cleaned })
      if (trailing) segments.push({ kind: 'text', text: trailing })
    } else {
      segments.push({ kind: 'mention', text: raw })
    }
    lastIndex = match.index + raw.length
  }

  if (lastIndex < body.length) {
    segments.push({ kind: 'text', text: body.slice(lastIndex) })
  }

  return segments
}

/**
 * Short one-line summary for reply previews, pinned bars, and task-title prefill.
 */
export function messagePreviewText(
  msg: { body: string; attachmentName?: string | null },
  imageLabel = 'Photo',
  fileLabel = 'Attachment'
): string {
  const body = (msg.body ?? '').trim()
  if (body && !isLegacyImageMessage(body)) {
    return body.replace(/\s+/g, ' ').slice(0, 120)
  }
  if (isLegacyImageMessage(body)) return imageLabel
  if (msg.attachmentName) return msg.attachmentName
  return fileLabel
}
