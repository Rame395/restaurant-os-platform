import type { ZodType, ZodTypeDef } from 'zod';
import { getPublicApiUrl, getServerApiUrl } from './env';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export interface ApiFetchOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  schema?: ZodType<T, ZodTypeDef, unknown>;
  headers?: Record<string, string>;
  tenantHost?: string;
  tenantSlug?: string;
  cache?: RequestCache;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions<T> = {},
): Promise<T> {
  const isServer = typeof window === 'undefined';
  const baseUrl = isServer ? getServerApiUrl() : getPublicApiUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  };

  const effectiveTenantHost =
    options.tenantHost ??
    (!isServer && typeof window !== 'undefined' && window.location.host
      ? window.location.host
      : undefined);

  if (effectiveTenantHost) {
    headers['X-Tenant-Host'] = effectiveTenantHost;
  }
  if (options.tenantSlug) {
    headers['X-Tenant-Slug'] = options.tenantSlug;
  }

  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    credentials: 'include',
    cache: options.cache ?? 'no-store',
  });

  const text = await response.text();
  const json = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const errObj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    throw new ApiClientError(
      response.status,
      typeof errObj.error === 'string' ? errObj.error : 'API_ERROR',
      typeof errObj.message === 'string' ? errObj.message : `Request failed (${response.status})`,
    );
  }

  if (options.schema) {
    return options.schema.parse(json);
  }
  return json as T;
}
