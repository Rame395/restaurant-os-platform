'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthSessionResponseSchema,
  KitchenOrdersResponseSchema,
  StaffOrderViewSchema,
  type Allergen,
  type AuthUser,
  type OrderLineStatus,
  type OrderStatus,
  type OrderType,
  type PrepStation,
  type StaffOrderView,
} from '@shabankyo/shared';
import { Icon } from '@/components/Icon';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import {
  cycleAlertVolume,
  formatAlertVolumeLabel,
  getAlertVolume,
  initKitchenAudioUnlock,
  playKitchenSound,
  type AlertVolume,
  type KitchenSoundKind,
} from '@/lib/kitchen-audio';
import { connectRealtimeStream, type StreamStatus } from '@/lib/realtime';

type KdsColKey = 'new' | 'prep' | 'ready' | 'done';

const SOUND_STORAGE_KEY = 'sbk_kds_sound';
const COMPLETED_COLLAPSED_KEY = 'sbk_kds_done_collapsed';
const COMPLETED_CLEARED_KEY = 'sbk_kds_done_cleared_at';
const KDS_THEME_KEY = 'sbk_kds_theme';
const KDS_LAYOUT_KEY = 'sbk_kds_layout';

const STATION_LABELS: Record<'ALL' | PrepStation, string> = {
  ALL: 'All',
  WOK: 'Wok',
  FRYER: 'Fryer',
  COLD: 'Cold',
  GRILL: 'Grill',
  DESSERT: 'Dessert',
  PASS: 'Pass',
};

const EMPTY_LANE_COPY: Record<'new' | 'prep' | 'ready', string> = {
  new: 'No queued orders',
  prep: 'Nothing cooking right now',
  ready: 'No orders waiting at pass',
};

const KCOLS: Array<{
  key: KdsColKey;
  title: string;
  statuses: OrderStatus[];
  nextLabel: string;
  nextStatus: OrderStatus | null;
}> = [
  {
    key: 'new',
    title: 'New / Queued',
    statuses: ['RECEIVED'],
    nextLabel: 'Start preparing',
    nextStatus: 'PREPARING',
  },
  {
    key: 'prep',
    title: 'Preparing',
    statuses: ['PREPARING'],
    nextLabel: 'Mark ready',
    nextStatus: 'READY',
  },
  {
    key: 'ready',
    title: 'Ready to Serve / Collect',
    statuses: ['READY', 'SERVED', 'COLLECTED'],
    nextLabel: 'Complete',
    nextStatus: 'COMPLETED',
  },
  {
    key: 'done',
    title: 'Completed',
    statuses: ['COMPLETED'],
    nextLabel: '',
    nextStatus: null,
  },
];

const UNDO_TARGET: Partial<Record<OrderStatus, OrderStatus>> = {
  PREPARING: 'RECEIVED',
  READY: 'PREPARING',
  SERVED: 'READY',
  COLLECTED: 'READY',
  COMPLETED: 'READY',
};

const STATIONS: Array<'ALL' | PrepStation> = ['ALL', 'WOK', 'FRYER', 'COLD', 'GRILL', 'DESSERT', 'PASS'];

const ORDER_TYPES: Array<{ value: 'ALL' | OrderType; label: string }> = [
  { value: 'ALL', label: 'All types' },
  { value: 'DINE_IN', label: 'Dine-In' },
  { value: 'TAKEAWAY', label: 'Takeaway' },
  { value: 'COLLECTION', label: 'Collection' },
  { value: 'DELIVERY', label: 'Delivery' },
];

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatLondonTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/London',
  });
}

