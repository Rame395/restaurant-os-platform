import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import type { RequestContext } from '../tenant/context.js';
import { verifyStripeSignature } from '../webhooks/stripe.js';
import {
  closeCashShift,
  exportDailySalesCsv,
  getDailySalesSummary,
  getOrderReceipt,
  openCashShift,
  refundPayment,
  settleOrderPayment,
} from './payment.service.js';
import { hashSecret } from './auth.service.js';

function makeBaseSettings(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Shabankyo',
    tagline: 'A taste of Japan, Thailand and China',
    addressLine1: '18 Soho Square',
    cityPostcode: 'London W1D 3QL',
    phone: '+44 20 7946 0192',
    vatNumber: 'GB 123 4567 89',
    currency: 'GBP',
    currencySymbol: '£',
    vatRateBp: 2000,
    pricesIncludeVat: true,
    requireTableCleaning: false,
    timezone: 'Europe/London',
    ...overrides,
  };
}

function makeOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ord-1',
    orderNumber: 1043,
    type: 'DINE_IN',
    source: 'TILL',
    status: 'SERVED',
    version: 1,
    isUpdated: false,
    tableId: 'tbl-2',
    tableSessionId: 'sess-1',
    reservationId: 'res-1',
    customerId: 'cust-1',
    guestName: 'Alex Carter',
    promoCode: null,
    discountLabel: null,
    discountMinor: 0,
    serviceChargeBp: 0,
    serviceMinor: 0,
    subtotalMinor: 1500,
    netMinor: 1250,
    vatMinor: 250,
    totalMinor: 1500,
    isPaid: false,
    paidAt: null,
    receivedAt: new Date('2026-12-21T12:00:00.000Z'),
    preparingAt: new Date('2026-12-21T12:02:00.000Z'),
    readyAt: new Date('2026-12-21T12:10:00.000Z'),
    servedAt: new Date('2026-12-21T12:12:00.000Z'),
    completedAt: null,
    cancelledAt: null,
    table: { id: 'tbl-2', tableNumber: 2 },
    lines: [
      {
        id: 'line-1',
        menuItemId: 'm1',
        itemNameSnapshot: 'Pad Thai',
        unitPriceMinor: 1500,
        qty: 1,
        isAskPrice: false,
        selectedModifiers: ['Chicken'],
        allergensSnapshot: ['PEANUTS'],
        kitchenNote: null,
        prepStation: 'WOK',
        status: 'SERVED',
        isUpdatedLine: false,
      },
    ],
    statusEvents: [
      {
        id: 'ev-1',
        fromStatus: null,
        toStatus: 'RECEIVED',
        staffId: 'u1',
        reason: null,
        createdAt: new Date('2026-12-21T12:00:00.000Z'),
      },
    ],
    payments: [],
    ...overrides,
  };
}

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
      name: 'Cashier',
      email: 'cashier@shabankyo.local',
      role: 'CASHIER',
      tenantId: 't1',
      tenantSlug: 'shabankyo',
      tenantName: 'Shabankyo',
    },
    requestId: 'req-pay-1',
    ip: '127.0.0.1',
  };
}

