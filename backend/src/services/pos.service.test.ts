import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import {
  approvePendingOrder,
  createPosOrder,
  rejectPendingOrder,
  updatePosOrder,
} from './pos.service.js';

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

  it('approves or rejects unapproved pending orders at the counter and opens TableSession on approve', async () => {
    const orderUpdate = vi.fn().mockResolvedValue({});
    const printCreate = vi.fn().mockResolvedValue({
      id: 'pj-1',
      ticketNumber: 'KOT-001',
      jobType: 'KOT',
      ticketKind: 'NEW',
      status: 'PENDING',
      orderId: 'ord-pend-1',
      orderNumber: 1055,
      tableNumber: 4,
      orderType: 'DINE_IN',
      orderSource: 'QR',
      waiterName: 'Table QR (Approved by Cashier)',
      guestName: 'A.',
      copies: 1,
      paperWidthMm: 80,
      linesSnapshot: [
        {
          menuItemId: 'm1',
          qty: 1,
          name: 'Pad Thai',
          modifiers: [],
          allergens: [],
          kitchenNote: null,
          prepStation: 'WOK',
          unitPriceMinor: 999,
          deltaType: 'ADD',
        },
      ],
      headerNote: null,
      errorMessage: null,
      printedAt: null,
      createdAt: new Date('2026-12-21T12:00:00.000Z'),
    });

    let currentRequiresApproval = true;
    let currentStatus: 'RECEIVED' | 'CANCELLED' = 'RECEIVED';

    const makeOrderRecord = () => ({
      id: 'ord-pend-1',
      orderNumber: 1055,
      type: 'DINE_IN' as const,
      source: 'QR' as const,
      status: currentStatus,
      version: 2,
      isUpdated: false,
      requiresApproval: currentRequiresApproval,
      geoDistanceMeters: 380,
      geoWarning: 'Outside 200m dining radius (380m away)',
      tableId: 'tbl-4',
      tableSessionId: null,
      table: { tableNumber: 4 },
      guestName: 'Alex Ray',
      subtotalMinor: 999,
      discountMinor: 0,
      discountLabel: null,
      serviceChargeBp: 0,
      serviceMinor: 0,
      netMinor: 999,
      vatMinor: 167,
      totalMinor: 999,
      isPaid: false,
      receivedAt: new Date('2026-12-21T12:00:00.000Z'),
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      completedAt: null,
      cancelledAt: currentStatus === 'CANCELLED' ? new Date('2026-12-21T12:01:00.000Z') : null,
      lines: [
        {
          id: 'l1',
          menuItemId: 'm1',
          itemNameSnapshot: 'Pad Thai',
          unitPriceMinor: 999,
          qty: 1,
          isAskPrice: false,
          selectedModifiers: [],
          allergensSnapshot: [],
          kitchenNote: null,
          prepStation: 'WOK' as const,
          status: 'RECEIVED' as const,
          isUpdatedLine: false,
        },
      ],
      statusEvents: [],
    });

    const txMock = {
      tableSession: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'sess-4' }),
      },
      diningTable: { update: vi.fn().mockResolvedValue({}) },
      order: {
        update: vi.fn(async (args: { data: Record<string, unknown> }) => {
          orderUpdate(args);
          if (args.data.requiresApproval === false) currentRequiresApproval = false;
          if (args.data.status === 'CANCELLED') currentStatus = 'CANCELLED';
          return {};
        }),
        findUniqueOrThrow: vi.fn(async () => makeOrderRecord()),
      },
      orderLine: { update: vi.fn().mockResolvedValue({}) },
      orderStatusEvent: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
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
          findUnique: vi.fn().mockResolvedValue({ printConfig: { autoPrintKotOnOrder: true } }),
        },
        order: { findUnique: vi.fn(async () => makeOrderRecord()) },
        printJob: {
          count: vi.fn().mockResolvedValue(0),
          create: printCreate,
        },
        kotSequence: {
          upsert: vi.fn().mockResolvedValue({ id: 'KOT:2026-12-21', lastNumber: 1 }),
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
      requestId: 'req-approve',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const approved = await approvePendingOrder(ctx, 'ord-pend-1');
    expect(approved.requiresApproval).toBe(false);
    expect(txMock.tableSession.create).toHaveBeenCalledTimes(1);
    expect(printCreate).toHaveBeenCalledTimes(1);

    currentRequiresApproval = true;
    currentStatus = 'RECEIVED';
    const rejected = await rejectPendingOrder(ctx, 'ord-pend-1', 'Prank table scan');
    expect(rejected.status).toBe('CANCELLED');
    expect(rejected.requiresApproval).toBe(false);
  });
});
