import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import { signTableQrToken } from '../lib/qr-token.js';
import type { RequestContext } from '../tenant/context.js';
import { createOnlineOrder, trackOrderByToken } from './order.service.js';

describe('order.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });
  it('calculates authoritative server totals with modifier +100p and promo, creating RECEIVED order', async () => {
    const orderCreateMock = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'ord-1',
      orderNumber: data.orderNumber,
      publicToken: data.publicToken,
      status: data.status,
      subtotalMinor: data.subtotalMinor,
      discountMinor: data.discountMinor,
      discountLabel: data.discountLabel,
      vatMinor: data.vatMinor,
      totalMinor: data.totalMinor,
      createdAt: new Date('2026-12-21T12:00:00.000Z'),
    }));

    const txMock = {
      orderSequence: {
        upsert: vi.fn().mockResolvedValue({ id: 'default', lastNumber: 1043 }),
      },
      order: {
        create: orderCreateMock,
      },
    };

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
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ onlineOrdering: true }) },
        settings: {
          findUnique: vi.fn().mockResolvedValue({ vatRateBp: 2000, pricesIncludeVat: true }),
        },
        menuItem: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'item-hg',
              name: 'Honey Garlic',
              priceMinor: 999,
              isAvailable: true,
              prepStation: 'WOK',
              allergens: ['SOYA', 'SESAME'],
              modifierGroups: [
                {
                  modifierGroup: {
                    key: 'protein',
                    required: true,
                    options: [{ id: 'opt-chicken', label: 'Chicken', priceMinor: 0, isDefault: true }],
                  },
                },
                {
                  modifierGroup: {
                    key: 'base',
                    required: true,
                    options: [
                      { id: 'opt-steamed', label: 'Steamed rice', priceMinor: 0, isDefault: true },
                      { id: 'opt-efr', label: 'Egg fried rice', priceMinor: 100, isDefault: false },
                    ],
                  },
                },
              ],
            },
          ]),
        },
        promo: {
          findUnique: vi.fn().mockResolvedValue({
            code: 'SHABANKYO10',
            description: '10% off',
            percentOff: 10,
            amountOffMinor: null,
            minOrderMinor: null,
            active: true,
            startsAt: null,
            endsAt: null,
          }),
        },
        $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const result = await createOnlineOrder(ctx, {
      type: 'COLLECTION',
      guestName: 'Jess Carter',
      guestPhone: '07700900123',
      promoCode: 'shabankyo10',
      lines: [
        {
          menuItemId: 'item-hg',
          qty: 1,
          selectedOptionIds: ['opt-chicken', 'opt-efr'],
          kitchenNote: 'No sesame please',
        },
      ],
    });

    // 999 + 100 = 1099; 10% off = 110 -> total = 989; VAT included = 165
    expect(result.orderNumber).toBe(1043);
    expect(result.status).toBe('RECEIVED');
    expect(result.subtotalMinor).toBe(1099);
    expect(result.discountMinor).toBe(110);
    expect(result.totalMinor).toBe(989);
    expect(result.vatMinor).toBe(165);
    expect(orderCreateMock).toHaveBeenCalledTimes(1);
  });

  it('rejects unavailable items', async () => {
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
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ onlineOrdering: true }) },
        settings: {
          findUnique: vi.fn().mockResolvedValue({ vatRateBp: 2000, pricesIncludeVat: true }),
        },
        menuItem: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'item-86',
              name: 'Pad Thai',
              priceMinor: 999,
              isAvailable: false,
              prepStation: 'WOK',
              allergens: [],
              modifierGroups: [],
            },
          ]),
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(
      createOnlineOrder(ctx, {
        type: 'COLLECTION',
        guestName: 'Jess Carter',
        guestPhone: '07700900123',
        lines: [{ menuItemId: 'item-86', qty: 1, selectedOptionIds: [] }],
      }),
    ).rejects.toThrow(/unavailable/);
  });

  it('strips PII when tracking order by publicToken', async () => {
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
            orderNumber: 1043,
            status: 'RECEIVED',
            type: 'DELIVERY',
            table: null,
            guestName: 'Jess Carter',
            guestPhone: '07700900123',
            deliveryAddress: '10 Downing St',
            receivedAt: new Date('2026-12-21T12:00:00.000Z'),
            preparingAt: null,
            readyAt: null,
            completedAt: null,
            subtotalMinor: 999,
            discountMinor: 0,
            discountLabel: null,
            vatMinor: 167,
            totalMinor: 999,
            isPaid: false,
            lines: [
              {
                id: 'l1',
                itemNameSnapshot: 'Pad Thai',
                qty: 1,
                unitPriceMinor: 999,
                isAskPrice: false,
                selectedModifiers: [],
                allergensSnapshot: ['PEANUTS'],
                kitchenNote: null,
                status: 'RECEIVED',
              },
            ],
          }),
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const tracked = await trackOrderByToken(ctx, 'a'.repeat(48));
    expect(tracked.guestInitial).toBe('Jess C.');
    expect(tracked).not.toHaveProperty('guestPhone');
    expect(tracked).not.toHaveProperty('deliveryAddress');
  });

  it('decrements tracked stockRemaining to 0 (Auto-86), and validates signed QR table tokens', async () => {
    const menuItemUpdate = vi.fn().mockResolvedValue({});
    const auditLogCreate = vi.fn().mockResolvedValue({});
    const orderCreateMock = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'ord-qr-1',
      orderNumber: data.orderNumber,
      publicToken: data.publicToken,
      status: data.status,
      subtotalMinor: data.subtotalMinor,
      discountMinor: data.discountMinor,
      discountLabel: data.discountLabel,
      vatMinor: data.vatMinor,
      totalMinor: data.totalMinor,
      createdAt: new Date('2026-12-21T12:00:00.000Z'),
    }));

    const txMock = {
      menuItem: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'item-duck', slug: 'tamarind-duck', name: 'Tamarind Duck', stockRemaining: 2 },
        ]),
        update: menuItemUpdate,
      },
      tableSession: {
        findFirst: vi.fn().mockResolvedValue({ id: 'sess-7' }),
      },
      orderSequence: {
        upsert: vi.fn().mockResolvedValue({ id: 'default', lastNumber: 1099 }),
      },
      order: { create: orderCreateMock },
      auditLog: { create: auditLogCreate },
    };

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
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ onlineOrdering: true }) },
        settings: {
          findUnique: vi.fn().mockResolvedValue({ vatRateBp: 2000, pricesIncludeVat: true }),
        },
        diningTable: {
          findUnique: vi.fn().mockResolvedValue({ id: 'tbl-7', tableNumber: 7, isActive: true }),
        },
        menuItem: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'item-duck',
              name: 'Tamarind Duck',
              priceMinor: 1499,
              isAvailable: true,
              stockRemaining: 2,
              prepStation: 'GRILL',
              allergens: [],
              modifierGroups: [],
            },
          ]),
        },
        $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-qr-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(
      createOnlineOrder(ctx, {
        type: 'DINE_IN',
        tableNumber: 7,
        qrSig: '00000000000000000000000000000000',
        guestName: 'Tamper Guest',
        lines: [{ menuItemId: 'item-duck', qty: 1, selectedOptionIds: [] }],
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    const validSig = signTableQrToken('t1', 7);
    await createOnlineOrder(ctx, {
      type: 'DINE_IN',
      tableNumber: 7,
      qrSig: validSig,
      guestName: 'Sam Patel',
      lines: [{ menuItemId: 'item-duck', qty: 2, selectedOptionIds: [] }],
    });

    expect(orderCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ source: 'QR' }),
      }),
    );
    expect(menuItemUpdate).toHaveBeenCalledWith({
      where: { id: 'item-duck' },
      data: { stockRemaining: 0, isAvailable: false },
    });
    expect(auditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'MENU_ITEM_AUTO_86' }),
      }),
    );
  });

  it('enforces seated-table rule, daily code, STRICT geofence, and holds WARN orders for counter approval', async () => {
    const orderCreateMock = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'ord-guard-1',
      orderNumber: data.orderNumber,
      publicToken: data.publicToken,
      status: data.status,
      subtotalMinor: data.subtotalMinor,
      discountMinor: data.discountMinor,
      discountLabel: data.discountLabel,
      vatMinor: data.vatMinor,
      totalMinor: data.totalMinor,
      createdAt: new Date('2026-12-21T12:00:00.000Z'),
    }));
    const sessionCreateMock = vi.fn();

    let tableOpen = false;
    let guardConfig = {
      latitude: 51.5074,
      longitude: -0.1278,
      qrRadiusMeters: 150,
      deliveryRadiusKm: 5,
      geoMode: 'STRICT',
      requireSeatedTableForQr: true,
      requireDailyTableCode: true,
      dailyTableCode: '4829',
      maxPendingQrOrdersPerTable: 3,
      maxUnapprovedOrderMinor: 0,
      trustedWifiIps: [] as string[],
    };

    const txMock = {
      tableSession: {
        findFirst: vi.fn(async () => (tableOpen ? { id: 'sess-5' } : null)),
        create: sessionCreateMock,
      },
      diningTable: { update: vi.fn() },
      orderSequence: { upsert: vi.fn().mockResolvedValue({ lastNumber: 1200 }) },
      order: { create: orderCreateMock },
    };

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
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ onlineOrdering: true }) },
        settings: {
          findUnique: vi.fn(async () => ({
            vatRateBp: 2000,
            pricesIncludeVat: true,
            autoAcceptOnlineOrders: true,
            qrOrderGuardConfig: guardConfig,
          })),
        },
        diningTable: {
          findUnique: vi.fn().mockResolvedValue({ id: 'tbl-5', tableNumber: 5, isActive: true }),
        },
        tableSession: {
          findFirst: vi.fn(async () => (tableOpen ? { id: 'sess-5' } : null)),
        },
        order: {
          count: vi.fn().mockResolvedValue(0),
        },
        menuItem: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'item-1',
              name: 'Gyoza',
              priceMinor: 650,
              isAvailable: true,
              prepStation: 'FRYER',
              allergens: [],
              modifierGroups: [],
            },
          ]),
        },
        $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-guard',
      ip: '198.51.100.77',
    } satisfies RequestContext;

    const validSig = signTableQrToken('t1', 5);

    // 1. Fails when table is not seated yet
    await expect(
      createOnlineOrder(ctx, {
        type: 'DINE_IN',
        tableNumber: 5,
        qrSig: validSig,
        tableCode: '4829',
        guestLat: 51.5074,
        guestLng: -0.1278,
        guestName: 'Test Guest',
        lines: [{ menuItemId: 'item-1', qty: 1, selectedOptionIds: [] }],
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Seat table
    tableOpen = true;

    // 2. Fails with wrong daily table code
    await expect(
      createOnlineOrder(ctx, {
        type: 'DINE_IN',
        tableNumber: 5,
        qrSig: validSig,
        tableCode: '0000',
        guestLat: 51.5074,
        guestLng: -0.1278,
        guestName: 'Test Guest',
        lines: [{ menuItemId: 'item-1', qty: 1, selectedOptionIds: [] }],
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // 3. Fails when outside STRICT geo radius
    await expect(
      createOnlineOrder(ctx, {
        type: 'DINE_IN',
        tableNumber: 5,
        qrSig: validSig,
        tableCode: '4829',
        guestLat: 51.525,
        guestLng: -0.1278,
        guestName: 'Test Guest',
        lines: [{ menuItemId: 'item-1', qty: 1, selectedOptionIds: [] }],
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // 4. Switches to WARN mode -> holds order as requiresApproval=true when out of radius
    guardConfig = { ...guardConfig, geoMode: 'WARN' };
    const held = await createOnlineOrder(ctx, {
      type: 'DINE_IN',
      tableNumber: 5,
      qrSig: validSig,
      tableCode: '4829',
      guestLat: 51.525,
      guestLng: -0.1278,
      guestName: 'Remote Guest',
      lines: [{ menuItemId: 'item-1', qty: 1, selectedOptionIds: [] }],
    });
    expect(held.requiresApproval).toBe(true);
    expect(orderCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          requiresApproval: true,
        }),
      }),
    );
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('charges active dish offer priceMinor instead of base priceMinor on server-created orders', async () => {
    const orderCreateMock = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'ord-offer',
      orderNumber: data.orderNumber,
      publicToken: data.publicToken,
      status: data.status,
      subtotalMinor: data.subtotalMinor,
      discountMinor: data.discountMinor,
      discountLabel: data.discountLabel,
      vatMinor: data.vatMinor,
      totalMinor: data.totalMinor,
      createdAt: new Date('2026-12-30T12:00:00.000Z'),
    }));

    const txMock = {
      orderSequence: {
        upsert: vi.fn().mockResolvedValue({ id: 'default', lastNumber: 1099 }),
      },
      order: {
        create: orderCreateMock,
      },
    };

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
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ onlineOrdering: true }) },
        settings: {
          findUnique: vi.fn().mockResolvedValue({ vatRateBp: 2000, pricesIncludeVat: true }),
        },
        menuItem: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'item-deal',
              name: 'Chicken Momo',
              priceMinor: 1000,
              offerPriceMinor: 750,
              offerPercentOff: null,
              offerLabel: 'Lunch Deal',
              offerStartsAt: null,
              offerEndsAt: null,
              isAvailable: true,
              prepStation: 'WOK',
              allergens: [],
              modifierGroups: [],
            },
          ]),
        },
        $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-offer',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const result = await createOnlineOrder(ctx, {
      type: 'COLLECTION',
      guestName: 'Alex Offer',
      guestPhone: '07700900111',
      lines: [{ menuItemId: 'item-deal', qty: 2, selectedOptionIds: [] }],
    });

    // 2 x 750 = 1500
    expect(result.subtotalMinor).toBe(1500);
    expect(result.totalMinor).toBe(1500);
  });
});
