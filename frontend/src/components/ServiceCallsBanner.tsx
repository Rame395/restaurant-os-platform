'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveServiceCallsResponseSchema,
  SERVICE_CALL_REASON_META,
  ServiceCallViewSchema,
  type ServiceCallView,
} from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';
import { initKitchenAudioUnlock, playKitchenSound } from '@/lib/kitchen-audio';
import { connectRealtimeStream } from '@/lib/realtime';

const ESCALATION_MS = 3 * 60_000;
const REMINDER_INTERVAL_MS = 25_000;

function formatElapsed(createdAtIso: string, nowMs: number): { label: string; isUrgent: boolean } {
  const diff = Math.max(0, nowMs - new Date(createdAtIso).getTime());
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return { label: `${secs}s`, isUrgent: false };
  const mins = Math.floor(secs / 60);
  return { label: `${mins}m`, isUrgent: diff >= ESCALATION_MS };
}

export function ServiceCallsBanner() {
  const [calls, setCalls] = useState<ServiceCallView[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reminderMuted, setReminderMuted] = useState(false);
  const escalatedIdsRef = useRef<Set<string>>(new Set());
  const hasOpenCalls = calls.some((c) => c.status === 'OPEN');

  const loadCalls = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/service-calls/active', {
        schema: ActiveServiceCallsResponseSchema,
      });
      setCalls(res.calls);
    } catch {
      // Fail quietly if user lacks floor/pos/waiter scope
    }
  }, []);

  useEffect(() => {
    const cleanupAudio = initKitchenAudioUnlock();
    void loadCalls();

    const cleanupSse = connectRealtimeStream(['floor', 'pos'], {
      onEvent: (evt) => {
        if (evt.type === 'SERVICE_CALL_CREATED') {
          const parsed = ServiceCallViewSchema.safeParse(evt.payload);
          if (parsed.success) {
            playKitchenSound('service_call');
          }
          void loadCalls();
        } else if (evt.type === 'SERVICE_CALL_UPDATED') {
          void loadCalls();
        }
      },
    });

    const clockTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);

    return () => {
      cleanupAudio();
      cleanupSse();
      window.clearInterval(clockTimer);
    };
  }, [loadCalls]);

  useEffect(() => {
    for (const c of calls) {
      if (c.status === 'OPEN' && !escalatedIdsRef.current.has(c.id)) {
        const ageMs = nowMs - new Date(c.createdAt).getTime();
        if (ageMs >= ESCALATION_MS) {
          escalatedIdsRef.current.add(c.id);
          playKitchenSound('service_call');
        }
      }
    }
  }, [calls, nowMs]);

  useEffect(() => {
    if (!hasOpenCalls) {
      setReminderMuted(false);
      return;
    }
    if (reminderMuted) return;
    const reminder = window.setInterval(() => {
      playKitchenSound('service_call');
    }, REMINDER_INTERVAL_MS);
    return () => window.clearInterval(reminder);
  }, [hasOpenCalls, reminderMuted]);

  const act = async (id: string, action: 'ack' | 'resolve') => {
    setBusyId(id);
    try {
      await apiFetch(`/api/v1/service-calls/${id}/${action}`, { method: 'POST' });
      await loadCalls();
    } finally {
      setBusyId(null);
    }
  };

  if (calls.length === 0) return null;

  return (
    <section className="svc-banner" aria-label="Guest table service requests">
      <div className="svc-banner-inner">
        <div className="svc-banner-title">
          <span className="dot" style={{ background: 'var(--crimson)' }} />
          <b>Table Calls ({calls.length})</b>
          {hasOpenCalls && (
            <button
              type="button"
              className="svc-btn ack"
              style={{ marginLeft: 8 }}
              onClick={() => setReminderMuted((v) => !v)}
              title="Pause or resume repeat chime for open table calls"
            >
              {reminderMuted ? 'Sound muted' : 'Mute bell'}
            </button>
          )}
        </div>
        <div className="svc-list">
          {calls.map((c) => {
            const meta = SERVICE_CALL_REASON_META[c.reason];
            const elapsed = formatElapsed(c.createdAt, nowMs);
            const urgent = c.status === 'OPEN' && elapsed.isUrgent;
            return (
              <div
                key={c.id}
                data-testid={`svc-call-${c.id}`}
                className={`svc-chip ${urgent ? 'is-urgent' : ''} ${
                  c.status === 'ACKNOWLEDGED' ? 'is-ack' : ''
                }`}
              >
                <div className="svc-chip-info">
                  <span className="svc-tbl">T{c.tableNumber}</span>
                  <span className="svc-tag">{meta.label}</span>
                  <span className="svc-time num">{elapsed.label}</span>
                  {c.note && <span className="svc-note">· “{c.note}”</span>}
                  {c.status === 'ACKNOWLEDGED' && c.acknowledgedByName && (
                    <span className="svc-ack-by">({c.acknowledgedByName})</span>
                  )}
                </div>
                <div className="svc-chip-actions">
                  {c.status === 'OPEN' && (
                    <button
                      type="button"
                      className="svc-btn ack"
                      disabled={busyId === c.id}
                      onClick={() => void act(c.id, 'ack')}
                    >
                      On my way
                    </button>
                  )}
                  <button
                    type="button"
                    className="svc-btn done"
                    disabled={busyId === c.id}
                    onClick={() => void act(c.id, 'resolve')}
                  >
                    Done
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
