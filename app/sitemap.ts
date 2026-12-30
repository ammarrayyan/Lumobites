import { MetadataRoute } from 'next'
import { supabaseAdmin } from '@/lib/supabase'

export const revalidate = 3600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = 'https://lumobites.net'
  const now = new Date()
  const pages: MetadataRoute.Sitemap = [
    { url: baseUrl, lastModified: now, changeFrequency: 'daily', priority: 1 },
    { url: `${baseUrl}/lost-pets`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${baseUrl}/adoption`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${baseUrl}/petsitting`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${baseUrl}/lost-pets/support`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${baseUrl}/scan`, lastModified: now, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${baseUrl}/supplies`, lastModified: now, changeFrequency: 'weekly', priority: 0.4 },
  ]

  // Public lost-pet reports (open + reunited). Fails quietly so the sitemap never breaks.
  try {
    const { data } = await supabaseAdmin
      .from('lost_pets')
      .select('id, created_at')
      .order('created_at', { ascending: false })
      .limit(300)
    for (const r of data || []) {
      pages.push({
        url: `${baseUrl}/lost-pets/${r.id}`,
        lastModified: r.created_at ? new Date(r.created_at) : now,
        changeFrequency: 'weekly',
        priority: 0.5,
      })
    }
  } catch {
    // ignore
  }
  return pages
}
