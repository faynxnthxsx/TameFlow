export interface SearchWorkspaceItem {
  id: string
  name: string
}

export interface SearchProjectItem {
  id: string
  name: string
  workspaceName: string
}

export interface SearchMemberItem {
  id: string
  name: string
  avatar: string | null
  workspaceNames: string[]
}

/**
 * Extract a concise excerpt around the first occurrence of `query` in `text`.
 */
export function buildSearchSnippet(
  text: string,
  query: string,
  maxLen = 90
): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  const q = query.trim().toLowerCase()
  if (!q) return `${clean.slice(0, maxLen)}…`

  const idx = clean.toLowerCase().indexOf(q)
  if (idx === -1) return `${clean.slice(0, maxLen)}…`

  const half = Math.floor((maxLen - q.length) / 2)
  const start = Math.max(0, idx - half)
  const end = Math.min(clean.length, start + maxLen)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < clean.length ? '…' : ''
  return `${prefix}${clean.slice(start, end)}${suffix}`
}

/**
 * Deduplicate member rows across multiple workspaces into one searchable entry per user.
 */
export function deduplicateSearchMembers(
  rows: Array<{
    userId: string
    name: string | null
    avatar: string | null
    workspaceName: string | null
  }>
): SearchMemberItem[] {
  const byId = new Map<string, SearchMemberItem>()
  for (const r of rows) {
    const name = (r.name ?? '').trim()
    if (!name) continue
    const existing = byId.get(r.userId)
    if (existing) {
      if (r.workspaceName && !existing.workspaceNames.includes(r.workspaceName)) {
        existing.workspaceNames.push(r.workspaceName)
      }
    } else {
      byId.set(r.userId, {
        id: r.userId,
        name,
        avatar: r.avatar,
        workspaceNames: r.workspaceName ? [r.workspaceName] : []
      })
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function filterWorkspaces(
  items: SearchWorkspaceItem[],
  query: string,
  limit = 4
): SearchWorkspaceItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return items.filter((w) => w.name.toLowerCase().includes(q)).slice(0, limit)
}

export function filterProjects(
  items: SearchProjectItem[],
  query: string,
  limit = 5
): SearchProjectItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return items
    .filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.workspaceName.toLowerCase().includes(q)
    )
    .slice(0, limit)
}

export function filterMembers(
  items: SearchMemberItem[],
  query: string,
  limit = 5
): SearchMemberItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return items
    .filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.workspaceNames.some((w) => w.toLowerCase().includes(q))
    )
    .slice(0, limit)
}
