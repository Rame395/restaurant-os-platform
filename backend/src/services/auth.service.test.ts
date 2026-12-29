import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import { resetLockoutStoreForTest } from '../lib/login-lockout.js';
import type { RequestContext } from '../tenant/context.js';
import {
  completeStaffPasswordReset,
  hashSecret,
  loginWithPin,
  requestStaffPasswordReset,
  verifySecret,
  verifySessionToken,
} from './auth.service.js';

describe('auth.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
    resetLockoutStoreForTest();
  });

  it('hashes and verifies PINs using Argon2id', async () => {
    const digest = await hashSecret('1111');
    expect(digest).toContain('$argon2id$');
    expect(await verifySecret(digest, '1111')).toBe(true);
    expect(await verifySecret(digest, '9999')).toBe(false);
  });

  it('issues tenant-bound tokens and rejects cross-tenant tokens', async () => {
    const pinHash = await hashSecret('1111');
    const staffRow = {
      id: 'staff-1',
      name: 'Owner User',
      email: 'owner@shabankyo.local',
      role: 'OWNER' as const,
      passwordHash: pinHash,
      pinHash,
      active: true,
      tokenVersion: 1,
    };

    const makeCtx = (tenantId: string, slug: string): RequestContext =>
      ({
        tenant: {
          id: tenantId,
          name: slug,
          slug,
          domain: null,
          plan: 'PRO',
          status: 'ACTIVE',
          databaseUrlEncrypted: 'unused',
        },
        db: {
          staffUser: {
            findUnique: vi.fn().mockResolvedValue(staffRow),
            update: vi.fn().mockResolvedValue(staffRow),
          },
          auditLog: {
            create: vi.fn().mockResolvedValue({ id: 'log-1' }),
          },
          $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
        } as unknown as RequestContext['db'],
        user: null,
        requestId: 'req-1',
        ip: '127.0.0.1',
      }) satisfies RequestContext;

    const ctxTenantA = makeCtx('tenant-a', 'shabankyo');
    const { token, user } = await loginWithPin(ctxTenantA, { staffId: 'staff-1', pin: '1111' });

    expect(user.tenantSlug).toBe('shabankyo');
    expect(await verifySessionToken(ctxTenantA, token)).toMatchObject({
      id: 'staff-1',
      tenantId: 'tenant-a',
    });

    // Token minted for Tenant A must be rejected on Tenant B
    const ctxTenantB = makeCtx('tenant-b', 'other-bistro');
    expect(await verifySessionToken(ctxTenantB, token)).toBeNull();
  });

  it('locks out PIN authentication after 5 consecutive failed attempts and audits the lockout', async () => {
    const pinHash = await hashSecret('1111');
    const staffRow = {
      id: 'staff-lock',
      name: 'Owner User',
      email: 'owner@shabankyo.local',
      role: 'OWNER' as const,
      passwordHash: pinHash,
      pinHash,
      active: true,
      tokenVersion: 1,
    };
    const auditCreate = vi.fn().mockResolvedValue({ id: 'log-1' });
    const ctx = {
      tenant: {
        id: 'tenant-lock',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        staffUser: {
          findUnique: vi.fn().mockResolvedValue(staffRow),
        },
        auditLog: {
          create: auditCreate,
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-lock',
      ip: '10.0.0.99',
    } satisfies RequestContext;

    for (let i = 0; i < 5; i++) {
      await expect(loginWithPin(ctx, { staffId: 'staff-lock', pin: '0000' })).rejects.toMatchObject({
        statusCode: 401,
      });
    }

    await expect(loginWithPin(ctx, { staffId: 'staff-lock', pin: '1111' })).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'STAFF_LOGIN_LOCKED' }),
      }),
    );
  });

  it('creates hashed password reset token, suppresses devResetUrl in prod, and completes reset', async () => {
    const oldPinHash = await hashSecret('1111');
    const otherStaffPinHash = await hashSecret('2222');
    const staffRow = {
      id: 'staff-reset',
      name: 'Owner User',
      email: 'owner@shabankyo.local',
      role: 'OWNER' as const,
      passwordHash: oldPinHash,
      pinHash: oldPinHash,
      active: true,
      tokenVersion: 1,
    };

    const storedTokens: Array<{
      id: string;
      staffId: string;
      tokenHash: string;
      expiresAt: Date;
      usedAt: Date | null;
      staff: typeof staffRow;
    }> = [];

    const staffUpdate = vi.fn().mockResolvedValue(staffRow);
    const auditCreate = vi.fn().mockResolvedValue({ id: 'log-1' });

    const ctx = {
      tenant: {
        id: 'tenant-1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        staffUser: {
          findUnique: vi.fn(({ where }: { where: { email?: string } }) =>
            where.email === staffRow.email ? staffRow : null,
          ),
          findMany: vi.fn().mockResolvedValue([
            { id: 'staff-other', pinHash: otherStaffPinHash },
          ]),
          update: staffUpdate,
        },
        staffPasswordResetToken: {
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          create: vi.fn(({ data }: { data: { staffId: string; tokenHash: string; expiresAt: Date } }) => {
            const rec = {
              id: 'tok-1',
              staffId: data.staffId,
              tokenHash: data.tokenHash,
              expiresAt: data.expiresAt,
              usedAt: null,
              staff: staffRow,
            };
            storedTokens.push(rec);
            return rec;
          }),
          findUnique: vi.fn(({ where }: { where: { tokenHash: string } }) =>
            storedTokens.find((t) => t.tokenHash === where.tokenHash) ?? null,
          ),
          update: vi.fn(({ where, data }: { where: { id: string }; data: { usedAt: Date } }) => {
            const rec = storedTokens.find((t) => t.id === where.id);
            if (rec) rec.usedAt = data.usedAt;
            return rec;
          }),
        },
        auditLog: {
          create: auditCreate,
        },
        $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-reset',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    // Unknown email returns generic ok without storing token or devResetUrl
    const unknownRes = await requestStaffPasswordReset(ctx, { email: 'nobody@shabankyo.local' });
    expect(unknownRes.ok).toBe(true);
    expect(unknownRes.devResetUrl).toBeUndefined();
    expect(storedTokens).toHaveLength(0);

    // Known active email creates SHA-256 token and returns devResetUrl in non-prod
    const reqRes = await requestStaffPasswordReset(
      ctx,
      { email: 'owner@shabankyo.local' },
      'http://localhost:3001',
    );
    expect(reqRes.ok).toBe(true);
    expect(reqRes.devResetUrl).toContain('http://localhost:3001/staff/reset-password?token=');
    expect(storedTokens).toHaveLength(1);
    const rawToken = new URL(reqRes.devResetUrl!).searchParams.get('token')!;
    expect(storedTokens[0]!.tokenHash).not.toBe(rawToken);
    expect(storedTokens[0]!.tokenHash).toMatch(/^[a-f0-9]{64}$/);

    // Duplicate PIN used by another active staff member is rejected before consuming token
    await expect(
      completeStaffPasswordReset(ctx, { token: rawToken, newPin: '2222' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(storedTokens[0]!.usedAt).toBeNull();

    // Valid reset updates password & PIN, bumps tokenVersion, and marks token used
    const doneRes = await completeStaffPasswordReset(ctx, {
      token: rawToken,
      newPassword: 'new-strong-password',
      newPin: '8421',
    });
    expect(doneRes).toEqual({
      ok: true,
      email: 'owner@shabankyo.local',
      updatedPassword: true,
      updatedPin: true,
    });
    expect(staffUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tokenVersion: { increment: 1 },
        }),
      }),
    );

    // Reusing the same token must fail
    await expect(
      completeStaffPasswordReset(ctx, { token: rawToken, newPin: '9999' }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
