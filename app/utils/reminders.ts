export interface ReminderTaskInput {
  id: string
  title: string
  dueDate: string
  workspaceId: string
  assigneeId: string
  projectName: string
}

export interface AssigneeReminderGroup {
  assigneeId: string
  overdue: ReminderTaskInput[]
  dueSoon: ReminderTaskInput[]
}

export type ReminderCategory = 'overdue' | 'due_soon'

/**
 * Format a Date to YYYY-MM-DD in UTC (or provided timezone offset) for date-only comparison.
 */
export function toYmdDate(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Add days to a YYYY-MM-DD date string cleanly without DST drift.
 */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days))
  return toYmdDate(dt)
}

/**
 * Classify a task due date against `todayYmd`:
 * - dueDate < todayYmd => 'overdue'
 * - todayYmd <= dueDate <= todayYmd + 1 day => 'due_soon'
 * - otherwise => null
 */
export function classifyDueTask(
  dueDate: string | null | undefined,
  todayYmd: string
): ReminderCategory | null {
  if (!dueDate) return null
  const dateOnly = dueDate.slice(0, 10)
  const tomorrowYmd = addDaysYmd(todayYmd, 1)
  if (dateOnly < todayYmd) return 'overdue'
  if (dateOnly <= tomorrowYmd) return 'due_soon'
  return null
}

/**
 * Group overdue & due-soon tasks by assignee, sorted by due date ascending.
 */
export function groupDueTasksByAssignee(
  tasks: ReminderTaskInput[],
  todayYmd: string
): AssigneeReminderGroup[] {
  const byUser = new Map<string, AssigneeReminderGroup>()

  for (const tk of tasks) {
    if (!tk.assigneeId) continue
    const category = classifyDueTask(tk.dueDate, todayYmd)
    if (!category) continue

    const group = byUser.get(tk.assigneeId) ?? {
      assigneeId: tk.assigneeId,
      overdue: [],
      dueSoon: []
    }
    if (category === 'overdue') group.overdue.push(tk)
    else group.dueSoon.push(tk)
    byUser.set(tk.assigneeId, group)
  }

  for (const g of byUser.values()) {
    g.overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    g.dueSoon.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  }

  return [...byUser.values()]
}

/**
 * Build the same idempotent dedupe key used by SQL refresh_due_notifications().
 */
export function buildReminderDedupeKey(
  category: ReminderCategory,
  taskId: string,
  dueDate: string
): string {
  const prefix = category === 'overdue' ? 'overdue' : 'soon'
  return `${prefix}:${taskId}:${dueDate.slice(0, 10)}`
}

/**
 * Resolve public site origin without trailing slash for LINE deep links.
 */
export function resolveSiteUrl(
  configuredUrl?: string | null,
  vercelUrl?: string | null
): string {
  const raw = (configuredUrl ?? '').trim()
  if (raw) return raw.replace(/\/+$/, '')
  const vercel = (vercelUrl ?? '').trim()
  if (vercel) {
    const withProto = vercel.startsWith('http') ? vercel : `https://${vercel}`
    return withProto.replace(/\/+$/, '')
  }
  return 'http://localhost:3000'
}
