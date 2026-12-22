'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthResponseSchema,
  KitchenOrdersResponseSchema,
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
import { initKitchenAudioUnlock, playKitchenSound, type KitchenSoundKind } from '@/lib/kitchen-audio';
import { connectRealtimeStream, type StreamStatus } from '@/lib/realtime';

type KdsColKey = 'new' | 'prep' | 'ready' | 'done';

const SOUND_STORAGE_KEY = 'sbk_kds_sound';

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

function nextLineStatus(current: OrderLineStatus): OrderLineStatus {
  if (current === 'RECEIVED') return 'PREPARING';
  if (current === 'PREPARING') return 'READY';
  return 'PREPARING';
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
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [station, setStation] = useState<'ALL' | PrepStation>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | OrderType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllDay, setShowAllDay] = useState(false);

  const [soundOn, setSoundOn] = useState(true);
  const soundOnRef = useRef(true);
  soundOnRef.current = soundOn;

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
    if (soundOnRef.current) {
      playKitchenSound(kind);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (saved === 'false') {
      setSoundOn(false);
      soundOnRef.current = false;
    } else {
      setSoundOn(true);
      soundOnRef.current = true;
    }
    return initKitchenAudioUnlock();
  }, []);

  const loadOrders = useCallback(async () => {
    const res = await apiFetch('/api/v1/orders', { schema: KitchenOrdersResponseSchema });
    setOrders(res.orders);
    setWarnMin(res.kdsWarnMinutes);
    setLateMin(res.kdsLateMinutes);
    setNowMs(Date.now());
  }, []);

  useEffect(() => {
    apiFetch('/api/v1/auth/me', { schema: AuthResponseSchema })
      .then(async (res) => {
        setUser(res.user);
        await loadOrders();
      })
      .catch(() => {
        router.replace('/staff/login');
      });
  }, [router, loadOrders]);

  useEffect(() => {
    if (!user) return;
    const unsub = connectRealtimeStream(['kitchen'], {
      onStatus: setStreamStatus,
      onEvent: (evt) => {
        if (evt.type === 'ORDER_CREATED') {
          triggerSound('new_order');
        } else if (evt.type === 'ORDER_UPDATED') {
          triggerSound('updated_order');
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

  // Escape key closes Order Detail Modal or Void Modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (cancelTarget) {
        setCancelTarget(null);
      } else if (selectedOrderId) {
        setSelectedOrderId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancelTarget, selectedOrderId]);

  const toggleSoundPref = () => {
    const next = !soundOn;
    setSoundOn(next);
    soundOnRef.current = next;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SOUND_STORAGE_KEY, String(next));
    }
    if (next) {
      playKitchenSound('new_order');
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
    for (const o of orders) {
      if (o.status !== 'RECEIVED' && o.status !== 'PREPARING') continue;
      for (const l of o.lines) {
        if (l.status === 'READY' || l.status === 'SERVED') continue;
        counts.ALL += l.qty;
        counts[l.prepStation] += l.qty;
      }
    }
    return counts;
  }, [orders]);

  const kpis = useMemo(() => {
    const activeOrders = orders.filter(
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
  }, [orders, nowMs, lateMin]);

  const allDayItems = useMemo(() => {
    const map = new Map<string, { name: string; prepStation: PrepStation; qty: number }>();
    for (const o of orders) {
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
  }, [orders, station, typeFilter]);

  const allDayTotalQty = useMemo(
    () => allDayItems.reduce((sum, item) => sum + item.qty, 0),
    [allDayItems],
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
    return orders.filter((o) => {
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
  }, [orders, station, typeFilter, searchQuery]);

  const selectedOrder = useMemo(
    () => (selectedOrderId ? orders.find((o) => o.id === selectedOrderId) ?? null : null),
    [orders, selectedOrderId],
  );

  if (!user) {
    return (
      <div className="min-h-screen bg-ink text-white flex items-center justify-center p-6 font-semibold">
        Loading Kitchen Display…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink flex flex-col">
      <StaffBar
        user={user}
        rightSlot={
          <>
            <span
              data-testid="sse-status"
              className={`sbtn ${streamStatus === 'live' ? 'text-white border-ok' : ''}`}
            >
              <span>{streamStatus === 'live' ? 'Live' : streamStatus}</span>
            </span>
            <button
              type="button"
              className={`sbtn ${soundOn ? 'text-white border-ok bg-ok/20' : ''}`}
              onClick={toggleSoundPref}
            >
              <span>{soundOn ? 'Sound: On' : 'Sound: Off'}</span>
            </button>
            <button
              type="button"
              className="sbtn"
              onClick={() => playKitchenSound('new_order')}
              title="Play test bell"
            >
              <span>Test Bell</span>
            </button>
          </>
        }
      />

      <div className="kbar">
        <div className="k-kpis">
          <span className="k-kpi">
            Active <b className="num">{kpis.activeCount}</b>
          </span>
          <span className={`k-kpi ${kpis.lateCount > 0 ? 'is-late' : ''}`}>
            Late ({lateMin}m+) <b className="num">{kpis.lateCount}</b>
          </span>
          <span className="k-kpi">
            Avg Wait <b className="num">{kpis.avgWaitMin}m</b>
          </span>
        </div>

        <div className="k-stations" role="group" aria-label="Prep stations">
          {STATIONS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStation(st)}
              className={`k-st-btn ${station === st ? 'active' : ''}`}
            >
              <span>{st}</span>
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
            placeholder="Search #order, table, dish…"
            aria-label="Search kitchen orders"
          />

          <button
            type="button"
            className={`k-allday-btn ${showAllDay ? 'active' : ''}`}
            onClick={() => setShowAllDay((v) => !v)}
          >
            All-Day (<span className="num">{allDayTotalQty}</span>)
          </button>
        </div>
      </div>

      {showAllDay && (
        <div className="k-allday" data-testid="k-allday-panel">
          <div className="k-allday-h">
            <span>Active Dish Production Summary (Queued + Preparing)</span>
            <small>{allDayTotalQty} total items remaining</small>
          </div>
          {allDayItems.length === 0 ? (
            <p className="k-empty">No pending dishes across active stations.</p>
          ) : (
            <div className="k-allday-grid">
              {allDayItems.map((item) => (
                <div key={`${item.name}-${item.prepStation}`} className="k-allday-chip">
                  <b className="num">{item.qty}×</b>
                  <span>{item.name}</span>
                  <em>{item.prepStation}</em>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="px-4 pt-2 text-[13px] font-semibold text-[#FCA5A5]">{error}</div>
      )}

      <div className="kwrap flex-1">
        <div className="kds">
          {KCOLS.map((col) => {
            let list = filteredOrders.filter((o) => col.statuses.includes(o.status));
            if (col.key === 'done') list = [...list].reverse().slice(0, 12);

            return (
              <div key={col.key} className="kcol" data-s={col.key} data-testid={`kcol-${col.key}`}>
                <div className="kcol-h">
                  <span>{col.title}</span>
                  <i>{filteredOrders.filter((o) => col.statuses.includes(o.status)).length}</i>
                </div>

                {list.length === 0 ? (
                  <p className="k-empty">Nothing here.</p>
                ) : (
                  list.map((o) => {
                    const elapsedMs = Math.max(0, nowMs - new Date(o.receivedAt).getTime());
                    const mins = Math.floor(elapsedMs / 60_000);
                    const timerCls =
                      col.key === 'done'
                        ? ''
                        : mins >= lateMin
                          ? 'late'
                          : mins >= warnMin
                            ? 'warn'
                            : '';

                    const typeTag =
                      o.type === 'DINE_IN'
                        ? `Dine-In${o.tableNumber ? ` · Table ${o.tableNumber}` : ''}`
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

                    return (
                      <article
                        key={o.id}
                        className={`kt kt-clickable ${o.isUpdated ? 'is-updated' : ''}`}
                        data-testid={`kt-${o.orderNumber}`}
                        onClick={() => setSelectedOrderId(o.id)}
                      >
                        <div className="kt-h">
                          <div className="flex items-center gap-2">
                            <b>#{o.orderNumber}</b>
                            <button
                              type="button"
                              className="kt-inspect-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedOrderId(o.id);
                              }}
                              aria-label={`View details for order #${o.orderNumber}`}
                            >
                              View
                            </button>
                          </div>
                          <span className={`kt-time num ${timerCls}`}>
                            {col.key === 'done' ? 'Done' : formatElapsed(elapsedMs)}
                          </span>
                        </div>

                        <div className="kt-tags">
                          <span className="kt-tag">{typeTag}</span>
                          <span className="kt-tag src">
                            {o.source === 'ONLINE' ? 'Online' : o.source === 'QR' ? 'QR' : 'Till'}
                          </span>
                          {o.guestInitial && <span className="kt-tag src">{o.guestInitial}</span>}
                          <span className={`kt-tag src ${o.isPaid ? 'text-ok border-ok' : ''}`}>
                            {o.isPaid ? 'Paid' : 'Unpaid'}
                          </span>
                          {o.isUpdated && <span className="kt-tag upd">UPDATED</span>}
                        </div>

                        {orderAllergens.length > 0 && (
                          <div className="kt-allergy" role="note">
                            ALLERGY ALERT: {orderAllergens.join(', ')}
                          </div>
                        )}

                        {totalQty > 0 && col.key !== 'done' && (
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

                        <ul className="k-lines">
                          {visibleLines.map((l) => {
                            const isDoneLine = l.status === 'READY' || l.status === 'SERVED';
                            const isPrepLine = l.status === 'PREPARING';
                            return (
                              <li
                                key={l.id}
                                className={`k-line ${isDoneLine ? 'line-ready' : ''} ${l.isUpdatedLine ? 'is-new-line' : ''}`}
                              >
                                <button
                                  type="button"
                                  className={`k-chk ${isDoneLine ? 'is-done' : isPrepLine ? 'is-prep' : ''}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void toggleLineStatus(o, l.id, l.status);
                                  }}
                                  aria-label={`Toggle ${l.name} (${lineStatusLabel(l.status)})`}
                                  title={`Status: ${lineStatusLabel(l.status)} — click to cycle`}
                                >
                                  {isDoneLine ? '✓' : isPrepLine ? '~' : ''}
                                </button>

                                <div className="k-line-body">
                                  <div className="k-line-top">
                                    <span className="q num">{l.qty}×</span>
                                    <span className="k-dish">{l.name}</span>
                                    <span className="k-st">{l.prepStation}</span>
                                    {l.isUpdatedLine && <span className="k-new-badge">NEW</span>}
                                  </div>

                                  {l.modifiers
                                    .filter((m) => m !== 'Steamed rice' && m !== 'Steamed Rice')
                                    .map((m) => (
                                      <em key={m}>{m}</em>
                                    ))}

                                  {l.kitchenNote && (
                                    <div className="k-note">NOTE: {l.kitchenNote}</div>
                                  )}

                                  {l.allergens.length > 0 && (
                                    <small>ALLERGY: {l.allergens.join(', ')}</small>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>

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
                              className="back"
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
                  })
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Clear Order Detail Inspector Modal */}
      {selectedOrder && (() => {
        const order = selectedOrder;
        const { nextLabel, nextStatus } = getColumnActionForOrder(order.status);
        const undoTo = UNDO_TARGET[order.status];
        const elapsedMs = Math.max(0, nowMs - Date.parse(order.receivedAt));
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
                  <span className="kt-tag">
                    {order.type === 'DINE_IN'
                      ? `Dine-In${order.tableNumber ? ` · Table ${order.tableNumber}` : ''}`
                      : order.type}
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
                  <span className="kt-time num">Elapsed {formatElapsed(elapsedMs)}</span>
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
