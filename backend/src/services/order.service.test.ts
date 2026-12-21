import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import { createOnlineOrder, trackOrderByToken } from './order.service.js';

describe('order.service', () => {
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
});
