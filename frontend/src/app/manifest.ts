import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Shabankyo — A taste of Japan, Thailand and China',
    short_name: 'Shabankyo',
    description: 'Restaurant online ordering, table booking, POS till, and kitchen display.',
    start_url: '/pos',
    display: 'standalone',
    background_color: '#F9F6F0',
    theme_color: '#1A1918',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };
}
