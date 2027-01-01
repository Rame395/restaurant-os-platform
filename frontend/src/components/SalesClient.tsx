'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AuthSessionResponseSchema,
  CashShiftStatusResponseSchema,
  DailySalesSummaryResponseSchema,
  formatMoney,
  getDefaultLandingRoute,
  PublicSettingsResponseSchema,
  ReceiptResponseSchema,
  resolveEffectivePermissions,
  SettlePaymentResponseSchema,
  type AuthUser,
  type CashDrawerShiftView,
  type CashShiftStatusResponse,
  type DailySalesSummaryResponse,
  type PublicSettingsResponse,
  type ReceiptResponse,
  type StaffOrderView,
} from '@shabankyo/shared';
import { Icon } from '@/components/Icon';
import { SalesShiftDrawerPanel } from '@/components/SalesShiftDrawerPanel';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/env';
import { connectRealtimeStream } from '@/lib/realtime';

type SalesTab = 'overview' | 'drawer' | 'analytics' | 'audit';
type OrderFilterKey = 'all' | 'paid' | 'unpaid' | 'cash' | 'card' | 'qr_pay' | 'split' | 'online';
type OrderSortKey = 'newest' | 'highest' | 'unpaid_first';
type QuickSettleMethod = 'CARD' | 'CASH' | 'QR_PAY';

interface RefundTargetState {
  orderId: string;
  orderNumber: number;
  paymentId: string;
  amountMinor: number;
  method: string;
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + deltaDays)).toISOString().slice(0, 10);
}

function formatReadableDate(ymd: string, timeZone: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone,
  });
}