function formatRelativeAgo(iso: string | null, nowMs: number): string {
  if (!iso) return '—';
  const diffMs = Math.max(0, nowMs - Date.parse(iso));
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m ago` : `${hrs}h ago`;
}

function formatCookDuration(receivedIso: string, completedIso: string | null): string {
  if (!completedIso) return 'Done';
  const diffMs = Math.max(0, Date.parse(completedIso) - Date.parse(receivedIso));
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return '<1m';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function getLondonYmd(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

function nextLineStatus(current: OrderLineStatus): OrderLineStatus {
  if (current === 'RECEIVED') return 'PREPARING';
  if (current === 'PREPARING') return 'READY';
  return 'PREPARING';
}

function serviceTypeBadgeClass(type: OrderType): string {
  if (type === 'DINE_IN') return 'type-dine';
  if (type === 'TAKEAWAY') return 'type-takeaway';
  if (type === 'DELIVERY') return 'type-delivery';
  return 'type-collection';
}

function lineStatusLabel(status: OrderLineStatus): string {
  if (status === 'READY' || status === 'SERVED') return 'Ready ✓';
  if (status === 'PREPARING') return 'Cooking';
  return 'Queued';
}

function getColumnActionForOrder(status: OrderStatus): {
  nextLabel: string;
  nextStatus: OrderStatus | null;
} {
  const match = KCOLS.find((c) => c.statuses.includes(status));
  return match ? { nextLabel: match.nextLabel, nextStatus: match.nextStatus } : { nextLabel: '', nextStatus: null };
}

export function KitchenClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [orders, setOrders] = useState<StaffOrderView[]>([]);
  const [warnMin, setWarnMin] = useState(15);
  const [lateMin, setLateMin] = useState(25);
  const [completedHideMin, setCompletedHideMin] = useState(10);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [station, setStation] = useState<'ALL' | PrepStation>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | OrderType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllDay, setShowAllDay] = useState(false);

  // Completed strip & Recall drawer state
  const [doneCollapsed, setDoneCollapsed] = useState(false);
  const [clearedAtMs, setClearedAtMs] = useState(0);
  const [kdsTheme, setKdsTheme] = useState<'dark' | 'light'>('dark');
  const [kdsLayout, setKdsLayout] = useState<'cols' | 'rows'>('cols');
  const [recallOpen, setRecallOpen] = useState(false);
  const [recallSearch, setRecallSearch] = useState('');
  const [recallWindow, setRecallWindow] = useState<'all' | '15m' | '60m' | 'earlier'>('all');

  const [alertVolume, setAlertVolume] = useState<AlertVolume>('loud');
  const alertVolumeRef = useRef<AlertVolume>('loud');
  alertVolumeRef.current = alertVolume;

  const [streamStatus, setStreamStatus] = useState<StreamStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyOrderIds, setBusyOrderIds] = useState<Record<string, boolean>>({});

  // Cancel / Void modal state
  const [cancelTarget, setCancelTarget] = useState<StaffOrderView | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [managerPin, setManagerPin] = useState('');
  const [cancelErr, setCancelErr] = useState<string | null>(null);

  const triggerSound = useCallback((kind: KitchenSoundKind) => {
    if (alertVolumeRef.current !== 'off') {
      playKitchenSound(kind, { volumeOverride: alertVolumeRef.current });
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedVol = getAlertVolume();
    setAlertVolume(savedVol);
    alertVolumeRef.current = savedVol;
    if (window.localStorage.getItem(COMPLETED_COLLAPSED_KEY) === 'true') {
      setDoneCollapsed(true);
    }
    if (window.localStorage.getItem(KDS_THEME_KEY) === 'light') {
      setKdsTheme('light');
    }
    if (window.localStorage.getItem(KDS_LAYOUT_KEY) === 'rows') {
      setKdsLayout('rows');
    }
    const savedClearRaw = Number(window.localStorage.getItem(COMPLETED_CLEARED_KEY) || '0');
    if (
      Number.isFinite(savedClearRaw) &&
      savedClearRaw > 0 &&
      getLondonYmd(savedClearRaw) === getLondonYmd(Date.now())
    ) {
      setClearedAtMs(savedClearRaw);
    }
    return initKitchenAudioUnlock();
  }, []);

  const loadOrders = useCallback(async () => {
    const res = await apiFetch('/api/v1/orders', { schema: KitchenOrdersResponseSchema });
    setOrders(res.orders);
    setWarnMin(res.kdsWarnMinutes);
    setLateMin(res.kdsLateMinutes);
    setCompletedHideMin(res.kdsCompletedHideMinutes ?? 10);
    setNowMs(Date.now());
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch('/api/v1/auth/session', { schema: AuthSessionResponseSchema })
      .then(async (res) => {
        if (!active) return;
        if (!res.user) {
          router.replace('/staff/login');
          return;
        }
        setUser(res.user);
        await loadOrders();
      })
      .catch(() => {
        if (active) router.replace('/staff/login');
      });
    return () => {
      active = false;
    };
  }, [router, loadOrders]);

  useEffect(() => {
    if (!user) return;
    const unsub = connectRealtimeStream(['kitchen'], {
      onStatus: setStreamStatus,
      onEvent: (evt) => {
        if (evt.type === 'ORDER_CREATED' || evt.type === 'ORDER_UPDATED') {
          triggerSound(evt.type === 'ORDER_CREATED' ? 'new_order' : 'updated_order');
          const parsed = StaffOrderViewSchema.safeParse(evt.payload);
          if (parsed.success) {
            setOrders((prev) => {
              const idx = prev.findIndex((o) => o.id === parsed.data.id);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = parsed.data;
                return next;
              }
              return [...prev, parsed.data];
            });
            setNowMs(Date.now());
          }
        }
        void loadOrders();
      },
    });
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    const pollFallback = setInterval(() => {
      void loadOrders();
    }, 20_000);
    return () => {
      unsub();
      clearInterval(timer);
      clearInterval(pollFallback);
    };
  }, [user, loadOrders, triggerSound]);

  // Escape key closes modals / drawers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (cancelTarget) {
        setCancelTarget(null);
      } else if (selectedOrderId) {
        setSelectedOrderId(null);
      } else if (recallOpen) {
        setRecallOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancelTarget, selectedOrderId, recallOpen]);

  const toggleSoundPref = () => {
    const next = cycleAlertVolume();
    setAlertVolume(next);
    alertVolumeRef.current = next;
    if (next !== 'off') {
      playKitchenSound('start_prep', { force: true, volumeOverride: next });
    }
  };

  const moveOrder = async (
    order: StaffOrderView,
    targetStatus: OrderStatus,
    isUndo = false,
  ) => {
    setError(null);
    setBusyOrderIds((prev) => ({ ...prev, [order.id]: true }));
    try {
      await apiFetch(`/api/v1/orders/${order.id}/transition`, {
        method: 'POST',
        body: {
          targetStatus,
          expectedVersion: order.version,
          isUndo,
        },
      });
      if (isUndo) {
        triggerSound('undo_void');
      } else if (targetStatus === 'PREPARING') {
        triggerSound('start_prep');
      } else if (targetStatus === 'READY') {
        triggerSound('mark_ready');
      } else if (targetStatus === 'COMPLETED') {
        triggerSound('complete');
      }
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update order');
      await loadOrders();
    } finally {
      setBusyOrderIds((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
    }
  };

  const toggleLineStatus = async (order: StaffOrderView, lineId: string, current: OrderLineStatus) => {
    const next = nextLineStatus(current);
    setError(null);
    try {
      await apiFetch(`/api/v1/orders/${order.id}/lines/${lineId}/status`, {
        method: 'PATCH',
        body: { status: next },
      });
      triggerSound('line_tick');
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update dish status');
      await loadOrders();
    }
  };

  const markAllLinesReady = async (order: StaffOrderView) => {
    const pendingLines = order.lines.filter((l) => l.status !== 'READY' && l.status !== 'SERVED');
    if (pendingLines.length === 0) return;
    setError(null);
    setBusyOrderIds((prev) => ({ ...prev, [order.id]: true }));
    try {
      await Promise.all(
        pendingLines.map((l) =>
          apiFetch(`/api/v1/orders/${order.id}/lines/${l.id}/status`, {
            method: 'PATCH',
            body: { status: 'READY' },
          }),
        ),
      );
      triggerSound('line_tick');
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to mark dishes ready');
      await loadOrders();
    } finally {
      setBusyOrderIds((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
    }
  };

  const submitCancel = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelErr(null);
    try {
      await apiFetch(`/api/v1/orders/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: {
          targetStatus: 'CANCELLED',
          reason: cancelReason,
          managerPin,
          expectedVersion: cancelTarget.version,
        },
      });
      triggerSound('undo_void');
      if (selectedOrderId === cancelTarget.id) {
        setSelectedOrderId(null);
      }
      setCancelTarget(null);
      setCancelReason('');
      setManagerPin('');
      await loadOrders();
    } catch (err) {
      setCancelErr(err instanceof ApiClientError ? err.message : 'Unable to cancel order');
    }
  };

  const visibleKitchenOrders = useMemo(
    () => orders.filter((o) => !o.requiresApproval),
    [orders],
  );

  const stationDishCounts = useMemo(() => {
    const counts: Record<'ALL' | PrepStation, number> = {
      ALL: 0,
      WOK: 0,
      FRYER: 0,
      COLD: 0,
      GRILL: 0,
      DESSERT: 0,
      PASS: 0,
    };
    for (const o of visibleKitchenOrders) {
      if (o.status !== 'RECEIVED' && o.status !== 'PREPARING') continue;
      for (const l of o.lines) {
        if (l.status === 'READY' || l.status === 'SERVED') continue;
        counts.ALL += l.qty;
        counts[l.prepStation] += l.qty;
      }
    }
    return counts;
  }, [visibleKitchenOrders]);

  const kpis = useMemo(() => {
    const activeOrders = visibleKitchenOrders.filter(
      (o) =>
        o.status === 'RECEIVED' ||
        o.status === 'PREPARING' ||
        o.status === 'READY' ||
        o.status === 'SERVED' ||
        o.status === 'COLLECTED',
    );
    let lateCount = 0;
    let totalWaitMin = 0;
    for (const o of activeOrders) {
      const mins = Math.max(0, (nowMs - Date.parse(o.receivedAt)) / 60_000);
      totalWaitMin += mins;
      if (mins >= lateMin && (o.status === 'RECEIVED' || o.status === 'PREPARING')) {
        lateCount += 1;
      }
    }
    const avgWaitMin = activeOrders.length > 0 ? Math.round(totalWaitMin / activeOrders.length) : 0;
    return {
      activeCount: activeOrders.length,
      lateCount,
      avgWaitMin,
    };
  }, [visibleKitchenOrders, nowMs, lateMin]);

  const allDayItems = useMemo(() => {
    const map = new Map<string, { name: string; prepStation: PrepStation; qty: number }>();
    for (const o of visibleKitchenOrders) {
      if (o.status !== 'RECEIVED' && o.status !== 'PREPARING') continue;
      if (typeFilter !== 'ALL' && o.type !== typeFilter) continue;
      for (const l of o.lines) {
        if (l.status === 'READY' || l.status === 'SERVED') continue;
        if (station !== 'ALL' && l.prepStation !== station) continue;
        const key = `${l.name}::${l.prepStation}`;
        const existing = map.get(key);
        if (existing) {
          existing.qty += l.qty;
        } else {
          map.set(key, { name: l.name, prepStation: l.prepStation, qty: l.qty });
        }
      }
    }
    return [...map.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  }, [visibleKitchenOrders, station, typeFilter]);

  const allDayTotalQty = useMemo(
    () => allDayItems.reduce((sum, item) => sum + item.qty, 0),
    [allDayItems],
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
    return visibleKitchenOrders.filter((o) => {
      if (station !== 'ALL' && !o.lines.some((l) => l.prepStation === station)) {
        return false;
      }
      if (typeFilter !== 'ALL' && o.type !== typeFilter) {
        return false;
      }
      if (q) {
        const orderNoMatch = String(o.orderNumber).includes(q);
        const tableMatch = o.tableNumber !== null && `table ${o.tableNumber}`.includes(q);
        const dishMatch = o.lines.some((l) => l.name.toLowerCase().includes(q));
        if (!orderNoMatch && !tableMatch && !dishMatch) return false;
      }
      return true;
    });
  }, [visibleKitchenOrders, station, typeFilter, searchQuery]);

  const selectedOrder = useMemo(
    () =>
      selectedOrderId
        ? visibleKitchenOrders.find((o) => o.id === selectedOrderId) ?? null
        : null,
    [visibleKitchenOrders, selectedOrderId],
  );

  const allCompletedOrders = useMemo(
    () =>
      visibleKitchenOrders
        .filter((o) => o.status === 'COMPLETED')
        .sort(
          (a, b) =>
            Date.parse(b.completedAt ?? b.receivedAt) -
            Date.parse(a.completedAt ?? a.receivedAt),
        ),
    [visibleKitchenOrders],
  );

  const recentCompletedOrders = useMemo(() => {
    const windowMs = completedHideMin * 60_000;
    return filteredOrders
      .filter((o) => {
        if (o.status !== 'COMPLETED') return false;
        const doneMs = Date.parse(o.completedAt ?? o.receivedAt);
        if (clearedAtMs > 0 && doneMs < clearedAtMs) return false;
        return nowMs - doneMs <= windowMs;
      })
      .sort(
        (a, b) =>
          Date.parse(b.completedAt ?? b.receivedAt) -
          Date.parse(a.completedAt ?? a.receivedAt),
      );
  }, [filteredOrders, completedHideMin, clearedAtMs, nowMs]);

  const archivedCompletedCount = Math.max(
    0,
    allCompletedOrders.length - recentCompletedOrders.length,
  );

  const recallFilteredOrders = useMemo(() => {
    const q = recallSearch.trim().toLowerCase().replace(/^#/, '');
    return allCompletedOrders.filter((o) => {
      const ageMs = Math.max(0, nowMs - Date.parse(o.completedAt ?? o.receivedAt));
      if (recallWindow === '15m' && ageMs > 15 * 60_000) return false;
      if (recallWindow === '60m' && ageMs > 60 * 60_000) return false;
      if (recallWindow === 'earlier' && ageMs <= 60 * 60_000) return false;
      if (q) {
        const numMatch = String(o.orderNumber).includes(q);
        const tableMatch = o.tableNumber !== null && `t${o.tableNumber}`.includes(q);
        const dishMatch = o.lines.some((l) => l.name.toLowerCase().includes(q));
        if (!numMatch && !tableMatch && !dishMatch) return false;
      }
      return true;
    });
  }, [allCompletedOrders, recallWindow, recallSearch, nowMs]);

  const toggleDoneCollapsed = () => {
    setDoneCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(COMPLETED_COLLAPSED_KEY, String(next));
      }
      return next;
    });
  };

  const clearCompletedScreen = () => {
    const latestVisibleMs = recentCompletedOrders.reduce(
      (mx, o) => Math.max(mx, Date.parse(o.completedAt ?? o.receivedAt)),
      0,
    );
    const cutoff = latestVisibleMs > 0 ? latestVisibleMs + 1 : Date.now();
    setClearedAtMs(cutoff);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(COMPLETED_CLEARED_KEY, String(cutoff));
    }
  };

  const restoreClearedScreen = () => {
    setClearedAtMs(0);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(COMPLETED_CLEARED_KEY);
    }
  };

  const toggleKdsTheme = () => {
    setKdsTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(KDS_THEME_KEY, next);
      }
      return next;
    });
  };

  const toggleKdsLayout = (next: 'cols' | 'rows') => {
    setKdsLayout(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(KDS_LAYOUT_KEY, next);
    }
  };

  if (!user) {
    return (
      <div className="kds-shell min-h-screen flex items-center justify-center p-6 font-semibold">
        Loading Kitchen Display…
      </div>
    );
  }

  return (
    <div className={`kds-shell min-h-screen flex flex-col${kdsTheme === 'light' ? ' is-light' : ''}`}>
      <StaffBar
        user={user}
        stationMode
        rightSlot={
          <>
            <span className="kds-clock num" aria-label="Current kitchen clock">
              {formatLondonTime(new Date(nowMs).toISOString())}
            </span>
            <span
              className={`sbtn kds-live-pill${streamStatus === 'live' ? ' is-live' : ''}`}
            >
              <span className="kds-live-dot" aria-hidden="true" />
              <span data-testid="sse-status">
                {streamStatus === 'live' ? 'Live' : streamStatus}
              </span>
            </span>
            <button
              type="button"
              className="sbtn"
              onClick={toggleSoundPref}
              title="Cycle alert volume: Loud / Normal / Off"
            >
              <span>{formatAlertVolumeLabel(alertVolume)}</span>
            </button>
            <button
              type="button"
              className="sbtn"
              onClick={() =>
                playKitchenSound('new_order', {
                  force: true,
                  volumeOverride: alertVolume === 'off' ? 'loud' : alertVolume,
                })
              }
              title="Play test bell"
            >
              <span>Test bell</span>
            </button>
            <button
              type="button"
              className="sbtn"
              onClick={toggleKdsTheme}
              title={kdsTheme === 'dark' ? 'Switch to daylight theme' : 'Switch to dark theme'}
            >
              <span>{kdsTheme === 'dark' ? 'Daylight' : 'Dark'}</span>
            </button>
          </>
        }
      />

      <div className="k-summary-bar" aria-label="Kitchen status summary">
        <div className="k-summary-metrics">
          <span className="k-metric">
            Active Orders <b className="num">{kpis.activeCount}</b>
          </span>
          <span
            className={`k-metric ${
              kpis.avgWaitMin >= lateMin ? 'is-late' : kpis.avgWaitMin >= warnMin ? 'is-warn' : ''
            }`}
          >
            Avg Prep Time <b className="num">{kpis.avgWaitMin}m</b>
          </span>
          <span className={`k-metric ${kpis.lateCount > 0 ? 'is-late' : ''}`}>
            Late ({lateMin}m+) <b className="num">{kpis.lateCount}</b>
          </span>
        </div>

        <div className="k-summary-allday" aria-label="Live all-day dish queue">
          <span className="k-summary-allday-label">All-Day:</span>
          {allDayItems.length === 0 ? (
            <span className="k-summary-idle">0 dishes pending</span>
          ) : (
            <>
              {allDayItems.slice(0, 8).map((item) => (
                <button
                  key={`${item.name}-${item.prepStation}`}
                  type="button"
                  className="k-summary-pill"
                  onClick={() => setShowAllDay((v) => !v)}
                  title={`${STATION_LABELS[item.prepStation]} · Click to view full All-Day breakdown`}
                >
                  <b className="num">{item.qty}×</b>
                  <span>{item.name}</span>
                </button>
              ))}
              {allDayItems.length > 8 && (
                <button
                  type="button"
                  className="k-summary-pill"
                  onClick={() => setShowAllDay((v) => !v)}
                >
                  +{allDayItems.length - 8} more
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="kbar">
        <div className="k-stations" role="group" aria-label="Prep stations">
          {STATIONS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStation(st)}
              className={`k-st-btn ${station === st ? 'active' : ''}`}
            >
              <span>{STATION_LABELS[st]}</span>
              <i className="num">{stationDishCounts[st]}</i>
            </button>
          ))}
        </div>

        <div className="k-filters">
          <select
            className="k-sel"
            aria-label="Filter order type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | OrderType)}
          >
            {ORDER_TYPES.map((ot) => (
              <option key={ot.value} value={ot.value}>
                {ot.label}
              </option>
            ))}
          </select>

          <input
            type="search"
            className="k-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order or dish"
            aria-label="Search kitchen orders"
          />

          <button
            type="button"
            className={`k-allday-btn ${showAllDay ? 'active' : ''}`}
            onClick={() => setShowAllDay((v) => !v)}
          >
            All-Day (<span className="num">{allDayTotalQty}</span>)
          </button>

          <button
            type="button"
            data-testid="kds-recall-btn"
            className={`k-allday-btn ${recallOpen ? 'active' : ''}`}
            onClick={() => setRecallOpen(true)}
            title="Inspect & recall any completed order from today"
          >
            Recall (<span className="num">{allCompletedOrders.length}</span>)
          </button>

          <div className="k-view-seg" role="group" aria-label="Board layout">
            <button
              type="button"
              className={kdsLayout === 'cols' ? 'active' : ''}
              onClick={() => toggleKdsLayout('cols')}
            >
              Columns
            </button>
            <button
              type="button"
              className={kdsLayout === 'rows' ? 'active' : ''}
              onClick={() => toggleKdsLayout('rows')}
            >
              Rows
            </button>
          </div>
        </div>
      </div>

      {showAllDay && (
        <div className="k-allday" data-testid="k-allday-panel">
          <div className="k-allday-h">
            <span>Active dish production summary</span>
            <small>{allDayTotalQty} items remaining</small>
          </div>
          {allDayItems.length === 0 ? (
            <p className="k-empty">No pending dishes across active stations.</p>
          ) : (
            <div className="k-allday-grid">
              {allDayItems.map((item) => (
                <div key={`${item.name}-${item.prepStation}`} className="k-allday-chip">
                  <b className="num">{item.qty}×</b>
                  <span>{item.name}</span>
                  <em>{STATION_LABELS[item.prepStation]}</em>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="px-4 pt-2 text-[13px] font-semibold text-[#FCA5A5]">{error}</div>
      )}

      <div className="kwrap">
        <div className={kdsLayout === 'cols' ? 'kds-board-cols' : 'kds-board-rows'}>
          {KCOLS.filter((c) => c.key !== 'done').map((col) => {
            const matchingOrders = filteredOrders.filter((o) => col.statuses.includes(o.status));
            const emptyMsg = EMPTY_LANE_COPY[col.key as 'new' | 'prep' | 'ready'];

            return (
              <section
                key={col.key}
                className="klane"
                data-s={col.key}
                data-testid={`kcol-${col.key}`}
              >
                <div className="klane-h">
                  <div className="klane-title">
                    <span className="klane-dot" />
                    <span>{col.title}</span>
                  </div>
                  <i className={`num ${matchingOrders.length > 0 ? 'has-items' : ''}`}>
                    {matchingOrders.length}
                  </i>
                </div>

                {matchingOrders.length === 0 ? (
                  <div className="k-empty-box">
                    <span className="k-empty-dot" aria-hidden="true">
                      <Icon name="clock" className="w-4 h-4 stroke-current fill-none" />
                    </span>
                    <span>{emptyMsg}</span>
                  </div>
                ) : (
                  <div className={kdsLayout === 'cols' ? 'klane-col-stack' : 'klane-grid'}>
                    {matchingOrders.map((o) => {
                      const elapsedMs = Math.max(0, nowMs - new Date(o.receivedAt).getTime());
                      const mins = Math.floor(elapsedMs / 60_000);
                      const timerCls =
                        mins >= lateMin ? 'late' : mins >= warnMin ? 'warn' : 'ok';
                      const urgencyCls =
                        mins >= lateMin ? 'is-late' : mins >= warnMin ? 'is-warn' : '';

                      const typeTag =
                        o.type === 'DINE_IN'
                          ? `Dine-In${o.tableNumber ? ` · T${o.tableNumber}` : ''}`
                          : o.type[0] + o.type.slice(1).toLowerCase();
                      const undoTo = UNDO_TARGET[o.status];

                      const visibleLines = o.lines.filter(
                        (l) => station === 'ALL' || l.prepStation === station,
                      );
                      const totalQty = o.lines.reduce((s, l) => s + l.qty, 0);
                      const readyQty = o.lines.reduce(
                        (s, l) => (l.status === 'READY' || l.status === 'SERVED' ? s + l.qty : s),
                        0,
                      );
                      const orderAllergens = Array.from(
                        new Set<Allergen>(o.lines.flatMap((l) => l.allergens)),
                      );
                      const isBusy = Boolean(busyOrderIds[o.id]);

                      const headPreview = visibleLines
                        .slice(0, 2)
                        .map((l) => `${l.qty}× ${l.name}`)
                        .join(', ');
                      const extraCount = Math.max(0, visibleLines.length - 2);
                      const dishPreview =
                        visibleLines.length === 0
                          ? 'No matching dishes'
                          : extraCount > 0
                            ? `${headPreview} +${extraCount} more`
                            : headPreview;

                      return (
                        <article
                          key={o.id}
                          className={`kt kt-compact kt-clickable ${urgencyCls} ${o.isUpdated ? 'is-updated' : ''}`}
                          data-testid={`kt-${o.orderNumber}`}
                          onClick={() => setSelectedOrderId(o.id)}
                          title="Click to inspect full order & check off dishes"
                        >
                          <div className="kt-h">
                            <div className="flex items-center gap-2 min-w-0">
                              <b>#{o.orderNumber}</b>
                              <span className={`kt-tag ${serviceTypeBadgeClass(o.type)}`}>
                                {typeTag}
                              </span>
                              {o.isUpdated && <span className="kt-tag upd">UPDATED</span>}
                            </div>
                            <span className={`kt-time num ${timerCls}`}>
                              {formatElapsed(elapsedMs)}
                            </span>
                          </div>

                          <div className="kt-meta-row">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="kt-tag src">
                                {o.source === 'ONLINE' ? 'Online' : o.source === 'QR' ? 'QR' : 'Till'}
                              </span>
                              {o.guestInitial && <span className="kt-tag src">{o.guestInitial}</span>}
                              <span className={`kt-tag src ${o.isPaid ? 'text-ok border-ok' : ''}`}>
                                {o.isPaid ? 'Paid' : 'Unpaid'}
                              </span>
                            </div>
                            {orderAllergens.length > 0 && (
                              <span
                                className="kt-allergy-pill"
                                title={orderAllergens.join(', ')}
                              >
                                Allergy ({orderAllergens.length})
                              </span>
                            )}
                          </div>

                          <div className="kt-summary">
                            <div className="kt-summary-top">
                              <span className="kt-dish-preview">{dishPreview}</span>
                              <span className="kt-open-cue">Open →</span>
                            </div>

                            {totalQty > 0 && (
                              <div className="kt-prog">
                                <div className="kt-prog-bar">
                                  <span
                                    style={{
                                      width: `${Math.round((readyQty / totalQty) * 100)}%`,
                                    }}
                                  />
                                </div>
                                <small className="num">
                                  {readyQty}/{totalQty} ready
                                </small>
                              </div>
                            )}
                          </div>

                          <div className="kt-f" onClick={(e) => e.stopPropagation()}>
                            {col.nextStatus && (
                              <button
                                type="button"
                                className="go"
                                disabled={isBusy}
                                onClick={() => void moveOrder(o, col.nextStatus!)}
                              >
                                {col.nextLabel}
                              </button>
                            )}
                            {undoTo && (
                              <button
                                type="button"
                                className="back"
                                disabled={isBusy}
                                onClick={() => void moveOrder(o, undoTo, true)}
                              >
                                Undo
                              </button>
                            )}
                            {(o.status === 'RECEIVED' || o.status === 'PREPARING') && (
                              <button
                                type="button"
                                className="back void"
                                disabled={isBusy}
                                onClick={() => {
                                  setCancelTarget(o);
                                  setCancelErr(null);
                                }}
                              >
                                Void
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* Sleek Completed Dock at Bottom */}
        <section
          className="klane klane-done"
          data-s="done"
          data-testid="kcol-done"
        >
          <div className="klane-h flex-wrap gap-2" style={{ paddingBottom: recentCompletedOrders.length > 0 && !doneCollapsed ? 10 : 0, borderBottom: recentCompletedOrders.length > 0 && !doneCollapsed ? '1px solid var(--kds-border)' : '0' }}>
            <div className="klane-title flex-wrap">
              <span className="klane-dot" />
              <span>Recently completed ({completedHideMin}m)</span>
              <i className={`num ${recentCompletedOrders.length > 0 ? 'has-items' : ''}`}>
                {recentCompletedOrders.length}
              </i>
              {archivedCompletedCount > 0 && (
                <span
                  className="text-[13.5px] font-medium"
                  style={{ color: 'var(--kds-text-2)' }}
                >
                  · {archivedCompletedCount} older in Recall
                </span>
              )}
              {recentCompletedOrders.length === 0 && !doneCollapsed && (
                <span
                  className="text-[13.5px] font-medium ml-2"
                  style={{ color: 'var(--kds-text-2)' }}
                >
                  No orders completed in the last {completedHideMin}m
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {recentCompletedOrders.length > 0 && (
                <button
                  type="button"
                  onClick={clearCompletedScreen}
                  className="klane-done-btn"
                >
                  Clear screen
                </button>
              )}
              {allCompletedOrders.length > 0 && clearedAtMs > 0 && recentCompletedOrders.length === 0 && (
                <button
                  type="button"
                  onClick={restoreClearedScreen}
                  className="klane-done-btn"
                >
                  Restore
                </button>
              )}
              <button
                type="button"
                onClick={() => setRecallOpen(true)}
                className="klane-done-btn"
              >
                Recall ({allCompletedOrders.length})
              </button>
              <button
                type="button"
                onClick={toggleDoneCollapsed}
                className="klane-done-btn"
              >
                {doneCollapsed ? 'Expand' : 'Collapse'}
              </button>
            </div>
          </div>

          {!doneCollapsed && recentCompletedOrders.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {recentCompletedOrders.slice(0, 8).map((o) => {
                const typeTag =
                  o.type === 'DINE_IN'
                    ? `Dine-In${o.tableNumber ? ` · T${o.tableNumber}` : ''}`
                    : o.type[0] + o.type.slice(1).toLowerCase();
                const cookDur = formatCookDuration(o.receivedAt, o.completedAt);
                const ago = formatRelativeAgo(o.completedAt ?? o.receivedAt, nowMs);
                const headPreview = o.lines
                  .slice(0, 2)
                  .map((l) => `${l.qty}× ${l.name}`)
                  .join(', ');
                const extra = Math.max(0, o.lines.length - 2);
                const preview = extra > 0 ? `${headPreview} +${extra}` : headPreview;
                const isBusy = Boolean(busyOrderIds[o.id]);

                return (
                  <article
                    key={o.id}
                    data-testid={`kt-${o.orderNumber}`}
                    onClick={() => setSelectedOrderId(o.id)}
                    title="Click to inspect full order or recall"
                    className="kt-done-card"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <b className="text-[16px] font-bold num">
                          #{o.orderNumber}
                        </b>
                        <span className={`kt-tag ${serviceTypeBadgeClass(o.type)} truncate`}>
                          {typeTag}
                        </span>
                      </div>
                      <span className="kt-done-badge num">
                        Done in {cookDur}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2 text-[13.5px] font-medium">
                      <span className="truncate">{preview}</span>
                      <span
                        className="text-[12px] whitespace-nowrap"
                        style={{ color: 'var(--kds-text-2)' }}
                      >
                        {ago}
                      </span>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2.5 pt-2 border-t border-white/10"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedOrderId(o.id)}
                        className="kt-done-details-btn"
                      >
                        Details →
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void moveOrder(o, 'READY', true)}
                        className="klane-done-btn"
                      >
                        Undo
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Completed Orders Recall Drawer / Modal */}
      {recallOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setRecallOpen(false)} />
          <div
            className="modal"
            style={{ width: 'min(880px, calc(100% - 28px))' }}
            role="dialog"
            aria-modal="true"
            data-testid="kds-recall-modal"
          >
            <div className="ov-head">
              <div>
                <h2>Completed Orders &amp; Recall ({allCompletedOrders.length} today)</h2>
                <p className="text-[12px] text-stone m-0 mt-0.5">
                  Live lane auto-hides completed tickets after {completedHideMin} minutes. Recall any
                  order to Ready at any time.
                </p>
              </div>
              <button
                type="button"
                className="xbtn"
                onClick={() => setRecallOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', `All today (${allCompletedOrders.length})`],
                      ['15m', 'Last 15m'],
                      ['60m', 'Last hour'],
                      ['earlier', 'Earlier (>1h)'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setRecallWindow(key)}
                      className={`h-8 px-3 rounded-[4px] border text-[12px] font-bold ${
                        recallWindow === key
                          ? 'bg-ink border-ink text-white'
                          : 'bg-canvas border-line text-stone hover:border-ink hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {clearedAtMs > 0 && (
                    <button
                      type="button"
                      onClick={restoreClearedScreen}
                      className="h-8 px-3 rounded-[4px] border border-ok text-ok bg-white text-[12px] font-bold hover:bg-ok hover:text-white"
                    >
                      Show cleared on board
                    </button>
                  )}
                </div>
                <input
                  type="search"
                  className="inp"
                  style={{ width: 220, height: 34 }}
                  value={recallSearch}
                  onChange={(e) => setRecallSearch(e.target.value)}
                  placeholder="Search #order, table, dish…"
                />
              </div>

              {recallFilteredOrders.length === 0 ? (
                <p className="tk-empty py-6">No completed orders match this filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="hist">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Completed</th>
                        <th>Type</th>
                        <th>Dishes</th>
                        <th>Cook time</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {recallFilteredOrders.map((o) => {
                        const isBusy = Boolean(busyOrderIds[o.id]);
                        return (
                          <tr key={o.id}>
                            <td>
                              <b>#{o.orderNumber}</b>
                            </td>
                            <td>
                              <div>{formatLondonTime(o.completedAt ?? o.receivedAt)}</div>
                              <small className="text-stone">
                                {formatRelativeAgo(o.completedAt ?? o.receivedAt, nowMs)}
                              </small>
                            </td>
                            <td>
                              {o.type.replace('_', '-')}
                              {o.tableNumber ? ` · T${o.tableNumber}` : ''}
                            </td>
                            <td className="max-w-[260px] truncate text-stone">
                              {o.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')}
                            </td>
                            <td>
                              <span className="pill paid">
                                {formatCookDuration(o.receivedAt, o.completedAt)}
                              </span>
                            </td>
                            <td className="r" style={{ whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="mini"
                                onClick={() => {
                                  setRecallOpen(false);
                                  setSelectedOrderId(o.id);
                                }}
                              >
                                Inspect
                              </button>{' '}
                              <button
                                type="button"
                                className="mini"
                                disabled={isBusy}
                                onClick={async () => {
                                  await moveOrder(o, 'READY', true);
                                }}
                              >
                                Recall to Ready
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
        </div>
      )}

      {/* Clear Order Detail Inspector Modal */}
      {selectedOrder && (() => {
        const order = selectedOrder;
        const { nextLabel, nextStatus } = getColumnActionForOrder(order.status);
        const undoTo = UNDO_TARGET[order.status];
        const elapsedMs = Math.max(0, nowMs - Date.parse(order.receivedAt));
        const elapsedMins = Math.floor(elapsedMs / 60_000);
        const modalTimerCls =
          elapsedMins >= lateMin ? 'late' : elapsedMins >= warnMin ? 'warn' : 'ok';
        const orderAllergens = Array.from(
          new Set<Allergen>(order.lines.flatMap((l) => l.allergens)),
        );
        const hasUnreadyLines = order.lines.some(
          (l) => l.status !== 'READY' && l.status !== 'SERVED',
        );
        const isBusy = Boolean(busyOrderIds[order.id]);

        const steps: Array<{ label: string; at: string | null; active: boolean; done: boolean }> = [
          {
            label: 'New / Queued',
            at: order.receivedAt,
            active: order.status === 'RECEIVED',
            done: ['PREPARING', 'READY', 'SERVED', 'COLLECTED', 'COMPLETED'].includes(order.status),
          },
          {
            label: 'Preparing',
            at: order.preparingAt,
            active: order.status === 'PREPARING',
            done: ['READY', 'SERVED', 'COLLECTED', 'COMPLETED'].includes(order.status),
          },
          {
            label: 'Ready',
            at: order.readyAt,
            active: ['READY', 'SERVED', 'COLLECTED'].includes(order.status),
            done: order.status === 'COMPLETED',
          },
          {
            label: 'Completed',
            at: order.completedAt,
            active: order.status === 'COMPLETED',
            done: order.status === 'COMPLETED',
          },
        ];

        return (
          <div className="ov open" data-testid="k-order-modal">
            <div className="ov-bg" onClick={() => setSelectedOrderId(null)} />
            <div className="modal k-detail-modal" role="dialog" aria-modal="true" aria-labelledby="kDetailTitle">
              <div className="ov-head">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 id="kDetailTitle" className="num">
                    Order #{order.orderNumber}
                  </h2>
                  <span className={`kt-tag ${serviceTypeBadgeClass(order.type)}`}>
                    {order.type === 'DINE_IN'
                      ? `Dine-In${order.tableNumber ? ` · Table ${order.tableNumber}` : ''}`
                      : order.type[0] + order.type.slice(1).toLowerCase()}
                  </span>
                  <span className="kt-tag src">
                    {order.source === 'ONLINE' ? 'Online' : order.source === 'QR' ? 'QR' : 'Till'}
                  </span>
                  {order.guestInitial && <span className="kt-tag src">{order.guestInitial}</span>}
                  <span className={`kt-tag src ${order.isPaid ? 'text-ok border-ok' : ''}`}>
                    {order.isPaid ? 'Paid' : 'Unpaid'}
                  </span>
                  {order.isUpdated && <span className="kt-tag upd">UPDATED</span>}
                </div>
                <div className="flex items-center gap-3">
                  <span className={`kt-time num ${modalTimerCls}`}>
                    Elapsed {formatElapsed(elapsedMs)}
                  </span>
                  <button
                    type="button"
                    className="xbtn"
                    onClick={() => setSelectedOrderId(null)}
                    aria-label="Close order details"
                  >
                    <Icon name="x" />
                  </button>
                </div>
              </div>

              <div className="ov-body grid gap-5">
                <div className="k-stepper" aria-label="Order progress stages">
                  {steps.map((st, i) => (
                    <div
                      key={st.label}
                      className={`k-step ${st.active ? 'is-active' : ''} ${st.done ? 'is-done' : ''}`}
                    >
                      <small className="num">0{i + 1}</small>
                      <b>{st.label}</b>
                      <span className="num">{formatLondonTime(st.at)}</span>
                    </div>
                  ))}
                </div>

                {orderAllergens.length > 0 && (
                  <div className="k-detail-allergy" role="alert">
                    <strong>ALLERGEN WARNING:</strong> {orderAllergens.join(' · ')}
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                    <h3 className="h3" style={{ fontSize: 18 }}>
                      Dish Checklist ({order.lines.length} lines)
                    </h3>
                    {order.status === 'PREPARING' && hasUnreadyLines && (
                      <button
                        type="button"
                        className="btn ghost sm"
                        disabled={isBusy}
                        onClick={() => void markAllLinesReady(order)}
                      >
                        Mark all dishes ready
                      </button>
                    )}
                  </div>

                  <div className="k-detail-lines">
                    {order.lines.map((l) => {
                      const isDoneLine = l.status === 'READY' || l.status === 'SERVED';
                      const isPrepLine = l.status === 'PREPARING';
                      return (
                        <div
                          key={l.id}
                          className={`k-detail-line ${isDoneLine ? 'is-done' : ''}`}
                        >
                          <div className="k-detail-qty num">{l.qty}×</div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <b className="text-[16px]">{l.name}</b>
                              <span className="k-st">{l.prepStation}</span>
                              {l.isUpdatedLine && <span className="k-new-badge">NEW</span>}
                            </div>
                            {l.modifiers.length > 0 && (
                              <p className="text-[13px] font-semibold text-crimson mt-1">
                                {l.modifiers.join(' · ')}
                              </p>
                            )}
                            {l.kitchenNote && (
                              <div className="k-note mt-1.5">NOTE: {l.kitchenNote}</div>
                            )}
                            {l.allergens.length > 0 && (
                              <p className="text-[12px] font-bold text-crimson mt-1">
                                ALLERGENS: {l.allergens.join(', ')}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            className={`k-detail-state ${isDoneLine ? 'is-done' : isPrepLine ? 'is-prep' : ''}`}
                            onClick={() => void toggleLineStatus(order, l.id, l.status)}
                          >
                            {lineStatusLabel(l.status)}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {order.statusEvents.length > 0 && (
                  <div>
                    <h3 className="h3 mb-2" style={{ fontSize: 16 }}>
                      Audit Timeline
                    </h3>
                    <ul className="k-timeline">
                      {order.statusEvents.map((ev) => (
                        <li key={ev.id}>
                          <span className="num">{formatLondonTime(ev.createdAt)}</span>
                          <b>
                            {ev.fromStatus ? `${ev.fromStatus} → ${ev.toStatus}` : ev.toStatus}
                          </b>
                          <small>{ev.reason || ''}</small>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="ov-foot k-detail-foot">
                {undoTo && (
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={isBusy}
                    onClick={() => void moveOrder(order, undoTo, true)}
                  >
                    Undo
                  </button>
                )}
                {(order.status === 'RECEIVED' || order.status === 'PREPARING') && (
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={isBusy}
                    onClick={() => {
                      setCancelTarget(order);
                      setCancelErr(null);
                    }}
                  >
                    Void Order
                  </button>
                )}
                {nextStatus && (
                  <button
                    type="button"
                    className="btn"
                    disabled={isBusy}
                    onClick={() => void moveOrder(order, nextStatus)}
                  >
                    {nextLabel}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {cancelTarget && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setCancelTarget(null)} />
          <div className="modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>Cancel / Void #{cancelTarget.orderNumber}</h2>
              <button type="button" className="xbtn" onClick={() => setCancelTarget(null)}>
                <Icon name="x" />
              </button>
            </div>
            <form className="ov-body form" onSubmit={(e) => void submitCancel(e)}>
              <label className="field">
                <span>Reason</span>
                <input
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Customer cancelled / kitchen error"
                />
              </label>
              <label className="field">
                <span>Manager / Owner PIN</span>
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  value={managerPin}
                  onChange={(e) => setManagerPin(e.target.value)}
                  placeholder="Enter manager PIN"
                />
              </label>
              {cancelErr && <p className="err">{cancelErr}</p>}
              <button type="submit" className="btn block">
                Confirm Void
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