describe('payment.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });

  it('rejects cash payment when tendered amount is less than total', async () => {
    const preOrder = makeOrderRow({ totalMinor: 1500 });
    const ctx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ stripe: false }) },
      order: { findUnique: vi.fn().mockResolvedValue(preOrder) },
    });

    await expect(
      settleOrderPayment(ctx, 'ord-1', { method: 'CASH', tenderedMinor: 1000 }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects STRIPE payment method when stripe feature flag is OFF', async () => {
    const ctx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ stripe: false }) },
    });

    await expect(settleOrderPayment(ctx, 'ord-1', { method: 'STRIPE' })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('keeps TableSession open if another unpaid order remains on the table', async () => {
    const preOrder = makeOrderRow({ totalMinor: 1500 });
    const paidOrder = makeOrderRow({
      isPaid: true,
      paidAt: new Date('2026-12-21T12:20:00.000Z'),
      status: 'COMPLETED',
      version: 2,
      payments: [
        {
          id: 'pay-1',
          method: 'CASH',
          status: 'SUCCEEDED',
          amountMinor: 1500,
          tenderedMinor: 2000,
          changeMinor: 500,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T12:20:00.000Z'),
        },
      ],
    });

    const tableSessionUpdate = vi.fn();
    const visitRecordCreate = vi.fn();

    const txMock = {
      order: {
        findUnique: vi.fn().mockResolvedValue({
          ...preOrder,
          tableSession: {
            id: 'sess-1',
            tableId: 'tbl-2',
            reservationId: 'res-1',
            status: 'OPEN',
            openedAt: new Date('2026-12-21T11:50:00.000Z'),
            partySize: 2,
            reservation: { id: 'res-1', status: 'SEATED', customerId: 'cust-1', guestName: 'Alex Carter', partySize: 2 },
          },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(1),
        findUniqueOrThrow: vi.fn().mockResolvedValue(paidOrder),
      },
      payment: {
        create: vi.fn().mockResolvedValue(paidOrder.payments[0]),
      },
      orderStatusEvent: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      tableSession: { update: tableSessionUpdate },
      visitRecord: { create: visitRecordCreate },
    };

    const ctx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ stripe: false }) },
      order: { findUnique: vi.fn().mockResolvedValue(preOrder) },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    });

    const res = await settleOrderPayment(ctx, 'ord-1', { method: 'CASH', tenderedMinor: 2000 });
    expect(res.payment.changeMinor).toBe(500);
    expect(res.tableSessionClosed).toBe(false);
    expect(res.visitRecord).toBeNull();
    expect(tableSessionUpdate).not.toHaveBeenCalled();
    expect(visitRecordCreate).not.toHaveBeenCalled();
  });

  it('closes TableSession, frees table, completes reservation, and creates VisitRecord on last bill', async () => {
    const preOrder = makeOrderRow({ totalMinor: 1500, discountMinor: 150, discountLabel: '10%' });
    const paidOrder = makeOrderRow({
      isPaid: true,
      paidAt: new Date('2026-12-21T12:25:00.000Z'),
      status: 'COMPLETED',
      version: 2,
      payments: [
        {
          id: 'pay-2',
          method: 'CARD',
          status: 'SUCCEEDED',
          amountMinor: 1500,
          tenderedMinor: null,
          changeMinor: null,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T12:25:00.000Z'),
        },
      ],
    });

    const tableUpdate = vi.fn().mockResolvedValue({});
    const reservationUpdate = vi.fn().mockResolvedValue({});
    const tableSessionUpdate = vi.fn().mockResolvedValue({});
    const visitRecordCreate = vi.fn().mockResolvedValue({
      id: 'vis-1',
      tableSessionId: 'sess-1',
      tableNumber: 2,
      guestName: 'Alex Carter',
      partySize: 2,
      itemsCount: 3,
      totalMinor: 2500,
      paymentMethods: ['CASH', 'CARD'],
      durationMin: 35,
      visitedAt: new Date('2026-12-21T11:50:00.000Z'),
    });

    const txMock = {
      order: {
        findUnique: vi.fn().mockResolvedValue({
          ...preOrder,
          tableSession: {
            id: 'sess-1',
            tableId: 'tbl-2',
            reservationId: 'res-1',
            status: 'OPEN',
            openedAt: new Date('2026-12-21T11:50:00.000Z'),
            partySize: 2,
            reservation: { id: 'res-1', status: 'SEATED', customerId: 'cust-1', guestName: 'Alex Carter', partySize: 2 },
          },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(0),
        findMany: vi.fn().mockResolvedValue([
          { totalMinor: 1000, customerId: 'cust-1', guestName: 'Alex Carter', lines: [{ qty: 2 }], payments: [{ method: 'CASH' }] },
          { totalMinor: 1500, customerId: 'cust-1', guestName: 'Alex Carter', lines: [{ qty: 1 }], payments: [{ method: 'CARD' }] },
        ]),
        findUniqueOrThrow: vi.fn().mockResolvedValue(paidOrder),
      },
      payment: { create: vi.fn().mockResolvedValue(paidOrder.payments[0]) },
      orderStatusEvent: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      tableSession: { update: tableSessionUpdate },
      reservation: { update: reservationUpdate },
      diningTable: { update: tableUpdate },
      visitRecord: { create: visitRecordCreate },
    };

    const ctx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings({ requireTableCleaning: true })) },
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ stripe: false }) },
      order: { findUnique: vi.fn().mockResolvedValue(preOrder) },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    });

    const res = await settleOrderPayment(ctx, 'ord-1', { method: 'CARD' });
    expect(res.tableSessionClosed).toBe(true);
    expect(res.freedTableNumber).toBe(2);
    expect(res.newTableStatus).toBe('NEEDS_CLEANING');
    expect(res.completedReservationId).toBe('res-1');
    expect(res.visitRecord?.totalMinor).toBe(2500);
    expect(tableUpdate).toHaveBeenCalledWith({
      where: { id: 'tbl-2' },
      data: { status: 'NEEDS_CLEANING' },
    });
    expect(reservationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'res-1' } }),
    );
  });

  it('generates receipt text and daily sales totals in integer pence', async () => {
    const paidOrder = makeOrderRow({
      isPaid: true,
      paidAt: new Date('2026-12-21T12:25:00.000Z'),
      status: 'COMPLETED',
      payments: [
        {
          id: 'pay-1',
          method: 'SPLIT',
          status: 'SUCCEEDED',
          amountMinor: 1500,
          tenderedMinor: null,
          changeMinor: null,
          splitGuests: 3,
          providerRef: null,
          paidAt: new Date('2026-12-21T12:25:00.000Z'),
        },
      ],
    });
    const unpaidOrder = makeOrderRow({
      id: 'ord-2',
      orderNumber: 1044,
      totalMinor: 900,
      vatMinor: 150,
      isPaid: false,
      payments: [],
    });

    const ctx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      order: {
        findUnique: vi.fn().mockResolvedValue(paidOrder),
        findMany: vi.fn().mockResolvedValue([paidOrder, unpaidOrder]),
      },
    });

    const receipt = await getOrderReceipt(ctx, 'ord-1');
    expect(receipt.plainText).toContain('SHABANKYO');
    expect(receipt.plainText).toContain('Split x 3');
    expect(receipt.plainText).toContain('£5.00 each');

    const sales = await getDailySalesSummary(ctx, '2026-12-21');
    expect(sales.revenueMinor).toBe(1500);
    expect(sales.splitMinor).toBe(1500);
    expect(sales.unpaidMinor).toBe(900);
    expect(sales.vatMinor).toBe(250);
    expect(sales.averageOrderMinor).toBe(1500);
  });

  it('verifies Stripe webhook signatures using HMAC-SHA256 and enforces replay timestamp tolerance', () => {
    const secret = 'whsec_test_123';
    const raw = JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' });
    const nowSec = 1_700_000_000;
    const freshTs = String(nowSec - 60);
    const staleTs = String(nowSec - 400);

    const freshDigest = createHmac('sha256', secret).update(`${freshTs}.${raw}`).digest('hex');
    const staleDigest = createHmac('sha256', secret).update(`${staleTs}.${raw}`).digest('hex');

    expect(verifyStripeSignature(raw, `t=${freshTs},v1=${freshDigest}`, secret, { nowSec })).toBe(true);
    expect(verifyStripeSignature(raw, `t=${staleTs},v1=${staleDigest}`, secret, { nowSec })).toBe(false);
    expect(verifyStripeSignature(raw, `t=${freshTs},v1=deadbeef`, secret, { nowSec })).toBe(false);
    expect(verifyStripeSignature(raw, undefined, secret, { nowSec })).toBe(false);
  });

  it('supports partial mixed-tender payment, manager-PIN refund, and Z-read variance calculation', async () => {
    const preOrder = makeOrderRow({
      totalMinor: 1500,
      payments: [
        {
          id: 'pay-prev',
          method: 'CASH',
          status: 'SUCCEEDED',
          amountMinor: 500,
        },
      ],
    });
    const orderUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const paidOrder = makeOrderRow({
      isPaid: false,
      version: 2,
      payments: [
        {
          id: 'pay-prev',
          method: 'CASH',
          status: 'SUCCEEDED',
          amountMinor: 500,
          tenderedMinor: 500,
          changeMinor: 0,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T12:10:00.000Z'),
        },
        {
          id: 'pay-part-2',
          method: 'CARD',
          status: 'SUCCEEDED',
          amountMinor: 500,
          tenderedMinor: null,
          changeMinor: null,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T12:15:00.000Z'),
        },
      ],
    });

    const txPartial = {
      order: {
        findUnique: vi.fn().mockResolvedValue({ ...preOrder, tableSession: null }),
        updateMany: orderUpdateMany,
        findUniqueOrThrow: vi.fn().mockResolvedValue(paidOrder),
      },
      payment: { create: vi.fn().mockResolvedValue(paidOrder.payments[1]) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };

    const partialCtx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ stripe: false }) },
      order: { findUnique: vi.fn().mockResolvedValue(preOrder) },
      $transaction: vi.fn(async (cb: (tx: typeof txPartial) => Promise<unknown>) => cb(txPartial)),
    });

    const partialRes = await settleOrderPayment(partialCtx, 'ord-1', {
      method: 'CARD',
      amountMinor: 500,
    });
    expect(partialRes.paidMinor).toBe(1000);
    expect(partialRes.remainingMinor).toBe(500);
    expect(partialRes.tableSessionClosed).toBe(false);

    // Manager-PIN refund re-opens paid state
    const mgrPinHash = await hashSecret('2222');
    const refundOrder = makeOrderRow({
      isPaid: true,
      payments: [
        {
          id: 'pay-r1',
          method: 'CASH',
          status: 'SUCCEEDED',
          amountMinor: 1500,
          tenderedMinor: 1500,
          changeMinor: 0,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T12:15:00.000Z'),
        },
      ],
    });
    const txRefund = {
      order: {
        findUnique: vi.fn().mockResolvedValue(refundOrder),
        update: vi.fn().mockResolvedValue({ ...refundOrder, isPaid: false, paidAt: null, version: 2 }),
      },
      payment: { update: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const refundCtx = makeCtx({
      staffUser: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'mgr-1', name: 'Manager', email: 'mgr@shabankyo.local', role: 'MANAGER', pinHash: mgrPinHash },
        ]),
      },
      $transaction: vi.fn(async (cb: (tx: typeof txRefund) => Promise<unknown>) => cb(txRefund)),
    });
    const refunded = await refundPayment(refundCtx, 'ord-1', {
      paymentId: 'pay-r1',
      reason: 'Wrong dish billed',
      managerPin: '2222',
    });
    expect(refunded.order.isPaid).toBe(false);

    // Cash Drawer Shift close computes expectedCash & variance accurately
    const openedAt = new Date('2026-12-21T10:00:00.000Z');
    const shiftUpdate = vi.fn().mockResolvedValue({});
    const closedShiftRow = {
      id: 'sh-1',
      status: 'CLOSED' as const,
      openingFloatMinor: 10_000,
      expectedCashMinor: 12_500,
      countedCashMinor: 12_400,
      varianceMinor: -100,
      cashSalesMinor: 3_000,
      cardSalesMinor: 5_000,
      splitSalesMinor: 0,
      stripeSalesMinor: 0,
      refundsMinor: 500,
      notes: 'End of day',
      openedAt,
      closedAt: new Date('2026-12-21T22:00:00.000Z'),
    };

    const shiftFindFirst = vi
      .fn()
      .mockResolvedValueOnce({
        id: 'sh-1',
        status: 'OPEN',
        openingFloatMinor: 10_000,
        notes: null,
        openedAt,
      })
      .mockResolvedValueOnce(null);

    const txClose = {
      cashDrawerShift: { update: shiftUpdate },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const shiftCtx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      cashDrawerShift: {
        findFirst: shiftFindFirst,
        findMany: vi.fn().mockResolvedValue([closedShiftRow]),
      },
      payment: {
        findMany: vi.fn().mockResolvedValue([
          { method: 'CASH', status: 'SUCCEEDED', amountMinor: 2500, paidAt: new Date('2026-12-21T12:00:00.000Z'), refundedAt: null },
          { method: 'CASH', status: 'REFUNDED', amountMinor: 500, paidAt: new Date('2026-12-21T13:00:00.000Z'), refundedAt: new Date('2026-12-21T13:10:00.000Z') },
          { method: 'CARD', status: 'SUCCEEDED', amountMinor: 5000, paidAt: new Date('2026-12-21T14:00:00.000Z'), refundedAt: null },
        ]),
      },
      $transaction: vi.fn(async (cb: (tx: typeof txClose) => Promise<unknown>) => cb(txClose)),
    });

    const closed = await closeCashShift(shiftCtx, { countedCashMinor: 12_400, notes: 'End of day' });
    expect(shiftUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          expectedCashMinor: 12_500,
          varianceMinor: -100,
        }),
      }),
    );
    expect(closed.recentClosed[0]?.varianceMinor).toBe(-100);
    expect(openCashShift).toBeDefined();
  });

  it('accurately attributes mixed/partial tenders, refunds, voids, discounts, hourly/channel/source mix, top items, and CSV export', async () => {
    // 1) Paid Dine-In order (#1050) with mixed tender: £5.00 CASH + £10.00 CARD + 1 refunded £2.00 + discount + service
    const mixedOrder = makeOrderRow({
      id: 'ord-mix',
      orderNumber: 1050,
      type: 'DINE_IN',
      source: 'TILL',
      status: 'COMPLETED',
      isPaid: true,
      subtotalMinor: 1500,
      discountMinor: 150,
      discountLabel: '10%',
      serviceChargeBp: 1000,
      serviceMinor: 150,
      netMinor: 1500,
      vatMinor: 250,
      totalMinor: 1500,
      receivedAt: new Date('2026-12-21T13:15:00.000Z'),
      lines: [
        {
          id: 'l-mix-1',
          menuItemId: 'm1',
          itemNameSnapshot: 'Pad Thai',
          unitPriceMinor: 900,
          qty: 1,
          isAskPrice: false,
          selectedModifiers: [],
          allergensSnapshot: [],
          kitchenNote: null,
          prepStation: 'WOK',
          status: 'SERVED',
          isUpdatedLine: false,
        },
        {
          id: 'l-mix-2',
          menuItemId: 'm2',
          itemNameSnapshot: 'Prawn Crackers',
          unitPriceMinor: 300,
          qty: 2,
          isAskPrice: false,
          selectedModifiers: [],
          allergensSnapshot: [],
          kitchenNote: null,
          prepStation: 'FRYER',
          status: 'SERVED',
          isUpdatedLine: false,
        },
      ],
      payments: [
        {
          id: 'pay-cash-part',
          method: 'CASH',
          status: 'SUCCEEDED',
          amountMinor: 500,
          tenderedMinor: 500,
          changeMinor: 0,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T13:30:00.000Z'),
        },
        {
          id: 'pay-card-part',
          method: 'CARD',
          status: 'SUCCEEDED',
          amountMinor: 1000,
          tenderedMinor: null,
          changeMinor: null,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T13:31:00.000Z'),
        },
        {
          id: 'pay-ref-1',
          method: 'CASH',
          status: 'REFUNDED',
          amountMinor: 200,
          tenderedMinor: null,
          changeMinor: null,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T13:32:00.000Z'),
        },
      ],
    });

    // 2) Unpaid Online Collection order (#1051) with partial £4.00 CARD deposit on £10.00 total
    const partialOnlineOrder = makeOrderRow({
      id: 'ord-part',
      orderNumber: 1051,
      type: 'COLLECTION',
      source: 'ONLINE',
      status: 'PREPARING',
      tableId: null,
      table: null,
      isPaid: false,
      subtotalMinor: 1000,
      discountMinor: 0,
      serviceChargeBp: 0,
      serviceMinor: 0,
      netMinor: 833,
      vatMinor: 167,
      totalMinor: 1000,
      receivedAt: new Date('2026-12-21T18:20:00.000Z'),
      payments: [
        {
          id: 'pay-online-part',
          method: 'CARD',
          status: 'SUCCEEDED',
          amountMinor: 400,
          tenderedMinor: null,
          changeMinor: null,
          splitGuests: null,
          providerRef: null,
          paidAt: new Date('2026-12-21T18:21:00.000Z'),
        },
      ],
    });

    // 3) Voided Takeaway order (#1052) for £12.00 — excluded from active sales, tracked in voidedOrders
    const voidedOrder = makeOrderRow({
      id: 'ord-void',
      orderNumber: 1052,
      type: 'TAKEAWAY',
      source: 'TILL',
      status: 'VOIDED',
      tableId: null,
      table: null,
      isPaid: false,
      subtotalMinor: 1200,
      discountMinor: 0,
      serviceChargeBp: 0,
      serviceMinor: 0,
      netMinor: 1000,
      vatMinor: 200,
      totalMinor: 1200,
      receivedAt: new Date('2026-12-21T19:05:00.000Z'),
      cancelledAt: new Date('2026-12-21T19:06:00.000Z'),
      payments: [],
    });

    const ctx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      order: {
        findMany: vi.fn().mockResolvedValue([mixedOrder, partialOnlineOrder, voidedOrder]),
      },
    });

    const summary = await getDailySalesSummary(ctx, '2026-12-21');
    expect(summary.restaurantName).toBe('Shabankyo');
    expect(summary.cashMinor).toBe(500);
    expect(summary.cardMinor).toBe(1400);
    expect(summary.revenueMinor).toBe(1900);
    expect(summary.unpaidMinor).toBe(600);
    expect(summary.ordersCount).toBe(2);
    expect(summary.paidOrdersCount).toBe(1);
    expect(summary.unpaidOrdersCount).toBe(1);
    expect(summary.grossSalesMinor).toBe(1500);
    expect(summary.discountsMinor).toBe(150);
    expect(summary.serviceChargeMinor).toBe(150);
    expect(summary.netSalesMinor).toBe(1250);
    expect(summary.vatMinor).toBe(250);
    expect(summary.refundedCount).toBe(1);
    expect(summary.refundedMinor).toBe(200);
    expect(summary.voidedCount).toBe(1);
    expect(summary.voidedMinor).toBe(1200);
    expect(summary.voidedOrders.map((o) => o.orderNumber)).toEqual([1052]);

    const cashRow = summary.paymentBreakdown.find((p) => p.method === 'CASH');
    const cardRow = summary.paymentBreakdown.find((p) => p.method === 'CARD');
    expect(cashRow).toEqual({ method: 'CASH', count: 1, amountMinor: 500 });
    expect(cardRow).toEqual({ method: 'CARD', count: 2, amountMinor: 1400 });

    const h13 = summary.hourlyBreakdown.find((h) => h.hour === 13);
    const h18 = summary.hourlyBreakdown.find((h) => h.hour === 18);
    expect(h13?.ordersCount).toBe(1);
    expect(h13?.revenueMinor).toBe(1500);
    expect(h18?.ordersCount).toBe(1);
    expect(h18?.revenueMinor).toBe(400);

    expect(summary.topItems[0]).toEqual({ name: 'Pad Thai', qty: 1, revenueMinor: 900 });
    expect(summary.topItems[1]).toEqual({ name: 'Prawn Crackers', qty: 2, revenueMinor: 600 });

    const { filename, csv } = await exportDailySalesCsv(ctx, '2026-12-21');
    expect(filename).toBe('shabankyo-daily-sales-2026-12-21.csv');
    expect(csv).toContain('DAILY SALES & X-READ REPORT');
    expect(csv).toContain('Collected Revenue,19.00');
    expect(csv).toContain('#1050');
    expect(csv).toContain('CASH + CARD');
    expect(csv).toContain('#1052');
    expect(csv).toContain('VOIDED');
  });

  it('settles QR_PAY payments via InHousePaymentProvider with providerRef and tracks qrPayMinor', async () => {
    const baseOrder = makeOrderRow();
    const paidOrder = makeOrderRow({
      isPaid: true,
      paidAt: new Date('2026-12-21T12:20:00.000Z'),
      status: 'COMPLETED',
      version: 2,
      payments: [
        {
          id: 'pay-qr-1',
          method: 'QR_PAY',
          status: 'SUCCEEDED',
          amountMinor: 1500,
          tenderedMinor: null,
          changeMinor: null,
          splitGuests: null,
          providerRef: 'FONEPAY-9912',
          paidAt: new Date('2026-12-21T12:20:00.000Z'),
        },
      ],
    });
    const tx = {
      order: {
        findUnique: vi.fn().mockResolvedValue({ ...baseOrder, tableSession: null }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(paidOrder),
      },
      payment: { create: vi.fn().mockResolvedValue(paidOrder.payments[0]) },
      orderStatusEvent: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const ctx = makeCtx({
      settings: { findUnique: vi.fn().mockResolvedValue(makeBaseSettings()) },
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ stripe: false }) },
      order: {
        findUnique: vi.fn().mockResolvedValue(baseOrder),
        findMany: vi.fn().mockResolvedValue([paidOrder]),
      },
      $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    });

    const res = await settleOrderPayment(ctx, 'ord-1', {
      method: 'QR_PAY',
      providerRef: 'FONEPAY-9912',
    });
    expect(res.payment.method).toBe('QR_PAY');
    expect(res.payment.providerRef).toBe('FONEPAY-9912');

    const daily = await getDailySalesSummary(ctx, '2026-12-21');
    expect(daily.qrPayMinor).toBe(1500);
    expect(daily.revenueMinor).toBe(1500);
  });
});
