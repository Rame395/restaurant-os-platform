import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import { signTableQrToken } from '../lib/qr-token.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';
import {
  acknowledgeServiceCall,
  createServiceCall,
  getPublicServiceCallStatus,
  resolveServiceCall,
} from './service-call.service.js';

describe('service-call.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });

  function makeCtx() {
    const rows: Array<{
      id: string;
      tableId: string | null;
      tableNumber: number;
      reason: 'BILL' | 'WAITER' | 'WATER' | 'CUTLERY' | 'ALLERGY_QUESTION';
      note: string | null;
      status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
      acknowledgedById: string | null;
      acknowledgedByName: string | null;
      acknowledgedAt: Date | null;
      resolvedById: string | null;
      resolvedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }> = [];

    const auditCreate = vi.fn().mockResolvedValue({});

    const db = {
      diningTable: {
        findUnique: vi.fn().mockResolvedValue({ id: 'tbl-5', tableNumber: 5, isActive: true }),
      },
      tableSession: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      serviceCall: {
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: {
              tableNumber: number;
              status: { in: string[] };
              OR: Array<{ reason?: string; createdAt?: { gte: Date } }>;
            };
          }) => {
            const threshold = where.OR.find((o) => o.createdAt)?.createdAt?.gte;
            const targetReason = where.OR.find((o) => o.reason)?.reason;
            return (
              rows.find(
                (r) =>
                  r.tableNumber === where.tableNumber &&
                  where.status.in.includes(r.status) &&
                  (r.reason === targetReason ||
                    (threshold != null && r.createdAt.getTime() >= threshold.getTime())),
              ) ?? null
            );
          },
        ),
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
          return rows.find((r) => r.id === where.id) ?? null;
        }),
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              tableId: string;
              tableNumber: number;
              reason: 'BILL' | 'WAITER' | 'WATER' | 'CUTLERY' | 'ALLERGY_QUESTION';
              note: string | null;
              status: 'OPEN';
            };
          }) => {
            const now = new Date();
            const created = {
              id: `sc-${rows.length + 1}`,
              tableId: data.tableId,
              tableNumber: data.tableNumber,
              reason: data.reason,
              note: data.note,
              status: data.status,
              acknowledgedById: null,
              acknowledgedByName: null,
              acknowledgedAt: null,
              resolvedById: null,
              resolvedAt: null,
              createdAt: now,
              updatedAt: now,
            };
            rows.push(created);
            return created;
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Partial<(typeof rows)[number]>;
          }) => {
            const found = rows.find((r) => r.id === where.id)!;
            Object.assign(found, data, { updatedAt: new Date() });
            return found;
          },
        ),
      },
      auditLog: { create: auditCreate },
    };

    const txDb = {
      ...db,
      $transaction: vi.fn(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db)),
    };

    const ctx: RequestContext = {
      tenant: {
        id: 't-1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: txDb as unknown as RequestContext['db'],
      user: {
        id: 'waiter-1',
        name: 'Front Waiter',
        email: 'waiter@shabankyo.local',
        role: 'WAITER',
        permissions: ['WAITER_PAD', 'FLOOR_BOOKINGS'],
        tenantId: 't-1',
        tenantSlug: 'shabankyo',
        tenantName: 'Shabankyo',
      },
      requestId: 'req-sc',
      ip: '127.0.0.1',
    };

    return { ctx, rows, auditCreate };
  }

  it('rejects tampered QR signatures with 403', async () => {
    const { ctx } = makeCtx();
    await expect(
      createServiceCall(ctx, {
        tableNumber: 5,
        qrSig: '00000000000000000000000000000000',
        reason: 'BILL',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('creates call with valid QR sig, broadcasts SSE, deduplicates repeat taps, and acks/resolves', async () => {
    const { ctx, auditCreate } = makeCtx();
    const events: Array<{ channel: string; type: string }> = [];
    const unsubFloor = realtimeBus.subscribe('t-1', 'floor', (e) =>
      events.push({ channel: 'floor', type: e.type }),
    );
    const unsubPos = realtimeBus.subscribe('t-1', 'pos', (e) =>
      events.push({ channel: 'pos', type: e.type }),
    );

    try {
      const sig = signTableQrToken('t-1', 5);
      const first = await createServiceCall(ctx, {
        tableNumber: 5,
        qrSig: sig,
        reason: 'BILL',
        note: 'Card machine please',
      });
      expect(first.deduplicated).toBe(false);
      expect(first.call.status).toBe('OPEN');
      expect(first.call.tableNumber).toBe(5);
      expect(events).toEqual([
        { channel: 'floor', type: 'SERVICE_CALL_CREATED' },
        { channel: 'pos', type: 'SERVICE_CALL_CREATED' },
      ]);

      // Repeat tap within 60s or same reason deduplicates without firing another chime
      const dup = await createServiceCall(ctx, {
        tableNumber: 5,
        qrSig: sig,
        reason: 'WATER',
      });
      expect(dup.deduplicated).toBe(true);
      expect(dup.call.id).toBe(first.call.id);
      expect(events).toHaveLength(2);

      // Acknowledge sets staff name & broadcasts update
      const ack = await acknowledgeServiceCall(ctx, first.call.id);
      expect(ack.call.status).toBe('ACKNOWLEDGED');
      expect(ack.call.acknowledgedByName).toBe('Front Waiter');

      const pubStatus = await getPublicServiceCallStatus(ctx, first.call.id);
      expect(pubStatus.call.status).toBe('ACKNOWLEDGED');
      expect(pubStatus.call.acknowledgedByName).toBe('Front Waiter');

      // Resolve completes call
      const res = await resolveServiceCall(ctx, first.call.id);
      expect(res.call.status).toBe('RESOLVED');
      expect(res.call.resolvedAt).not.toBeNull();
      expect(auditCreate).toHaveBeenCalledTimes(2);
    } finally {
      unsubFloor();
      unsubPos();
    }
  });
});
