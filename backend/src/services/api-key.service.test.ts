import type { FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { requireAccess, requirePermission } from '../middleware/auth.js';
import type { RequestContext } from '../tenant/context.js';
import {
  API_KEY_PREFIX,
  createApiKey,
  hashApiKey,
  revokeApiKey,
  rotateApiKey,
  verifyApiKey,
} from './api-key.service.js';

function makeCtx(overrides: Record<string, unknown> = {}): RequestContext {
  return {
    tenant: {
      id: 't1',
      name: 'Shabankyo',
      slug: 'shabankyo',
      domain: null,
      plan: 'PRO',
      status: 'ACTIVE',
      databaseUrlEncrypted: 'unused',
    },
    db: overrides as unknown as RequestContext['db'],
    user: {
      id: 'owner-1',
      name: 'Owner',
      email: 'owner@shabankyo.local',
      role: 'OWNER',
      tenantId: 't1',
      tenantSlug: 'shabankyo',
      tenantName: 'Shabankyo',
    },
    apiKey: null,
    requestId: 'req-apikey-1',
    ip: '127.0.0.1',
  };
}

describe('api-key.service & scoped middleware', () => {
  it('creates an API key storing only its SHA-256 hash and logs AuditLog', async () => {
    let persistedHash = '';
    let persistedPrefix = '';
    const auditCreate = vi.fn().mockResolvedValue({});
    const ctx = makeCtx({
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          apiKey: {
            create: vi.fn(async ({ data }) => {
              persistedHash = data.keyHash;
              persistedPrefix = data.keyPrefix;
              return {
                id: 'ak-1',
                name: data.name,
                keyPrefix: data.keyPrefix,
                scopes: data.scopes,
                active: true,
                expiresAt: data.expiresAt,
                lastUsedAt: null,
                lastUsedIp: null,
                createdByName: data.createdByName,
                createdAt: new Date('2026-12-30T12:00:00Z'),
              };
            }),
          },
          auditLog: { create: auditCreate },
        }),
      ),
    });

    const res = await createApiKey(ctx, {
      name: 'Square Counter Till',
      scopes: ['pos:read', 'pos:write', 'menu:read'],
      expiresInDays: 30,
    });

    expect(res.rawKey.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(persistedPrefix).toBe(res.rawKey.slice(0, 17));
    expect(persistedHash).toBe(hashApiKey(res.rawKey));
    expect(persistedHash).not.toBe(res.rawKey);
    expect(res.apiKey.scopes).toEqual(['pos:read', 'pos:write', 'menu:read']);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'API_KEY_CREATED', entityId: 'ak-1' }),
      }),
    );
  });

  it('rejects malformed, revoked, and expired API keys and updates telemetry for valid keys', async () => {
    const validRaw = `${API_KEY_PREFIX}12345678_abcdefabcdefabcdefabcdefabcdefabcdef`;
    const updateMock = vi.fn().mockResolvedValue({});
    const findUnique = vi.fn();

    const ctx = makeCtx({
      apiKey: { findUnique, update: updateMock },
    });

    await expect(verifyApiKey(ctx, 'not_a_valid_key')).rejects.toMatchObject({ statusCode: 401 });

    findUnique.mockResolvedValueOnce({
      id: 'ak-rev',
      name: 'Old Till',
      keyPrefix: validRaw.slice(0, 17),
      scopes: ['pos:read'],
      active: false,
      expiresAt: null,
      lastUsedAt: null,
    });
    await expect(verifyApiKey(ctx, validRaw)).rejects.toMatchObject({ statusCode: 401 });

    findUnique.mockResolvedValueOnce({
      id: 'ak-exp',
      name: 'Expired Till',
      keyPrefix: validRaw.slice(0, 17),
      scopes: ['pos:read'],
      active: true,
      expiresAt: new Date('2026-12-29T00:00:00Z'),
      lastUsedAt: null,
    });
    await expect(
      verifyApiKey(ctx, validRaw, new Date('2026-12-30T00:00:00Z')),
    ).rejects.toMatchObject({ statusCode: 401 });

    findUnique.mockResolvedValueOnce({
      id: 'ak-ok',
      name: 'Live Till',
      keyPrefix: validRaw.slice(0, 17),
      scopes: ['pos:read', 'pos:write'],
      active: true,
      expiresAt: new Date('2027-01-30T00:00:00Z'),
      lastUsedAt: null,
    });
    const principal = await verifyApiKey(ctx, validRaw, new Date('2026-12-30T12:00:00Z'));
    expect(principal.id).toBe('ak-ok');
    expect(principal.scopes).toEqual(['pos:read', 'pos:write']);
    expect(updateMock).toHaveBeenCalledTimes(1);
  });

  it('rotates an API key atomically, revoking the old key and issuing a fresh secret', async () => {
    const oldUpdate = vi.fn().mockResolvedValue({});
    const newCreate = vi.fn(async ({ data }) => ({
      id: 'ak-2',
      name: data.name,
      keyPrefix: data.keyPrefix,
      scopes: data.scopes,
      active: true,
      expiresAt: data.expiresAt,
      lastUsedAt: null,
      lastUsedIp: null,
      createdByName: data.createdByName,
      createdAt: new Date('2026-12-30T13:00:00Z'),
    }));
    const ctx = makeCtx({
      apiKey: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ak-1',
          name: 'Bar EPOS',
          keyPrefix: 'sbk_live_aaaaaaaa',
          scopes: ['pos:read', 'print:read'],
          active: true,
          expiresAt: new Date('2027-06-01T00:00:00Z'),
        }),
        update: vi.fn(),
      },
      auditLog: { create: vi.fn() },
      $transaction: vi.fn(async (arg: unknown) => {
        if (typeof arg === 'function') {
          return arg({
            apiKey: { update: oldUpdate, create: newCreate },
            auditLog: { create: vi.fn().mockResolvedValue({}) },
          });
        }
        return Promise.all(arg as Promise<unknown>[]);
      }),
    });

    const rotated = await rotateApiKey(ctx, 'ak-1');
    expect(oldUpdate).toHaveBeenCalledWith({ where: { id: 'ak-1' }, data: { active: false } });
    expect(rotated.apiKey.id).toBe('ak-2');
    expect(rotated.rawKey.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(rotated.apiKey.scopes).toEqual(['pos:read', 'print:read']);

    await revokeApiKey(ctx, 'ak-1');
  });

  it('enforces API key scopes in requireAccess and blocks API keys from human-only requirePermission', async () => {
    const rawReadOnly = `${API_KEY_PREFIX}readkey1_00001111222233334444555566667777`;
    const ctx = makeCtx({
      apiKey: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ak-ro',
          name: 'Accounting Sync',
          keyPrefix: rawReadOnly.slice(0, 17),
          scopes: ['pos:read', 'reports:read'],
          active: true,
          expiresAt: null,
          lastUsedAt: new Date(),
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    });

    const fakeRequest = {
      ctx,
      headers: { authorization: `Bearer ${rawReadOnly}` },
      cookies: {},
    } as unknown as FastifyRequest;

    await expect(
      requireAccess({ permissions: ['POS_TILL'], scopes: ['pos:read'] })(fakeRequest),
    ).resolves.toBeUndefined();

    await expect(
      requireAccess({ permissions: ['POS_TILL'], scopes: ['pos:write'] })(fakeRequest),
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(requirePermission('ADMIN_SETTINGS')(fakeRequest)).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});
