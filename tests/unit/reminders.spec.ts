import { describe, expect, it } from 'vitest'
import {
  addDaysYmd,
  buildReminderDedupeKey,
  classifyDueTask,
  groupDueTasksByAssignee,
  resolveSiteUrl
} from '../../app/utils/reminders'

describe('reminder automation utilities', () => {
  it('adds days to YYYY-MM-DD accurately across month boundaries', () => {
    expect(addDaysYmd('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysYmd('2026-02-28', 1)).toBe('2026-03-01')
  })

  it('classifies overdue, due soon (today/tomorrow), and future tasks', () => {
    expect(classifyDueTask('2026-12-21', '2026-12-22')).toBe('overdue')
    expect(classifyDueTask('2026-12-22', '2026-12-22')).toBe('due_soon')
    expect(classifyDueTask('2026-12-23', '2026-12-22')).toBe('due_soon')
    expect(classifyDueTask('2026-12-24', '2026-12-22')).toBeNull()
    expect(classifyDueTask(null, '2026-12-22')).toBeNull()
  })

  it('groups overdue and due-soon tasks per assignee and ignores distant tasks', () => {
    const groups = groupDueTasksByAssignee(
      [
        {
          id: 't1',
          title: 'Overdue B',
          dueDate: '2026-12-20',
          workspaceId: 'w1',
          assigneeId: 'u1',
          projectName: 'Core'
        },
        {
          id: 't2',
          title: 'Overdue A',
          dueDate: '2026-12-19',
          workspaceId: 'w1',
          assigneeId: 'u1',
          projectName: 'Core'
        },
        {
          id: 't3',
          title: 'Due Tomorrow',
          dueDate: '2026-12-23',
          workspaceId: 'w1',
          assigneeId: 'u1',
          projectName: 'Core'
        },
        {
          id: 't4',
          title: 'Far future',
          dueDate: '2026-12-30',
          workspaceId: 'w1',
          assigneeId: 'u2',
          projectName: 'Core'
        }
      ],
      '2026-12-22'
    )

    expect(groups).toHaveLength(1)
    expect(groups[0].assigneeId).toBe('u1')
    expect(groups[0].overdue.map((t) => t.id)).toEqual(['t2', 't1'])
    expect(groups[0].dueSoon.map((t) => t.id)).toEqual(['t3'])
  })

  it('builds dedupe keys matching the SQL refresh_due_notifications format', () => {
    expect(buildReminderDedupeKey('overdue', 'abc', '2026-12-20')).toBe('overdue:abc:2026-12-20')
    expect(buildReminderDedupeKey('due_soon', 'abc', '2026-12-22')).toBe('soon:abc:2026-12-22')
  })

  it('resolves public site URL cleanly for LINE deep links', () => {
    expect(resolveSiteUrl('https://teamflow.app/', 'ignored.vercel.app')).toBe('https://teamflow.app')
    expect(resolveSiteUrl('', 'teamflow-demo.vercel.app')).toBe('https://teamflow-demo.vercel.app')
    expect(resolveSiteUrl('', '')).toBe('http://localhost:3000')
  })
})
