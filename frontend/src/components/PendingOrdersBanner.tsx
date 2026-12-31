'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatMoney,
  KitchenOrdersResponseSchema,
  StaffOrderViewSchema,
  type StaffOrderView,
} from '@shabankyo/shared';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { initKitchenAudioUnlock, playKitchenSound } from '@/lib/kitchen-audio';
import { connectRealtimeStream } from '@/lib/realtime';

interface PendingOrdersBannerProps {
  currencySymbol?: string;
  onOrderChanged?: () => void;
}

const REMINDER_INTERVAL_MS = 25_000;

export function PendingOrdersBanner({
  currencySymbol = '£',
  onOrderChanged,
}: PendingOrdersBannerProps) {
  const [pending, setPending] = useState<StaffOrderView[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reminderMuted, setReminderMuted] = useState(false);
  const prevCountRef = useRef(0);

  const loadPending = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/orders', { schema: KitchenOrdersResponseSchema });
      const list = res.orders
        .filter((o) => o.requiresApproval && o.status === 'RECEIVED')
        .sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt));
      if (list.length > prevCountRef.current) {
        playKitchenSound('pending_approval');
      }
      prevCountRef.current = list.length;
      setPending(list);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cleanupAudio = initKitchenAudioUnlock();
    void loadPending();

    const cleanup = connectRealtimeStream(['pos'], {
      onEvent: (event) => {
        if (!active) return;
        if (
          event.type === 'ORDER_PENDING_APPROVAL' ||
          event.type === 'ORDER_UPDATED' ||
          event.type === 'ORDER_CANCELLED'
        ) {
          if (event.type === 'ORDER_PENDING_APPROVAL') {
            playKitchenSound('pending_approval');
          }
          void loadPending();
        }
      },
    });

    const timer = window.setInterval(() => {
      if (active) void loadPending();
    }, 15_000);

    return () => {
      active = false;
      cleanupAudio();
      cleanup();
      window.clearInterval(timer);
    };
  }, [loadPending]);

  useEffect(() => {
    if (pending.length === 0) {
      setReminderMuted(false);
      return;
    }
    if (reminderMuted) return;
    const reminder = window.setInterval(() => {
      playKitchenSound('pending_approval');
    }, REMINDER_INTERVAL_MS);
    return () => window.clearInterval(reminder);
  }, [pending.length, reminderMuted]);

  const handleApprove = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    try {
      await apiFetch(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/approve`, {
        method: 'POST',
        schema: StaffOrderViewSchema,
      });
      await loadPending();
      onOrderChanged?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to approve order');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    try {
      await apiFetch(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/reject`, {
        method: 'POST',
        body: { reason: 'Rejected at counter' },
        schema: StaffOrderViewSchema,
      });
      await loadPending();
      onOrderChanged?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to reject order');
    } finally {
      setBusyId(null);
    }
  };

  if (pending.length === 0) return null;

  return (
    <section
      className="bg-white border-b-2 border-res px-4 py-3 grid gap-2.5"
      aria-label="Orders awaiting counter approval"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-[3px] bg-res text-white text-[11px] font-bold uppercase tracking-[0.08em]">
            {pending.length} PENDING APPROVAL
          </span>
          <span className="text-[13px] font-bold text-ink">
            Verify QR / online order before printing KOT &amp; sending to kitchen
          </span>
        </div>
        <div className="flex items-center gap-2">
          {error && <span className="text-[12.5px] font-semibold text-crimson">{error}</span>}
          <button
            type="button"
            onClick={() => setReminderMuted((v) => !v)}
            className="mini"
            title="Pause or resume repeat till bell for pending orders"
          >
            {reminderMuted ? 'Bell muted' : 'Mute bell'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2.5">
        {pending.map((ord) => {
          const itemSummary = ord.lines.map((l) => `${l.qty}× ${l.name}`).join(', ');
          return (
            <div
              key={ord.id}
              className="flex flex-wrap items-center justify-between gap-3 p-2.5 rounded-[4px] border border-res bg-canvas min-w-[290px] flex-1"
            >
              <div className="grid gap-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <b className="font-mono text-[14px] text-ink">#{ord.orderNumber}</b>
                  <span className="px-1.5 py-0.5 rounded-[3px] bg-ink text-white text-[11px] font-bold">
                    {ord.tableNumber ? `Table ${ord.tableNumber}` : ord.type}
                  </span>
                  <span className="text-[12px] font-bold text-stone">
                    {ord.source}
                    {ord.guestInitial ? ` · ${ord.guestInitial}` : ''}
                  </span>
                  <b className="text-[13px] text-crimson num">
                    {formatMoney(ord.totalMinor, currencySymbol)}
                  </b>
                </div>
                <div className="text-[12.5px] text-ink truncate max-w-[440px]" title={itemSummary}>
                  {itemSummary}
                </div>
                {ord.geoWarning && (
                  <div className="text-[11.5px] font-bold text-crimson">
                    ⚠ {ord.geoWarning}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={busyId === ord.id}
                  onClick={() => void handleApprove(ord.id)}
                  className="btn sm"
                  style={{ background: 'var(--ok)', borderColor: 'var(--ok)' }}
                >
                  Accept &amp; Print
                </button>
                <button
                  type="button"
                  disabled={busyId === ord.id}
                  onClick={() => void handleReject(ord.id)}
                  className="btn ghost sm"
                  style={{ color: 'var(--crimson)', borderColor: 'var(--crimson)' }}
                >
                  Reject
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
