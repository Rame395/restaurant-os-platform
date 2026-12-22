import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import {
  createDeviceToken,
  formatFirstNameInitial,
  getHallDisplayBoard,
  hashDeviceToken,
  revokeDeviceToken,
  verifyDeviceToken,
} from './display.service.js';

function makeCtx(db: unknown): RequestContext {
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
    db: db as RequestContext['db'],
    user: {
      id: 'staff-1',
      name: 'Owner',
      email: 'owner@shabankyo.local',
      role: 'OWNER',
      tenantId: 't1',
      tenantSlug: 'shabankyo',
      tenantName: 'Shabankyo',
    },
    requestId: 'req-disp-1',
    ip: '127.0.0.1',
  };
}

describe('display.service', () => {
  it('formats strictly the first name initial with zero personal data', () => {
    expect(formatFirstNameInitial('Maya Patel')).toBe('M.');
    expect(formatFirstNameInitial('  alex ')).toBe('A.');
    expect(formatFirstNameInitial('')).toBeNull();
    expect(formatFirstNameInitial(null)).toBeNull();
  });

  it('verifies active device tokens and rejects missing, invalid, revoked, or disabled screens', async () => {
    const validRaw = 'sbk_disp_valid_123';
    const validHash = hashDeviceToken(validRaw);
    const updateMock = vi.fn().mockResolvedValue({});

    const baseDb = {
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ hallScreen: true }) },
      deviceToken: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { tokenHash: string } }) =>
          where.tokenHash === validHash
            ? {
                id: 'dt-1',
                name: 'Hall TV',
                purpose: 'HALL_DISPLAY',
                active: true,
                lastSeenAt: null,
              }
            : where.tokenHash === hashDeviceToken('revoked')
              ? {
                  id: 'dt-2',
                  name: 'Old TV',
                  purpose: 'HALL_DISPLAY',
                  active: false,
                  lastSeenAt: null,
                }
              : null,
        ),
        update: updateMock,
      },
    };

    const verified = await verifyDeviceToken(makeCtx(baseDb), validRaw);
    expect(verified.id).toBe('dt-1');
    expect(updateMock).toHaveBeenCalledTimes(1);

    await expect(verifyDeviceToken(makeCtx(baseDb), '')).rejects.toMatchObject({ statusCode: 401 });
    await expect(verifyDeviceToken(makeCtx(baseDb), 'wrong')).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(verifyDeviceToken(makeCtx(baseDb), 'revoked')).rejects.toMatchObject({
      statusCode: 401,
    });

    const disabledCtx = makeCtx({
      ...baseDb,
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ hallScreen: false }) },
    });
    await expect(verifyDeviceToken(disabledCtx, validRaw)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('builds hall display board with kitchen stages, dish counts, Preparing before Received, fading expired ready orders and stripping PII', async () => {
    const now = new Date('2026-12-21T12:10:00.000Z');
    const orders = [
      {
        id: 'o1',
        orderNumber: 1043,
        type: 'DINE_IN',
        status: 'RECEIVED',
        guestName: 'Maya Patel',
        receivedAt: new Date('2026-12-21T12:08:00.000Z'),
        preparingAt: null,
        readyAt: null,
        updatedAt: new Date('2026-12-21T12:08:00.000Z'),
        table: { tableNumber: 5 },
        lines: [{ qty: 2, status: 'PENDING' }],
      },
      {
        id: 'o4',
        orderNumber: 1046,
        type: 'DINE_IN',
        status: 'PREPARING',
        guestName: 'Ravi Shah',
        receivedAt: new Date('2026-12-21T12:09:00.000Z'),
        preparingAt: new Date('2026-12-21T12:09:20.000Z'),
        readyAt: null,
        updatedAt: new Date('2026-12-21T12:09:20.000Z'),
        table: { tableNumber: 8 },
        lines: [
          { qty: 1, status: 'READY' },
          { qty: 1, status: 'PREPARING' },
        ],
      },
      {
        id: 'o2',
        orderNumber: 1044,
        type: 'TAKEAWAY',
        status: 'READY',
        guestName: 'Sam Lee',
        receivedAt: new Date('2026-12-21T12:00:00.000Z'),
        preparingAt: new Date('2026-12-21T12:02:00.000Z'),
        readyAt: new Date('2026-12-21T12:07:00.000Z'), // 3 min ago -> keep (fade=5m)
        updatedAt: new Date('2026-12-21T12:07:00.000Z'),
        table: null,
        lines: [{ qty: 3, status: 'READY' }],
      },
      {
        id: 'o3',
        orderNumber: 1045,
        type: 'COLLECTION',
        status: 'READY',
        guestName: 'Expired Guest',
        receivedAt: new Date('2026-12-21T11:50:00.000Z'),
        preparingAt: new Date('2026-12-21T11:53:00.000Z'),
        readyAt: new Date('2026-12-21T12:02:00.000Z'), // 8 min ago -> faded out (>5m)
        updatedAt: new Date('2026-12-21T12:02:00.000Z'),
        table: null,
        lines: [{ qty: 1, status: 'READY' }],
      },
    ];

    const ctx = makeCtx({
      settings: {
        findUnique: vi.fn().mockResolvedValue({
          name: 'Shabankyo',
          tagline: 'A taste of Japan, Thailand and China',
          timezone: 'Europe/London',
          displayFadeMinutes: 5,
        }),
      },
      offer: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'off-1',
            type: 'PROMO',
            title: '10% off your order',
            description: 'Use in basket',
            meta: null,
            promoCode: 'SHABANKYO10',
          },
        ]),
      },
      order: { findMany: vi.fn().mockResolvedValue(orders) },
    });

    const board = await getHallDisplayBoard(ctx, now);
    expect(board.preparing).toHaveLength(2);
    // PREPARING orders appear ahead of RECEIVED orders
    expect(board.preparing[0]?.orderNumber).toBe(1046);
    expect(board.preparing[0]?.stage).toBe('PREPARING');
    expect(board.preparing[0]?.itemsTotal).toBe(2);
    expect(board.preparing[0]?.itemsReady).toBe(1);
    expect(board.preparing[0]?.tableNumber).toBe(8);
    expect(board.preparing[0]?.guestInitial).toBe('R.');

    expect(board.preparing[1]?.orderNumber).toBe(1043);
    expect(board.preparing[1]?.stage).toBe('RECEIVED');
    expect(board.preparing[1]?.itemsTotal).toBe(2);
    expect(board.preparing[1]?.itemsReady).toBe(0);
    expect(board.preparing[1]?.tableNumber).toBe(5);
    expect(board.preparing[1]?.guestInitial).toBe('M.');

    expect(board.ready).toHaveLength(1);
    expect(board.ready[0]?.orderNumber).toBe(1044);
    expect(board.ready[0]?.stage).toBe('READY');
    expect(board.ready[0]?.itemsTotal).toBe(3);
    expect(board.ready[0]?.itemsReady).toBe(3);
    expect(board.ready[0]?.guestInitial).toBe('S.');

    const serialized = JSON.stringify(board);
    expect(serialized).not.toContain('Maya');
    expect(serialized).not.toContain('Patel');
    expect(serialized).not.toContain('Ravi');
    expect(serialized).not.toContain('Shah');
    expect(serialized).not.toContain('Lee');
    expect(board.offers).toHaveLength(1);
  });

  it('creates and revokes device tokens with audit logs', async () => {
    const auditCreate = vi.fn().mockResolvedValue({});
    const tokenCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'dt-new',
      name: data.name,
      purpose: data.purpose,
      active: true,
      lastSeenAt: null,
      createdAt: new Date('2026-12-21T12:00:00.000Z'),
    }));
    const tokenUpdate = vi.fn().mockResolvedValue({});

    const txMock = {
      deviceToken: { create: tokenCreate },
      auditLog: { create: auditCreate },
    };

    const ctx = makeCtx({
      deviceToken: {
        findUnique: vi.fn().mockResolvedValue({ id: 'dt-new', name: 'Bar Screen' }),
        update: tokenUpdate,
      },
      auditLog: { create: auditCreate },
      $transaction: vi.fn(async (arg: unknown) => {
        if (typeof arg === 'function') {
          return (arg as (tx: typeof txMock) => Promise<unknown>)(txMock);
        }
        return Promise.all(arg as Promise<unknown>[]);
      }),
    });

    const created = await createDeviceToken(ctx, { name: 'Bar Screen', purpose: 'HALL_DISPLAY' });
    expect(created.rawToken.startsWith('sbk_disp_')).toBe(true);
    expect(created.token.name).toBe('Bar Screen');

    await revokeDeviceToken(ctx, 'dt-new');
    expect(tokenUpdate).toHaveBeenCalledWith({
      where: { id: 'dt-new' },
      data: { active: false },
    });
  });
});
