import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient as ControlPrismaClient } from '../generated/control-client/index.js';
import { resetEnvCacheForTest } from '../config/env.js';
import { hashSecret } from './auth.service.js';
import {
  addPlatformTenantDomain,
  createPlatformTenant,
  getPlatformTenantModules,
  listPlatformTenants,
  loginPlatformAdmin,
  PLAN_FEATURE_PRESETS,
  removePlatformTenantDomain,
  resetPlatformTenantOwner,
  updatePlatformTenant,
  updatePlatformTenantModules,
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

  it('provisions a new tenant with normalized domain and rejects duplicate slug', async () => {
    const createMock = vi.fn().mockResolvedValue({
      id: 't-new',
      name: 'Sakura Kitchen',
      slug: 'sakura',
      domain: 'sakura.localhost',
      plan: 'PRO',
      status: 'ACTIVE',
      createdAt: new Date('2026-12-29T00:00:00Z'),
      domains: [{ id: 'dom-1', hostname: 'sakura.localhost', isPrimary: true }],
    });

    const controlDb = {
      tenant: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 't-existing', slug: 'sakura' }),
        create: createMock,
      },
      tenantDomain: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    } as unknown as ControlPrismaClient;

    const provisionDatabase = vi
      .fn()
      .mockResolvedValue('postgresql://u:p@localhost:5432/restaurant_sakura');

    const created = await createPlatformTenant(
      {
        name: 'Sakura Kitchen',
        slug: 'sakura',
        domain: 'https://SAKURA.localhost:3000/',
        plan: 'PRO',
      },
      { controlDb, provisionDatabase },
    );

    expect(created.slug).toBe('sakura');
    expect(created.domain).toBe('sakura.localhost');
    expect(provisionDatabase).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledTimes(1);

    await expect(
      createPlatformTenant(
        { name: 'Sakura Dup', slug: 'sakura', plan: 'PRO' },
        { controlDb, provisionDatabase },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('adds and removes tenant domain mappings and keeps primary domain synced', async () => {
    const txDomainCreate = vi.fn().mockResolvedValue({});
    const txDomainUpdateMany = vi.fn().mockResolvedValue({});
    const txDomainDelete = vi.fn().mockResolvedValue({});
    const txTenantUpdate = vi.fn().mockResolvedValue({});

    const controlDb = {
      tenant: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            id: 't-1',
            name: 'Shabankyo',
            slug: 'shabankyo',
            domain: null,
            plan: 'PRO',
            status: 'ACTIVE',
            createdAt: new Date('2026-12-24T00:00:00Z'),
            domains: [],
          })
          .mockResolvedValueOnce({
            id: 't-1',
            name: 'Shabankyo',
            slug: 'shabankyo',
            domain: 'order.shabankyo.co.uk',
            plan: 'PRO',
            status: 'ACTIVE',
            createdAt: new Date('2026-12-24T00:00:00Z'),
            domains: [
              { id: 'd-1', hostname: 'order.shabankyo.co.uk', isPrimary: true },
            ],
          })
          .mockResolvedValueOnce({
            id: 't-1',
            name: 'Shabankyo',
            slug: 'shabankyo',
            domain: null,
            plan: 'PRO',
            status: 'ACTIVE',
            createdAt: new Date('2026-12-24T00:00:00Z'),
            domains: [],
          }),
      },
      tenantDomain: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: 'd-1',
            tenantId: 't-1',
            hostname: 'order.shabankyo.co.uk',
            isPrimary: true,
          }),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          tenant: { update: txTenantUpdate },
          tenantDomain: {
            updateMany: txDomainUpdateMany,
            create: txDomainCreate,
            delete: txDomainDelete,
            findFirst: vi.fn().mockResolvedValue(null),
            update: vi.fn(),
          },
        }),
      ),
    } as unknown as ControlPrismaClient;

    const added = await addPlatformTenantDomain(
      't-1',
      'Order.Shabankyo.co.uk',
      false,
      controlDb,
    );
    expect(added.domain).toBe('order.shabankyo.co.uk');
    expect(txDomainCreate).toHaveBeenCalledTimes(1);

    const removed = await removePlatformTenantDomain('t-1', 'd-1', controlDb);
    expect(removed.domain).toBeNull();
    expect(txDomainDelete).toHaveBeenCalledWith({ where: { id: 'd-1' } });
  });

  it('resets tenant owner credentials directly or via reset link from platform console', async () => {
    const ownerRow = {
      id: 'owner-1',
      name: 'Restaurant Owner',
      email: 'owner@sakura.local',
      role: 'OWNER' as const,
      active: true,
      tokenVersion: 1,
    };

    const staffUpdate = vi.fn().mockResolvedValue(ownerRow);
    const auditCreate = vi.fn().mockResolvedValue({});
    const resetTokenDeleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const resetTokenCreate = vi.fn().mockResolvedValue({ id: 'tok-1' });

    const tenantDb = {
      staffUser: {
        findFirst: vi.fn().mockResolvedValue(ownerRow),
        findUnique: vi.fn().mockResolvedValue(ownerRow),
        findMany: vi.fn().mockResolvedValue([]),
        update: staffUpdate,
      },
      staffPasswordResetToken: {
        deleteMany: resetTokenDeleteMany,
        create: resetTokenCreate,
      },
      auditLog: { create: auditCreate },
      $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };

    const controlDb = {
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: 't-1',
          name: 'Sakura Kitchen',
          slug: 'sakura',
          domain: null,
          databaseUrlEncrypted: 'enc',
          plan: 'PRO',
          status: 'ACTIVE',
          createdAt: new Date('2026-12-24T00:00:00Z'),
        }),
      },
    } as unknown as ControlPrismaClient;

    const directRes = await resetPlatformTenantOwner(
      't-1',
      {
        mode: 'SET_DIRECT',
        newPassword: 'recovered-owner-pass',
        newPin: '7391',
        actorEmail: 'platform@shabankyo.local',
      },
      { controlDb, getDb: vi.fn().mockReturnValue(tenantDb) as never },
    );

    expect(directRes).toEqual({
      ok: true,
      mode: 'SET_DIRECT',
      ownerEmail: 'owner@sakura.local',
      updatedPassword: true,
      updatedPin: true,
    });
    expect(staffUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          active: true,
          tokenVersion: { increment: 1 },
        }),
      }),
    );

    const linkRes = await resetPlatformTenantOwner(
      't-1',
      {
        mode: 'SEND_LINK',
        requestOrigin: 'http://localhost:3001',
        actorEmail: 'platform@shabankyo.local',
      },
      { controlDb, getDb: vi.fn().mockReturnValue(tenantDb) as never },
    );

    expect(linkRes.ok).toBe(true);
    expect(linkRes.mode).toBe('SEND_LINK');
    expect(linkRes.ownerEmail).toBe('owner@sakura.local');
    expect(linkRes.devResetUrl).toContain('/staff/reset-password?token=');
    expect(resetTokenCreate).toHaveBeenCalledTimes(1);
  });

  it('forwards custom featureFlags on createPlatformTenant and updates modules per tenant', async () => {
    const provisionDatabase = vi.fn().mockResolvedValue('postgresql://u:p@localhost:5432/restaurant_custom');
    const controlDb = {
      tenant: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValue({
            id: 't-cust',
            name: 'Takeaway Hub',
            slug: 'takeaway-hub',
            domain: null,
            databaseUrlEncrypted: 'enc',
            plan: 'STARTER',
            status: 'ACTIVE',
            createdAt: new Date('2026-12-24T00:00:00Z'),
          }),
        create: vi.fn().mockResolvedValue({
          id: 't-cust',
          name: 'Takeaway Hub',
          slug: 'takeaway-hub',
          domain: null,
          plan: 'STARTER',
          status: 'ACTIVE',
          createdAt: new Date('2026-12-24T00:00:00Z'),
          domains: [],
        }),
      },
      tenantDomain: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    } as unknown as ControlPrismaClient;

    await createPlatformTenant(
      {
        name: 'Takeaway Hub',
        slug: 'takeaway-hub',
        plan: 'STARTER',
        featureFlags: { onlineOrdering: true, reservations: false, publicSite: false },
      },
      { controlDb, provisionDatabase },
    );

    expect(provisionDatabase).toHaveBeenCalledWith(
      expect.objectContaining({
        featureFlags: { onlineOrdering: true, reservations: false, publicSite: false },
      }),
    );

    const upsertFlags = vi.fn().mockResolvedValue({});
    const auditCreate = vi.fn().mockResolvedValue({});
    const tenantDb = {
      featureFlags: {
        findUnique: vi.fn().mockResolvedValue(PLAN_FEATURE_PRESETS.STARTER),
        upsert: upsertFlags,
      },
      auditLog: { create: auditCreate },
      $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };

    const updated = await updatePlatformTenantModules(
      't-cust',
      { onlineOrdering: true, guestHub: true },
      'platform@shabankyo.local',
      { controlDb, getDb: vi.fn().mockReturnValue(tenantDb) as never },
    );

    expect(updated.featureFlags.onlineOrdering).toBe(true);
    expect(updated.featureFlags.guestHub).toBe(true);
    expect(updated.featureFlags.reservations).toBe(true);
    expect(upsertFlags).toHaveBeenCalledTimes(1);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'PLATFORM_MODULES_UPDATED' }),
      }),
    );

    const fetched = await getPlatformTenantModules('t-cust', {
      controlDb,
      getDb: vi.fn().mockReturnValue(tenantDb) as never,
    });
    expect(fetched.tenant.slug).toBe('takeaway-hub');
  });
});
