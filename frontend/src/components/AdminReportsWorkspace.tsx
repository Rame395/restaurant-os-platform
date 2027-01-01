'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { formatMoney, type AdminReportResponse, type ReportPeriod } from '@shabankyo/shared';

interface AdminReportsWorkspaceProps {
  reportData: AdminReportResponse | null;
  period: ReportPeriod;
  date: string;
  startDate: string;
  endDate: string;
  loading: boolean;
  onChangePeriod: (next: {
    period: ReportPeriod;
    date?: string;
    startDate?: string;
    endDate?: string;
  }) => void;
  onExportCsv: () => void;
}

const CHANNEL_LABELS: Record<'DINE_IN' | 'TAKEAWAY' | 'COLLECTION' | 'DELIVERY', string> = {
  DINE_IN: 'Dine-In',
  TAKEAWAY: 'Takeaway',
  COLLECTION: 'Collection',
  DELIVERY: 'Delivery',
};

const SOURCE_LABELS: Record<'TILL' | 'QR' | 'ONLINE', string> = {
  TILL: 'POS Till',
  QR: 'Table QR',
  ONLINE: 'Online',
};

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function getTodayYmd(timezone = 'Europe/London'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatShortDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
}

function DeltaBadge({ pct, label }: { pct: number | null; label?: string }) {
  if (pct == null) {
    return <span className="rep-delta neutral">No prior data</span>;
  }
  const positive = pct >= 0;
  return (
    <span className={`rep-delta ${positive ? 'up' : 'down'}`}>
      {positive ? '+' : ''}
      {pct}%{label ? ` ${label}` : ''}
    </span>
  );
}

