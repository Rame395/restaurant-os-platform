'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthSessionResponseSchema,
  StaffFloorResponseSchema,
  type AuthUser,
  type StaffFloorResponse,
  type StaffFloorTable,
} from '@shabankyo/shared';
import { FloorMapCanvas, type FloorMapTableNode } from '@/components/FloorMapCanvas';
import { ServiceCallsBanner } from '@/components/ServiceCallsBanner';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { connectRealtimeStream } from '@/lib/realtime';

export default function StaffFloorPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [floor, setFloor] = useState<StaffFloorResponse | null>(null);
  const [activeFloorId, setActiveFloorId] = useState<string>('');
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [movingFrom, setMovingFrom] = useState<StaffFloorTable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFloor = useCallback(async () => {
    const data = await apiFetch('/api/v1/floor', { schema: StaffFloorResponseSchema });
    setFloor(data);
    setActiveFloorId((prev) => prev || (data.floors[0]?.id ?? ''));
    if (data.floors.length === 0) setViewMode('list');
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
        await loadFloor();
      })
      .catch(() => {
        if (active) router.replace('/staff/login');
      });
    return () => {
      active = false;
    };
  }, [router, loadFloor]);

  useEffect(() => {
    if (!user) return;
    return connectRealtimeStream(['floor'], {
      onEvent: () => {
        void loadFloor();
      },
    });
  }, [user, loadFloor]);

  const activeFloor = useMemo(() => {
    if (!floor || floor.floors.length === 0) return null;
    return floor.floors.find((f) => f.id === activeFloorId) ?? floor.floors[0]!;
  }, [floor, activeFloorId]);

  const visibleTables = useMemo(() => {
    if (!floor) return [];
    if (!activeFloor) return floor.tables;
    return floor.tables.filter(
      (tb) => (tb.floorId ?? floor.floors[0]?.id) === activeFloor.id,
    );
  }, [floor, activeFloor]);

  const selectedTable = useMemo(() => {
    if (!selectedTableId || !floor) return null;
    return floor.tables.find((t) => t.id === selectedTableId) ?? null;
  }, [floor, selectedTableId]);

  const mapNodes: FloorMapTableNode[] = useMemo(
    () =>
      visibleTables.map((tb) => ({
        id: tb.id,
        tableNumber: tb.tableNumber,
        label: tb.label ?? null,
        minSeats: tb.minSeats ?? 1,
        seats: tb.seats,
        zoneName: tb.zoneName,
        shape: tb.shape ?? 'RECTANGLE',
        posX: tb.posX,
        posY: tb.posY,
        width: tb.width ?? 124,
        height: tb.height ?? 84,
        rotationDeg: tb.rotationDeg ?? 0,
        status: tb.status,
      })),
    [visibleTables],
  );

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

  const renderTableActions = (tb: StaffFloorTable) => {
    const isMoveTarget = movingFrom && tb.status === 'AVAILABLE';
    if (isMoveTarget) {
      return (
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
          className="h-[34px] px-3 bg-ink text-white rounded-[4px] text-[12px] font-semibold"
        >
          Move here
        </button>
      );
    }
    return (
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
            className="h-[34px] px-3 border border-ink rounded-[4px] text-[12px] font-semibold hover:bg-ink hover:text-white"
          >
            Seat Walk-in
          </button>
        )}
        {tb.status === 'OCCUPIED' && (
          <>
            <button
              type="button"
              onClick={() => setMovingFrom(tb)}
              className="h-[34px] px-3 border border-line bg-white rounded-[4px] text-[12px] font-semibold hover:border-ink"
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
                className="h-[34px] px-3 border border-line bg-white rounded-[4px] text-[12px] font-semibold hover:border-ink"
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
            className="h-[34px] px-3 bg-ok text-white rounded-[4px] text-[12px] font-semibold"
          >
            Mark clean
          </button>
        )}
      </>
    );
  };

  return (
    <div className="min-h-screen bg-linen flex flex-col">
      <StaffBar user={user} />

      <ServiceCallsBanner />

      <main className="flex-1 p-6 max-w-[1320px] w-full mx-auto grid gap-6">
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
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h1 className="h3" style={{ marginBottom: 0 }}>
                Live Floor · {floor.date}
              </h1>
              <div className="flex items-center gap-2">
                {floor.floors.length > 0 && (
                  <div className="seg sm" style={{ width: 'auto' }}>
                    <button
                      type="button"
                      className={viewMode === 'map' ? 'active' : ''}
                      onClick={() => setViewMode('map')}
                    >
                      Floor Map
                    </button>
                    <button
                      type="button"
                      className={viewMode === 'list' ? 'active' : ''}
                      onClick={() => setViewMode('list')}
                    >
                      Zone Grid
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void loadFloor()}
                  className="btn ghost sm"
                >
                  Refresh
                </button>
              </div>
            </div>

            {floor.floors.length > 1 && (
              <div className="floor-tabs" role="tablist" aria-label="Select floor">
                {floor.floors.map((fl) => (
                  <button
                    key={fl.id}
                    type="button"
                    role="tab"
                    aria-selected={activeFloor?.id === fl.id}
                    className={`floor-tab ${activeFloor?.id === fl.id ? 'active' : ''}`}
                    onClick={() => {
                      setActiveFloorId(fl.id);
                      setSelectedTableId(null);
                    }}
                  >
                    <span>{fl.name}</span>
                  </button>
                ))}
              </div>
            )}

            {viewMode === 'map' && activeFloor ? (
              <div className="grid gap-3">
                <FloorMapCanvas
                  floor={activeFloor}
                  tables={mapNodes}
                  mode="staff"
                  selectedTableNumber={selectedTable?.tableNumber ?? null}
                  onSelectTable={(tb) => {
                    if (movingFrom && tb.status === 'AVAILABLE') {
                      const fromId = movingFrom.id;
                      setMovingFrom(null);
                      void runAction(tb.id, () =>
                        apiFetch(`/api/v1/floor/tables/${fromId}/move`, {
                          method: 'POST',
                          body: { targetTableId: tb.id },
                        }),
                      );
                      return;
                    }
                    setSelectedTableId((prev) => (prev === tb.id ? null : tb.id));
                  }}
                />
                {selectedTable ? (
                  <div className="p-3.5 border border-line rounded-[4px] bg-canvas flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <b>
                        Table {selectedTable.tableNumber}
                        {selectedTable.label ? ` (${selectedTable.label})` : ''}
                      </b>
                      <small className="text-stone block text-[12.5px]">
                        {selectedTable.zoneName} · {selectedTable.seats} seats ·{' '}
                        {selectedTable.status.replace('_', ' ')}
                        {selectedTable.openOrdersCount > 0
                          ? ` · ${selectedTable.openOrdersCount} open order(s)`
                          : ''}
                      </small>
                    </div>
                    <div className="flex flex-wrap gap-2">{renderTableActions(selectedTable)}</div>
                  </div>
                ) : (
                  <p className="text-[12.5px] text-stone">
                    Tap any table on the floor map to seat walk-ins, move parties, clear sessions, or mark clean.
                  </p>
                )}
              </div>
            ) : (
              floor.zones.map((zone) => {
                const zoneTables = visibleTables.filter((tb) => tb.zoneKey === zone.key);
                if (zoneTables.length === 0) return null;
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
                            data-testid={`floor-table-${tb.tableNumber}`}
                            className={`tbl ${cls} flex flex-col justify-between gap-2`}
                            style={{ cursor: isMoveTarget ? 'pointer' : 'default' }}
                          >
                            <div>
                              {tb.label && <span className="floor-tbl-lbl">{tb.label}</span>}
                              <b>{tb.tableNumber}</b>
                              <small>{tb.seats} seats</small>
                              <em>
                                <i className={`dot ${cls}`} />
                                {tb.status.replace('_', ' ')}
                              </em>
                            </div>

                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {renderTableActions(tb)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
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
                    data-testid={`floor-res-${r.ref}`}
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

            <h2 className="h3 mt-6">Waitlist · {floor.date}</h2>
            {(floor.waitlist?.length ?? 0) === 0 ? (
              <p className="text-stone text-[14px]">No active guests on today&apos;s waitlist.</p>
            ) : (
              <div className="grid gap-3">
                {floor.waitlist!.map((w) => (
                  <div
                    key={w.id}
                    className="p-3.5 border border-line rounded-[4px] bg-canvas flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <b className="num">{w.time}</b>
                        <span className="text-[13px] font-semibold">{w.partySize} guests</span>
                        <span className="tagm">{w.status}</span>
                        {w.offeredTableNumber && (
                          <span className="text-[12px] text-ok font-semibold">
                            Offered T{w.offeredTableNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-[14px] font-semibold mt-1">{w.guestName}</p>
                      {(w.guestPhone || w.guestEmail) && (
                        <p className="text-[12px] text-stone">
                          {w.guestPhone} {w.guestEmail ? `· ${w.guestEmail}` : ''}
                        </p>
                      )}
                      {w.notes && <p className="text-[12px] text-crimson mt-1">{w.notes}</p>}
                    </div>

                    {(w.status === 'WAITING' || w.status === 'OFFERED') && (
                      <div className="flex gap-2">
                        {w.status === 'WAITING' && (
                          <button
                            type="button"
                            disabled={busyId === w.id}
                            onClick={() =>
                              void runAction(w.id, () =>
                                apiFetch(`/api/v1/floor/waitlist/${w.id}/offer`, {
                                  method: 'POST',
                                }),
                              )
                            }
                            className="h-[36px] px-3 bg-ok text-white rounded-[4px] text-[12.5px] font-semibold"
                          >
                            Offer Table
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === w.id}
                          onClick={() =>
                            void runAction(w.id, () =>
                              apiFetch(`/api/v1/floor/waitlist/${w.id}/cancel`, {
                                method: 'POST',
                              }),
                            )
                          }
                          className="h-[36px] px-3 border border-line bg-white rounded-[4px] text-[12.5px] font-semibold text-stone hover:border-ink"
                        >
                          Cancel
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
