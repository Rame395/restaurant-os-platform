import type { MetadataRoute } from 'next';
import { getPublicSiteUrl } from '@/lib/env';

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getPublicSiteUrl();
  const routes: Array<{ path: string; changeFrequency: 'daily' | 'weekly' | 'monthly'; priority: number }> = [
    { path: '', changeFrequency: 'daily', priority: 1.0 },
    { path: '/menu', changeFrequency: 'daily', priority: 0.9 },
    { path: '/reservations', changeFrequency: 'daily', priority: 0.9 },
    { path: '/offers', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/story', changeFrequency: 'monthly', priority: 0.6 },
    { path: '/contact', changeFrequency: 'monthly', priority: 0.7 },
    { path: '/privacy', changeFrequency: 'monthly', priority: 0.3 },
  ];

  return routes.map((route) => ({
    url: `${siteUrl}${route.path}`,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
