import {
  AdminAuditLogResponseSchema,
  AdminReportResponseSchema,
  AuditLogItemSchema,
  type AdminAuditLogResponse,
  type AdminReportResponse,
  type ReportPeriod,
} from '@shabankyo/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { getNowInTimezone, zonedDateTimeToUtc } from '../lib/timezone.js';
import type { RequestContext } from '../tenant/context.js';

const MAX_REPORT_DAYS = 93;
const CHANNEL_ORDER = ['DINE_IN', 'TAKEAWAY', 'COLLECTION', 'DELIVERY'] as const;
const SOURCE_ORDER = ['TILL', 'QR', 'ONLINE'] as const;

type ChannelKey = (typeof CHANNEL_ORDER)[number];
type SourceKey = (typeof SOURCE_ORDER)[number];
type PayMethodKey = 'CASH' | 'CARD' | 'QR_PAY' | 'SPLIT' | 'STRIPE';

function isValidYmd(v: string | undefined): v is string {
  return Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
}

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

function toHourInTimezone(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  return Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 0;
}

function listDateRange(startYmd: string, endYmd: string): string[] {
  const out: string[] = [];
  let cursor = startYmd;
  while (cursor <= endYmd && out.length < MAX_REPORT_DAYS) {
    out.push(cursor);
    cursor = addDaysYmd(cursor, 1);
  }
  return out;
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = raw == null ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface AdminReportQueryInput {
  period: ReportPeriod;
  date?: string;
  startDate?: string;
  endDate?: string;
}

export async function getAdminReport(
  ctx: RequestContext,
  input: AdminReportQueryInput,
): Promise<AdminReportResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const tz = settings.timezone || 'Europe/London';
  const today = getNowInTimezone(tz).date;

  let startDate: string;
  let endDate: string;

  if (input.period === 'custom') {
    endDate = isValidYmd(input.endDate)
      ? input.endDate
      : isValidYmd(input.date)
        ? input.date
        : today;
    startDate = isValidYmd(input.startDate) ? input.startDate : addDaysYmd(endDate, -6);
    if (startDate > endDate) {
      throw new ValidationError('Start date must be on or before end date');
    }
    const daySpan = listDateRange(startDate, endDate);
    if (addDaysYmd(startDate, MAX_REPORT_DAYS - 1) < endDate || daySpan.length > MAX_REPORT_DAYS) {
      throw new ValidationError(`Custom report range cannot exceed ${MAX_REPORT_DAYS} days`);
    }
  } else {
    endDate = isValidYmd(input.date) ? input.date : today;
    if (input.period === 'monthly') {
      startDate = addDaysYmd(endDate, -29);
    } else if (input.period === 'weekly') {
      startDate = addDaysYmd(endDate, -6);
    } else {
      startDate = endDate;
    }
  }

  const dayList = listDateRange(startDate, endDate);
  const startUtc = zonedDateTimeToUtc(startDate, '00:00', tz);
  const endUtc = zonedDateTimeToUtc(addDaysYmd(endDate, 1), '00:00', tz);

  const prevEndDate = addDaysYmd(startDate, -1);
  const prevStartDate = addDaysYmd(prevEndDate, -(dayList.length - 1));
  const prevStartUtc = zonedDateTimeToUtc(prevStartDate, '00:00', tz);
  const prevEndUtc = startUtc;

  const [rawOrders, visits, prevRawOrders] = await Promise.all([
    ctx.db.order.findMany({
      where: {
        receivedAt: { gte: startUtc, lt: endUtc },
      },
      include: {
        staff: { select: { id: true, name: true, role: true } },
        lines: {
          select: {
            itemNameSnapshot: true,
            qty: true,
            unitPriceMinor: true,
            menuItem: { select: { category: { select: { name: true } } } },
          },
        },
        payments: {
          orderBy: { paidAt: 'asc' },
          select: { method: true, status: true, amountMinor: true },
        },
      },
    }),
    ctx.db.visitRecord.findMany({
      where: { visitedAt: { gte: startUtc, lt: endUtc } },
      select: { durationMin: true },
    }),
    ctx.db.order
      .findMany({
        where: {
          receivedAt: { gte: prevStartUtc, lt: prevEndUtc },
          isPaid: true,
          status: { notIn: ['CANCELLED', 'VOIDED'] },
        },
        select: { totalMinor: true, isPaid: true, status: true },
      })
      .catch(() => []),
  ]);

  const activeOrders = rawOrders.filter(
    (o) => o.status !== 'CANCELLED' && o.status !== 'VOIDED',
  );
  const voidedOrders = rawOrders.filter(
    (o) => o.status === 'CANCELLED' || o.status === 'VOIDED',
  );

  const paid = activeOrders.filter((o) => o.isPaid);
  const unpaid = activeOrders.filter((o) => !o.isPaid);

  const revenueMinor = paid.reduce((s, o) => s + o.totalMinor, 0);
  const vatMinor = paid.reduce((s, o) => s + o.vatMinor, 0);
  const netSalesMinor = Math.max(0, revenueMinor - vatMinor);
  const grossSalesMinor = paid.reduce((s, o) => s + (o.subtotalMinor ?? o.totalMinor), 0);
  const discountsMinor = paid.reduce((s, o) => s + (o.discountMinor ?? 0), 0);
  const serviceChargeMinor = paid.reduce((s, o) => s + (o.serviceMinor ?? 0), 0);
  const unpaidMinor = unpaid.reduce((s, o) => s + o.totalMinor, 0);
  const voidedCount = voidedOrders.length;
  const voidedMinor = voidedOrders.reduce((s, o) => s + o.totalMinor, 0);

  let refundsMinor = 0;
  let refundsCount = 0;
  for (const o of rawOrders) {
    for (const p of o.payments ?? []) {
      if (p.status === 'REFUNDED') {
        refundsCount += 1;
        refundsMinor += p.amountMinor ?? o.totalMinor;
      }
    }
  }

  const tenderTotals: Record<PayMethodKey, number> = {
    CASH: 0,
    CARD: 0,
    QR_PAY: 0,
    SPLIT: 0,
    STRIPE: 0,
  };

  for (const o of paid) {
    const succeeded = (o.payments ?? []).filter(
      (p) => p.status == null || p.status === 'SUCCEEDED',
    );
    if (succeeded.length === 0) continue;
    const hasExplicitAmounts = succeeded.every(
      (p) => typeof p.amountMinor === 'number' && Number.isFinite(p.amountMinor),
    );
    if (hasExplicitAmounts && succeeded.length > 1) {
      for (const p of succeeded) {
        const m = p.method as PayMethodKey;
        if (m in tenderTotals) tenderTotals[m] += p.amountMinor ?? 0;
      }
    } else {
      const last = succeeded[succeeded.length - 1];
      const m = last?.method as PayMethodKey | undefined;
      if (m && m in tenderTotals) tenderTotals[m] += o.totalMinor;
    }
  }

  const dayMap = new Map<
    string,
    {
      ordersCount: number;
      paidOrdersCount: number;
      revenueMinor: number;
      vatMinor: number;
      netMinor: number;
      discountsMinor: number;
    }
  >();
  for (const d of dayList) {
    dayMap.set(d, {
      ordersCount: 0,
      paidOrdersCount: 0,
      revenueMinor: 0,
      vatMinor: 0,
      netMinor: 0,
      discountsMinor: 0,
    });
  }

  const dishMap = new Map<string, { qty: number; revenueMinor: number }>();
  const categoryMap = new Map<string, { qty: number; revenueMinor: number }>();
  const channelMap = new Map<ChannelKey, { ordersCount: number; revenueMinor: number }>(
    CHANNEL_ORDER.map((c) => [c, { ordersCount: 0, revenueMinor: 0 }]),
  );
  const sourceMap = new Map<SourceKey, { ordersCount: number; revenueMinor: number }>(
    SOURCE_ORDER.map((s) => [s, { ordersCount: 0, revenueMinor: 0 }]),
  );
  const staffMap = new Map<
    string,
    { staffId: string; name: string; role: string; ordersCount: number; revenueMinor: number; voidedCount: number }
  >();
  const hourlyBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    ordersCount: 0,
    revenueMinor: 0,
  }));

  for (const o of activeOrders) {
    const key = toYmdInTimezone(o.receivedAt, tz);
    const bucket = dayMap.get(key) ?? {
      ordersCount: 0,
      paidOrdersCount: 0,
      revenueMinor: 0,
      vatMinor: 0,
      netMinor: 0,
      discountsMinor: 0,
    };
    bucket.ordersCount += 1;
    if (o.isPaid) {
      bucket.paidOrdersCount += 1;
      bucket.revenueMinor += o.totalMinor;
      bucket.vatMinor += o.vatMinor;
      bucket.netMinor += Math.max(0, o.totalMinor - o.vatMinor);
      bucket.discountsMinor += o.discountMinor ?? 0;

      const hr = toHourInTimezone(o.receivedAt, tz);
      const hb = hourlyBuckets[hr];
      if (hb) {
        hb.ordersCount += 1;
        hb.revenueMinor += o.totalMinor;
      }

      if (o.type && channelMap.has(o.type as ChannelKey)) {
        const ch = channelMap.get(o.type as ChannelKey)!;
        ch.ordersCount += 1;
        ch.revenueMinor += o.totalMinor;
      }

      if (o.source && sourceMap.has(o.source as SourceKey)) {
        const sr = sourceMap.get(o.source as SourceKey)!;
        sr.ordersCount += 1;
        sr.revenueMinor += o.totalMinor;
      }

      if (o.staff?.id) {
        const cur = staffMap.get(o.staff.id) ?? {
          staffId: o.staff.id,
          name: o.staff.name,
          role: o.staff.role,
          ordersCount: 0,
          revenueMinor: 0,
          voidedCount: 0,
        };
        cur.ordersCount += 1;
        cur.revenueMinor += o.totalMinor;
        staffMap.set(o.staff.id, cur);
      }

      for (const l of o.lines ?? []) {
        const lineRev = l.unitPriceMinor * l.qty;
        const dishCur = dishMap.get(l.itemNameSnapshot) ?? { qty: 0, revenueMinor: 0 };
        dishCur.qty += l.qty;
        dishCur.revenueMinor += lineRev;
        dishMap.set(l.itemNameSnapshot, dishCur);

        const catName = l.menuItem?.category?.name ?? 'General';
        const catCur = categoryMap.get(catName) ?? { qty: 0, revenueMinor: 0 };
        catCur.qty += l.qty;
        catCur.revenueMinor += lineRev;
        categoryMap.set(catName, catCur);
      }
    }
    dayMap.set(key, bucket);
  }

  for (const vo of voidedOrders) {
    if (vo.staff?.id) {
      const cur = staffMap.get(vo.staff.id) ?? {
        staffId: vo.staff.id,
        name: vo.staff.name,
        role: vo.staff.role,
        ordersCount: 0,
        revenueMinor: 0,
        voidedCount: 0,
      };
      cur.voidedCount += 1;
      staffMap.set(vo.staff.id, cur);
    }
  }

  const prevPaid = (prevRawOrders ?? []).filter(
    (o) => o.isPaid && o.status !== 'CANCELLED' && o.status !== 'VOIDED',
  );
  const prevRevenueMinor = prevPaid.reduce((s, o) => s + o.totalMinor, 0);
  const prevPaidCount = prevPaid.length;

  const topDishes = Array.from(dishMap.entries())
    .map(([name, val]) => ({ name, qty: val.qty, revenueMinor: val.revenueMinor }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.qty - a.qty)
    .slice(0, 15);

  const categories = Array.from(categoryMap.entries())
    .map(([name, val]) => ({ name, qty: val.qty, revenueMinor: val.revenueMinor }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.qty - a.qty);

  const staffSales = Array.from(staffMap.values()).sort(
    (a, b) => b.revenueMinor - a.revenueMinor || b.ordersCount - a.ordersCount,
  );

  const averageVisitDurationMin =
    visits.length > 0
      ? Math.round(visits.reduce((s, v) => s + v.durationMin, 0) / visits.length)
      : 0;

  return AdminReportResponseSchema.parse({
    period: input.period,
    startDate,
    endDate,
    restaurantName: settings.name ?? ctx.tenant.name,
    vatNumber: settings.vatNumber ?? null,
    timezone: tz,
    currencySymbol: settings.currencySymbol,
    grossSalesMinor,
    discountsMinor,
    serviceChargeMinor,
    netSalesMinor,
    revenueMinor,
    vatMinor,
    refundsMinor,
    refundsCount,
    voidedCount,
    voidedMinor,
    ordersCount: activeOrders.length,
    paidOrdersCount: paid.length,
    unpaidOrdersCount: unpaid.length,
    unpaidMinor,
    cashMinor: tenderTotals.CASH,
    cardMinor: tenderTotals.CARD,
    qrPayMinor: tenderTotals.QR_PAY,
    splitMinor: tenderTotals.SPLIT,
    stripeMinor: tenderTotals.STRIPE,
    averageOrderMinor: paid.length > 0 ? Math.round(revenueMinor / paid.length) : 0,
    visitsCount: visits.length,
    averageVisitDurationMin,
    previousPeriod: {
      startDate: prevStartDate,
      endDate: prevEndDate,
      revenueMinor: prevRevenueMinor,
      paidOrdersCount: prevPaidCount,
      averageOrderMinor: prevPaidCount > 0 ? Math.round(prevRevenueMinor / prevPaidCount) : 0,
      revenueDeltaPct: calcDeltaPct(revenueMinor, prevRevenueMinor),
      ordersDeltaPct: calcDeltaPct(paid.length, prevPaidCount),
    },
    days: Array.from(dayMap.entries()).map(([date, vals]) => ({ date, ...vals })),
    topDishes,
    channels: CHANNEL_ORDER.map((type) => ({ type, ...channelMap.get(type)! })),
    sources: SOURCE_ORDER.map((source) => ({ source, ...sourceMap.get(source)! })),
    categories,
    staffSales,
    hourlyBreakdown: hourlyBuckets,
  });
}

export async function exportReportCsv(
  ctx: RequestContext,
  input: AdminReportQueryInput,
): Promise<{ filename: string; csv: string }> {
  const report = await getAdminReport(ctx, input);
  const toMoney = (minor: number) => (minor / 100).toFixed(2);
  const rows: Array<Array<string | number>> = [
    ['Restaurant', report.restaurantName || ctx.tenant.name],
    ['VAT Number', report.vatNumber ?? 'N/A'],
    ['Report Period', report.period.toUpperCase()],
    ['Start Date', report.startDate],
    ['End Date', report.endDate],
    ['Timezone', report.timezone],
    ['Currency Symbol', report.currencySymbol],
    [],
    ['Financial & Tax Summary'],
    ['Gross Sales (Subtotal)', toMoney(report.grossSalesMinor)],
    ['Discounts & Promos', toMoney(report.discountsMinor)],
    ['Service Charge', toMoney(report.serviceChargeMinor)],
    ['Total Paid Revenue', toMoney(report.revenueMinor)],
    ['Net Sales (ex-VAT)', toMoney(report.netSalesMinor)],
    ['VAT Included', toMoney(report.vatMinor)],
    ['Refunds Issued', toMoney(report.refundsMinor)],
    ['Refunds Count', report.refundsCount],
    ['Voided / Cancelled Orders', report.voidedCount],
    ['Voided Value', toMoney(report.voidedMinor)],
    ['Total Orders', report.ordersCount],
    ['Paid Orders', report.paidOrdersCount],
    ['Unpaid Orders', report.unpaidOrdersCount],
    ['Unpaid Total', toMoney(report.unpaidMinor)],
    ['Average Order', toMoney(report.averageOrderMinor)],
    ['Seated Visits', report.visitsCount],
    ['Avg Visit Duration (min)', report.averageVisitDurationMin],
    [],
    ['Payment Tender Mix'],
    ['Cash', toMoney(report.cashMinor)],
    ['Card', toMoney(report.cardMinor)],
    ['QR Pay', toMoney(report.qrPayMinor)],
    ['Split', toMoney(report.splitMinor)],
    ['Stripe', toMoney(report.stripeMinor)],
    [],
    ['Service Channels'],
    ['Channel', 'Paid Orders', 'Revenue'],
    ...report.channels.map((c) => [c.type, c.ordersCount, toMoney(c.revenueMinor)]),
    [],
    ['Order Sources'],
    ['Source', 'Paid Orders', 'Revenue'],
    ...report.sources.map((s) => [s.source, s.ordersCount, toMoney(s.revenueMinor)]),
    [],
    ['Sales by Category'],
    ['Category', 'Qty Sold', 'Gross Sales'],
    ...report.categories.map((c) => [c.name, c.qty, toMoney(c.revenueMinor)]),
    [],
    ['Daily Breakdown'],
    ['Date', 'Orders', 'Paid Orders', 'Discounts', 'Net Sales', 'VAT', 'Revenue'],
    ...report.days.map((d) => [
      d.date,
      d.ordersCount,
      d.paidOrdersCount,
      toMoney(d.discountsMinor),
      toMoney(d.netMinor),
      toMoney(d.vatMinor),
      toMoney(d.revenueMinor),
    ]),
    [],
    ['Top Dishes'],
    ['Dish', 'Qty Sold', 'Gross Sales'],
    ...report.topDishes.map((d) => [d.name, d.qty, toMoney(d.revenueMinor)]),
  ];

  if (report.staffSales.length > 0) {
    rows.push(
      [],
      ['Staff Performance'],
      ['Staff', 'Role', 'Paid Orders', 'Revenue', 'Voids'],
      ...report.staffSales.map((s) => [
        s.name,
        s.role,
        s.ordersCount,
        toMoney(s.revenueMinor),
        s.voidedCount,
      ]),
    );
  }

  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const filename =
    report.period === 'custom'
      ? `${ctx.tenant.slug}-report-${report.startDate}-to-${report.endDate}.csv`
      : `${ctx.tenant.slug}-report-${report.period}-${report.endDate}.csv`;
  return { filename, csv };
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
