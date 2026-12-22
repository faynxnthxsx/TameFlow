import { createError, defineEventHandler, getHeader } from 'h3'
import { serverSupabaseServiceRole } from '#supabase/server'
import {
  addDaysYmd,
  buildReminderDedupeKey,
  groupDueTasksByAssignee,
  resolveSiteUrl,
  toYmdDate,
  type ReminderTaskInput
} from '../../../app/utils/reminders'
import { buildFlexBubble, linePush } from '../../utils/line'

/**
 * Daily automated reminder endpoint (Vercel Cron: `0 1 * * *` UTC = 08:00 ICT).
 * 1. Scans open assigned tasks that are overdue or due within 24 hours.
 * 2. Inserts idempotent web notifications into `public.notifications`.
 * 3. Sends a consolidated LINE Flex Message summary to each assignee who linked LINE.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const cronSecret = (config.cronSecret as string | undefined) || process.env.CRON_SECRET
  if (cronSecret) {
    const authHeader = getHeader(event, 'authorization')
    if (authHeader !== `Bearer ${cronSecret}`) {
      throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
    }
  }

  const supabase = serverSupabaseServiceRole(event)

  // Compute today's date in Asia/Bangkok (+07:00) so morning reminders match local dates
  const bangkokNow = new Date(Date.now() + 7 * 60 * 60 * 1000)
  const todayYmd = toYmdDate(bangkokNow)
  const tomorrowYmd = addDaysYmd(todayYmd, 1)

  const { data: rawTasks, error: tasksError } = await supabase
    .from('tasks')
    .select('id, title, due_date, workspace_id, assignee_id, project:projects (name)')
    .neq('status', 'done')
    .not('assignee_id', 'is', null)
    .not('due_date', 'is', null)
    .lte('due_date', tomorrowYmd)
    .order('due_date', { ascending: true })

  if (tasksError) {
    throw createError({ statusCode: 500, statusMessage: tasksError.message })
  }

  const tasks: ReminderTaskInput[] = (rawTasks ?? []).map((row: any) => ({
    id: row.id,
    title: row.title,
    dueDate: String(row.due_date).slice(0, 10),
    workspaceId: row.workspace_id,
    assigneeId: row.assignee_id,
    projectName: row.project?.name ?? ''
  }))

  const groups = groupDueTasksByAssignee(tasks, todayYmd)
  if (groups.length === 0) {
    return {
      ok: true,
      date: todayYmd,
      usersChecked: 0,
      webNotificationsQueued: 0,
      lineMessagesSent: 0
    }
  }

  // 1. Upsert idempotent in-app web notifications
  const notifRows = groups.flatMap((g) => [
    ...g.overdue.map((tk) => ({
      user_id: g.assigneeId,
      type: 'task_overdue' as const,
      task_id: tk.id,
      workspace_id: tk.workspaceId,
      title: tk.title,
      body: tk.dueDate,
      dedupe_key: buildReminderDedupeKey('overdue', tk.id, tk.dueDate)
    })),
    ...g.dueSoon.map((tk) => ({
      user_id: g.assigneeId,
      type: 'task_due_soon' as const,
      task_id: tk.id,
      workspace_id: tk.workspaceId,
      title: tk.title,
      body: tk.dueDate,
      dedupe_key: buildReminderDedupeKey('due_soon', tk.id, tk.dueDate)
    }))
  ])

  if (notifRows.length > 0) {
    await supabase
      .from('notifications')
      .upsert(notifRows as never, { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })
  }

  // 2. Send LINE summary push to linked assignees
  const token =
    (config.lineBotChannelAccessToken as string | undefined) ||
    process.env.LINE_BOT_CHANNEL_ACCESS_TOKEN ||
    process.env.LINE_CHANNEL_ACCESS_TOKEN

  const siteUrl = resolveSiteUrl(
    (config.public?.siteUrl as string | undefined) || process.env.NUXT_PUBLIC_SITE_URL,
    process.env.VERCEL_URL
  )

  let lineMessagesSent = 0
  if (token) {
    const userIds = groups.map((g) => g.assigneeId)
    const { data: profiles } = await supabase
      .from('user_profiles')
      .select('id, display_name, line_user_id')
      .in('id', userIds)
      .not('line_user_id', 'is', null)

    const lineByUser = new Map<string, string>()
    for (const p of (profiles ?? []) as Array<{ id: string; line_user_id: string | null }>) {
      if (p.line_user_id) lineByUser.set(p.id, p.line_user_id)
    }

    for (const g of groups) {
      const lineUserId = lineByUser.get(g.assigneeId)
      if (!lineUserId) continue

      const bodyContents: unknown[] = [
        {
          type: 'text',
          text: `สรุปงานประจำวัน (${todayYmd})`,
          size: 'xs',
          color: '#64748b',
          weight: 'bold'
        }
      ]

      if (g.overdue.length > 0) {
        bodyContents.push({
          type: 'text',
          text: `⚠️ เลยกำหนด (${g.overdue.length} งาน)`,
          size: 'sm',
          weight: 'bold',
          color: '#dc2626',
          margin: 'md'
        })
        for (const tk of g.overdue.slice(0, 4)) {
          bodyContents.push({
            type: 'text',
            text: `• ${tk.title} (${tk.dueDate})`,
            size: 'xs',
            color: '#1e293b',
            wrap: true,
            margin: 'xs'
          })
        }
        if (g.overdue.length > 4) {
          bodyContents.push({
            type: 'text',
            text: `และอีก ${g.overdue.length - 4} งาน...`,
            size: 'xxs',
            color: '#64748b',
            margin: 'xs'
          })
        }
      }

      if (g.dueSoon.length > 0) {
        bodyContents.push({
          type: 'text',
          text: `⏰ ใกล้ครบกำหนด (${g.dueSoon.length} งาน)`,
          size: 'sm',
          weight: 'bold',
          color: '#d97706',
          margin: 'md'
        })
        for (const tk of g.dueSoon.slice(0, 4)) {
          bodyContents.push({
            type: 'text',
            text: `• ${tk.title} (${tk.dueDate})`,
            size: 'xs',
            color: '#1e293b',
            wrap: true,
            margin: 'xs'
          })
        }
        if (g.dueSoon.length > 4) {
          bodyContents.push({
            type: 'text',
            text: `และอีก ${g.dueSoon.length - 4} งาน...`,
            size: 'xxs',
            color: '#64748b',
            margin: 'xs'
          })
        }
      }

      const bubble = buildFlexBubble({
        headerText: '🔔 แจ้งเตือนงานค้าง & ใกล้ครบกำหนด',
        bodyContents,
        footerLabel: 'เปิดหน้างานของฉัน',
        footerUri: `${siteUrl}/my-tasks`
      })

      try {
        await linePush(token, lineUserId, [
          {
            type: 'flex',
            altText: `🔔 คุณมีงานเลยกำหนด ${g.overdue.length} งาน และใกล้ครบกำหนด ${g.dueSoon.length} งาน`,
            contents: bubble
          }
        ])
        lineMessagesSent++
      } catch (e) {
        console.error('Failed to push daily LINE reminder:', e)
      }
    }
  }

  return {
    ok: true,
    date: todayYmd,
    usersChecked: groups.length,
    webNotificationsQueued: notifRows.length,
    lineMessagesSent
  }
})
