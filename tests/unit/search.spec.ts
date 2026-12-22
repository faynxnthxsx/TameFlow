import { describe, expect, it } from 'vitest'
import {
  buildSearchSnippet,
  deduplicateSearchMembers,
  filterMembers,
  filterProjects,
  filterWorkspaces
} from '../../app/utils/search'

describe('search utilities', () => {
  it('builds a concise snippet centered around the matched query', () => {
    const longText =
      'This is a long chat message discussing the Q4 launch checklist and database migration plan for TeamFlow.'
    const snippet = buildSearchSnippet(longText, 'migration', 40)
    expect(snippet.toLowerCase()).toContain('migration')
    expect(snippet.length).toBeLessThanOrEqual(42)
  })

  it('deduplicates members across multiple workspaces', () => {
    const members = deduplicateSearchMembers([
      { userId: 'u1', name: 'Alice', avatar: null, workspaceName: 'Design' },
      { userId: 'u1', name: 'Alice', avatar: null, workspaceName: 'Engineering' },
      { userId: 'u2', name: 'Bob', avatar: 'a.png', workspaceName: 'Design' }
    ])
    expect(members).toHaveLength(2)
    expect(members[0]).toEqual({
      id: 'u1',
      name: 'Alice',
      avatar: null,
      workspaceNames: ['Design', 'Engineering']
    })
  })

  it('filters workspaces, projects, and members case-insensitively', () => {
    expect(
      filterWorkspaces(
        [
          { id: '1', name: 'Marketing' },
          { id: '2', name: 'Engineering' }
        ],
        'eng'
      )
    ).toEqual([{ id: '2', name: 'Engineering' }])

    expect(
      filterProjects(
        [
          { id: 'p1', name: 'Mobile App', workspaceName: 'Product' },
          { id: 'p2', name: 'Website', workspaceName: 'Marketing' }
        ],
        'product'
      )
    ).toHaveLength(1)

    expect(
      filterMembers(
        [
          { id: 'u1', name: 'Somchai', avatar: null, workspaceNames: ['Core'] },
          { id: 'u2', name: 'Nida', avatar: null, workspaceNames: ['Design'] }
        ],
        'design'
      )
    ).toHaveLength(1)
  })
})
