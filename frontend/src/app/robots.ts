import type { MetadataRoute } from 'next';
import { getPublicSiteUrl } from '@/lib/env';

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getPublicSiteUrl();
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/menu', '/offers', '/reservations', '/story', '/contact', '/privacy'],
        disallow: [
          '/pos',
          '/waiter',
          '/kitchen',
          '/print-station',
          '/floor',
          '/sales',
          '/admin',
          '/platform',
          '/display',
          '/hub',
          '/staff',
          '/order/',
          '/reservations/manage/',
          '/reservations/waitlist/',
          '/api/',
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
