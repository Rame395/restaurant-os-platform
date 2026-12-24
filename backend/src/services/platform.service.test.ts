import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient as ControlPrismaClient } from '../generated/control-client/index.js';
import { resetEnvCacheForTest } from '../config/env.js';
import { hashSecret } from './auth.service.js';
import {
  listPlatformTenants,
  loginPlatformAdmin,
  PLAN_FEATURE_PRESETS,
  updatePlatformTenant,
  verifyPlatformSession,
} from './platform.service.js';

describe('platform.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });

  it('authenticates valid platform admin and issues verifiable session token', async () => {
    const passwordHash = await hashSecret('platform-admin-dev');
    const adminRow = {
      id: 'pa-1',
      email: 'platform@shabankyo.local',
      name: 'Platform Super-Admin',
      passwordHash,
      active: true,
    };

    const controlDb = {
      platformAdmin: {
        findUnique: vi.fn().mockResolvedValue(adminRow),
        update: vi.fn().mockResolvedValue(adminRow),
      },
    } as unknown as ControlPrismaClient;

    const { admin, token } = await loginPlatformAdmin(
      'platform@shabankyo.local',
      'platform-admin-dev',
      controlDb,
    );
    expect(admin.email).toBe('platform@shabankyo.local');

    const verified = await verifyPlatformSession(token, controlDb);
    expect(verified.id).toBe('pa-1');

    await expect(
      loginPlatformAdmin('platform@shabankyo.local', 'wrong-pass', controlDb),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('lists tenants without exposing databaseUrlEncrypted', async () => {
    const controlDb = {
      tenant: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 't-1',
            name: 'Shabankyo',
            slug: 'shabankyo',
            domain: null,
            databaseUrlEncrypted: 'top-secret-cipher',
            plan: 'PRO',
            status: 'ACTIVE',
            createdAt: new Date('2026-12-24T00:00:00Z'),
            domains: [{ id: 'd-1', hostname: 'shabankyo.co.uk', isPrimary: true }],
          },
        ]),
      },
    } as unknown as ControlPrismaClient;

    const res = await listPlatformTenants(controlDb);
    expect(res.tenants).toHaveLength(1);
    expect(res.tenants[0]?.slug).toBe('shabankyo');
    expect(JSON.stringify(res)).not.toContain('top-secret-cipher');
  });

  it('evicts cached tenant DB when suspended and syncs FeatureFlags when plan changes', async () => {
    const evictDb = vi.fn().mockResolvedValue(undefined);
    const featureUpsert = vi.fn().mockResolvedValue({});
    const getDb = vi.fn().mockReturnValue({
      featureFlags: { upsert: featureUpsert },
    });

    const tenantBase = {
      id: 't-1',
      name: 'Shabankyo',
      slug: 'shabankyo',
      domain: null,
      databaseUrlEncrypted: 'enc',
      plan: 'PRO',
      status: 'ACTIVE',
      createdAt: new Date('2026-12-24T00:00:00Z'),
      domains: [],
    };

    const controlDb = {
      tenant: {
        findUnique: vi.fn().mockResolvedValue(tenantBase),
        update: vi
          .fn()
          .mockResolvedValueOnce({ ...tenantBase, status: 'SUSPENDED' })
          .mockResolvedValueOnce({ ...tenantBase, plan: 'ENTERPRISE', status: 'ACTIVE' }),
      },
    } as unknown as ControlPrismaClient;

    await updatePlatformTenant(
      't-1',
      { status: 'SUSPENDED' },
      { controlDb, evictDb, getDb: getDb as never },
    );
    expect(evictDb).toHaveBeenCalledWith('t-1');

    await updatePlatformTenant(
      't-1',
      { plan: 'ENTERPRISE' },
      { controlDb, evictDb, getDb: getDb as never },
    );
    expect(featureUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'default' },
        update: PLAN_FEATURE_PRESETS.ENTERPRISE,
      }),
    );
  });
});
