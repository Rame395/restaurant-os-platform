import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import type { RequestContext } from '../tenant/context.js';
import { verifyStripeSignature } from '../webhooks/stripe.js';
import {
  getDailySalesSummary,
  getOrderReceipt,
  settleOrderPayment,
} from './payment.service.js';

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

  it('verifies Stripe webhook signatures using HMAC-SHA256', () => {
    const secret = 'whsec_test_123';
    const raw = JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' });
    const ts = '1700000000';
    const digest = createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');

    expect(verifyStripeSignature(raw, `t=${ts},v1=${digest}`, secret)).toBe(true);
    expect(verifyStripeSignature(raw, `t=${ts},v1=deadbeef`, secret)).toBe(false);
    expect(verifyStripeSignature(raw, undefined, secret)).toBe(false);
  });
});
