import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import { escapeCsvCell, exportReportCsv, getAdminReport, listAuditLogs } from './reports.service.js';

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
      id: 'u1',
      name: 'Owner',
      email: 'owner@shabankyo.local',
      role: 'OWNER',
      tenantId: 't1',
      tenantSlug: 'shabankyo',
      tenantName: 'Shabankyo',
    },
    requestId: 'req-rep-1',
    ip: '127.0.0.1',
  };
}

describe('reports.service', () => {
  it('escapes CSV formula-injection payloads and quotes commas cleanly', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+1234')).toBe("'+1234");
    expect(escapeCsvCell('-99')).toBe("'-99");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvCell('Pad Thai, Spicy')).toBe('"Pad Thai, Spicy"');
  });

  it('aggregates daily and weekly integer-pence metrics, top dishes, and exports CSV', async () => {
    const orders = [
      {
        id: 'o1',
        totalMinor: 2000,
        vatMinor: 333,
        isPaid: true,
        receivedAt: new Date('2026-12-20T18:00:00.000Z'),
        lines: [{ itemNameSnapshot: 'Pad Thai', qty: 2, unitPriceMinor: 1000 }],
        payments: [{ method: 'CASH' }],
      },
      {
        id: 'o2',
        totalMinor: 1500,
        vatMinor: 250,
        isPaid: true,
        receivedAt: new Date('2026-12-21T19:00:00.000Z'),
        lines: [{ itemNameSnapshot: 'Katsu', qty: 1, unitPriceMinor: 1500 }],
        payments: [{ method: 'CARD' }],
      },
      {
        id: 'o3',
        totalMinor: 800,
        vatMinor: 133,
        isPaid: false,
        receivedAt: new Date('2026-12-21T19:30:00.000Z'),
        lines: [{ itemNameSnapshot: 'Prawn Crackers', qty: 2, unitPriceMinor: 400 }],
        payments: [],
      },
    ];

    const ctx = makeCtx({
      settings: {
        findUnique: vi.fn().mockResolvedValue({ timezone: 'Europe/London', currencySymbol: '£' }),
      },
      order: { findMany: vi.fn().mockResolvedValue(orders) },
      visitRecord: { findMany: vi.fn().mockResolvedValue([{ durationMin: 40 }, { durationMin: 60 }]) },
    });

    const report = await getAdminReport(ctx, { period: 'weekly', date: '2026-12-21' });
    expect(report.days).toHaveLength(7);
    expect(report.revenueMinor).toBe(3500);
    expect(report.cashMinor).toBe(2000);
    expect(report.cardMinor).toBe(1500);
    expect(report.unpaidMinor).toBe(800);
    expect(report.vatMinor).toBe(583);
    expect(report.averageOrderMinor).toBe(1750);
    expect(report.visitsCount).toBe(2);
    expect(report.averageVisitDurationMin).toBe(50);
    expect(report.topDishes[0]?.name).toBe('Pad Thai');

    const { filename, csv } = await exportReportCsv(ctx, { period: 'weekly', date: '2026-12-21' });
    expect(filename).toBe('shabankyo-report-weekly-2026-12-21.csv');
    expect(csv).toContain('Total Paid Revenue,35.00');
    expect(csv).toContain('Pad Thai,2,20.00');
  });

  it('computes custom range P&L waterfall, refunds, voids, categories, channels, staff, and prior-period delta', async () => {
    const currentOrders = [
      {
        id: 'o1',
        status: 'COMPLETED',
        type: 'DINE_IN',
        source: 'TILL',
        subtotalMinor: 3000,
        discountMinor: 500,
        serviceMinor: 250,
        vatMinor: 458,
        totalMinor: 2750,
        isPaid: true,
        receivedAt: new Date('2026-12-19T18:15:00.000Z'),
        staff: { id: 's1', name: 'Ramesh', role: 'OWNER' },
        lines: [
          {
            itemNameSnapshot: 'Chicken Momo',
            qty: 2,
            unitPriceMinor: 600,
            menuItem: { category: { name: 'Starters' } },
          },
          {
            itemNameSnapshot: 'Pad Thai',
            qty: 1,
            unitPriceMinor: 1800,
            menuItem: { category: { name: 'Noodles' } },
          },
        ],
        payments: [{ method: 'QR_PAY', status: 'SUCCEEDED', amountMinor: 2750 }],
      },
      {
        id: 'o2',
        status: 'VOIDED',
        type: 'TAKEAWAY',
        source: 'QR',
        subtotalMinor: 900,
        discountMinor: 0,
        serviceMinor: 0,
        vatMinor: 150,
        totalMinor: 900,
        isPaid: false,
        receivedAt: new Date('2026-12-20T19:00:00.000Z'),
        staff: { id: 's1', name: 'Ramesh', role: 'OWNER' },
        lines: [],
        payments: [{ method: 'CARD', status: 'REFUNDED', amountMinor: 900 }],
      },
    ];
    const prevOrders = [{ totalMinor: 2000, isPaid: true, status: 'COMPLETED' }];

    const findMany = vi
      .fn()
      .mockResolvedValueOnce(currentOrders)
      .mockResolvedValueOnce(prevOrders);

    const ctx = makeCtx({
      settings: {
        findUnique: vi.fn().mockResolvedValue({
          name: 'Sakura Kitchen',
          vatNumber: 'GB123456789',
          timezone: 'Europe/London',
          currencySymbol: '£',
        }),
      },
      order: { findMany },
      visitRecord: { findMany: vi.fn().mockResolvedValue([]) },
    });

    const report = await getAdminReport(ctx, {
      period: 'custom',
      startDate: '2026-12-18',
      endDate: '2026-12-20',
    });

    expect(report.days).toHaveLength(3);
    expect(report.grossSalesMinor).toBe(3000);
    expect(report.discountsMinor).toBe(500);
    expect(report.serviceChargeMinor).toBe(250);
    expect(report.revenueMinor).toBe(2750);
    expect(report.netSalesMinor).toBe(2292);
    expect(report.qrPayMinor).toBe(2750);
    expect(report.refundsMinor).toBe(900);
    expect(report.refundsCount).toBe(1);
    expect(report.voidedCount).toBe(1);
    expect(report.voidedMinor).toBe(900);
    expect(report.previousPeriod?.revenueMinor).toBe(2000);
    expect(report.previousPeriod?.revenueDeltaPct).toBe(37.5);
    expect(report.categories[0]).toEqual({ name: 'Noodles', qty: 1, revenueMinor: 1800 });
    expect(report.staffSales[0]).toMatchObject({ name: 'Ramesh', ordersCount: 1, voidedCount: 1 });
  });

  it('returns newest audit logs with total count', async () => {
    const ctx = makeCtx({
      auditLog: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'al-1',
            action: 'MENU_ITEM_86_TOGGLED',
            actorEmail: 'owner@shabankyo.local',
            entityType: 'MenuItem',
            entityId: 'm-1',
            ip: '127.0.0.1',
            details: { isAvailable: false },
            createdAt: new Date('2026-12-21T12:00:00.000Z'),
          },
        ]),
        count: vi.fn().mockResolvedValue(1),
      },
    });

    const res = await listAuditLogs(ctx, { action: 'MENU_ITEM_86_TOGGLED' });
    expect(res.total).toBe(1);
    expect(res.logs[0]?.action).toBe('MENU_ITEM_86_TOGGLED');
  });
});
