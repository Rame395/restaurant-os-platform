'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PanoramaSpot, TableStatus } from '@shabankyo/shared';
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
  spots?: PanoramaSpot[];
  activeSpotId?: string | null;
  onChangeSpot?: (spotId: string) => void;
  minimap?: {
    canvasWidth: number;
    canvasHeight: number;
    tables: Array<{ id: string; posX: number; posY: number; status: TableStatus }>;
  };
  tables: Floor360PinNode[];
  mode: 'public' | 'calibrate';
  partySize?: number;
  selectedTableNumber?: number | null;
  pinningTableId?: string | null;
  pinningLinkLabel?: string | null;
  seatsLabel?: string;
  onSelectTable?: (tb: Floor360PinNode) => void;
  onPinPoint?: (tableId: string, yaw: number, pitch: number) => void;
  onPinLinkPoint?: (yaw: number, pitch: number) => void;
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
  spots = [],
  activeSpotId = null,
  onChangeSpot,
  minimap,
  tables,
  mode,
  partySize,
  selectedTableNumber = null,
  pinningTableId = null,
  pinningLinkLabel = null,
  seatsLabel = 'seats',
  onSelectTable,
  onPinPoint,
  onPinLinkPoint,
}: Floor360ViewerProps) {
  const [hasWebGL, setHasWebGL] = useState<boolean>(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [fov, setFov] = useState<number>(68);
  const [resetSignal, setResetSignal] = useState<number>(0);
  const [internalSpotId, setInternalSpotId] = useState<string>(spots[0]?.id ?? '');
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
  const linkButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    setHasWebGL(detectWebGL());
    if (typeof window !== 'undefined') {
      setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  }, []);

  const currentSpot = useMemo(() => {
    if (spots.length === 0) return null;
    const requested = activeSpotId ?? internalSpotId;
    return spots.find((s) => s.id === requested) ?? spots[0] ?? null;
  }, [spots, activeSpotId, internalSpotId]);

  const effectivePanoramaUrl = currentSpot?.panorama360Url || panorama360Url;
  const effectiveLinks = useMemo(() => currentSpot?.links ?? [], [currentSpot]);

  const switchSpot = (nextSpotId: string) => {
    setInternalSpotId(nextSpotId);
    onChangeSpot?.(nextSpotId);
    setResetSignal((s) => s + 1);
  };

  const pinnedTables = useMemo(
    () =>
      tables.filter((t) => {
        if (t.panoYaw == null || t.panoPitch == null) return false;
        if (!currentSpot) return true;
        if (!t.panoSpotId) return spots[0]?.id === currentSpot.id;
        return t.panoSpotId === currentSpot.id;
      }),
    [tables, currentSpot, spots],
  );

  const pinningTable = useMemo(
    () => (pinningTableId ? tables.find((t) => t.id === pinningTableId) ?? null : null),
    [tables, pinningTableId],
  );

  const jumpToTable = (tb: Floor360PinNode) => {
    if (tb.panoSpotId && currentSpot && tb.panoSpotId !== currentSpot.id) {
      switchSpot(tb.panoSpotId);
    }
    if (tb.panoYaw != null && tb.panoPitch != null) {
      setFocusTarget((prev) => ({
        yaw: tb.panoYaw!,
        pitch: tb.panoPitch!,
        seq: (prev?.seq ?? 0) + 1,
      }));
    }
    onSelectTable?.(tb);
  };

  const fovConePath = useMemo(() => {
    if (!minimap || !currentSpot) return null;
    const cx = currentSpot.mapX;
    const cy = currentSpot.mapY;
    const len = 140;
    const halfFov = fov / 2;
    const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
    const a1 = rad(cameraInfo.yaw - halfFov);
    const a2 = rad(cameraInfo.yaw + halfFov);
    const x1 = cx + Math.cos(a1) * len;
    const y1 = cy + Math.sin(a1) * len;
    const x2 = cx + Math.cos(a2) * len;
    const y2 = cy + Math.sin(a2) * len;
    return `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
  }, [minimap, currentSpot, cameraInfo.yaw, fov]);

  return (
    <div className="pano-shell" data-testid="floor-360-viewer">
      {spots.length > 0 && (
        <div className="pano-spots-bar">
          <span className="pano-jump-lbl">Vantage spot:</span>
          {spots.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`pano-jump-pill ${currentSpot?.id === s.id ? 'active' : ''}`}
              onClick={() => switchSpot(s.id)}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div
        className={`pano-stage ${mode === 'calibrate' && (pinningTableId || pinningLinkLabel) ? 'is-calibrating' : ''}`}
      >
        <div className="pano-hud">
          {mode === 'calibrate' && pinningLinkLabel ? (
            <div className="pano-hud-pill is-prompt">
              Click inside the 360° view to place teleport link → {pinningLinkLabel}
            </div>
          ) : mode === 'calibrate' && pinningTable ? (
            <div className="pano-hud-pill is-prompt">
              Click anywhere inside the 360° view to place Table {pinningTable.tableNumber}
            </div>
          ) : (
            <div className="pano-hud-pill">
              <span>
                {floorName}
                {currentSpot ? ` · ${currentSpot.name}` : ''} · 360° View
              </span>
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
              panorama360Url={effectivePanoramaUrl}
              pins={pinnedTables}
              links={effectiveLinks}
              mode={mode}
              fov={fov}
              resetSignal={resetSignal}
              focusTarget={focusTarget}
              partySize={partySize}
              selectedTableNumber={selectedTableNumber}
              pinningTableId={pinningTableId}
              pinningLinkActive={Boolean(pinningLinkLabel)}
              reducedMotion={reducedMotion}
              pinButtonRefs={pinButtonRefs}
              linkButtonRefs={linkButtonRefs}
              onPinPoint={onPinPoint}
              onPinLinkPoint={onPinLinkPoint}
              onCameraChange={(yaw, pitch) => setCameraInfo({ yaw, pitch })}
            />

            <div className="pano-pins-layer">
              {effectiveLinks.map((lnk, idx) => {
                const key = `${lnk.targetSpotId}:${idx}`;
                return (
                  <button
                    key={key}
                    ref={(el) => {
                      if (el) linkButtonRefs.current.set(key, el);
                      else linkButtonRefs.current.delete(key);
                    }}
                    type="button"
                    className="pano-link-pin"
                    style={{ display: 'none' }}
                    onClick={() => switchSpot(lnk.targetSpotId)}
                  >
                    Go to {lnk.label} →
                  </button>
                );
              })}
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
            <img src={effectivePanoramaUrl} alt={`${floorName} panorama`} />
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

        {minimap && currentSpot && (
          <div className="pano-minimap" aria-hidden="true">
            <svg
              viewBox={`0 0 ${minimap.canvasWidth} ${minimap.canvasHeight}`}
              width="100%"
              height="100%"
              preserveAspectRatio="xMidYMid meet"
            >
              {minimap.tables.map((t) => (
                <circle
                  key={t.id}
                  cx={t.posX + 40}
                  cy={t.posY + 30}
                  r={14}
                  fill={t.status === 'AVAILABLE' ? '#2B6E3F' : '#8B857C'}
                  opacity={0.8}
                />
              ))}
              {fovConePath && <path d={fovConePath} fill="#9E1B1B" opacity={0.45} />}
              <circle
                cx={currentSpot.mapX}
                cy={currentSpot.mapY}
                r={18}
                fill="#FFFFFF"
                stroke="#9E1B1B"
                strokeWidth={8}
              />
            </svg>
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
