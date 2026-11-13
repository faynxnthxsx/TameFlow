import { getWrittenReports, saveWrittenReports, type WrittenReport } from '../../utils/reportsStorage'

export default defineEventHandler(async (event) => {
  const body = await readBody<Partial<WrittenReport>>(event)

  if (!body?.title || !body?.accomplishments) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Title and accomplishments are required'
    })
  }

  const newReport: WrittenReport = {
    id: crypto.randomUUID(),
    title: body.title.trim(),
    type: body.type || 'weekly',
    projectId: body.projectId || null,
    projectName: body.projectName || null,
    accomplishments: body.accomplishments.trim(),
    nextSteps: (body.nextSteps || '').trim(),
    blockers: (body.blockers || '').trim(),
    notes: (body.notes || '').trim(),
    authorId: body.authorId || 'anonymous',
    authorName: body.authorName || 'Team Member',
    authorAvatar: body.authorAvatar || null,
    createdAt: new Date().toISOString()
  }

  const existing = await getWrittenReports()
  const updated = [newReport, ...existing]
  const ok = await saveWrittenReports(updated)

  if (!ok) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to save report to storage'
    })
  }

  return { ok: true, report: newReport }
})
