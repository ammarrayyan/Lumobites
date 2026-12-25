import { MetadataRoute } from 'next'
import { FEATURES_ENABLED } from '@/lib/featureFlags'

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = 'https://lumobites.net'
  
  return [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${baseUrl}/petsitting`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/lost-pets`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    ...(!FEATURES_ENABLED.desktopHomepageMap
      ? [
          {
            url: `${baseUrl}/chat`,
            lastModified: new Date(),
            changeFrequency: 'weekly' as const,
            priority: 0.8,
          },
        ]
      : []),
    {
      url: `${baseUrl}/scan`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/twin`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    ...(!FEATURES_ENABLED.desktopHomepageMap
      ? [
          {
            url: `${baseUrl}/city-board`,
            lastModified: new Date(),
            changeFrequency: 'daily' as const,
            priority: 0.7,
          },
          {
            url: `${baseUrl}/explore`,
            lastModified: new Date(),
            changeFrequency: 'daily' as const,
            priority: 0.7,
          },
        ]
      : []),
    {
      url: `${baseUrl}/supplies`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.6,
    },
  ]
}
