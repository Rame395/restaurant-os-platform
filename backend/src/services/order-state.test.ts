import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import type { RequestContext } from '../tenant/context.js';
import { hashSecret } from './auth.service.js';
import {
  assertValidOrderTransition,
  cancelOrVoidOrder,
  transitionOrderStatus,
} from './order-state.js';

describe('order-state machine', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });

  it('allows valid forward and undo transitions and rejects invalid jumps', () => {
    expect(() => assertValidOrderTransition('RECEIVED', 'PREPARING')).not.toThrow();
    expect(() => assertValidOrderTransition('PREPARING', 'READY')).not.toThrow();
    expect(() => assertValidOrderTransition('READY', 'COMPLETED')).not.toThrow();
    expect(() => assertValidOrderTransition('PREPARING', 'RECEIVED', { isUndo: true })).not.toThrow();

    expect(() => assertValidOrderTransition('RECEIVED', 'COMPLETED')).toThrow(/Invalid order status/);
    expect(() => assertValidOrderTransition('COMPLETED', 'PREPARING')).toThrow(/Invalid order status/);
    expect(() => assertValidOrderTransition('RECEIVED', 'READY', { isUndo: true })).toThrow(/Cannot undo/);
  });

  it('enforces optimistic locking version conflict (409)', async () => {
    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        order: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'ord-1',
            orderNumber: 1043,
            status: 'RECEIVED',
            version: 3,
          }),
        },
      } as unknown as RequestContext['db'],
      user: {
        id: 'u1',
        name: 'Chef',
        email: 'kitchen@shabankyo.local',
        role: 'KITCHEN',
        tenantId: 't1',
        tenantSlug: 'shabankyo',
        tenantName: 'Shabankyo',
      },
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(
      transitionOrderStatus(ctx, 'ord-1', { targetStatus: 'PREPARING', expectedVersion: 2 }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('rejects cancel/void with non-manager PIN and allows valid manager PIN', async () => {
    const managerPinHash = await hashSecret('2222');
    const orderUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const lineUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const eventCreate = vi.fn().mockResolvedValue({});
    const auditCreate = vi.fn().mockResolvedValue({});

    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        order: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'ord-1',
            orderNumber: 1043,
            status: 'RECEIVED',
            version: 1,
          }),
        },
        staffUser: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'mgr-1', email: 'manager@shabankyo.local', pinHash: managerPinHash },
          ]),
        },
        $transaction: vi.fn(async (cb: (tx: unknown) => Promise<void>) =>
          cb({
            order: { updateMany: orderUpdateMany },
            orderLine: { updateMany: lineUpdateMany },
            orderStatusEvent: { create: eventCreate },
            auditLog: { create: auditCreate },
          }),
        ),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(
      cancelOrVoidOrder(ctx, 'ord-1', {
        targetStatus: 'VOIDED',
        reason: 'Customer changed mind',
        managerPin: '9999',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    const res = await cancelOrVoidOrder(ctx, 'ord-1', {
      targetStatus: 'VOIDED',
      reason: 'Customer changed mind',
      managerPin: '2222',
    });
    expect(res.status).toBe('VOIDED');
    expect(auditCreate).toHaveBeenCalledTimes(1);
  });
});
