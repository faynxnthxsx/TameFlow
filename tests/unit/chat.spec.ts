import { describe, expect, it } from 'vitest'
import {
  extractLegacyImageUrl,
  extractMentionedUserIds,
  findActiveMentionQuery,
  formatFileSize,
  isLegacyImageMessage,
  isPreviewableImage,
  messagePreviewText,
  parseMessageSegments,
  sanitizeFileName
} from '../../app/utils/chat'

const MEMBERS = [
  { id: 'u1', name: 'Somchai' },
  { id: 'u2', name: 'Somchai Dev' },
  { id: 'u3', name: 'Nida' }
]

describe('chat utilities', () => {
  it('detects and extracts legacy markdown image messages', () => {
    const legacy = '![image](https://example.com/pic.png)'
    expect(isLegacyImageMessage(legacy)).toBe(true)
    expect(extractLegacyImageUrl(legacy)).toBe('https://example.com/pic.png')
    expect(isLegacyImageMessage('hello')).toBe(false)
  })

  it('identifies previewable images by mime type or extension', () => {
    expect(isPreviewableImage('image/png', 'doc.bin')).toBe(true)
    expect(isPreviewableImage('application/pdf', 'report.pdf')).toBe(false)
    expect(isPreviewableImage(null, 'photo.JPG')).toBe(true)
    expect(isPreviewableImage(null, 'archive.zip')).toBe(false)
  })

  it('formats file sizes cleanly', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2.0 KB')
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB')
  })

  it('sanitizes filenames safely', () => {
    expect(sanitizeFileName('  my report (final)!.pdf ')).toBe('my_report_(final)_.pdf')
  })

  it('extracts unique mentioned user IDs accurately (longest match first)', () => {
    const ids = extractMentionedUserIds(
      'Hey @Somchai Dev and @Nida, please check with @nida!',
      MEMBERS
    )
    expect(ids).toEqual(['u2', 'u3'])
  })

  it('ignores partial word matches for mentions', () => {
    const ids = extractMentionedUserIds('email@nida.com is not a mention', MEMBERS)
    expect(ids).toEqual([])
  })

  it('finds active mention query at caret position', () => {
    expect(findActiveMentionQuery('Hi @som', 7)).toEqual({ query: 'som', startIndex: 3 })
    expect(findActiveMentionQuery('test@mail', 9)).toBeNull()
    expect(findActiveMentionQuery('hello world', 11)).toBeNull()
  })

  it('parses message segments into text, mentions, and URLs safely', () => {
    const segs = parseMessageSegments(
      'Hi @Nida check https://teamflow.app/docs.',
      ['Nida']
    )
    expect(segs).toEqual([
      { kind: 'text', text: 'Hi ' },
      { kind: 'mention', text: '@Nida' },
      { kind: 'text', text: ' check ' },
      { kind: 'url', text: 'https://teamflow.app/docs', href: 'https://teamflow.app/docs' },
      { kind: 'text', text: '.' }
    ])
  })

  it('creates readable preview text for text, legacy images, and files', () => {
    expect(messagePreviewText({ body: '  Line 1\nLine 2 ' })).toBe('Line 1 Line 2')
    expect(messagePreviewText({ body: '![image](https://x/a.png)' }, 'Photo', 'File')).toBe('Photo')
    expect(messagePreviewText({ body: '', attachmentName: 'spec.pdf' }, 'Photo', 'File')).toBe('spec.pdf')
  })
})
