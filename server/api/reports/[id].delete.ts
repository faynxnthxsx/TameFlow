import { getWrittenReports, saveWrittenReports } from '../../utils/reportsStorage'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Report ID is required'
    })
  }

  const existing = await getWrittenReports()
  const filtered = existing.filter((r) => r.id !== id)

  const ok = await saveWrittenReports(filtered)
  if (!ok) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to delete report from storage'
    })
  }

  return { ok: true }
})
