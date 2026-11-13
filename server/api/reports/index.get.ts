import { getWrittenReports } from '../../utils/reportsStorage'

export default defineEventHandler(async () => {
  const reports = await getWrittenReports()
  // Sort descending by createdAt
  return reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
})
