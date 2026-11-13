export interface WrittenReport {
  id: string
  title: string
  type: 'weekly' | 'daily' | 'project' | 'incident'
  projectId: string | null
  projectName: string | null
  accomplishments: string
  nextSteps: string
  blockers: string
  notes?: string
  authorId: string
  authorName: string
  authorAvatar: string | null
  createdAt: string
}

function getSupabaseCredentials() {
  let url = process.env.NUXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NUXT_PUBLIC_SUPABASE_KEY || process.env.SUPABASE_KEY || ''

  try {
    const config = useRuntimeConfig()
    const pub = (config?.public?.supabase as { url?: string; key?: string }) || {}
    if (!url && pub.url) url = pub.url
    if (!key && pub.key) key = pub.key
  } catch {
    // outside request context
  }

  return { url, key }
}

export async function getWrittenReports(): Promise<WrittenReport[]> {
  const { url, key } = getSupabaseCredentials()
  if (!url || !key) return []

  try {
    const res = await fetch(`${url}/storage/v1/object/reports/index.json`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`
      }
    })
    if (!res.ok) {
      return []
    }
    const data = await res.json()
    if (Array.isArray(data)) {
      return data
    }
    return []
  } catch {
    return []
  }
}

export async function saveWrittenReports(reports: WrittenReport[]): Promise<boolean> {
  const { url, key } = getSupabaseCredentials()
  if (!url || !key) return false

  try {
    const res = await fetch(`${url}/storage/v1/object/reports/index.json`, {
      method: 'PUT',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'x-upsert': 'true'
      },
      body: JSON.stringify(reports)
    })
    return res.ok
  } catch {
    return false
  }
}
