import {
  AdminAuditLogResponseSchema,
  AdminReportResponseSchema,
  AuditLogItemSchema,
  type AdminAuditLogResponse,
  type AdminReportResponse,
  type ReportPeriod,
} from '@shabankyo/shared';
import { NotFoundError } from '../lib/errors.js';
import { getNowInTimezone, zonedDateTimeToUtc } from '../lib/timezone.js';
import type { RequestContext } from '../tenant/context.js';

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

function toYmdInTimezone(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function listDateRange(startYmd: string, endYmd: string): string[] {
  const out: string[] = [];
  let cursor = startYmd;
  while (cursor <= endYmd && out.length < 31) {
    out.push(cursor);
    cursor = addDaysYmd(cursor, 1);
  }
  return out;
}

export function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = raw == null ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function getAdminReport(
  ctx: RequestContext,
  input: { period: ReportPeriod; date?: string },
): Promise<AdminReportResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const tz = settings.timezone;
  const endDate =
    input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : getNowInTimezone(tz).date;
  const startDate = input.period === 'weekly' ? addDaysYmd(endDate, -6) : endDate;

  const startUtc = zonedDateTimeToUtc(startDate, '00:00', tz);
  const endUtc = zonedDateTimeToUtc(addDaysYmd(endDate, 1), '00:00', tz);

  const [orders, visits] = await Promise.all([
    ctx.db.order.findMany({
      where: {
        receivedAt: { gte: startUtc, lt: endUtc },
        status: { notIn: ['CANCELLED', 'VOIDED'] },
      },
      include: {
        lines: { select: { itemNameSnapshot: true, qty: true, unitPriceMinor: true } },
        payments: { where: { status: 'SUCCEEDED' }, orderBy: { paidAt: 'asc' }, select: { method: true } },
      },
    }),
    ctx.db.visitRecord.findMany({
      where: { visitedAt: { gte: startUtc, lt: endUtc } },
      select: { durationMin: true },
    }),
  ]);

  const paid = orders.filter((o) => o.isPaid);
  const unpaid = orders.filter((o) => !o.isPaid);

  const revenueMinor = paid.reduce((s, o) => s + o.totalMinor, 0);
  const vatMinor = paid.reduce((s, o) => s + o.vatMinor, 0);
  const unpaidMinor = unpaid.reduce((s, o) => s + o.totalMinor, 0);

  const sumByMethod = (method: 'CASH' | 'CARD' | 'QR_PAY' | 'SPLIT' | 'STRIPE') =>
    paid.reduce((s, o) => {
      const m = o.payments[o.payments.length - 1]?.method;
      return m === method ? s + o.totalMinor : s;
    }, 0);

  const dayMap = new Map<
    string,
    { ordersCount: number; paidOrdersCount: number; revenueMinor: number; vatMinor: number }
  >();
  for (const d of listDateRange(startDate, endDate)) {
    dayMap.set(d, { ordersCount: 0, paidOrdersCount: 0, revenueMinor: 0, vatMinor: 0 });
  }

  const dishMap = new Map<string, { qty: number; revenueMinor: number }>();

  for (const o of orders) {
    const key = toYmdInTimezone(o.receivedAt, tz);
    const bucket = dayMap.get(key) ?? {
      ordersCount: 0,
      paidOrdersCount: 0,
      revenueMinor: 0,
      vatMinor: 0,
    };
    bucket.ordersCount += 1;
    if (o.isPaid) {
      bucket.paidOrdersCount += 1;
      bucket.revenueMinor += o.totalMinor;
      bucket.vatMinor += o.vatMinor;
    }
    dayMap.set(key, bucket);

    if (o.isPaid) {
      for (const l of o.lines) {
        const cur = dishMap.get(l.itemNameSnapshot) ?? { qty: 0, revenueMinor: 0 };
        cur.qty += l.qty;
        cur.revenueMinor += l.unitPriceMinor * l.qty;
        dishMap.set(l.itemNameSnapshot, cur);
      }
    }
  }

  const topDishes = Array.from(dishMap.entries())
    .map(([name, val]) => ({ name, qty: val.qty, revenueMinor: val.revenueMinor }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.qty - a.qty)
    .slice(0, 10);

  const averageVisitDurationMin =
    visits.length > 0
      ? Math.round(visits.reduce((s, v) => s + v.durationMin, 0) / visits.length)
      : 0;

  return AdminReportResponseSchema.parse({
    period: input.period,
    startDate,
    endDate,
    currencySymbol: settings.currencySymbol,
    revenueMinor,
    vatMinor,
    ordersCount: orders.length,
    paidOrdersCount: paid.length,
    unpaidOrdersCount: unpaid.length,
    unpaidMinor,
    cashMinor: sumByMethod('CASH'),
    cardMinor: sumByMethod('CARD'),
    qrPayMinor: sumByMethod('QR_PAY'),
    splitMinor: sumByMethod('SPLIT'),
    stripeMinor: sumByMethod('STRIPE'),
    averageOrderMinor: paid.length > 0 ? Math.round(revenueMinor / paid.length) : 0,
    visitsCount: visits.length,
    averageVisitDurationMin,
    days: Array.from(dayMap.entries()).map(([date, vals]) => ({ date, ...vals })),
    topDishes,
  });
}

export async function exportReportCsv(
  ctx: RequestContext,
  input: { period: ReportPeriod; date?: string },
): Promise<{ filename: string; csv: string }> {
  const report = await getAdminReport(ctx, input);
  const toPounds = (minor: number) => (minor / 100).toFixed(2);
  const rows: Array<Array<string | number>> = [
    ['Report Period', report.period.toUpperCase()],
    ['Start Date', report.startDate],
    ['End Date', report.endDate],
    ['Currency Symbol', report.currencySymbol],
    ['Total Paid Revenue', toPounds(report.revenueMinor)],
    ['VAT Included', toPounds(report.vatMinor)],
    ['Total Orders', report.ordersCount],
    ['Paid Orders', report.paidOrdersCount],
    ['Unpaid Orders', report.unpaidOrdersCount],
    ['Unpaid Total', toPounds(report.unpaidMinor)],
    ['Cash', toPounds(report.cashMinor)],
    ['Card', toPounds(report.cardMinor)],
    ['QR Pay', toPounds(report.qrPayMinor)],
    ['Split', toPounds(report.splitMinor)],
    ['Stripe', toPounds(report.stripeMinor)],
    ['Average Order', toPounds(report.averageOrderMinor)],
    ['Seated Visits', report.visitsCount],
    ['Avg Visit Duration (min)', report.averageVisitDurationMin],
    [],
    ['Daily Breakdown'],
    ['Date', 'Orders', 'Paid Orders', 'Revenue', 'VAT'],
    ...report.days.map((d) => [
      d.date,
      d.ordersCount,
      d.paidOrdersCount,
      toPounds(d.revenueMinor),
      toPounds(d.vatMinor),
    ]),
    [],
    ['Top Dishes'],
    ['Dish', 'Qty Sold', 'Gross Sales'],
    ...report.topDishes.map((d) => [d.name, d.qty, toPounds(d.revenueMinor)]),
  ];

  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  return {
    filename: `${ctx.tenant.slug}-report-${report.period}-${report.endDate}.csv`,
    csv,
  };
}

export async function listAuditLogs(
  ctx: RequestContext,
  input: { action?: string; limit?: number; offset?: number },
): Promise<AdminAuditLogResponse> {
  const limit = Math.min(200, Math.max(1, input.limit ?? 50));
  const offset = Math.max(0, input.offset ?? 0);
  const where = input.action?.trim() ? { action: input.action.trim() } : {};

  const [logs, total] = await Promise.all([
    ctx.db.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    ctx.db.auditLog.count({ where }),
  ]);

  return AdminAuditLogResponseSchema.parse({
    logs: logs.map((l) =>
      AuditLogItemSchema.parse({
        id: l.id,
        action: l.action,
        actorEmail: l.actorEmail,
        entityType: l.entityType,
        entityId: l.entityId,
        ip: l.ip,
        details: (l.details ?? {}) as Record<string, unknown>,
        createdAt: l.createdAt.toISOString(),
      }),
    ),
    total,
  });
}
