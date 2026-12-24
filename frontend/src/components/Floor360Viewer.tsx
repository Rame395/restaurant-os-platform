'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TableStatus } from '@shabankyo/shared';
import type { Floor360PinNode } from './Floor360Canvas';

const LazyFloor360Canvas = dynamic(() => import('./Floor360Canvas'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center text-white text-[13px] font-semibold">
      Loading 360° room viewer…
    </div>
  ),
});

interface Floor360ViewerProps {
  floorName: string;
  panorama360Url: string;
  tables: Floor360PinNode[];
  mode: 'public' | 'calibrate';
  partySize?: number;
  selectedTableNumber?: number | null;
  pinningTableId?: string | null;
  seatsLabel?: string;
  onSelectTable?: (tb: Floor360PinNode) => void;
  onPinPoint?: (tableId: string, yaw: number, pitch: number) => void;
}

function detectWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

function statusClass(status: TableStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'available';
    case 'RESERVED':
      return 'reserved';
    case 'OCCUPIED':
      return 'occupied';
    case 'NEEDS_CLEANING':
      return 'cleaning';
  }
}

function normalizeYaw(deg: number): number {
  let y = deg;
  while (y > 180) y -= 360;
  while (y <= -180) y += 360;
  return y;
}

export function Floor360Viewer({
  floorName,
  panorama360Url,
  tables,
  mode,
  partySize,
  selectedTableNumber = null,
  pinningTableId = null,
  seatsLabel = 'seats',
  onSelectTable,
  onPinPoint,
}: Floor360ViewerProps) {
  const [hasWebGL, setHasWebGL] = useState<boolean>(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [fov, setFov] = useState<number>(68);
  const [resetSignal, setResetSignal] = useState<number>(0);
  const [focusTarget, setFocusTarget] = useState<{
    yaw: number;
    pitch: number;
    seq: number;
  } | null>(null);
  const [cameraInfo, setCameraInfo] = useState<{ yaw: number; pitch: number }>({
    yaw: 0,
    pitch: -12,
  });

  const pinButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    setHasWebGL(detectWebGL());
    if (typeof window !== 'undefined') {
      setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  }, []);

  const pinnedTables = useMemo(
    () => tables.filter((t) => t.panoYaw != null && t.panoPitch != null),
    [tables],
  );

  const pinningTable = useMemo(
    () => (pinningTableId ? tables.find((t) => t.id === pinningTableId) ?? null : null),
    [tables, pinningTableId],
  );

  const jumpToTable = (tb: Floor360PinNode) => {
    if (tb.panoYaw != null && tb.panoPitch != null) {
      setFocusTarget((prev) => ({
        yaw: tb.panoYaw!,
        pitch: tb.panoPitch!,
        seq: (prev?.seq ?? 0) + 1,
      }));
    }
    onSelectTable?.(tb);
  };

  return (
    <div className="pano-shell" data-testid="floor-360-viewer">
      <div
        className={`pano-stage ${mode === 'calibrate' && pinningTableId ? 'is-calibrating' : ''}`}
      >
        <div className="pano-hud">
          {mode === 'calibrate' && pinningTable ? (
            <div className="pano-hud-pill is-prompt">
              Click anywhere inside the 360° view to place Table {pinningTable.tableNumber}
            </div>
          ) : (
            <div className="pano-hud-pill">
              <span>{floorName} · 360° View</span>
              <small style={{ color: '#D9D3C8' }}>
                Drag to look around · {cameraInfo.yaw}°, {cameraInfo.pitch}°
              </small>
            </div>
          )}

          <div className="pano-hud-ctrls">
            <button
              type="button"
              className="pano-ctrl-btn"
              title="Zoom in"
              aria-label="Zoom in"
              onClick={() => setFov((f) => Math.max(40, f - 10))}
            >
              +
            </button>
            <button
              type="button"
              className="pano-ctrl-btn"
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => setFov((f) => Math.min(85, f + 10))}
            >
              −
            </button>
            <button
              type="button"
              className="pano-ctrl-btn"
              onClick={() => {
                setFov(68);
                setResetSignal((s) => s + 1);
              }}
            >
              Reset
            </button>
          </div>
        </div>

        {hasWebGL ? (
          <>
            <LazyFloor360Canvas
              panorama360Url={panorama360Url}
              pins={pinnedTables}
              mode={mode}
              fov={fov}
              resetSignal={resetSignal}
              focusTarget={focusTarget}
              partySize={partySize}
              selectedTableNumber={selectedTableNumber}
              pinningTableId={pinningTableId}
              reducedMotion={reducedMotion}
              pinButtonRefs={pinButtonRefs}
              onPinPoint={onPinPoint}
              onCameraChange={(yaw, pitch) => setCameraInfo({ yaw, pitch })}
            />

            <div className="pano-pins-layer">
              {pinnedTables.map((tb) => {
                const stCls = statusClass(tb.status);
                const isSel =
                  mode === 'public'
                    ? selectedTableNumber === tb.tableNumber
                    : pinningTableId === tb.id;

                let unfitReason: string | null = null;
                if (mode === 'public' && typeof partySize === 'number') {
                  if (partySize > tb.seats) unfitReason = `Max ${tb.seats}`;
                  else if (partySize < tb.minSeats) unfitReason = `Min ${tb.minSeats}`;
                }
                const disabledInPublic =
                  mode === 'public' && (tb.status !== 'AVAILABLE' || Boolean(unfitReason));

                return (
                  <button
                    key={tb.id}
                    ref={(el) => {
                      if (el) pinButtonRefs.current.set(tb.id, el);
                      else pinButtonRefs.current.delete(tb.id);
                    }}
                    type="button"
                    data-testid={`pano-pin-${tb.tableNumber}`}
                    aria-disabled={disabledInPublic || undefined}
                    className={`pano-pin ${stCls} ${isSel ? 'sel' : ''} ${unfitReason ? 'unfit' : ''}`}
                    style={{ display: 'none' }}
                    onClick={() => {
                      if (disabledInPublic) return;
                      onSelectTable?.(tb);
                    }}
                  >
                    <b>T{tb.tableNumber}</b>
                    <small>
                      {unfitReason
                        ? unfitReason
                        : tb.status === 'AVAILABLE'
                          ? `${tb.minSeats > 1 ? `${tb.minSeats}–${tb.seats}` : tb.seats} ${seatsLabel}`
                          : tb.status.replace('_', ' ')}
                    </small>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          /* Non-WebGL Equirectangular Fallback */
          <div
            className="pano-fallback"
            onClick={(e) => {
              if (mode !== 'calibrate' || !pinningTableId) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
              const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
              const yaw = Math.round(normalizeYaw(rx * 360 - 180) * 10) / 10;
              const pitch = Math.round(Math.max(-80, Math.min(80, (0.5 - ry) * 160)) * 10) / 10;
              onPinPoint?.(pinningTableId, yaw, pitch);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={panorama360Url} alt={`${floorName} panorama`} />
            {pinnedTables.map((tb) => {
              const xPct = ((normalizeYaw(tb.panoYaw!) + 180) / 360) * 100;
              const yPct = ((80 - tb.panoPitch!) / 160) * 100;
              const stCls = statusClass(tb.status);
              const isSel = selectedTableNumber === tb.tableNumber || pinningTableId === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  data-testid={`pano-pin-${tb.tableNumber}`}
                  className={`pano-pin ${stCls} ${isSel ? 'sel' : ''}`}
                  style={{ left: `${xPct}%`, top: `${yPct}%` }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onSelectTable?.(tb);
                  }}
                >
                  <b>T{tb.tableNumber}</b>
                  <small>{tb.seats}s</small>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick-Jump Pills */}
      <div className="pano-jump-bar">
        <span className="pano-jump-lbl">Jump to table:</span>
        {pinnedTables.length === 0 ? (
          <span className="text-[12px] text-stone">
            No 360° table pins calibrated for this floor yet.
          </span>
        ) : (
          pinnedTables.map((tb) => {
            const unfit =
              mode === 'public' &&
              typeof partySize === 'number' &&
              (partySize > tb.seats || partySize < tb.minSeats);
            const active =
              mode === 'public'
                ? selectedTableNumber === tb.tableNumber
                : pinningTableId === tb.id;
            const unavailable = mode === 'public' && (tb.status !== 'AVAILABLE' || unfit);
            return (
              <button
                key={tb.id}
                type="button"
                className={`pano-jump-pill ${active ? 'active' : ''} ${unavailable ? 'disabled' : ''}`}
                onClick={() => jumpToTable(tb)}
              >
                <span>
                  T{tb.tableNumber}
                  {tb.label ? ` · ${tb.label}` : ''}
                </span>
                <small style={{ opacity: 0.75 }}>{tb.seats}s</small>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
