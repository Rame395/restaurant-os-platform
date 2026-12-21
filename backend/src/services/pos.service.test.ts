import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import { createPosOrder, updatePosOrder } from './pos.service.js';

describe('pos.service', () => {
  it('creates a POS order with server-computed Ask-Us pricing and TableSession', async () => {
    const orderCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'ord-pos-1',
      orderNumber: data.orderNumber,
      type: data.type,
      source: data.source,
      status: data.status,
      version: 1,
      isUpdated: false,
      table: { tableNumber: 3 },
      guestName: null,
      subtotalMinor: data.subtotalMinor,
      discountMinor: data.discountMinor,
      discountLabel: data.discountLabel,
      serviceChargeBp: data.serviceChargeBp,
      serviceMinor: data.serviceMinor,
      netMinor: data.netMinor,
      vatMinor: data.vatMinor,
      totalMinor: data.totalMinor,
      isPaid: false,
      receivedAt: new Date('2026-12-21T12:00:00.000Z'),
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      completedAt: null,
      cancelledAt: null,
      lines: [
        {
          id: 'l1',
          menuItemId: 'item-chips',
          itemNameSnapshot: 'Chips',
          unitPriceMinor: 350,
          qty: 2,
          isAskPrice: false,
          selectedModifiers: [],
          allergensSnapshot: [],
          kitchenNote: null,
          prepStation: 'FRYER',
          status: 'RECEIVED',
          isUpdatedLine: false,
        },
      ],
      statusEvents: [
        {
          id: 'ev1',
          fromStatus: null,
          toStatus: 'RECEIVED',
          staffId: 'u1',
          reason: 'Created at POS till',
          createdAt: new Date('2026-12-21T12:00:00.000Z'),
        },
      ],
    }));

    const txMock = {
      tableSession: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'sess-1', reservationId: null }),
      },
      reservation: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      diningTable: { update: vi.fn().mockResolvedValue({}) },
      orderSequence: { upsert: vi.fn().mockResolvedValue({ lastNumber: 1043 }) },
      order: { create: orderCreate },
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
        settings: {
          findUnique: vi.fn().mockResolvedValue({
            vatRateBp: 2000,
            pricesIncludeVat: true,
            currencySymbol: '£',
          }),
        },
        diningTable: {
          findUnique: vi.fn().mockResolvedValue({ id: 'tbl-3', tableNumber: 3, isActive: true }),
        },
        menuItem: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'item-chips',
              name: 'Chips',
              priceMinor: null,
              prepStation: 'FRYER',
              allergens: [],
              modifierGroups: [],
            },
          ]),
        },
        $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as RequestContext['db'],
      user: {
        id: 'u1',
        name: 'Cashier',
        email: 'cashier@shabankyo.local',
        role: 'CASHIER',
        tenantId: 't1',
        tenantSlug: 'shabankyo',
        tenantName: 'Shabankyo',
      },
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const order = await createPosOrder(ctx, {
      type: 'DINE_IN',
      tableNumber: 3,
      discountPercentOff: 0,
      discountFixedMinor: 0,
      serviceChargeBp: 1000,
      lines: [{ menuItemId: 'item-chips', qty: 2, selectedOptionIds: [], askPriceMinor: 350 }],
    });

    expect(order.subtotalMinor).toBe(700);
    expect(order.serviceMinor).toBe(70);
    expect(order.totalMinor).toBe(770);
    expect(order.tableNumber).toBe(3);
  });

  it('requeues PREPARING order back to RECEIVED with isUpdated=true when lines change', async () => {
    const orderUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const eventCreate = vi.fn().mockResolvedValue({});

    const txMock = {
      order: {
        updateMany: orderUpdateMany,
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'ord-1',
          orderNumber: 1043,
          type: 'TAKEAWAY',
          source: 'TILL',
          status: 'RECEIVED',
          version: 2,
          isUpdated: true,
          table: null,
          guestName: null,
          subtotalMinor: 1398,
          discountMinor: 0,
          discountLabel: null,
          serviceChargeBp: 0,
          serviceMinor: 0,
          netMinor: 1398,
          vatMinor: 233,
          totalMinor: 1398,
          isPaid: false,
          receivedAt: new Date('2026-12-21T12:00:00.000Z'),
          preparingAt: null,
          readyAt: null,
          servedAt: null,
          completedAt: null,
          cancelledAt: null,
          lines: [
            {
              id: 'l2',
              menuItemId: 'item-pt',
              itemNameSnapshot: 'Pad Thai',
              unitPriceMinor: 999,
              qty: 1,
              isAskPrice: false,
              selectedModifiers: [],
              allergensSnapshot: [],
              kitchenNote: null,
              prepStation: 'WOK',
              status: 'RECEIVED',
              isUpdatedLine: true,
            },
            {
              id: 'l3',
              menuItemId: 'item-pc',
              itemNameSnapshot: 'Prawn Crackers',
              unitPriceMinor: 399,
              qty: 1,
              isAskPrice: false,
              selectedModifiers: [],
              allergensSnapshot: [],
              kitchenNote: null,
              prepStation: 'FRYER',
              status: 'RECEIVED',
              isUpdatedLine: true,
            },
          ],
          statusEvents: [],
        }),
      },
      orderLine: {
        deleteMany: vi.fn().mockResolvedValue({}),
        createMany: vi.fn().mockResolvedValue({}),
      },
      orderStatusEvent: { create: eventCreate },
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
        settings: {
          findUnique: vi.fn().mockResolvedValue({
            vatRateBp: 2000,
            pricesIncludeVat: true,
            currencySymbol: '£',
          }),
        },
        order: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'ord-1',
            status: 'PREPARING',
            version: 1,
            isUpdated: false,
            guestName: null,
            lines: [
              {
                menuItemId: 'item-pt',
                qty: 1,
                selectedModifiers: [],
                kitchenNote: null,
              },
            ],
          }),
        },
        menuItem: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'item-pt', name: 'Pad Thai', priceMinor: 999, prepStation: 'WOK', allergens: [], modifierGroups: [] },
            { id: 'item-pc', name: 'Prawn Crackers', priceMinor: 399, prepStation: 'FRYER', allergens: [], modifierGroups: [] },
          ]),
        },
        $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const updated = await updatePosOrder(ctx, 'ord-1', {
      type: 'TAKEAWAY',
      discountPercentOff: 0,
      discountFixedMinor: 0,
      serviceChargeBp: 0,
      lines: [
        { menuItemId: 'item-pt', qty: 1, selectedOptionIds: [] },
        { menuItemId: 'item-pc', qty: 1, selectedOptionIds: [] },
      ],
    });

    expect(updated.status).toBe('RECEIVED');
    expect(updated.isUpdated).toBe(true);
    expect(eventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fromStatus: 'PREPARING',
          toStatus: 'RECEIVED',
        }),
      }),
    );
  });
});
