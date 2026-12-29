import { z } from 'zod';

const PublicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
});

function getConfiguredBackendUrl(): string {
  const parsed = PublicEnvSchema.parse({
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000',
  });
  return parsed.NEXT_PUBLIC_API_URL.replace(/\/$/, '');
}

export function getPublicApiUrl(): string {
  if (typeof window !== 'undefined' && process.env.NEXT_PUBLIC_DIRECT_API !== 'true') {
    return '';
  }
  return getConfiguredBackendUrl();
}

export function getServerApiUrl(): string {
  return (process.env.INTERNAL_API_URL || getConfiguredBackendUrl()).replace(/\/$/, '');
}

export function getPublicSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
  return raw.replace(/\/$/, '');
}