export function AdminReportsWorkspace({
  reportData,
  period,
  date,
  startDate,
  endDate,
  loading,
  onChangePeriod,
  onExportCsv,
}: AdminReportsWorkspaceProps) {
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null);
  const [customFrom, setCustomFrom] = useState(() => startDate || '');
  const [customTo, setCustomTo] = useState(() => endDate || '');

  const tz = reportData?.timezone || 'Europe/London';
  const today = getTodayYmd(tz);
  const sym = reportData?.currencySymbol ?? '£';

  const applyPreset = (preset: 'today' | 'yesterday' | '7d' | '30d' | 'this_month') => {
    setSelectedBarKey(null);
    if (preset === 'today') {
      onChangePeriod({ period: 'daily', date: today });
    } else if (preset === 'yesterday') {
      onChangePeriod({ period: 'daily', date: addDaysYmd(today, -1) });
    } else if (preset === '7d') {
      onChangePeriod({ period: 'weekly', date: today });
    } else if (preset === '30d') {
      onChangePeriod({ period: 'monthly', date: today });
    } else {
      const monthStart = `${today.slice(0, 7)}-01`;
      setCustomFrom(monthStart);
      setCustomTo(today);
      onChangePeriod({ period: 'custom', startDate: monthStart, endDate: today });
    }
  };

  const chartPoints = useMemo(() => {
    if (!reportData) return [];
    if (reportData.period === 'daily' && reportData.hourlyBreakdown.length > 0) {
      const activeHours = reportData.hourlyBreakdown.filter(
        (h) => h.ordersCount > 0 || h.revenueMinor > 0,
      );
      const minH = activeHours.length > 0 ? Math.min(9, activeHours[0]!.hour) : 9;
      const maxH =
        activeHours.length > 0 ? Math.max(22, activeHours[activeHours.length - 1]!.hour) : 22;
      return reportData.hourlyBreakdown.slice(minH, maxH + 1).map((h) => ({
        key: `h-${h.hour}`,
        shortLabel: String(h.hour).padStart(2, '0'),
        fullLabel: `${h.label} (${h.ordersCount} paid)`,
        revenueMinor: h.revenueMinor,
        ordersCount: h.ordersCount,
        vatMinor: 0,
      }));
    }
    return reportData.days.map((d) => ({
      key: d.date,
      shortLabel: reportData.days.length > 14 ? d.date.slice(8, 10) : formatShortDay(d.date),
      fullLabel: `${d.date} · ${d.paidOrdersCount} paid (${d.ordersCount} total)`,
      revenueMinor: d.revenueMinor,
      ordersCount: d.paidOrdersCount,
      vatMinor: d.vatMinor,
    }));
  }, [reportData]);

  const maxChartRev = useMemo(
    () => Math.max(1, ...chartPoints.map((p) => p.revenueMinor)),
    [chartPoints],
  );

  const selectedPoint = useMemo(() => {
    if (chartPoints.length === 0) return null;
    if (selectedBarKey) {
      const found = chartPoints.find((p) => p.key === selectedBarKey);
      if (found) return found;
    }
    return (
      chartPoints.reduce<(typeof chartPoints)[number] | null>(
        (best, cur) => (!best || cur.revenueMinor > best.revenueMinor ? cur : best),
        null,
      ) ?? null
    );
  }, [chartPoints, selectedBarKey]);

  const tenderRows = useMemo(() => {
    if (!reportData) return [];
    const total = Math.max(
      1,
      reportData.cashMinor +
        reportData.cardMinor +
        reportData.qrPayMinor +
        reportData.splitMinor +
        reportData.stripeMinor,
    );
    return [
      { key: 'CASH', label: 'Cash', minor: reportData.cashMinor, color: '#15803D' },
      { key: 'CARD', label: 'Card', minor: reportData.cardMinor, color: '#18181B' },
      { key: 'QR_PAY', label: 'QR Pay', minor: reportData.qrPayMinor, color: '#1D4ED8' },
      { key: 'SPLIT', label: 'Split', minor: reportData.splitMinor, color: '#B45309' },
      { key: 'STRIPE', label: 'Stripe', minor: reportData.stripeMinor, color: '#7C3AED' },
    ].map((t) => ({
      ...t,
      pct: Math.round((t.minor / total) * 100),
    }));
  }, [reportData]);

  const totalTenderMinor = useMemo(
    () => tenderRows.reduce((s, r) => s + r.minor, 0),
    [tenderRows],
  );

  const dayTotals = useMemo(() => {
    if (!reportData) return { orders: 0, paid: 0, discounts: 0, net: 0, vat: 0, rev: 0 };
    return reportData.days.reduce(
      (acc, d) => ({
        orders: acc.orders + d.ordersCount,
        paid: acc.paid + d.paidOrdersCount,
        discounts: acc.discounts + d.discountsMinor,
        net: acc.net + d.netMinor,
        vat: acc.vat + d.vatMinor,
        rev: acc.rev + d.revenueMinor,
      }),
      { orders: 0, paid: 0, discounts: 0, net: 0, vat: 0, rev: 0 },
    );
  }, [reportData]);

  return (
    <div className="grid gap-5" data-testid="admin-reports">
      {/* Print-only A4 Header */}
      {reportData && (
        <div className="rep-print-only">
          <div>
            <h1 className="font-serif text-[22px] font-bold">
              {reportData.restaurantName || 'Restaurant'} — Financial Sales Report
            </h1>
            <p className="text-[12px] text-[#52525B]">
              Period: {reportData.period.toUpperCase()} ({reportData.startDate} to{' '}
              {reportData.endDate}) · Timezone: {reportData.timezone}
              {reportData.vatNumber ? ` · VAT No: ${reportData.vatNumber}` : ''}
            </p>
          </div>
          <div className="text-right text-[11px] text-[#52525B]">
            Generated {new Date().toLocaleString('en-GB', { timeZone: reportData.timezone })}
          </div>
        </div>
      )}

      {/* Control Toolbar */}
      <div className="panel grid gap-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="h3" style={{ marginBottom: 2 }}>
              Sales &amp; Accountant Reports
            </h2>
            <p className="text-[13px] text-stone">
              {reportData
                ? `${reportData.startDate} to ${reportData.endDate} · ${reportData.timezone}${
                    reportData.vatNumber ? ` · VAT ${reportData.vatNumber}` : ''
                  }`
                : 'Select a reporting period to view sales, tax, category mix, and exports.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link href="/sales" className="btn ghost sm">
              Daily Till Console (/sales) ↗
            </Link>
            <button
              type="button"
              className="btn ghost sm"
              disabled={!reportData}
              onClick={() => window.print()}
            >
              Print / Save PDF
            </button>
            <button
              type="button"
              className="btn sm"
              data-testid="export-csv-btn"
              disabled={!reportData}
              onClick={onExportCsv}
            >
              Export CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E4E4E7]">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="seg sm" style={{ width: 'auto' }} role="group" aria-label="Report period">
              {(
                [
                  ['daily', 'Daily'],
                  ['weekly', 'Weekly'],
                  ['monthly', 'Monthly'],
                  ['custom', 'Custom'],
                ] as Array<[ReportPeriod, string]>
              ).map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  className={period === p ? 'active' : ''}
                  onClick={() => {
                    setSelectedBarKey(null);
                    if (p === 'custom') {
                      const nextFrom = customFrom || startDate || addDaysYmd(today, -6);
                      const nextTo = customTo || endDate || today;
                      setCustomFrom(nextFrom);
                      setCustomTo(nextTo);
                      onChangePeriod({ period: 'custom', startDate: nextFrom, endDate: nextTo });
                    } else {
                      onChangePeriod({ period: p, date: date || today });
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {period === 'custom' ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="inp"
                  type="date"
                  aria-label="Start date"
                  value={customFrom || startDate}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  style={{ width: 150 }}
                />
                <span className="text-[13px] text-stone">to</span>
                <input
                  className="inp"
                  type="date"
                  aria-label="End date"
                  value={customTo || endDate}
                  onChange={(e) => setCustomTo(e.target.value)}
                  style={{ width: 150 }}
                />
                <button
                  type="button"
                  className="btn sm"
                  disabled={loading}
                  onClick={() =>
                    onChangePeriod({
                      period: 'custom',
                      startDate: customFrom || startDate,
                      endDate: customTo || endDate,
                    })
                  }
                >
                  Apply Range
                </button>
              </div>
            ) : (
              <input
                className="inp"
                type="date"
                aria-label="Report end date"
                value={date}
                onChange={(e) => {
                  setSelectedBarKey(null);
                  onChangePeriod({ period, date: e.target.value });
                }}
                style={{ width: 155 }}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['7d', 'Last 7d'],
                ['30d', 'Last 30d'],
                ['this_month', 'This Month'],
              ] as const
            ).map(([presetKey, label]) => (
              <button
                key={presetKey}
                type="button"
                className="mini"
                disabled={loading}
                onClick={() => applyPreset(presetKey)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {reportData && (
        <>
          {/* Section 1: Executive KPI Cards */}
          <div className="admin-kpi-strip">
            <div className="admin-kpi-card">
              <small>Paid Revenue ({reportData.period})</small>
              <b className="num">{formatMoney(reportData.revenueMinor, sym)}</b>
              <div className="mt-1">
                <DeltaBadge
                  pct={reportData.previousPeriod?.revenueDeltaPct ?? null}
                  label="vs prior"
                />
              </div>
            </div>

            <div className="admin-kpi-card">
              <small>Net Sales (ex-VAT)</small>
              <b className="num">{formatMoney(reportData.netSalesMinor, sym)}</b>
              <small className="mt-1">VAT: {formatMoney(reportData.vatMinor, sym)}</small>
            </div>

            <div className="admin-kpi-card">
              <small>Paid / Total Orders</small>
              <b className="num">
                {reportData.paidOrdersCount} / {reportData.ordersCount}
              </b>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <small>Avg {formatMoney(reportData.averageOrderMinor, sym)}</small>
                <DeltaBadge pct={reportData.previousPeriod?.ordersDeltaPct ?? null} />
              </div>
            </div>

            <div className="admin-kpi-card">
              <small>Unpaid / Open Bills</small>
              <b
                className="num"
                style={{ color: reportData.unpaidMinor > 0 ? 'var(--res)' : '#18181B' }}
              >
                {formatMoney(reportData.unpaidMinor, sym)}
              </b>
              <small className="mt-1">
                {reportData.unpaidOrdersCount} open · Discounts{' '}
                {formatMoney(reportData.discountsMinor, sym)}
              </small>
            </div>

            <div className="admin-kpi-card">
              <small>Refunds &amp; Voids</small>
              <b
                className="num"
                style={{
                  color:
                    reportData.refundsMinor > 0 || reportData.voidedCount > 0
                      ? 'var(--crimson)'
                      : '#18181B',
                }}
              >
                {formatMoney(reportData.refundsMinor, sym)}
              </b>
              <small className="mt-1">
                {reportData.refundsCount} refunds · {reportData.voidedCount} voids ·{' '}
                {reportData.visitsCount} seated ({reportData.averageVisitDurationMin}m)
              </small>
            </div>
          </div>

          {/* Section 2: Visual Revenue Chart + Financial P&L & Tax Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-5 items-start">
            <div className="panel grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="h3">
                    {reportData.period === 'daily'
                      ? `Hourly Revenue (${reportData.endDate})`
                      : `Daily Revenue Trend (${reportData.days.length} days)`}
                  </h3>
                  <p className="text-[12.5px] text-stone">
                    {selectedPoint
                      ? `${selectedPoint.fullLabel} — ${formatMoney(selectedPoint.revenueMinor, sym)}`
                      : 'Click any bar to inspect exact period figures.'}
                  </p>
                </div>
                {reportData.previousPeriod && (
                  <span className="text-[12px] text-stone">
                    Prior ({reportData.previousPeriod.startDate} → {reportData.previousPeriod.endDate}
                    ): <b className="text-ink">{formatMoney(reportData.previousPeriod.revenueMinor, sym)}</b>
                  </span>
                )}
              </div>

              <div
                className="rep-chart"
                role="img"
                aria-label="Revenue distribution chart"
              >
                {chartPoints.map((pt) => {
                  const heightPct =
                    pt.revenueMinor > 0
                      ? Math.max(8, Math.round((pt.revenueMinor / maxChartRev) * 100))
                      : 3;
                  const isSelected = selectedPoint?.key === pt.key && pt.revenueMinor > 0;
                  return (
                    <button
                      key={pt.key}
                      type="button"
                      className={`rep-bar-col ${isSelected ? 'active' : ''}`}
                      onClick={() => setSelectedBarKey(pt.key)}
                      title={`${pt.fullLabel}: ${formatMoney(pt.revenueMinor, sym)}`}
                    >
                      <div className="rep-bar-track">
                        <span
                          className={`rep-bar-fill ${pt.revenueMinor === 0 ? 'empty' : ''}`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <small className="num">{pt.shortLabel}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="panel grid gap-2.5">
              <h3 className="h3">Financial &amp; Tax Summary (P&amp;L)</h3>
              <div className="grid">
                <div className="rep-pnl-row">
                  <span>Gross Sales (Dish Subtotal)</span>
                  <b className="num">{formatMoney(reportData.grossSalesMinor, sym)}</b>
                </div>
                <div className="rep-pnl-row">
                  <span>Less: Discounts &amp; Promos</span>
                  <b className="num text-res">
                    −{formatMoney(reportData.discountsMinor, sym)}
                  </b>
                </div>
                <div className="rep-pnl-row">
                  <span>Plus: Service Charge</span>
                  <b className="num">+{formatMoney(reportData.serviceChargeMinor, sym)}</b>
                </div>
                <div className="rep-pnl-row total">
                  <span>Total Paid Revenue (Gross Collected)</span>
                  <b className="num">{formatMoney(reportData.revenueMinor, sym)}</b>
                </div>
                <div className="rep-pnl-row">
                  <span>Net Sales (ex-VAT)</span>
                  <b className="num">{formatMoney(reportData.netSalesMinor, sym)}</b>
                </div>
                <div className="rep-pnl-row">
                  <span>VAT Payable Included</span>
                  <b className="num">{formatMoney(reportData.vatMinor, sym)}</b>
                </div>
                <div className="rep-pnl-row">
                  <span>Refunds Issued ({reportData.refundsCount})</span>
                  <b className="num text-crimson">
                    {formatMoney(reportData.refundsMinor, sym)}
                  </b>
                </div>
                <div className="rep-pnl-row">
                  <span>Voided / Cancelled Orders ({reportData.voidedCount})</span>
                  <b className="num text-stone">
                    {formatMoney(reportData.voidedMinor, sym)}
                  </b>
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Payment Tender Mix + Channels & Order Sources */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <div className="panel grid gap-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="h3">Payment Tender Breakdown</h3>
                <span className="text-[12.5px] font-semibold text-stone num">
                  Total {formatMoney(totalTenderMinor, sym)}
                </span>
              </div>

              <div className="rep-tender-bar" aria-hidden="true">
                {totalTenderMinor === 0 ? (
                  <span style={{ width: '100%', background: '#E4E4E7' }} />
                ) : (
                  tenderRows
                    .filter((t) => t.minor > 0)
                    .map((t) => (
                      <span
                        key={t.key}
                        style={{
                          width: `${(t.minor / totalTenderMinor) * 100}%`,
                          background: t.color,
                        }}
                        title={`${t.label}: ${formatMoney(t.minor, sym)} (${t.pct}%)`}
                      />
                    ))
                )}
              </div>

              <table className="hist">
                <thead>
                  <tr>
                    <th>Method</th>
                    <th className="r">Share</th>
                    <th className="r">Collected</th>
                  </tr>
                </thead>
                <tbody>
                  {tenderRows.map((t) => (
                    <tr key={t.key}>
                      <td>
                        <span className="inline-flex items-center gap-2 font-semibold">
                          <span
                            className="w-2.5 h-2.5 rounded-full inline-block"
                            style={{ background: t.color }}
                          />
                          {t.label}
                        </span>
                      </td>
                      <td className="r num text-stone">{t.pct}%</td>
                      <td className="r num font-semibold">
                        {formatMoney(t.minor, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="panel grid gap-4">
              <div>
                <h3 className="h3 mb-2">Service Channels</h3>
                <div className="grid gap-2.5">
                  {reportData.channels.map((ch) => {
                    const pct =
                      reportData.revenueMinor > 0
                        ? Math.round((ch.revenueMinor / reportData.revenueMinor) * 100)
                        : 0;
                    return (
                      <div key={ch.type} className="grid gap-1">
                        <div className="flex items-center justify-between text-[13px]">
                          <span className="font-semibold">
                            {CHANNEL_LABELS[ch.type]}{' '}
                            <small className="text-stone font-normal">
                              ({ch.ordersCount} orders)
                            </small>
                          </span>
                          <span className="num font-semibold">
                            {formatMoney(ch.revenueMinor, sym)}{' '}
                            <small className="text-stone font-normal">({pct}%)</small>
                          </span>
                        </div>
                        <div className="rep-share-track">
                          <span style={{ width: `${pct}%`, background: '#18181B' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-[#E4E4E7]">
                <h3 className="h3 mb-2">Order Sources</h3>
                <div className="grid grid-cols-3 gap-2.5">
                  {reportData.sources.map((src) => (
                    <div key={src.source} className="admin-subpanel">
                      <small className="text-[11.5px] font-medium text-stone block">
                        {SOURCE_LABELS[src.source]}
                      </small>
                      <b className="text-[16px] num block mt-0.5">
                        {formatMoney(src.revenueMinor, sym)}
                      </b>
                      <small className="text-[11.5px] text-stone num">
                        {src.ordersCount} paid orders
                      </small>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: Sales by Category + Top Selling Dishes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <div className="panel grid gap-3">
              <h3 className="h3">Sales by Menu Category</h3>
              {reportData.categories.length === 0 ? (
                <p className="tk-empty py-4">No paid category sales in this window.</p>
              ) : (
                <div className="grid gap-3">
                  {reportData.categories.map((cat) => {
                    const maxCatRev = Math.max(1, reportData.categories[0]?.revenueMinor ?? 1);
                    const barPct = Math.round((cat.revenueMinor / maxCatRev) * 100);
                    return (
                      <div key={cat.name} className="grid gap-1">
                        <div className="flex items-center justify-between text-[13.5px]">
                          <span className="font-semibold">
                            {cat.name}{' '}
                            <small className="text-stone font-normal">({cat.qty} sold)</small>
                          </span>
                          <b className="num">{formatMoney(cat.revenueMinor, sym)}</b>
                        </div>
                        <div className="rep-share-track">
                          <span style={{ width: `${barPct}%`, background: 'var(--crimson)' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="panel grid gap-3">
              <h3 className="h3">Top Selling Dishes ({reportData.topDishes.length})</h3>
              <table className="hist">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Dish</th>
                    <th className="r">Qty</th>
                    <th className="r">Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.topDishes.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="tk-empty">
                        No paid dish sales in this window.
                      </td>
                    </tr>
                  ) : (
                    reportData.topDishes.map((d, idx) => (
                      <tr key={d.name}>
                        <td className="num text-stone">{idx + 1}</td>
                        <td>
                          <b>{d.name}</b>
                        </td>
                        <td className="r num">{d.qty}</td>
                        <td className="r num font-semibold">
                          {formatMoney(d.revenueMinor, sym)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 5: Day-by-Day Ledger & Staff Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-5 items-start">
            <div className="panel grid gap-3" style={{ overflowX: 'auto' }}>
              <h3 className="h3">Day breakdown ({reportData.days.length} days)</h3>
              <table className="hist">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="r">Orders</th>
                    <th className="r">Paid</th>
                    <th className="r">Discounts</th>
                    <th className="r">Net (ex-VAT)</th>
                    <th className="r">VAT</th>
                    <th className="r">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.days.map((d) => (
                    <tr key={d.date}>
                      <td>
                        <b className="num">{d.date}</b>
                      </td>
                      <td className="r num">{d.ordersCount}</td>
                      <td className="r num">{d.paidOrdersCount}</td>
                      <td className="r num text-stone">
                        {formatMoney(d.discountsMinor, sym)}
                      </td>
                      <td className="r num">{formatMoney(d.netMinor, sym)}</td>
                      <td className="r num text-stone">{formatMoney(d.vatMinor, sym)}</td>
                      <td className="r num font-semibold">
                        {formatMoney(d.revenueMinor, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {reportData.days.length > 1 && (
                  <tfoot>
                    <tr className="border-t-2 border-[#18181B]">
                      <td>
                        <b>Total</b>
                      </td>
                      <td className="r num">
                        <b>{dayTotals.orders}</b>
                      </td>
                      <td className="r num">
                        <b>{dayTotals.paid}</b>
                      </td>
                      <td className="r num">
                        <b>{formatMoney(dayTotals.discounts, sym)}</b>
                      </td>
                      <td className="r num">
                        <b>{formatMoney(dayTotals.net, sym)}</b>
                      </td>
                      <td className="r num">
                        <b>{formatMoney(dayTotals.vat, sym)}</b>
                      </td>
                      <td className="r num">
                        <b>{formatMoney(dayTotals.rev, sym)}</b>
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <div className="panel grid gap-3" style={{ overflowX: 'auto' }}>
              <h3 className="h3">Staff Sales Performance</h3>
              {reportData.staffSales.length === 0 ? (
                <p className="tk-empty py-4">
                  No staff-attributed till orders in this window (online/QR orders have no staff
                  cashier).
                </p>
              ) : (
                <table className="hist">
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th>Role</th>
                      <th className="r">Paid</th>
                      <th className="r">Voids</th>
                      <th className="r">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.staffSales.map((s) => (
                      <tr key={s.staffId}>
                        <td>
                          <b>{s.name}</b>
                        </td>
                        <td>
                          <span className="k-st">{s.role}</span>
                        </td>
                        <td className="r num">{s.ordersCount}</td>
                        <td
                          className="r num"
                          style={{ color: s.voidedCount > 0 ? 'var(--crimson)' : 'var(--stone)' }}
                        >
                          {s.voidedCount}
                        </td>
                        <td className="r num font-semibold">
                          {formatMoney(s.revenueMinor, sym)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
