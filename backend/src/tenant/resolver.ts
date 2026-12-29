import type { FastifyRequest } from 'fastify';
import { loadEnv } from '../config/env.js';
import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import { getControlDb } from './control-db.js';
import type { ResolvedTenant } from './db-factory.js';

function normalizeHost(raw: string | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(',')[0]?.trim().toLowerCase();
  if (!first) return null;
  return first.replace(/:\d+$/, '');
}

function extractUrlHostname(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

function extractSubdomainSlug(hostname: string): string | null {
  if (hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return null;
  }
  const parts = hostname.split('.');
  // e.g. shabankyo.localhost -> shabankyo, shabankyo.yourapp.com -> shabankyo
  if (parts.length >= 2 && parts[0] && parts[0] !== 'www') {
    return parts[0];
  }
  return null;
}

/**
 * Resolves the active tenant for an incoming HTTP request.
 * Supports X-Tenant-Slug (when enabled), custom domains via TenantDomain/Tenant.domain,
 * subdomain matching across X-Tenant-Host / ?tenantHost / Host / Origin / Referer,
 * and DEFAULT_TENANT_SLUG fallback.
 */
export async function resolveTenantForRequest(request: FastifyRequest): Promise<ResolvedTenant> {
  const env = loadEnv();
  const controlDb = getControlDb();

  const slugHeader = request.headers['x-tenant-slug'];
  const requestedSlug =
    env.ALLOW_TENANT_SLUG_HEADER && typeof slugHeader === 'string' && slugHeader.trim()
      ? slugHeader.trim().toLowerCase()
      : null;

  let tenant = null;

  if (requestedSlug) {
    tenant = await controlDb.tenant.findUnique({ where: { slug: requestedSlug } });
    if (!tenant) {
      throw new NotFoundError(`Unknown tenant "${requestedSlug}"`);
    }
  } else {
    const forwardedHost =
      typeof request.headers['x-tenant-host'] === 'string'
        ? request.headers['x-tenant-host']
        : undefined;
    const xForwardedHost =
      typeof request.headers['x-forwarded-host'] === 'string'
        ? request.headers['x-forwarded-host']
        : undefined;
    const queryHost =
      request.query &&
      typeof request.query === 'object' &&
      'tenantHost' in request.query &&
      typeof (request.query as Record<string, unknown>).tenantHost === 'string'
        ? ((request.query as Record<string, unknown>).tenantHost as string)
        : undefined;
    const hostHeader = typeof request.headers.host === 'string' ? request.headers.host : undefined;
    const originHeader =
      typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
    const refererHeader =
      typeof request.headers.referer === 'string' ? request.headers.referer : undefined;

    const candidates = Array.from(
      new Set(
        [
          normalizeHost(forwardedHost),
          normalizeHost(xForwardedHost),
          normalizeHost(queryHost),
          normalizeHost(hostHeader),
          extractUrlHostname(originHeader),
          extractUrlHostname(refererHeader),
        ].filter((h): h is string => Boolean(h)),
      ),
    );

    for (const hostname of candidates) {
      const domainMatch = await controlDb.tenantDomain.findUnique({
        where: { hostname },
        include: { tenant: true },
      });
      if (domainMatch) {
        tenant = domainMatch.tenant;
        break;
      }

      const directMatch = await controlDb.tenant.findUnique({ where: { domain: hostname } });
      if (directMatch) {
        tenant = directMatch;
        break;
      }

      const subSlug = extractSubdomainSlug(hostname);
      if (subSlug) {
        const subMatch = await controlDb.tenant.findUnique({ where: { slug: subSlug } });
        if (subMatch) {
          tenant = subMatch;
          break;
        }
      }
    }

    if (!tenant) {
      tenant = await controlDb.tenant.findUnique({ where: { slug: env.DEFAULT_TENANT_SLUG } });
    }
  }

  if (!tenant) {
    throw new NotFoundError(
      `Tenant "${env.DEFAULT_TENANT_SLUG}" is not registered in the control database. Run "pnpm db:seed".`,
    );
  }

  if (tenant.status !== 'ACTIVE') {
    throw new ForbiddenError(`Tenant "${tenant.slug}" is currently ${tenant.status.toLowerCase()}`);
  }

  return tenant;
}
