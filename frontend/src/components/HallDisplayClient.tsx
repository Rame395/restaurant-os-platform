'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  DisplayBoardResponseSchema,
  type DisplayBoardResponse,
  type DisplayOrderCard,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { connectDisplayStream, type StreamStatus } from '@/lib/realtime';

const STORAGE_KEY = 'sbk_display_token';
const HIGHLIGHT_MS = 12_000;
const FADING_WINDOW_MS = 30_000;

export function HallDisplayClient() {
  const [token, setToken] = useState<string>('');
  const [tokenInput, setTokenInput] = useState<string>('');
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [pairingReady, setPairingReady] = useState(false);

  const [board, setBoard] = useState<DisplayBoardResponse | null>(null);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>('connecting');
  const [netOffline, setNetOffline] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [hideCursor, setHideCursor] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [highlightedUntil, setHighlightedUntil] = useState<Record<string, number>>({});
  const knownReadyIdsRef = useRef<Set<string> | null>(null);
  const soundOnRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  const playReadyChime = useCallback(() => {
    if (!soundOnRef.current || typeof window === 'undefined') return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtor();
      }
      const ac = audioCtxRef.current;
      if (ac.state === 'suspended') {
        void ac.resume();
      }
      const t0 = ac.currentTime;
      const playTone = (freq: number, start: number, dur: number) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.14, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(start);
        osc.stop(start + dur);
      };
      playTone(659.25, t0, 0.22);
      playTone(880, t0 + 0.18, 0.34);
    } catch {
      // Ignore Web Audio errors when autoplay is blocked
    }
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    soundOnRef.current = next;
    if (next) {
      playReadyChime();
    }
  };

  // Resolve initial device token from URL query string or localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token')?.trim();
    if (urlToken) {
      localStorage.setItem(STORAGE_KEY, urlToken);
      setToken(urlToken);
      setTokenInput(urlToken);
    } else {
      const saved = localStorage.getItem(STORAGE_KEY)?.trim() ?? '';
      setToken(saved);
      setTokenInput(saved);
    }
    setPairingReady(true);
  }, []);

  const fetchBoard = useCallback(
    async (activeToken: string) => {
      if (!activeToken) return;
      try {
        const data = await apiFetch(
          `/api/v1/display/board?token=${encodeURIComponent(activeToken)}`,
          { schema: DisplayBoardResponseSchema },
        );
        setNetOffline(false);
        setPairingError(null);
        setBoard(data);

        const nextReadyIds = new Set(data.ready.map((o) => o.id));
        const prevReadyIds = knownReadyIdsRef.current;

        if (prevReadyIds !== null) {
          const newlyReady = data.ready.filter((o) => !prevReadyIds.has(o.id));
          if (newlyReady.length > 0) {
            const expireAt = Date.now() + HIGHLIGHT_MS;
            setHighlightedUntil((prev) => {
              const next: Record<string, number> = {};
              for (const id of nextReadyIds) {
                if (prev[id] && prev[id]! > Date.now()) next[id] = prev[id]!;
              }
              for (const o of newlyReady) {
                next[o.id] = expireAt;
              }
              return next;
            });
            playReadyChime();
          }
        }
        knownReadyIdsRef.current = nextReadyIds;
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
          setPairingError(err.message);
          setBoard(null);
          knownReadyIdsRef.current = null;
        } else {
          setNetOffline(true);
        }
      }
    },
    [playReadyChime],
  );

  // Connect display SSE stream + immediate load
  useEffect(() => {
    if (!pairingReady || !token) return;

    void fetchBoard(token);

    return connectDisplayStream(token, {
      onEvent: () => {
        void fetchBoard(token);
      },
      onStatus: (status) => {
        setStreamStatus(status);
        if (status === 'live') {
          void fetchBoard(token);
        }
      },
    });
  }, [pairingReady, token, fetchBoard]);

  // Polling fallback: fast (5s) when reconnecting, slow reconciliation (30s) when live
  useEffect(() => {
    if (!pairingReady || !token) return;
    const intervalMs = streamStatus === 'live' && !netOffline ? 30_000 : 5_000;
    const id = setInterval(() => {
      void fetchBoard(token);
    }, intervalMs);
    return () => clearInterval(id);
  }, [pairingReady, token, streamStatus, netOffline, fetchBoard]);

  // 1s UI tick for live clock, fade window, and highlight expiry pruning
  useEffect(() => {
    const id = setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      setHighlightedUntil((prev) => {
        const keys = Object.keys(prev);
        if (keys.length === 0) return prev;
        let changed = false;
        const next: Record<string, number> = {};
        for (const k of keys) {
          if (prev[k]! > t) next[k] = prev[k]!;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Auto-hide cursor after 3s of inactivity on active display
  useEffect(() => {
    if (!board || pairingError) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetCursor = () => {
      setHideCursor(false);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setHideCursor(true), 3000);
    };
    resetCursor();
    window.addEventListener('mousemove', resetCursor);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('mousemove', resetCursor);
    };
  }, [board, pairingError]);

  const submitPairing = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) {
      setPairingError('Enter a valid device token');
      return;
    }
    localStorage.setItem(STORAGE_KEY, cleaned);
    setPairingError(null);
    knownReadyIdsRef.current = null;
    setToken(cleaned);
  };

  const unpair = () => {
    localStorage.removeItem(STORAGE_KEY);
    knownReadyIdsRef.current = null;
    setToken('');
    setTokenInput('');
    setBoard(null);
    setPairingError(null);
  };

  if (!pairingReady) {
    return <div className="disp-tv" />;
  }

  if (!token || pairingError) {
    return (
      <div className="disp-pair">
        <form
          onSubmit={submitPairing}
          className="panel form"
          style={{ width: 'min(440px, 100%)' }}
          data-testid="display-pairing"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
            <BrandLogo className="w-[42px] h-[42px] flex-none" />
            <div>
              <h1 className="h3">Hall Display Pairing</h1>
              <p style={{ fontSize: 13, color: 'var(--stone)' }}>
                Enter the long-lived device token for this screen.
              </p>
            </div>
          </div>

          {pairingError && (
            <div className="err" data-testid="pairing-error">
              {pairingError}
            </div>
          )}

          <label className="field">
            <span>Device token</span>
            <input
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="sbk_disp_…"
              autoComplete="off"
            />
          </label>

          <button type="submit" className="btn block">
            Connect Hall Display
          </button>
        </form>
      </div>
    );
  }

  if (!board) {
    return (
      <div className="disp-tv" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ fontSize: 18, color: '#D9D3C8' }}>Connecting to hall display…</p>
      </div>
    );
  }

  const fadeMs = board.displayFadeMinutes * 60_000;
  const visibleReady = board.ready.filter((o) => {
    if (!o.readyAt) return true;
    return nowMs - Date.parse(o.readyAt) <= fadeMs;
  });

  const receivedCount = board.preparing.filter((o) => o.stage === 'RECEIVED').length;
  const cookingCount = board.preparing.filter((o) => o.stage === 'PREPARING').length;
  const isIdle = board.preparing.length === 0 && visibleReady.length === 0;
  const showReconnecting = netOffline || streamStatus === 'reconnecting';
  const clockStr = new Date(nowMs).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: board.restaurant.timezone,
  });

  const orderTag = (o: DisplayOrderCard) => {
    const parts: string[] = [];
    if (o.type === 'DINE_IN') {
      parts.push(o.tableNumber ? `Table ${o.tableNumber}` : 'Dine-In');
    } else if (o.type === 'COLLECTION') {
      parts.push('Collection');
    } else if (o.type === 'TAKEAWAY') {
      parts.push('Takeaway');
    } else {
      parts.push('Delivery');
    }
    if (o.guestInitial) parts.push(o.guestInitial);
    return parts.join(' · ');
  };

  const formatWait = (iso: string) => {
    const mins = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60_000));
    return `${mins}m`;
  };

  const renderProgressCaption = (o: DisplayOrderCard) => {
    const dishLabel = o.itemsTotal === 1 ? 'dish' : 'dishes';
    if (o.stage === 'RECEIVED') {
      return `Step 1/3 · Queued for wok · ${o.itemsTotal} ${dishLabel}`;
    }
    if (o.itemsTotal > 0) {
      return `Step 2/3 · Cooking · ${o.itemsReady}/${o.itemsTotal} ${dishLabel} ready`;
    }
    return 'Step 2/3 · Cooking in kitchen';
  };

  return (
    <div className={`disp-tv ${hideCursor ? 'disp-nocursor' : ''}`}>
      <header className="disp-head">
        <div className="disp-brand">
          <BrandLogo />
          <div>
            <b>{board.restaurant.name.toUpperCase()}</b>
            <small>{board.restaurant.tagline}</small>
          </div>
        </div>

        <div className="disp-meta">
          {showReconnecting && (
            <span className="disp-status" data-testid="display-status">
              Reconnecting…
            </span>
          )}
          {!hideCursor && (
            <>
              <button
                type="button"
                className={`disp-ctrl ${soundOn ? 'on' : ''}`}
                onClick={toggleSound}
              >
                {soundOn ? 'Sound: On' : 'Sound: Off'}
              </button>
              <button type="button" className="disp-ctrl" onClick={unpair}>
                Unpair
              </button>
            </>
          )}
          <span className="disp-clock num">{clockStr}</span>
        </div>
      </header>

      {isIdle ? (
        <section className="disp-idle" data-testid="disp-idle">
          <div className="disp-idle-hero">
            <div>
              <h1>Freshly prepared to order</h1>
              <p>Your order number will appear here as soon as our kitchen begins preparing it.</p>
            </div>
          </div>

          <div className="disp-offers">
            {board.offers.slice(0, 6).map((offer) => (
              <article key={offer.id} className="disp-offer">
                <small>{offer.type}</small>
                <h3>{offer.title}</h3>
                <p>{offer.description}</p>
                {offer.promoCode && (
                  <div style={{ marginTop: 'auto', paddingTop: 6 }}>
                    <span className="code">{offer.promoCode}</span>
                  </div>
                )}
                {!offer.promoCode && offer.meta && (
                  <div
                    style={{
                      marginTop: 'auto',
                      paddingTop: 6,
                      fontSize: 13,
                      fontWeight: 700,
                      color: 'var(--ink)',
                    }}
                  >
                    {offer.meta}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : (
        <main className="disp-board-shell">
          <section className="disp-pipeline" aria-label="Live kitchen process summary">
            <div className="disp-stage-card is-queued">
              <div className="disp-stage-k">01 · QUEUED</div>
              <div className="disp-stage-v">
                <b className="num">{receivedCount}</b>
                <span>Order received</span>
              </div>
            </div>
            <div className="disp-stage-card is-cooking">
              <div className="disp-stage-k">02 · PREPARING</div>
              <div className="disp-stage-v">
                <b className="num">{cookingCount}</b>
                <span>Cooking in kitchen</span>
              </div>
            </div>
            <div className="disp-stage-card is-ready">
              <div className="disp-stage-k">03 · READY — COLLECT</div>
              <div className="disp-stage-v">
                <b className="num">{visibleReady.length}</b>
                <span>Ready to serve / collect</span>
              </div>
            </div>
          </section>

          <div className="disp-fids">
            <section className="disp-col" data-col="preparing" data-testid="disp-col-preparing">
              <div className="disp-col-h">
                <span>In Kitchen — Live Process</span>
                <i>{board.preparing.length}</i>
              </div>

              <div className="disp-tbl-head is-prep" aria-hidden="true">
                <span>Order</span>
                <span>Service / Guest</span>
                <span>Kitchen Process</span>
                <span className="disp-wait">Wait</span>
                <span>Status</span>
              </div>

              <div className="disp-flight-list">
                {board.preparing.length === 0 ? (
                  <p className="disp-empty">No orders currently queued or cooking.</p>
                ) : (
                  board.preparing.map((o) => {
                    const isCooking = o.stage === 'PREPARING';
                    return (
                      <div
                        key={o.id}
                        className={`disp-flight-row is-prep ${isCooking ? 'is-cooking' : 'is-queued'}`}
                        data-testid={`disp-ord-${o.orderNumber}`}
                      >
                        <div className="disp-flap num">#{o.orderNumber}</div>

                        <div className="disp-cell-service">
                          <span className="disp-service-label">{orderTag(o)}</span>
                        </div>

                        <div className="disp-cell-proc">
                          <div className="disp-bars" aria-hidden="true">
                            <span className="disp-bar is-on" />
                            <span className={`disp-bar ${isCooking ? 'is-on' : ''}`} />
                            <span className="disp-bar" />
                          </div>
                          <span className="disp-proc-text">{renderProgressCaption(o)}</span>
                        </div>

                        <div className="disp-wait num">{formatWait(o.receivedAt)}</div>

                        <div className="disp-cell-status">
                          <span className={`disp-pill ${isCooking ? 'is-cooking' : 'is-queued'}`}>
                            {isCooking ? 'PREPARING' : 'QUEUED'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="disp-col" data-col="ready" data-testid="disp-col-ready">
              <div className="disp-col-h">
                <span>Ready — Please Collect</span>
                <i>{visibleReady.length}</i>
              </div>

              <div className="disp-tbl-head is-ready" aria-hidden="true">
                <span>Order</span>
                <span>Service / Guest</span>
                <span>Status</span>
              </div>

              <div className="disp-flight-list">
                {visibleReady.length === 0 ? (
                  <p className="disp-empty">Orders ready for collection will appear here.</p>
                ) : (
                  visibleReady.map((o) => {
                    const isHighlighted = (highlightedUntil[o.id] ?? 0) > nowMs;
                    const readyMs = o.readyAt ? Date.parse(o.readyAt) : nowMs;
                    const remainingMs = fadeMs - (nowMs - readyMs);
                    const isFading = !isHighlighted && remainingMs <= FADING_WINDOW_MS;

                    return (
                      <div
                        key={o.id}
                        data-testid={`disp-ord-${o.orderNumber}`}
                        data-highlighted={isHighlighted ? 'true' : 'false'}
                        className={`disp-flight-row is-ready ${isHighlighted ? 'is-new' : ''} ${isFading ? 'is-fading' : ''}`}
                      >
                        <div className="disp-flap num">#{o.orderNumber}</div>

                        <div className="disp-cell-proc">
                          <span className="disp-service-label">{orderTag(o)}</span>
                          <div className="disp-ready-progress">
                            <div className="disp-bars" aria-hidden="true">
                              <span className="disp-bar is-ready" />
                              <span className="disp-bar is-ready" />
                              <span className="disp-bar is-ready" />
                            </div>
                            <span className="disp-proc-text">All dishes ready</span>
                          </div>
                        </div>

                        <div className="disp-cell-status">
                          <span className="disp-pill is-ready">
                            {o.type === 'DINE_IN' ? 'READY TO SERVE' : 'COLLECT NOW'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </main>
      )}
    </div>
  );
}
