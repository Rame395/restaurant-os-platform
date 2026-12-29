import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { resetEnvCacheForTest } from '../config/env.js';

const tenantsByKey: Record<
  string,
  {
    id: string;
    name: string;
    slug: string;
    domain: string | null;
    plan: 'PRO';
    status: 'ACTIVE';
    databaseUrlEncrypted: string;
  }
> = {
  shabankyo: {
    id: 't-sbk',
    name: 'Shabankyo',
    slug: 'shabankyo',
    domain: null,
    plan: 'PRO',
    status: 'ACTIVE',
    databaseUrlEncrypted: 'enc-sbk',
  },
  'sakura-kitchen': {
    id: 't-sakura',
    name: 'Sakura Kitchen',
    slug: 'sakura-kitchen',
    domain: 'sakura-kitchen.localhost',
    plan: 'PRO',
    status: 'ACTIVE',
    databaseUrlEncrypted: 'enc-sakura',
  },
};

const mockControlDb = {
  tenantDomain: {
    findUnique: vi.fn(async ({ where }: { where: { hostname: string } }) => {
      if (where.hostname === 'sakura-kitchen.localhost') {
        return {
          id: 'td-sakura',
          hostname: 'sakura-kitchen.localhost',
          tenant: tenantsByKey['sakura-kitchen'],
        };
      }
      return null;
    }),
  },
  tenant: {
    findUnique: vi.fn(async ({ where }: { where: { slug?: string; domain?: string } }) => {
      if (where.slug) return tenantsByKey[where.slug] ?? null;
      if (where.domain === 'sakura-kitchen.localhost') return tenantsByKey['sakura-kitchen'];
      return null;
    }),
  },
};

vi.mock('./control-db.js', () => ({
  getControlDb: () => mockControlDb,
}));

const { resolveTenantForRequest } = await import('./resolver.js');

describe('resolveTenantForRequest', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.DEFAULT_TENANT_SLUG = 'shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
    vi.clearAllMocks();
  });

  it('resolves tenant from X-Tenant-Host even when Host is backend localhost:4000', async () => {
    const req = {
      headers: {
        host: 'localhost:4000',
        'x-tenant-host': 'sakura-kitchen.localhost:3001',
      },
      query: {},
    } as unknown as FastifyRequest;

    const tenant = await resolveTenantForRequest(req);
    expect(tenant.slug).toBe('sakura-kitchen');
  });

  it('resolves tenant from X-Forwarded-Host when Host is backend localhost:4000', async () => {
    const req = {
      headers: {
        host: 'localhost:4000',
        'x-forwarded-host': 'sakura-kitchen.localhost:3001',
      },
      query: {},
    } as unknown as FastifyRequest;

    const tenant = await resolveTenantForRequest(req);
    expect(tenant.slug).toBe('sakura-kitchen');
  });

  it('resolves tenant from Origin header when X-Tenant-Host is absent (EventSource/browser)', async () => {
    const req = {
      headers: {
        host: 'localhost:4000',
        origin: 'http://sakura-kitchen.localhost:3001',
      },
      query: {},
    } as unknown as FastifyRequest;

    const tenant = await resolveTenantForRequest(req);
    expect(tenant.slug).toBe('sakura-kitchen');
  });

  it('resolves tenant from ?tenantHost query parameter', async () => {
    const req = {
      headers: {
        host: 'localhost:4000',
      },
      query: { tenantHost: 'sakura-kitchen.localhost:3001' },
    } as unknown as FastifyRequest;

    const tenant = await resolveTenantForRequest(req);
    expect(tenant.slug).toBe('sakura-kitchen');
  });

  it('falls back to DEFAULT_TENANT_SLUG when only bare localhost is present', async () => {
    const req = {
      headers: {
        host: 'localhost:4000',
        origin: 'http://localhost:3001',
      },
      query: {},
    } as unknown as FastifyRequest;

    const tenant = await resolveTenantForRequest(req);
    expect(tenant.slug).toBe('shabankyo');
  });
});
