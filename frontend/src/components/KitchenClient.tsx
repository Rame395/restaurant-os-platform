'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthResponseSchema,
  KitchenOrdersResponseSchema,
  type AuthUser,
  type OrderLineStatus,
  type OrderStatus,
  type PrepStation,
  type StaffOrderView,
} from '@shabankyo/shared';
import { Icon } from '@/components/Icon';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { connectRealtimeStream, type StreamStatus } from '@/lib/realtime';

type KdsColKey = 'new' | 'prep' | 'ready' | 'done';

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

function playKitchenChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore audio context errors
  }
}

export function KitchenClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [orders, setOrders] = useState<StaffOrderView[]>([]);
  const [warnMin, setWarnMin] = useState(15);
  const [lateMin, setLateMin] = useState(25);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [station, setStation] = useState<'ALL' | PrepStation>('ALL');
  const [soundOn, setSoundOn] = useState(false);
  const soundOnRef = useRef(false);
  soundOnRef.current = soundOn;
  const [streamStatus, setStreamStatus] = useState<StreamStatus>('connecting');
  const [error, setError] = useState<string | null>(null);

  // Cancel / Void modal state
  const [cancelTarget, setCancelTarget] = useState<StaffOrderView | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [managerPin, setManagerPin] = useState('');
  const [cancelErr, setCancelErr] = useState<string | null>(null);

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
        if ((evt.type === 'ORDER_CREATED' || evt.type === 'ORDER_UPDATED') && soundOnRef.current) {
          playKitchenChime();
        }
        void loadOrders();
      },
    });
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    const pollFallback = setInterval(() => {
      void loadOrders();
    }, 20_000);
    return () => {
      unsub();
      clearInterval(timer);
      clearInterval(pollFallback);
    };
  }, [user, loadOrders]);

  const moveOrder = async (
    order: StaffOrderView,
    targetStatus: OrderStatus,
    isUndo = false,
  ) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/orders/${order.id}/transition`, {
        method: 'POST',
        body: {
          targetStatus,
          expectedVersion: order.version,
          isUndo,
        },
      });
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update order');
      await loadOrders();
    }
  };

  const toggleLineStatus = async (order: StaffOrderView, lineId: string, current: OrderLineStatus) => {
    const next: OrderLineStatus =
      current === 'RECEIVED' ? 'PREPARING' : current === 'PREPARING' ? 'READY' : 'PREPARING';
    try {
      await apiFetch(`/api/v1/orders/${order.id}/lines/${lineId}/status`, {
        method: 'PATCH',
        body: { status: next },
      });
      await loadOrders();
    } catch {
      await loadOrders();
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
      setCancelTarget(null);
      setCancelReason('');
      setManagerPin('');
      await loadOrders();
    } catch (err) {
      setCancelErr(err instanceof ApiClientError ? err.message : 'Unable to cancel order');
    }
  };

  const filteredOrders = useMemo(() => {
    if (station === 'ALL') return orders;
    return orders.filter((o) => o.lines.some((l) => l.prepStation === station));
  }, [orders, station]);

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
              className="sbtn"
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                if (next) playKitchenChime();
              }}
            >
              <span>{soundOn ? 'Sound: On' : 'Sound: Off'}</span>
            </button>
          </>
        }
      />

      <div className="kbar">
        <span className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#A8A297]">
          Station
        </span>
        {STATIONS.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStation(st)}
            className={`h-[32px] px-3 rounded-[4px] text-[12px] font-semibold border ${
              station === st
                ? 'bg-white text-ink border-white'
                : 'text-[#D9D3C8] border-[#4A4642] hover:border-white'
            }`}
          >
            {st}
          </button>
        ))}
        {error && <span className="ml-auto text-[13px] font-semibold text-[#FCA5A5]">{error}</span>}
      </div>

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
                    const mins = Math.max(
                      0,
                      Math.floor((nowMs - new Date(o.receivedAt).getTime()) / 60_000),
                    );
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

                    return (
                      <article
                        key={o.id}
                        className="kt"
                        data-testid={`kt-${o.orderNumber}`}
                      >
                        <div className="kt-h">
                          <b>#{o.orderNumber}</b>
                          <span className={`kt-time ${timerCls}`}>
                            {col.key === 'done' ? 'Done' : `${mins} min`}
                          </span>
                        </div>

                        <div className="kt-tags">
                          <span className="kt-tag">{typeTag}</span>
                          <span className="kt-tag src">
                            {o.source === 'ONLINE' ? 'Online' : o.source === 'QR' ? 'QR' : 'Till'}
                          </span>
                          {o.guestInitial && <span className="kt-tag src">{o.guestInitial}</span>}
                          {o.isUpdated && <span className="kt-tag upd">UPDATED</span>}
                        </div>

                        <ul>
                          {o.lines
                            .filter((l) => station === 'ALL' || l.prepStation === station)
                            .map((l) => (
                              <li
                                key={l.id}
                                className={l.status === 'READY' || l.status === 'SERVED' ? 'line-ready' : ''}
                                onClick={() => void toggleLineStatus(o, l.id, l.status)}
                                title="Tap to toggle line ready"
                              >
                                <span className="q">{l.qty}×</span>
                                <span>
                                  {l.name}
                                  {l.modifiers
                                    .filter((m) => m !== 'Steamed rice' && m !== 'Steamed Rice')
                                    .map((m) => (
                                      <em key={m}>{m}</em>
                                    ))}
                                  {l.allergens.length > 0 && (
                                    <small>ALLERGY: {l.allergens.join(', ')}</small>
                                  )}
                                  {l.kitchenNote && <small>* {l.kitchenNote}</small>}
                                </span>
                              </li>
                            ))}
                        </ul>

                        <div className="kt-f">
                          {col.nextStatus && (
                            <button
                              type="button"
                              className="go"
                              onClick={() => void moveOrder(o, col.nextStatus!)}
                            >
                              {col.nextLabel}
                            </button>
                          )}
                          {undoTo && (
                            <button
                              type="button"
                              className="back"
                              onClick={() => void moveOrder(o, undoTo, true)}
                            >
                              Undo
                            </button>
                          )}
                          {(o.status === 'RECEIVED' || o.status === 'PREPARING') && (
                            <button
                              type="button"
                              className="back"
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
