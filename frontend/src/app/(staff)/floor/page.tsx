'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AuthResponseSchema,
  StaffFloorResponseSchema,
  type AuthUser,
  type StaffFloorResponse,
  type StaffFloorTable,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch, ApiClientError } from '@/lib/api-client';

export default function StaffFloorPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [floor, setFloor] = useState<StaffFloorResponse | null>(null);
  const [movingFrom, setMovingFrom] = useState<StaffFloorTable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFloor = useCallback(async () => {
    const data = await apiFetch('/api/v1/floor', { schema: StaffFloorResponseSchema });
    setFloor(data);
  }, []);

  useEffect(() => {
    apiFetch('/api/v1/auth/me', { schema: AuthResponseSchema })
      .then(async (res) => {
        setUser(res.user);
        await loadFloor();
      })
      .catch(() => {
        router.replace('/staff/login');
      });
  }, [router, loadFloor]);

  const runAction = async (id: string, fn: () => Promise<unknown>) => {
    setError(null);
    setBusyId(id);
    try {
      await fn();
      await loadFloor();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  if (!user || !floor) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading floor plan…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <header className="h-[56px] bg-ink text-white px-4 flex items-center gap-4">
        <div className="flex items-center gap-3">
          <BrandLogo className="w-8 h-8" inverted />
          <b className="tracking-[0.08em] text-[14px] uppercase">{user.tenantName} STAFF</b>
        </div>
        <nav className="flex gap-1 ml-2">
          <Link
            href="/pos"
            className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] text-[#D9D3C8] text-[13px] font-semibold hover:text-white"
          >
            Till
          </Link>
          <Link
            href="/floor"
            className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] bg-white text-ink text-[13px] font-semibold"
          >
            Floor
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden sm:inline-block text-[12px] text-[#D9D3C8] mr-2">
            {user.name} · {user.role}
          </span>
          <Link
            href="/"
            className="h-[36px] px-3.5 inline-flex items-center rounded-[4px] border border-[#4A4642] text-[13px] font-semibold text-[#D9D3C8] hover:border-white hover:text-white"
          >
            Exit to site
          </Link>
        </div>
      </header>

      <main className="flex-1 p-6 max-w-[1280px] w-full mx-auto grid gap-6">
        {error && (
          <div className="bg-white border border-crimson rounded-[4px] p-4 text-crimson text-[14px] font-semibold">
            {error}
          </div>
        )}

        {movingFrom && (
          <div className="bg-ink text-white rounded-[4px] p-4 flex flex-wrap items-center justify-between gap-3 text-[14px]">
            <span>
              Moving active session from <b>Table {movingFrom.tableNumber}</b> — tap an available
              target table below.
            </span>
            <button
              type="button"
              onClick={() => setMovingFrom(null)}
              className="h-[34px] px-3 rounded-[4px] border border-white text-[13px] font-semibold"
            >
              Cancel move
            </button>
          </div>
        )}

        <div className="res-grid">
          <div className="panel">
            <div className="flex items-center justify-between mb-4">
              <h1 className="h3">Live Floor · {floor.date}</h1>
              <button
                type="button"
                onClick={() => void loadFloor()}
                className="btn ghost sm"
              >
                Refresh
              </button>
            </div>

            {floor.zones.map((zone) => {
              const zoneTables = floor.tables.filter((tb) => tb.zoneKey === zone.key);
              return (
                <div key={zone.id}>
                  <div className="zone">{zone.name}</div>
                  <div className="tables">
                    {zoneTables.map((tb) => {
                      const cls =
                        tb.status === 'OCCUPIED'
                          ? 'occupied'
                          : tb.status === 'RESERVED'
                            ? 'reserved'
                            : tb.status === 'NEEDS_CLEANING'
                              ? 'cleaning'
                              : 'available';
                      const isMoveTarget = movingFrom && tb.status === 'AVAILABLE';

                      return (
                        <div
                          key={tb.id}
                          className={`tbl ${cls} flex flex-col justify-between gap-2`}
                          style={{ cursor: isMoveTarget ? 'pointer' : 'default' }}
                        >
                          <div>
                            <b>{tb.tableNumber}</b>
                            <small>{tb.seats} seats</small>
                            <em>
                              <i className={`dot ${cls}`} />
                              {tb.status.replace('_', ' ')}
                            </em>
                          </div>

                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {isMoveTarget ? (
                              <button
                                type="button"
                                disabled={busyId === tb.id}
                                onClick={() => {
                                  const fromId = movingFrom.id;
                                  setMovingFrom(null);
                                  void runAction(tb.id, () =>
                                    apiFetch(`/api/v1/floor/tables/${fromId}/move`, {
                                      method: 'POST',
                                      body: { targetTableId: tb.id },
                                    }),
                                  );
                                }}
                                className="h-[32px] px-2.5 bg-ink text-white rounded-[4px] text-[12px] font-semibold"
                              >
                                Move here
                              </button>
                            ) : (
                              <>
                                {tb.status === 'AVAILABLE' && (
                                  <button
                                    type="button"
                                    disabled={busyId === tb.id}
                                    onClick={() =>
                                      void runAction(tb.id, () =>
                                        apiFetch(`/api/v1/floor/tables/${tb.id}/walk-in`, {
                                          method: 'POST',
                                          body: { partySize: Math.min(2, tb.seats) },
                                        }),
                                      )
                                    }
                                    className="h-[32px] px-2.5 border border-ink rounded-[4px] text-[12px] font-semibold hover:bg-ink hover:text-white"
                                  >
                                    Walk-in
                                  </button>
                                )}
                                {tb.status === 'OCCUPIED' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setMovingFrom(tb)}
                                      className="h-[32px] px-2.5 border border-line rounded-[4px] text-[12px] font-semibold hover:border-ink"
                                    >
                                      Move
                                    </button>
                                    {tb.openOrdersCount === 0 && (
                                      <button
                                        type="button"
                                        disabled={busyId === tb.id}
                                        onClick={() =>
                                          void runAction(tb.id, () =>
                                            apiFetch(`/api/v1/floor/tables/${tb.id}/clear`, {
                                              method: 'POST',
                                            }),
                                          )
                                        }
                                        className="h-[32px] px-2.5 border border-line rounded-[4px] text-[12px] font-semibold hover:border-ink"
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </>
                                )}
                                {tb.status === 'NEEDS_CLEANING' && (
                                  <button
                                    type="button"
                                    disabled={busyId === tb.id}
                                    onClick={() =>
                                      void runAction(tb.id, () =>
                                        apiFetch(`/api/v1/floor/tables/${tb.id}/clear`, {
                                          method: 'POST',
                                        }),
                                      )
                                    }
                                    className="h-[32px] px-2.5 bg-ok text-white rounded-[4px] text-[12px] font-semibold"
                                  >
                                    Mark clean
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="panel">
            <h2 className="h3">Reservations · {floor.date}</h2>
            {floor.reservations.length === 0 ? (
              <p className="text-stone text-[14px]">No reservations for this date.</p>
            ) : (
              <div className="grid gap-3">
                {floor.reservations.map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 border border-line rounded-[4px] bg-canvas flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <b className="num">{r.time}</b>
                        <span className="text-[13px] font-semibold">Table {r.tableNumber}</span>
                        <span className="tagm">{r.status}</span>
                      </div>
                      <p className="text-[14px] font-semibold mt-1">
                        {r.guestName} · {r.partySize} guests ({r.ref})
                      </p>
                      <p className="text-[12px] text-stone">
                        {r.guestPhone} · {r.guestEmail}
                      </p>
                      {r.notes && <p className="text-[12px] text-crimson mt-1">{r.notes}</p>}
                    </div>

                    {r.status === 'CONFIRMED' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() =>
                            void runAction(r.id, () =>
                              apiFetch(`/api/v1/floor/reservations/${r.id}/seat`, {
                                method: 'POST',
                              }),
                            )
                          }
                          className="h-[38px] px-3.5 bg-ok text-white rounded-[4px] text-[13px] font-semibold"
                        >
                          Seat
                        </button>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() =>
                            void runAction(r.id, () =>
                              apiFetch(`/api/v1/floor/reservations/${r.id}/no-show`, {
                                method: 'POST',
                              }),
                            )
                          }
                          className="h-[38px] px-3 border border-line bg-white rounded-[4px] text-[13px] font-semibold text-stone hover:border-ink"
                        >
                          No-Show
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