export function SalesClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<PublicSettingsResponse | null>(null);
  const [summary, setSummary] = useState<DailySalesSummaryResponse | null>(null);
  const [shiftStatus, setShiftStatus] = useState<CashShiftStatusResponse | null>(null);
  const [selectedDate, setSelectedDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<SalesTab>('overview');

  // Overview & Ledger filters
  const [orderFilter, setOrderFilter] = useState<OrderFilterKey>('all');
  const [orderSort, setOrderSort] = useState<OrderSortKey>('newest');
  const [orderSearch, setOrderSearch] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  // Analytics hourly selection
  const [selectedHour, setSelectedHour] = useState<number | null>(null);

  // Quick Settle modal
  const [settleTarget, setSettleTarget] = useState<StaffOrderView | null>(null);
  const [settleMethod, setSettleMethod] = useState<QuickSettleMethod>('CARD');
  const [settleTenderedPounds, setSettleTenderedPounds] = useState('');
  const [settling, setSettling] = useState(false);
  const [settleErr, setSettleErr] = useState<string | null>(null);

  // Modals
  const [xReadOpen, setXReadOpen] = useState(false);
  const [zReadShift, setZReadShift] = useState<CashDrawerShiftView | null>(null);
  const [receiptData, setReceiptData] = useState<ReceiptResponse | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundTargetState | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundPin, setRefundPin] = useState('');
  const [refundErr, setRefundErr] = useState<string | null>(null);

  // Toast
  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastOn(false), 2600);
  }, []);

  const todayYmd = useMemo(() => {
    const tz = settings?.timezone ?? 'Europe/London';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }, [settings?.timezone]);

  const loadSales = useCallback(
    async (dateOverride?: string) => {
      setLoading(true);
      try {
        const query =
          dateOverride && /^\d{4}-\d{2}-\d{2}$/.test(dateOverride)
            ? `?date=${encodeURIComponent(dateOverride)}`
            : '';
        const [salesRes, shiftRes] = await Promise.all([
          apiFetch(`/api/v1/sales/daily${query}`, {
            schema: DailySalesSummaryResponseSchema,
          }),
          apiFetch('/api/v1/shifts/current', {
            schema: CashShiftStatusResponseSchema,
          }).catch(() => null),
        ]);
        setSummary(salesRes);
        setSelectedDate(salesRes.date);
        if (shiftRes) setShiftStatus(shiftRes);
      } catch (err) {
        toast(err instanceof ApiClientError ? err.message : 'Unable to load daily sales');
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch('/api/v1/auth/session', { schema: AuthSessionResponseSchema }),
      apiFetch('/api/v1/settings/public', { schema: PublicSettingsResponseSchema }),
    ])
      .then(async ([authRes, setRes]) => {
        if (!active) return;
        if (!authRes.user) {
          router.replace('/staff/login');
          return;
        }
        const perms =
          authRes.user.permissions && authRes.user.permissions.length > 0
            ? authRes.user.permissions
            : resolveEffectivePermissions(authRes.user.role);
        if (authRes.user.role !== 'OWNER' && !perms.includes('SALES_XREAD')) {
          router.replace(getDefaultLandingRoute(perms));
          return;
        }
        setUser(authRes.user);
        setSettings(setRes);
        await loadSales();
      })
      .catch(() => {
        if (active) router.replace('/staff/login');
      });
    return () => {
      active = false;
    };
  }, [router, loadSales]);

  // Live SSE updates when viewing today's business date
  useEffect(() => {
    if (!user) return;
    return connectRealtimeStream(['kitchen', 'floor', 'pos'], {
      onEvent: () => {
        if (!selectedDate || selectedDate === todayYmd) {
          void loadSales(selectedDate || undefined);
        }
      },
    });
  }, [user, selectedDate, todayYmd, loadSales]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setXReadOpen(false);
        setZReadShift(null);
        setReceiptData(null);
        setRefundTarget(null);
        setSettleTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const filteredOrders = useMemo(() => {
    if (!summary) return [];
    const filtered = summary.orders.filter((o) => {
      if (orderFilter === 'paid' && !o.isPaid) return false;
      if (orderFilter === 'unpaid' && o.isPaid) return false;
      if (
        orderFilter === 'cash' &&
        !o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CASH')
      ) {
        return false;
      }
      if (
        orderFilter === 'card' &&
        !o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CARD')
      ) {
        return false;
      }
      if (
        orderFilter === 'qr_pay' &&
        !o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'QR_PAY')
      ) {
        return false;
      }
      if (
        orderFilter === 'split' &&
        !o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'SPLIT')
      ) {
        return false;
      }
      if (orderFilter === 'online' && o.source !== 'ONLINE' && o.source !== 'QR') return false;

      const q = orderSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        `#${o.orderNumber}`.toLowerCase().includes(q) ||
        String(o.orderNumber).includes(q) ||
        (o.tableNumber != null && `t${o.tableNumber}`.includes(q)) ||
        (o.guestInitial && o.guestInitial.toLowerCase().includes(q)) ||
        o.type.toLowerCase().includes(q) ||
        o.lines.some((l) => l.name.toLowerCase().includes(q)) ||
        o.payments.some((p) => p.method.toLowerCase().includes(q))
      );
    });

    const sorted = [...filtered];
    if (orderSort === 'highest') {
      sorted.sort((a, b) => b.totalMinor - a.totalMinor || b.orderNumber - a.orderNumber);
    } else if (orderSort === 'unpaid_first') {
      sorted.sort(
        (a, b) =>
          Number(a.isPaid) - Number(b.isPaid) ||
          new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
      );
    }
    return sorted;
  }, [summary, orderFilter, orderSort, orderSearch]);

  const refundedOrders = useMemo(() => {
    if (!summary) return [];
    const seen = new Set<string>();
    const list: StaffOrderView[] = [];
    for (const o of [...summary.orders, ...summary.voidedOrders]) {
      if (seen.has(o.id)) continue;
      if (o.payments.some((p) => p.status === 'REFUNDED')) {
        seen.add(o.id);
        list.push(o);
      }
    }
    return list;
  }, [summary]);

  const hourlyChart = useMemo(() => {
    const buckets = summary?.hourlyBreakdown ?? [];
    if (buckets.length === 0) {
      return {
        visible: [] as DailySalesSummaryResponse['hourlyBreakdown'],
        maxRev: 1,
        peak: null as DailySalesSummaryResponse['hourlyBreakdown'][number] | null,
      };
    }
    const active = buckets.filter((b) => b.ordersCount > 0 || b.revenueMinor > 0);
    const startH = active.length > 0 ? Math.min(10, active[0]!.hour) : 10;
    const endH = active.length > 0 ? Math.max(22, active[active.length - 1]!.hour) : 22;
    const visible = buckets.slice(startH, endH + 1);
    const maxRev = Math.max(1, ...visible.map((b) => b.revenueMinor));
    const peak =
      visible.reduce<DailySalesSummaryResponse['hourlyBreakdown'][number] | null>((best, b) => {
        if (!best || b.revenueMinor > best.revenueMinor) return b;
        return best;
      }, null) ?? null;
    return { visible, maxRev, peak: peak && peak.revenueMinor > 0 ? peak : null };
  }, [summary]);

  const openOrderReceipt = async (orderId: string) => {
    try {
      const receipt = await apiFetch(`/api/v1/orders/${orderId}/receipt`, {
        schema: ReceiptResponseSchema,
      });
      setReceiptData(receipt);
    } catch {
      toast('Unable to load order receipt');
    }
  };

  const openQuickSettle = (order: StaffOrderView) => {
    const paidAlready = order.payments
      .filter((p) => p.status === 'SUCCEEDED')
      .reduce((s, p) => s + p.amountMinor, 0);
    const remaining = Math.max(0, order.totalMinor - paidAlready);
    setSettleTarget(order);
    setSettleMethod('CARD');
    setSettleTenderedPounds((remaining / 100).toFixed(2));
    setSettleErr(null);
  };

  const submitQuickSettle = async () => {
    if (!settleTarget) return;
    setSettleErr(null);
    const paidAlready = settleTarget.payments
      .filter((p) => p.status === 'SUCCEEDED')
      .reduce((s, p) => s + p.amountMinor, 0);
    const remainingMinor = Math.max(0, settleTarget.totalMinor - paidAlready);
    if (remainingMinor <= 0) {
      setSettleTarget(null);
      return;
    }

    let tenderedMinor: number | undefined;
    if (settleMethod === 'CASH') {
      const parsed = Math.round((parseFloat(settleTenderedPounds) || 0) * 100);
      if (parsed < remainingMinor) {
        setSettleErr('Cash tendered must cover the remaining balance.');
        return;
      }
      tenderedMinor = parsed;
    }

    setSettling(true);
    try {
      const settled = await apiFetch(`/api/v1/orders/${settleTarget.id}/pay`, {
        method: 'POST',
        body: {
          method: settleMethod,
          amountMinor: remainingMinor,
          tenderedMinor,
          expectedVersion: settleTarget.version,
        },
        schema: SettlePaymentResponseSchema,
      });
      toast(
        settled.freedTableNumber
          ? `Paid #${settled.order.orderNumber} · Table ${settled.freedTableNumber} freed`
          : `Paid #${settled.order.orderNumber}`,
      );
      setSettleTarget(null);
      await loadSales(selectedDate || undefined);
    } catch (err) {
      setSettleErr(err instanceof ApiClientError ? err.message : 'Unable to settle payment');
    } finally {
      setSettling(false);
    }
  };

  const downloadCsv = async () => {
    if (!summary) return;
    try {
      const res = await fetch(
        `${getPublicApiUrl()}/api/v1/sales/daily/csv?date=${encodeURIComponent(summary.date)}`,
        { credentials: 'include' },
      );
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `daily-sales-${summary.date}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast(`Exported daily-sales-${summary.date}.csv`);
    } catch {
      toast('Unable to export CSV');
    }
  };

  const submitRefund = async () => {
    if (!refundTarget) return;
    setRefundErr(null);
    try {
      await apiFetch(`/api/v1/orders/${refundTarget.orderId}/refund`, {
        method: 'POST',
        body: {
          paymentId: refundTarget.paymentId,
          reason: refundReason,
          managerPin: refundPin,
        },
      });
      toast(`Refunded payment on #${refundTarget.orderNumber}`);
      setRefundTarget(null);
      setRefundReason('');
      setRefundPin('');
      await loadSales(selectedDate || undefined);
    } catch (err) {
      setRefundErr(err instanceof ApiClientError ? err.message : 'Unable to process refund');
    }
  };

  if (!user || !settings) {
    return (
      <div className="admin-shell min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading sales ledger…
      </div>
    );
  }

  const sym = summary?.currencySymbol ?? settings.currencySymbol;
  const tz = summary?.timezone ?? settings.timezone;
  const activeDate = summary?.date ?? (selectedDate || todayYmd);
  const isToday = activeDate === todayYmd;
  const yesterdayYmd = shiftYmd(todayYmd, -1);
  const userPerms =
    user.permissions && user.permissions.length > 0
      ? user.permissions
      : resolveEffectivePermissions(user.role);
  const canCloseShift = user.role === 'OWNER' || userPerms.includes('SALES_XREAD');
  const canOpenReports =
    user.role === 'OWNER' || userPerms.includes('ADMIN_REPORTS_FEEDBACK');

  const vatRateLabel = summary
    ? `${(summary.vatRateBp / 100).toFixed(summary.vatRateBp % 100 ? 1 : 0)}% ${summary.pricesIncludeVat ? 'incl.' : 'excl.'}`
    : '';
  const settledPct =
    summary && summary.ordersCount > 0
      ? Math.round((summary.paidOrdersCount / summary.ordersCount) * 100)
      : 0;
  const auditIssueCount = (summary?.refundedCount ?? 0) + (summary?.voidedCount ?? 0);

  const methodStyles: Record<string, { bar: string; label: string }> = {
    CASH: { bar: 'bg-ok', label: 'Cash' },
    CARD: { bar: 'bg-ink', label: 'Card' },
    QR_PAY: { bar: 'bg-ready', label: 'QR Pay' },
    SPLIT: { bar: 'bg-res', label: 'Split' },
    STRIPE: { bar: 'bg-crimson', label: 'Stripe' },
  };

  const activeHourBucket =
    selectedHour != null
      ? (hourlyChart.visible.find((h) => h.hour === selectedHour) ?? null)
      : hourlyChart.peak;

  const settlePaidAlready = settleTarget
    ? settleTarget.payments
        .filter((p) => p.status === 'SUCCEEDED')
        .reduce((s, p) => s + p.amountMinor, 0)
    : 0;
  const settleRemainingMinor = settleTarget
    ? Math.max(0, settleTarget.totalMinor - settlePaidAlready)
    : 0;
  const settleTenderedMinor = Math.max(
    0,
    Math.round((parseFloat(settleTenderedPounds) || 0) * 100),
  );
  const settleChangeMinor = Math.max(0, settleTenderedMinor - settleRemainingMinor);

  const qrPayEnabled = settings.qrPayEnabled !== false;
  const lastClosedShift = shiftStatus?.recentClosed[0] ?? null;

  return (
    <div
      className="admin-shell min-h-screen bg-linen flex flex-col"
      data-testid="sales-page"
    >
      <StaffBar user={user} />

      <main className="admin-wrap">
        {/* Page Header & Date Control Toolbar */}
        <section className="panel flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="h3" style={{ margin: 0 }}>
                Daily Sales &amp; Shift Close
              </h1>
              <span className={`stf-badge ${isToday ? 'is-ops' : 'is-none'}`}>
                {isToday ? 'Live Today' : 'Historical'}
              </span>
              {loading && (
                <span className="text-[12px] font-semibold text-stone">Refreshing…</span>
              )}
            </div>
            <p className="text-[13px] text-stone">
              {formatReadableDate(activeDate, tz)} · {summary?.restaurantName || settings.name} (
              {tz})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex flex-wrap items-center gap-1.5 bg-canvas border border-line rounded-[8px] p-1">
              <button
                type="button"
                className="mini"
                disabled={loading}
                onClick={() => void loadSales(shiftYmd(activeDate, -1))}
              >
                ‹ Prev
              </button>
              <input
                type="date"
                className="inp"
                style={{ height: 32, width: 'auto', fontSize: 13 }}
                value={activeDate}
                max={todayYmd}
                aria-label="Business date"
                onChange={(e) => {
                  if (e.target.value) void loadSales(e.target.value);
                }}
              />
              <button
                type="button"
                className="mini"
                disabled={loading || activeDate >= todayYmd}
                onClick={() => void loadSales(shiftYmd(activeDate, 1))}
              >
                Next ›
              </button>
              {activeDate !== yesterdayYmd && (
                <button
                  type="button"
                  className="mini"
                  disabled={loading}
                  onClick={() => void loadSales(yesterdayYmd)}
                >
                  Yesterday
                </button>
              )}
              {!isToday && (
                <button
                  type="button"
                  className="btn dark sm"
                  style={{ height: 32 }}
                  disabled={loading}
                  onClick={() => void loadSales(todayYmd)}
                >
                  Today
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="mini"
                disabled={loading}
                onClick={() => void loadSales(activeDate)}
              >
                Refresh
              </button>
              <button
                type="button"
                className="btn ghost sm"
                disabled={!summary}
                onClick={() => setXReadOpen(true)}
              >
                <Icon name="print" className="w-4 h-4" />
                <span>Print X-Read</span>
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={!summary}
                onClick={() => void downloadCsv()}
              >
                Export CSV
              </button>
              {canOpenReports && (
                <Link href="/admin" className="btn ghost sm">
                  Multi-Day Reports ↗
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Live Cash Drawer / Shift Status Bar */}
        {shiftStatus && (
          <section
            className={`sls-shift-bar ${shiftStatus.activeShift ? 'is-open' : 'is-closed'}`}
            aria-label="Cash drawer status"
          >
            {shiftStatus.activeShift ? (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                  <span className="font-bold text-[#15803D]">
                    ● Cash Drawer Open
                  </span>
                  <span className="text-stone">
                    Since{' '}
                    {new Date(shiftStatus.activeShift.openedAt).toLocaleTimeString('en-GB', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: tz,
                    })}
                  </span>
                  <span className="num text-ink">
                    Float:{' '}
                    <b>
                      {formatMoney(
                        shiftStatus.activeShift.openingFloatMinor,
                        shiftStatus.currencySymbol,
                      )}
                    </b>
                  </span>
                  <span className="num text-ink">
                    Cash Sales:{' '}
                    <b>
                      {formatMoney(
                        shiftStatus.liveCashSalesMinor,
                        shiftStatus.currencySymbol,
                      )}
                    </b>
                  </span>
                  <span className="num text-[#166534]">
                    Expected Cash:{' '}
                    <b>
                      {formatMoney(
                        shiftStatus.liveExpectedCashMinor,
                        shiftStatus.currencySymbol,
                      )}
                    </b>
                  </span>
                </div>
                <button
                  type="button"
                  className="btn dark sm"
                  onClick={() => setActiveTab('drawer')}
                >
                  Close Shift (Z-Read)
                </button>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                  <span className="font-bold text-ink">No cash drawer shift open</span>
                  {lastClosedShift && (
                    <span className="text-stone num">
                      Last Z-Read:{' '}
                      {lastClosedShift.closedAt
                        ? new Date(lastClosedShift.closedAt).toLocaleString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZone: tz,
                          })
                        : 'Closed'}{' '}
                      (Variance:{' '}
                      {(lastClosedShift.varianceMinor ?? 0) > 0 ? '+' : ''}
                      {formatMoney(
                        lastClosedShift.varianceMinor ?? 0,
                        shiftStatus.currencySymbol,
                      )}
                      )
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => setActiveTab('drawer')}
                >
                  Open Cash Drawer
                </button>
              </>
            )}
          </section>
        )}

        {!summary ? (
          <div className="panel p-10 text-center text-stone font-semibold">
            Loading daily financial report…
          </div>
        ) : (
          <>
            {/* 4 Hero Financial KPI Cards */}
            <section className="sls-kpi-grid">
              <div
                className="sls-kpi-card"
                style={{ borderTopColor: '#15803D' }}
              >
                <span className="text-[11px] font-bold tracking-[0.08em] uppercase text-stone">
                  Total Collected
                </span>
                <b className="font-serif text-[32px] leading-tight font-semibold num text-ink">
                  {formatMoney(summary.revenueMinor, sym)}
                </b>
                <span className="text-[12.5px] text-stone">
                  {summary.paidOrdersCount} paid of {summary.ordersCount} active · {settledPct}%
                  settled
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('overview');
                  setOrderFilter('unpaid');
                }}
                className="sls-kpi-card"
                style={{ borderTopColor: '#B45309' }}
              >
                <span className="text-[11px] font-bold tracking-[0.08em] uppercase text-stone">
                  Unpaid Open Balance ({summary.unpaidOrdersCount})
                </span>
                <b className="font-serif text-[32px] leading-tight font-semibold num text-ink">
                  {formatMoney(summary.unpaidMinor, sym)}
                </b>
                <span className="text-[12.5px] text-res font-semibold">
                  {summary.unpaidOrdersCount > 0
                    ? 'Click to filter & settle unpaid bills'
                    : 'All active bills settled'}
                </span>
              </button>

              <div
                className="sls-kpi-card"
                style={{ borderTopColor: '#18181B' }}
              >
                <span className="text-[11px] font-bold tracking-[0.08em] uppercase text-stone">
                  Net Sales (ex-VAT)
                </span>
                <b className="font-serif text-[32px] leading-tight font-semibold num text-ink">
                  {formatMoney(summary.netSalesMinor, sym)}
                </b>
                <span className="text-[12.5px] text-stone">
                  VAT ({vatRateLabel}):{' '}
                  <strong className="text-ink num">{formatMoney(summary.vatMinor, sym)}</strong>
                </span>
              </div>

              <div
                className="sls-kpi-card"
                style={{ borderTopColor: '#9E1B1B' }}
              >
                <span className="text-[11px] font-bold tracking-[0.08em] uppercase text-stone">
                  Average Paid Order
                </span>
                <b className="font-serif text-[32px] leading-tight font-semibold num text-ink">
                  {formatMoney(summary.averageOrderMinor, sym)}
                </b>
                <span className="text-[12.5px] text-stone num">
                  Gross {formatMoney(summary.grossSalesMinor, sym)} · Disc −
                  {formatMoney(summary.discountsMinor, sym)}
                </span>
              </div>
            </section>

            {/* Sub-Navigation Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <nav className="admin-subtabs" role="tablist" aria-label="Daily sales views">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'overview'}
                  data-testid="sales-tab-overview"
                  onClick={() => setActiveTab('overview')}
                  className={`admin-subtab${activeTab === 'overview' ? ' active' : ''}`}
                >
                  Orders &amp; Tenders ({summary.ordersCount})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'drawer'}
                  data-testid="sales-tab-drawer"
                  onClick={() => setActiveTab('drawer')}
                  className={`admin-subtab${activeTab === 'drawer' ? ' active' : ''}`}
                >
                  <span>Cash Drawer &amp; Z-Read</span>
                  {shiftStatus?.activeShift && (
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: '#15803D',
                        flex: 'none',
                      }}
                      aria-hidden="true"
                    />
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'analytics'}
                  data-testid="sales-tab-analytics"
                  onClick={() => setActiveTab('analytics')}
                  className={`admin-subtab${activeTab === 'analytics' ? ' active' : ''}`}
                >
                  Hourly &amp; Menu Mix
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'audit'}
                  data-testid="sales-tab-audit"
                  onClick={() => setActiveTab('audit')}
                  className={`admin-subtab${activeTab === 'audit' ? ' active' : ''}`}
                >
                  <span>Refunds &amp; Voids</span>
                  {auditIssueCount > 0 && (
                    <span className="stf-badge is-full num">{auditIssueCount}</span>
                  )}
                </button>
              </nav>
            </div>

            {/* TAB 1: ORDERS & TENDERS */}
            {activeTab === 'overview' && (
              <div className="grid gap-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Payment Tenders */}
                  <div className="panel flex flex-col gap-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="h3" style={{ margin: 0 }}>
                        Payment Tenders
                      </h2>
                      <span className="text-[14px] font-bold num text-ink">
                        {formatMoney(summary.revenueMinor, sym)}
                      </span>
                    </div>

                    <div
                      className="flex h-3 rounded-[999px] overflow-hidden bg-linen gap-[1px]"
                      aria-label="Payment method mix"
                    >
                      {summary.revenueMinor > 0 ? (
                        summary.paymentBreakdown
                          .filter((p) => p.amountMinor > 0)
                          .map((p) => (
                            <span
                              key={p.method}
                              className={`block h-full ${methodStyles[p.method]?.bar ?? 'bg-ink'}`}
                              style={{
                                width: `${Math.max(3, (p.amountMinor / summary.revenueMinor) * 100)}%`,
                              }}
                              title={`${p.method}: ${formatMoney(p.amountMinor, sym)}`}
                            />
                          ))
                      ) : (
                        <span className="block h-full w-full bg-line" />
                      )}
                    </div>

                    <div className="divide-y divide-line">
                      {summary.paymentBreakdown.map((p) => {
                        const pct =
                          summary.revenueMinor > 0
                            ? Math.round((p.amountMinor / summary.revenueMinor) * 100)
                            : 0;
                        const st = methodStyles[p.method] ?? { bar: 'bg-ink', label: p.method };
                        return (
                          <div
                            key={p.method}
                            className="py-2.5 flex items-center justify-between gap-3 text-[13.5px]"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className={`w-3 h-3 rounded-[2px] ${st.bar}`} />
                              <span className="font-bold text-ink">{p.method}</span>
                              <span className="stf-badge is-ops num">
                                {p.count} txn{p.count === 1 ? '' : 's'}
                              </span>
                            </div>
                            <div className="flex items-center gap-4 num">
                              <span className="text-[12.5px] text-stone font-semibold w-10 text-right">
                                {pct}%
                              </span>
                              <b className="font-bold text-ink w-24 text-right">
                                {formatMoney(p.amountMinor, sym)}
                              </b>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* X-Read Financial Reconciliation */}
                  <div className="panel flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-baseline justify-between gap-2 mb-3">
                        <h2 className="h3" style={{ margin: 0 }}>
                          X-Read Reconciliation
                        </h2>
                        <span className="text-[12px] font-semibold text-stone">
                          Paid orders breakdown
                        </span>
                      </div>

                      <div className="divide-y divide-line text-[13.5px]">
                        <div className="py-2 flex items-center justify-between">
                          <span className="text-stone">Gross Menu Sales</span>
                          <b className="num text-ink">
                            {formatMoney(summary.grossSalesMinor, sym)}
                          </b>
                        </div>
                        <div className="py-2 flex items-center justify-between">
                          <span className="text-stone">Discounts &amp; Promos</span>
                          <b
                            className={`num ${
                              summary.discountsMinor > 0 ? 'text-res' : 'text-ink'
                            }`}
                          >
                            −{formatMoney(summary.discountsMinor, sym)}
                          </b>
                        </div>
                        <div className="py-2 flex items-center justify-between">
                          <span className="text-stone">Service Charge &amp; Tips</span>
                          <b className="num text-ink">
                            +{formatMoney(summary.serviceChargeMinor, sym)}
                          </b>
                        </div>
                        <div className="py-2 flex items-center justify-between">
                          <span className="text-stone">Net Sales (ex-VAT)</span>
                          <b className="num text-ink">
                            {formatMoney(summary.netSalesMinor, sym)}
                          </b>
                        </div>
                        <div className="py-2 flex items-center justify-between">
                          <span className="text-stone">VAT ({vatRateLabel})</span>
                          <b className="num text-ink">{formatMoney(summary.vatMinor, sym)}</b>
                        </div>
                        <div className="py-2.5 flex items-center justify-between font-bold text-[15px]">
                          <span className="text-ink">Total Collected</span>
                          <b className="num text-ok">{formatMoney(summary.revenueMinor, sym)}</b>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab('audit')}
                      className={`w-full px-3.5 py-2.5 rounded-[8px] border text-left flex items-center justify-between gap-2 text-[13px] ${
                        auditIssueCount > 0
                          ? 'bg-[#FDF4F4] border-crimson text-crimson'
                          : 'bg-canvas border-line text-stone hover:border-ink'
                      }`}
                    >
                      <span>
                        <strong>Audit exceptions:</strong> {summary.refundedCount} refund
                        {summary.refundedCount === 1 ? '' : 's'} (
                        {formatMoney(summary.refundedMinor, sym)}) · {summary.voidedCount} void
                        {summary.voidedCount === 1 ? '' : 's'} (
                        {formatMoney(summary.voidedMinor, sym)})
                      </span>
                      <span className="font-bold whitespace-nowrap">Inspect ›</span>
                    </button>
                  </div>
                </div>

                {/* Orders Ledger */}
                <div
                  className="panel grid gap-4"
                  data-testid="sales-orders-ledger"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="h3" style={{ margin: 0 }}>
                        Orders Ledger ({filteredOrders.length})
                      </h2>
                      <p className="text-[12.5px] text-stone mt-0.5">
                        Click any row to expand items and payments, or settle open bills directly.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className="inp"
                        style={{ height: 36, width: 'auto', fontSize: 13 }}
                        value={orderSort}
                        aria-label="Sort orders"
                        onChange={(e) => setOrderSort(e.target.value as OrderSortKey)}
                      >
                        <option value="newest">Newest first</option>
                        <option value="highest">Highest total</option>
                        <option value="unpaid_first">Unpaid first</option>
                      </select>
                      <input
                        type="search"
                        className="inp"
                        style={{ height: 36, width: 230, fontSize: 13 }}
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder="Search #order, table, dish…"
                      />
                    </div>
                  </div>

                  {/* Filter pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['all', `All (${summary.ordersCount})`],
                        ['paid', `Paid (${summary.paidOrdersCount})`],
                        ['unpaid', `Unpaid (${summary.unpaidOrdersCount})`],
                        [
                          'cash',
                          `Cash (${
                            summary.orders.filter((o) =>
                              o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CASH'),
                            ).length
                          })`,
                        ],
                        [
                          'card',
                          `Card (${
                            summary.orders.filter((o) =>
                              o.payments.some((p) => p.status === 'SUCCEEDED' && p.method === 'CARD'),
                            ).length
                          })`,
                        ],
                        [
                          'qr_pay',
                          `QR Pay (${
                            summary.orders.filter((o) =>
                              o.payments.some(
                                (p) => p.status === 'SUCCEEDED' && p.method === 'QR_PAY',
                              ),
                            ).length
                          })`,
                        ],
                        [
                          'split',
                          `Split (${
                            summary.orders.filter((o) =>
                              o.payments.some(
                                (p) => p.status === 'SUCCEEDED' && p.method === 'SPLIT',
                              ),
                            ).length
                          })`,
                        ],
                        [
                          'online',
                          `Online / QR (${
                            summary.orders.filter(
                              (o) => o.source === 'ONLINE' || o.source === 'QR',
                            ).length
                          })`,
                        ],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setOrderFilter(key)}
                        className={`wt-filter-pill${orderFilter === key ? ' active' : ''}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="hist">
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Time</th>
                          <th>Channel</th>
                          <th>Dishes</th>
                          <th className="r">Total</th>
                          <th>Payment</th>
                          <th className="r">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredOrders.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-stone">
                              No matching active orders for this date and filter.
                            </td>
                          </tr>
                        ) : (
                          filteredOrders.map((o) => {
                            const succeededPays = o.payments.filter(
                              (p) => p.status === 'SUCCEEDED',
                            );
                            const refundedPays = o.payments.filter((p) => p.status === 'REFUNDED');
                            const paidMinor = succeededPays.reduce(
                              (s, p) => s + p.amountMinor,
                              0,
                            );
                            const tenderLabel = Array.from(
                              new Set(succeededPays.map((p) => p.method)),
                            ).join(' + ');
                            const refundablePay =
                              succeededPays[succeededPays.length - 1] ?? null;
                            const isExpanded = expandedOrderId === o.id;

                            return (
                              <FragmentRow
                                key={o.id}
                                order={o}
                                sym={sym}
                                tz={tz}
                                tenderLabel={tenderLabel}
                                paidMinor={paidMinor}
                                hasRefund={refundedPays.length > 0}
                                isExpanded={isExpanded}
                                onToggleExpand={() =>
                                  setExpandedOrderId((prev) => (prev === o.id ? null : o.id))
                                }
                                onCollectPay={() => openQuickSettle(o)}
                                onOpenInTill={() =>
                                  router.push(`/pos?orderId=${encodeURIComponent(o.id)}`)
                                }
                                onReceipt={() => void openOrderReceipt(o.id)}
                                onRefund={
                                  refundablePay
                                    ? () => {
                                        setRefundTarget({
                                          orderId: o.id,
                                          orderNumber: o.orderNumber,
                                          paymentId: refundablePay.id,
                                          amountMinor: refundablePay.amountMinor,
                                          method: refundablePay.method,
                                        });
                                        setRefundErr(null);
                                      }
                                    : null
                                }
                              />
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: CASH DRAWER & Z-READ */}
            {activeTab === 'drawer' && (
              <SalesShiftDrawerPanel
                shiftStatus={shiftStatus}
                canCloseShift={canCloseShift}
                tz={tz}
                onShiftUpdated={(next, closed) => {
                  setShiftStatus(next);
                  if (closed) setZReadShift(closed);
                }}
                onOpenZRead={(sh) => setZReadShift(sh)}
                onToast={toast}
              />
            )}

            {/* TAB 3: HOURLY & MENU MIX */}
            {activeTab === 'analytics' && (
              <div className="grid gap-5">
                {/* Hourly Revenue Chart */}
                <div className="panel grid gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="h3" style={{ margin: 0 }}>
                        Hourly Revenue &amp; Order Flow
                      </h2>
                      <p className="text-[12.5px] text-stone mt-0.5">
                        {hourlyChart.peak
                          ? `Peak service at ${hourlyChart.peak.label} (${formatMoney(hourlyChart.peak.revenueMinor, sym)} across ${hourlyChart.peak.ordersCount} order${hourlyChart.peak.ordersCount === 1 ? '' : 's'})`
                          : 'No collected revenue recorded across hours yet.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-[12px] font-semibold text-stone">
                      <span className="inline-flex items-center gap-1.5">
                        <i className="w-3 h-3 rounded-[2px] bg-crimson inline-block" /> Peak hour
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <i className="w-3 h-3 rounded-[2px] bg-ink inline-block" /> Collected
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <i className="w-3 h-3 rounded-[2px] bg-res inline-block" /> Unpaid orders
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-6 sm:grid-cols-12 md:flex items-end gap-2 pt-2">
                    {hourlyChart.visible.map((b) => {
                      const heightPct =
                        b.revenueMinor > 0
                          ? Math.max(10, Math.round((b.revenueMinor / hourlyChart.maxRev) * 100))
                          : b.ordersCount > 0
                            ? 8
                            : 0;
                      const isPeak = hourlyChart.peak?.hour === b.hour;
                      const isSelected = activeHourBucket?.hour === b.hour;
                      return (
                        <button
                          key={b.hour}
                          type="button"
                          onClick={() => setSelectedHour(b.hour)}
                          className={`flex-1 min-w-[32px] flex flex-col items-center gap-1.5 p-1 rounded-[6px] border transition-colors ${
                            isSelected
                              ? 'border-ink bg-canvas'
                              : 'border-transparent hover:border-line'
                          }`}
                          title={`${b.label} · ${b.ordersCount} orders · ${formatMoney(b.revenueMinor, sym)}`}
                        >
                          <span className="text-[10.5px] font-bold text-stone h-4 num">
                            {b.ordersCount > 0 ? `${b.ordersCount}` : ''}
                          </span>
                          <div className="w-full h-[140px] bg-canvas border border-line rounded-[4px] flex items-end overflow-hidden">
                            {heightPct > 0 && (
                              <span
                                className={`block w-full ${
                                  b.revenueMinor === 0
                                    ? 'bg-res'
                                    : isPeak
                                      ? 'bg-crimson'
                                      : 'bg-ink'
                                }`}
                                style={{ height: `${heightPct}%` }}
                              />
                            )}
                          </div>
                          <span className="text-[11px] font-bold text-stone num">
                            {String(b.hour).padStart(2, '0')}h
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {activeHourBucket && (
                    <div className="px-4 py-2.5 rounded-[8px] bg-canvas border border-line flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span>
                        <strong className="text-ink">{activeHourBucket.label}</strong> window
                      </span>
                      <span className="num text-stone">
                        <strong className="text-ink">{activeHourBucket.ordersCount}</strong> orders ·{' '}
                        <strong className="text-ink">
                          {formatMoney(activeHourBucket.revenueMinor, sym)}
                        </strong>{' '}
                        collected
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Channels & Sources */}
                  <div className="panel flex flex-col gap-5">
                    <h2 className="h3" style={{ margin: 0 }}>
                      Channels &amp; Order Sources
                    </h2>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div>
                        <h3 className="text-[11px] font-bold uppercase tracking-[0.1em] text-stone border-b border-line pb-2 mb-2">
                          Service Channel
                        </h3>
                        <div className="divide-y divide-line text-[13.5px]">
                          {summary.channelBreakdown.map((c) => (
                            <div
                              key={c.type}
                              className="py-2 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-ink">
                                  {c.type.replace('_', '-')}
                                </div>
                                <div className="text-[11.5px] text-stone">
                                  {c.ordersCount} order{c.ordersCount === 1 ? '' : 's'} ·{' '}
                                  {c.paidOrdersCount} paid
                                </div>
                              </div>
                              <b className="num text-ink">{formatMoney(c.revenueMinor, sym)}</b>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <h3 className="text-[11px] font-bold uppercase tracking-[0.1em] text-stone border-b border-line pb-2 mb-2">
                          Order Source
                        </h3>
                        <div className="divide-y divide-line text-[13.5px]">
                          {summary.sourceBreakdown.map((s) => (
                            <div
                              key={s.source}
                              className="py-2 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-ink">{s.source}</div>
                                <div className="text-[11.5px] text-stone">
                                  {s.ordersCount} order{s.ordersCount === 1 ? '' : 's'} ·{' '}
                                  {s.paidOrdersCount} paid
                                </div>
                              </div>
                              <b className="num text-ink">{formatMoney(s.revenueMinor, sym)}</b>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Top Selling Dishes */}
                  <div className="panel flex flex-col gap-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="h3" style={{ margin: 0 }}>
                        Top Selling Dishes
                      </h2>
                      <span className="text-[12px] font-semibold text-stone">
                        Paid orders · Top {summary.topItems.length}
                      </span>
                    </div>

                    {summary.topItems.length === 0 ? (
                      <p className="text-[13.5px] text-stone py-6 text-center m-0">
                        No paid items recorded for this date yet.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-3">
                        {summary.topItems.map((item, idx) => {
                          const topRev = Math.max(1, summary.topItems[0]?.revenueMinor ?? 1);
                          const widthPct = Math.max(
                            5,
                            Math.round((item.revenueMinor / topRev) * 100),
                          );
                          return (
                            <div key={item.name} className="flex flex-col gap-1">
                              <div className="flex items-baseline justify-between gap-2 text-[13.5px]">
                                <span className="text-ink font-semibold truncate">
                                  <span className="text-stone mr-1.5">#{idx + 1}</span>
                                  <span className="text-crimson font-bold mr-1.5">
                                    {item.qty}x
                                  </span>
                                  {item.name}
                                </span>
                                <b className="num text-ink whitespace-nowrap">
                                  {formatMoney(item.revenueMinor, sym)}
                                </b>
                              </div>
                              <div className="h-1.5 bg-canvas border border-line rounded-[2px] overflow-hidden">
                                <span
                                  className="block h-full bg-crimson"
                                  style={{ width: `${widthPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: REFUNDS & VOIDS */}
            {activeTab === 'audit' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Voided & Cancelled Orders */}
                <div className="panel flex flex-col gap-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="h3" style={{ margin: 0 }}>
                      Voided &amp; Cancelled Orders ({summary.voidedCount})
                    </h2>
                    <b className="text-[14px] num text-crimson">
                      {formatMoney(summary.voidedMinor, sym)}
                    </b>
                  </div>

                  {summary.voidedOrders.length === 0 ? (
                    <p className="text-[13.5px] text-stone py-6 text-center m-0 bg-canvas border border-line rounded-[8px]">
                      No voided or cancelled orders on {summary.date}.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="hist">
                        <thead>
                          <tr>
                            <th>Order</th>
                            <th>Time</th>
                            <th>Status</th>
                            <th>Items</th>
                            <th className="r">Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.voidedOrders.map((o) => (
                            <tr key={o.id}>
                              <td className="font-bold text-ink">#{o.orderNumber}</td>
                              <td className="text-stone num">
                                {new Date(o.receivedAt).toLocaleTimeString('en-GB', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  timeZone: tz,
                                })}
                              </td>
                              <td>
                                <span className="pill unpaid">{o.status}</span>
                              </td>
                              <td className="text-stone max-w-[200px] truncate">
                                {o.lines.map((l) => `${l.qty}x ${l.name}`).join(', ')}
                              </td>
                              <td className="r font-bold num text-ink">
                                {formatMoney(o.totalMinor, sym)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Refunded Payments */}
                <div className="panel flex flex-col gap-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="h3" style={{ margin: 0 }}>
                      Refunded Payments ({summary.refundedCount})
                    </h2>
                    <b className="text-[14px] num text-crimson">
                      {formatMoney(summary.refundedMinor, sym)}
                    </b>
                  </div>

                  {refundedOrders.length === 0 ? (
                    <p className="text-[13.5px] text-stone py-6 text-center m-0 bg-canvas border border-line rounded-[8px]">
                      No refunds issued on {summary.date}.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="hist">
                        <thead>
                          <tr>
                            <th>Order</th>
                            <th>Time</th>
                            <th>Method(s)</th>
                            <th className="r">Refunded</th>
                            <th className="r" />
                          </tr>
                        </thead>
                        <tbody>
                          {refundedOrders.map((o) => {
                            const refs = o.payments.filter((p) => p.status === 'REFUNDED');
                            const refAmt = refs.reduce((s, p) => s + p.amountMinor, 0);
                            return (
                              <tr key={o.id}>
                                <td className="font-bold text-ink">#{o.orderNumber}</td>
                                <td className="text-stone num">
                                  {new Date(o.receivedAt).toLocaleTimeString('en-GB', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    timeZone: tz,
                                  })}
                                </td>
                                <td className="text-ink font-semibold">
                                  {Array.from(new Set(refs.map((r) => r.method))).join(' + ')}
                                </td>
                                <td className="r font-bold num text-crimson">
                                  {formatMoney(refAmt, sym)}
                                </td>
                                <td className="r">
                                  <button
                                    type="button"
                                    className="mini"
                                    onClick={() => void openOrderReceipt(o.id)}
                                  >
                                    Receipt
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Quick Settle Unpaid Order Modal */}
      {settleTarget && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => !settling && setSettleTarget(null)} />
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            style={{ width: 'min(420px, calc(100% - 24px))' }}
          >
            <div className="ov-head">
              <h2>Collect Payment · #{settleTarget.orderNumber}</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => !settling && setSettleTarget(null)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body form">
              <div className="p-3.5 rounded-[8px] bg-canvas border border-line flex items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] font-semibold text-stone">
                    {settleTarget.type.replace('_', '-')}
                    {settleTarget.tableNumber ? ` · Table ${settleTarget.tableNumber}` : ''}
                    {settleTarget.guestInitial ? ` · ${settleTarget.guestInitial}` : ''}
                  </div>
                  <div className="text-[12px] text-stone">Balance due</div>
                </div>
                <b className="font-serif text-[26px] text-ink num">
                  {formatMoney(settleRemainingMinor, sym)}
                </b>
              </div>

              <div className="field">
                <span>Payment Method</span>
                <div className="ps-seg-bar" style={{ width: '100%' }}>
                  <button
                    type="button"
                    className={`ps-seg-btn flex-1${settleMethod === 'CARD' ? ' active' : ''}`}
                    onClick={() => {
                      setSettleMethod('CARD');
                      setSettleErr(null);
                    }}
                  >
                    Card
                  </button>
                  <button
                    type="button"
                    className={`ps-seg-btn flex-1${settleMethod === 'CASH' ? ' active' : ''}`}
                    onClick={() => {
                      setSettleMethod('CASH');
                      setSettleErr(null);
                    }}
                  >
                    Cash
                  </button>
                  {qrPayEnabled && (
                    <button
                      type="button"
                      className={`ps-seg-btn flex-1${settleMethod === 'QR_PAY' ? ' active' : ''}`}
                      onClick={() => {
                        setSettleMethod('QR_PAY');
                        setSettleErr(null);
                      }}
                    >
                      QR Pay
                    </button>
                  )}
                </div>
              </div>

              {settleMethod === 'CASH' && (
                <div className="grid gap-2">
                  <div className="field">
                    <span>Cash Tendered ({sym})</span>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={settleTenderedPounds}
                        onChange={(e) => {
                          setSettleTenderedPounds(e.target.value);
                          setSettleErr(null);
                        }}
                      />
                      <button
                        type="button"
                        className="mini shrink-0"
                        style={{ height: 46 }}
                        onClick={() =>
                          setSettleTenderedPounds((settleRemainingMinor / 100).toFixed(2))
                        }
                      >
                        Exact
                      </button>
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-[8px] bg-canvas border border-line flex items-center justify-between text-[13px]">
                    <span className="text-stone">Change due</span>
                    <b className="text-ink num">{formatMoney(settleChangeMinor, sym)}</b>
                  </div>
                </div>
              )}

              {settleErr && <p className="err">{settleErr}</p>}
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn ghost"
                disabled={settling}
                onClick={() => setSettleTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                disabled={settling}
                onClick={() => void submitQuickSettle()}
              >
                {settling
                  ? 'Settling…'
                  : `Complete ${settleMethod === 'QR_PAY' ? 'QR Pay' : settleMethod} · ${formatMoney(settleRemainingMinor, sym)}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 80mm Thermal X-Read Report Modal */}
      {xReadOpen && summary && (
        <div id="xreadModal" className="ov open">
          <div className="ov-bg" onClick={() => setXReadOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(420px, 100%)' }}>
            <div className="ov-head">
              <h2>X-Read Report · {summary.date}</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setXReadOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="rc">
                <h3>{(summary.restaurantName || settings.name).toUpperCase()}</h3>
                <p className="c">DAILY X-READ SUMMARY</p>
                <p className="c">Business Date: {summary.date}</p>
                <hr />
                <div className="r">
                  <span>Active Orders</span>
                  <span>{summary.ordersCount}</span>
                </div>
                <div className="r">
                  <span>Paid / Unpaid</span>
                  <span>
                    {summary.paidOrdersCount} / {summary.unpaidOrdersCount}
                  </span>
                </div>
                <div className="r">
                  <span>Average Paid Order</span>
                  <span>{formatMoney(summary.averageOrderMinor, sym)}</span>
                </div>
                <hr />
                <div className="r">
                  <span>Gross Menu Sales</span>
                  <span>{formatMoney(summary.grossSalesMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Discounts / Promos</span>
                  <span>-{formatMoney(summary.discountsMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Service Charge / Tips</span>
                  <span>+{formatMoney(summary.serviceChargeMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Net Sales (ex-VAT)</span>
                  <span>{formatMoney(summary.netSalesMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>VAT ({vatRateLabel})</span>
                  <span>{formatMoney(summary.vatMinor, sym)}</span>
                </div>
                <div className="r t">
                  <span>TOTAL COLLECTED</span>
                  <span>{formatMoney(summary.revenueMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Unpaid Open Bills</span>
                  <span>{formatMoney(summary.unpaidMinor, sym)}</span>
                </div>
                <hr />
                <div>TENDER BREAKDOWN</div>
                {summary.paymentBreakdown.map((p) => (
                  <div key={p.method} className="r">
                    <span>
                      {p.method} ({p.count})
                    </span>
                    <span>{formatMoney(p.amountMinor, sym)}</span>
                  </div>
                ))}
                <hr />
                <div>AUDIT &amp; EXCEPTIONS</div>
                <div className="r">
                  <span>Refunds ({summary.refundedCount})</span>
                  <span>{formatMoney(summary.refundedMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Voids / Cancels ({summary.voidedCount})</span>
                  <span>{formatMoney(summary.voidedMinor, sym)}</span>
                </div>
                <hr />
                <p className="c">
                  Printed{' '}
                  {new Date().toLocaleString('en-GB', {
                    timeZone: tz,
                  })}
                </p>
              </div>
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={() => setXReadOpen(false)}>
                Close
              </button>
              <button type="button" className="btn" onClick={() => window.print()}>
                <Icon name="print" />
                <span>Print X-Read</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 80mm Thermal Z-Read Shift Close Slip Modal */}
      {zReadShift && (
        <div id="zreadModal" className="ov open">
          <div className="ov-bg" onClick={() => setZReadShift(null)} />
          <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(420px, 100%)' }}>
            <div className="ov-head">
              <h2>Z-Read Shift Slip</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setZReadShift(null)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="rc">
                <h3>{(summary?.restaurantName || settings.name).toUpperCase()}</h3>
                <p className="c">END-OF-SHIFT Z-READ</p>
                <p className="c">
                  Opened:{' '}
                  {new Date(zReadShift.openedAt).toLocaleString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: tz,
                  })}
                </p>
                {zReadShift.closedAt && (
                  <p className="c">
                    Closed:{' '}
                    {new Date(zReadShift.closedAt).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: tz,
                    })}
                  </p>
                )}
                <hr />
                <div className="r">
                  <span>Opening Float</span>
                  <span>{formatMoney(zReadShift.openingFloatMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Cash Sales</span>
                  <span>+{formatMoney(zReadShift.cashSalesMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Refunds</span>
                  <span>-{formatMoney(zReadShift.refundsMinor, sym)}</span>
                </div>
                <div className="r t">
                  <span>EXPECTED CASH</span>
                  <span>{formatMoney(zReadShift.expectedCashMinor ?? 0, sym)}</span>
                </div>
                <div className="r">
                  <span>Counted Cash</span>
                  <span>{formatMoney(zReadShift.countedCashMinor ?? 0, sym)}</span>
                </div>
                <div className="r t">
                  <span>
                    {(zReadShift.varianceMinor ?? 0) === 0
                      ? 'VARIANCE (EXACT)'
                      : (zReadShift.varianceMinor ?? 0) > 0
                        ? 'VARIANCE (OVER)'
                        : 'VARIANCE (SHORT)'}
                  </span>
                  <span>
                    {(zReadShift.varianceMinor ?? 0) > 0 ? '+' : ''}
                    {formatMoney(zReadShift.varianceMinor ?? 0, sym)}
                  </span>
                </div>
                <hr />
                <div>NON-CASH TENDERS</div>
                <div className="r">
                  <span>Card Sales</span>
                  <span>{formatMoney(zReadShift.cardSalesMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>QR Pay</span>
                  <span>{formatMoney(zReadShift.qrPaySalesMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Split</span>
                  <span>{formatMoney(zReadShift.splitSalesMinor, sym)}</span>
                </div>
                <div className="r">
                  <span>Stripe</span>
                  <span>{formatMoney(zReadShift.stripeSalesMinor, sym)}</span>
                </div>
                {zReadShift.notes && (
                  <>
                    <hr />
                    <div>Notes: {zReadShift.notes}</div>
                  </>
                )}
                <hr />
                <p className="c">
                  Printed{' '}
                  {new Date().toLocaleString('en-GB', {
                    timeZone: tz,
                  })}
                </p>
              </div>
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={() => setZReadShift(null)}>
                Close
              </button>
              <button type="button" className="btn" onClick={() => window.print()}>
                <Icon name="print" />
                <span>Print Z-Read</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 80mm Receipt Modal */}
      {receiptData && (
        <div id="rcModal" className="ov open">
          <div className="ov-bg" onClick={() => setReceiptData(null)} />
          <div className="modal" role="dialog" aria-modal="true" data-testid="receipt-modal">
            <div className="ov-head">
              <h2>Receipt #{receiptData.order.orderNumber}</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setReceiptData(null)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              <div className="rc">
                <h3>{receiptData.restaurant.name.toUpperCase()}</h3>
                <p className="c">{receiptData.restaurant.tagline.toUpperCase()}</p>
                <p className="c">
                  {receiptData.restaurant.addressLine1}, {receiptData.restaurant.cityPostcode}
                </p>
                {receiptData.restaurant.vatNumber && (
                  <p className="c">VAT No. {receiptData.restaurant.vatNumber}</p>
                )}
                <hr />
                <div className="r">
                  <span>Order #{receiptData.order.orderNumber}</span>
                  <span>
                    {new Date(receiptData.order.receivedAt).toLocaleString('en-GB', {
                      timeZone: receiptData.restaurant.timezone,
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div>
                  {receiptData.order.type.replace('_', '-')}
                  {receiptData.order.tableNumber ? ` · TABLE ${receiptData.order.tableNumber}` : ''}
                </div>
                <hr />
                {receiptData.order.lines.map((l) => (
                  <div key={l.id}>
                    <div className="r">
                      <span>
                        {l.qty} x {l.name}
                      </span>
                      <span>
                        {formatMoney(
                          l.unitPriceMinor * l.qty,
                          receiptData.restaurant.currencySymbol,
                        )}
                      </span>
                    </div>
                    {l.modifiers.map((m) => (
                      <div key={m} className="m">
                        {m}
                      </div>
                    ))}
                    {l.kitchenNote && <div className="m">* {l.kitchenNote}</div>}
                  </div>
                ))}
                <hr />
                <div className="r">
                  <span>Subtotal</span>
                  <span>
                    {formatMoney(
                      receiptData.order.subtotalMinor,
                      receiptData.restaurant.currencySymbol,
                    )}
                  </span>
                </div>
                {receiptData.order.discountMinor > 0 && (
                  <div className="r">
                    <span>
                      Discount
                      {receiptData.order.discountLabel
                        ? ` (${receiptData.order.discountLabel})`
                        : ''}
                    </span>
                    <span>
                      -
                      {formatMoney(
                        receiptData.order.discountMinor,
                        receiptData.restaurant.currencySymbol,
                      )}
                    </span>
                  </div>
                )}
                {receiptData.order.serviceMinor > 0 && (
                  <div className="r">
                    <span>
                      Service{' '}
                      {(receiptData.order.serviceChargeBp / 100).toFixed(
                        receiptData.order.serviceChargeBp % 100 ? 1 : 0,
                      )}
                      %
                    </span>
                    <span>
                      {formatMoney(
                        receiptData.order.serviceMinor,
                        receiptData.restaurant.currencySymbol,
                      )}
                    </span>
                  </div>
                )}
                <div className="r t">
                  <span>TOTAL</span>
                  <span>
                    {formatMoney(
                      receiptData.order.totalMinor,
                      receiptData.restaurant.currencySymbol,
                    )}
                  </span>
                </div>
                <div className="r">
                  <span>
                    VAT {Math.round(receiptData.restaurant.vatRateBp / 100)}%{' '}
                    {receiptData.restaurant.pricesIncludeVat ? 'included' : 'excluded'}
                  </span>
                  <span>
                    {formatMoney(
                      receiptData.order.vatMinor,
                      receiptData.restaurant.currencySymbol,
                    )}
                  </span>
                </div>
                <hr />
                {(() => {
                  const lastPay =
                    receiptData.order.payments[receiptData.order.payments.length - 1];
                  if (!receiptData.order.isPaid || !lastPay) {
                    return (
                      <>
                        <p className="c">** NOT YET PAID **</p>
                        {receiptData.restaurant.qrPayImageUrl && (
                          <div style={{ textAlign: 'center', marginTop: 8 }}>
                            <img
                              src={receiptData.restaurant.qrPayImageUrl}
                              alt="Scan to Pay"
                              style={{
                                width: 140,
                                height: 140,
                                objectFit: 'contain',
                                margin: '0 auto 4px',
                              }}
                            />
                            <div style={{ fontSize: 11, fontWeight: 700 }}>
                              {receiptData.restaurant.qrPayLabel ?? 'Scan to Pay'}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  }
                  return (
                    <>
                      <div className="r">
                        <span>Paid by</span>
                        <span>{lastPay.method}</span>
                      </div>
                      {lastPay.method === 'CASH' && lastPay.tenderedMinor !== null && (
                        <>
                          <div className="r">
                            <span>Tendered</span>
                            <span>
                              {formatMoney(
                                lastPay.tenderedMinor,
                                receiptData.restaurant.currencySymbol,
                              )}
                            </span>
                          </div>
                          <div className="r">
                            <span>Change</span>
                            <span>
                              {formatMoney(
                                lastPay.changeMinor ?? 0,
                                receiptData.restaurant.currencySymbol,
                              )}
                            </span>
                          </div>
                        </>
                      )}
                      {lastPay.method === 'SPLIT' && lastPay.splitGuests && (
                        <div className="r">
                          <span>Split x {lastPay.splitGuests}</span>
                          <span>
                            {formatMoney(
                              Math.round(receiptData.order.totalMinor / lastPay.splitGuests),
                              receiptData.restaurant.currencySymbol,
                            )}{' '}
                            each
                          </span>
                        </div>
                      )}
                    </>
                  );
                })()}
                <hr />
                <p className="c">Thank you for dining with us</p>
                <p className="c">FRESHLY PREPARED FOOD</p>
              </div>
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <a
                href={`${getPublicApiUrl()}/api/v1/orders/${receiptData.order.id}/escpos`}
                className="btn ghost sm"
                download
              >
                ESC/POS .bin
              </a>
              <button type="button" className="btn ghost" onClick={() => setReceiptData(null)}>
                Close
              </button>
              <button type="button" className="btn" onClick={() => window.print()}>
                <Icon name="print" />
                <span>Print</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager-PIN Refund Modal */}
      {refundTarget && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setRefundTarget(null)} />
          <div className="modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>
                Refund #{refundTarget.orderNumber} ({refundTarget.method}{' '}
                {formatMoney(refundTarget.amountMinor, sym)})
              </h2>
              <button type="button" className="xbtn" onClick={() => setRefundTarget(null)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body form">
              <label className="field">
                <span>Reason</span>
                <input
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Customer complaint / overcharge"
                />
              </label>
              <label className="field">
                <span>Manager / Owner PIN</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={refundPin}
                  onChange={(e) => setRefundPin(e.target.value)}
                  placeholder="Enter manager PIN"
                />
              </label>
              {refundErr && <p className="err">{refundErr}</p>}
              <button type="button" className="btn block" onClick={() => void submitRefund()}>
                Confirm Refund
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`toast ${toastOn ? 'on' : ''}`} role="status">
        {toastMsg}
      </div>
    </div>
  );
}

interface OrderLedgerRowProps {
  order: StaffOrderView;
  sym: string;
  tz: string;
  tenderLabel: string;
  paidMinor: number;
  hasRefund: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onCollectPay: () => void;
  onOpenInTill: () => void;
  onReceipt: () => void;
  onRefund: (() => void) | null;
}

function FragmentRow({
  order: o,
  sym,
  tz,
  tenderLabel,
  paidMinor,
  hasRefund,
  isExpanded,
  onToggleExpand,
  onCollectPay,
  onOpenInTill,
  onReceipt,
  onRefund,
}: OrderLedgerRowProps) {
  return (
    <>
      <tr
        onClick={onToggleExpand}
        className={`cursor-pointer transition-colors ${
          isExpanded ? 'bg-canvas' : 'hover:bg-canvas/70'
        }`}
      >
        <td className="font-bold text-ink whitespace-nowrap">
          #{o.orderNumber}
          <span className="ml-1.5 text-[11px] text-stone font-semibold">
            {isExpanded ? '▾' : '▸'}
          </span>
        </td>
        <td className="text-stone num whitespace-nowrap">
          {new Date(o.receivedAt).toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: tz,
          })}
        </td>
        <td className="whitespace-nowrap">
          <div className="font-semibold text-ink">
            {o.type.replace('_', '-')}
            {o.tableNumber ? ` · T${o.tableNumber}` : ''}
          </div>
          <div className="text-[11.5px] text-stone">
            {o.source === 'ONLINE' ? 'Online' : o.source === 'QR' ? 'QR' : 'Till'}
            {o.guestInitial ? ` · ${o.guestInitial}` : ''}
          </div>
        </td>
        <td className="text-stone max-w-[240px] truncate">
          {o.lines
            .slice(0, 2)
            .map((l) => `${l.qty}x ${l.name}`)
            .join(', ')}
          {o.lines.length > 2 ? ` +${o.lines.length - 2} more` : ''}
        </td>
        <td className="r font-bold num text-ink whitespace-nowrap">
          {formatMoney(o.totalMinor, sym)}
          {o.discountMinor > 0 && (
            <div className="text-[11px] font-semibold text-res">
              −{formatMoney(o.discountMinor, sym)} disc
            </div>
          )}
        </td>
        <td>
          <div className="flex flex-wrap items-center gap-1">
            {o.isPaid ? (
              <span className="pill paid">{tenderLabel || 'PAID'}</span>
            ) : paidMinor > 0 ? (
              <span className="pill unpaid">
                PARTIAL · {tenderLabel} ({formatMoney(paidMinor, sym)})
              </span>
            ) : (
              <span className="pill unpaid">UNPAID</span>
            )}
            {hasRefund && (
              <span className="pill border-crimson text-crimson bg-[#FDF4F4]">REFUNDED</span>
            )}
          </div>
        </td>
        <td
          className="r whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex items-center gap-1.5">
            {!o.isPaid && (
              <>
                <button
                  type="button"
                  className="mini"
                  style={{
                    background: '#18181B',
                    borderColor: '#18181B',
                    color: '#FFFFFF',
                  }}
                  onClick={onCollectPay}
                >
                  Collect Pay
                </button>
                <button type="button" className="mini" onClick={onOpenInTill}>
                  Open in till
                </button>
              </>
            )}
            <button type="button" className="mini" onClick={onReceipt}>
              Receipt
            </button>
            {onRefund && (
              <button type="button" className="mini" onClick={onRefund}>
                Refund
              </button>
            )}
          </div>
        </td>
      </tr>
      {isExpanded && (
        <tr className="bg-canvas">
          <td colSpan={7} className="px-4 py-3 border-b border-line">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[12.5px]">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone mb-1.5">
                  Line Items ({o.lines.length})
                </div>
                <ul className="m-0 p-0 list-none divide-y divide-line bg-white border border-line rounded-[8px] px-3">
                  {o.lines.map((l) => (
                    <li key={l.id} className="py-1.5 flex items-start justify-between gap-2">
                      <div>
                        <span className="font-semibold text-ink">
                          {l.qty} × {l.name}
                        </span>
                        {l.modifiers.length > 0 && (
                          <div className="text-[11.5px] text-stone">
                            {l.modifiers.join(', ')}
                          </div>
                        )}
                        {l.kitchenNote && (
                          <div className="text-[11.5px] text-res font-semibold">
                            Note: {l.kitchenNote}
                          </div>
                        )}
                      </div>
                      <b className="num text-ink">
                        {formatMoney(l.unitPriceMinor * l.qty, sym)}
                      </b>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-col gap-2">
                <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone">
                  Totals &amp; Payment History
                </div>
                <div className="bg-white border border-line rounded-[8px] p-3 flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span className="text-stone">Subtotal</span>
                    <b className="num">{formatMoney(o.subtotalMinor, sym)}</b>
                  </div>
                  {o.discountMinor > 0 && (
                    <div className="flex justify-between text-res">
                      <span>Discount {o.discountLabel ? `(${o.discountLabel})` : ''}</span>
                      <b className="num">−{formatMoney(o.discountMinor, sym)}</b>
                    </div>
                  )}
                  {o.serviceMinor > 0 && (
                    <div className="flex justify-between">
                      <span className="text-stone">Service charge</span>
                      <b className="num">+{formatMoney(o.serviceMinor, sym)}</b>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-stone">VAT included</span>
                    <b className="num">{formatMoney(o.vatMinor, sym)}</b>
                  </div>
                  <div className="flex justify-between border-t border-line pt-1 font-bold text-ink">
                    <span>Total</span>
                    <b className="num">{formatMoney(o.totalMinor, sym)}</b>
                  </div>
                </div>

                {o.payments.length > 0 && (
                  <div className="bg-white border border-line rounded-[8px] px-3 py-2 flex flex-col gap-1">
                    {o.payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between text-[12px] num"
                      >
                        <span>
                          <b>{p.method}</b> ·{' '}
                          <span
                            className={
                              p.status === 'REFUNDED' ? 'text-crimson font-bold' : 'text-ok font-bold'
                            }
                          >
                            {p.status}
                          </span>
                        </span>
                        <span>
                          {formatMoney(p.amountMinor, sym)} ·{' '}
                          {new Date(p.paidAt).toLocaleTimeString('en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZone: tz,
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
