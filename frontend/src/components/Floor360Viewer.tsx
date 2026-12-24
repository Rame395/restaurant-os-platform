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
    tables: Array<{ id: string; tableNumber?: number; posX: number; posY: number; status: TableStatus }>;
  };
  tables: Floor360PinNode[];
  mode: 'public' | 'calibrate';
  partySize?: number;
  selectedTableNumber?: number | null;
  holdSecondsLeft?: number;
  pinningTableId?: string | null;
  pinningLinkLabel?: string | null;
  seatsLabel?: string;
  onSelectTable?: (tb: Floor360PinNode) => void;
  onContinueToForm?: () => void;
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
  holdSecondsLeft = 0,
  pinningTableId = null,
  pinningLinkLabel = null,
  seatsLabel = 'seats',
  onSelectTable,
  onContinueToForm,
  onPinPoint,
  onPinLinkPoint,
}: Floor360ViewerProps) {
  const [hasWebGL, setHasWebGL] = useState<boolean>(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [fov, setFov] = useState<number>(68);
  const [resetSignal, setResetSignal] = useState<number>(0);
  const [internalSpotId, setInternalSpotId] = useState<string>(spots[0]?.id ?? '');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showHint, setShowHint] = useState(true);
  const [showMinimap, setShowMinimap] = useState(true);
  const [jumpAvailOnly, setJumpAvailOnly] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{
    yaw: number;
    pitch: number;
    seq: number;
  } | null>(null);
  const [cameraInfo, setCameraInfo] = useState<{ yaw: number; pitch: number }>({
    yaw: 0,
    pitch: -12,
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pinButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const linkButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lastAutoPannedRef = useRef<number | null>(null);

  useEffect(() => {
    setHasWebGL(detectWebGL());
    if (typeof window !== 'undefined') {
      setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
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

  // Auto-pan camera to selectedTableNumber when switching into 360 or selecting from outside
  useEffect(() => {
    if (mode !== 'public' || selectedTableNumber == null) {
      lastAutoPannedRef.current = null;
      return;
    }
    if (lastAutoPannedRef.current === selectedTableNumber) return;
    const targetPin = tables.find(
      (t) => t.tableNumber === selectedTableNumber && t.panoYaw != null && t.panoPitch != null,
    );
    if (!targetPin) return;
    lastAutoPannedRef.current = selectedTableNumber;
    if (targetPin.panoSpotId && currentSpot && targetPin.panoSpotId !== currentSpot.id) {
      setInternalSpotId(targetPin.panoSpotId);
      onChangeSpot?.(targetPin.panoSpotId);
    }
    setFocusTarget((prev) => ({
      yaw: targetPin.panoYaw!,
      pitch: targetPin.panoPitch!,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, [mode, selectedTableNumber, tables, currentSpot, onChangeSpot]);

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

  const allPinnedTables = useMemo(
    () => tables.filter((t) => t.panoYaw != null && t.panoPitch != null),
    [tables],
  );

  const selectedPin = useMemo(
    () =>
      selectedTableNumber != null
        ? tables.find((t) => t.tableNumber === selectedTableNumber) ?? null
        : null,
    [tables, selectedTableNumber],
  );

  const isSelectedOffscreen = useMemo(() => {
    if (mode !== 'public' || !selectedPin || selectedPin.panoYaw == null) return false;
    if (currentSpot && selectedPin.panoSpotId && selectedPin.panoSpotId !== currentSpot.id) {
      return true;
    }
    return Math.abs(normalizeYaw(selectedPin.panoYaw - cameraInfo.yaw)) > fov * 0.62;
  }, [mode, selectedPin, currentSpot, cameraInfo.yaw, fov]);

  const fittingAvailableCount = useMemo(() => {
    return tables.filter((t) => {
      if (t.status !== 'AVAILABLE') return false;
      if (typeof partySize !== 'number') return true;
      return partySize >= t.minSeats && partySize <= t.seats;
    }).length;
  }, [tables, partySize]);

  const pinningTable = useMemo(
    () => (pinningTableId ? tables.find((t) => t.id === pinningTableId) ?? null : null),
    [tables, pinningTableId],
  );

  const panToTable = (tb: Floor360PinNode) => {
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
  };

  const jumpToTable = (tb: Floor360PinNode) => {
    panToTable(tb);
    lastAutoPannedRef.current = tb.tableNumber;
    onSelectTable?.(tb);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore browser fullscreen denial
    }
  };

  const radarOrigin = useMemo(() => {
    if (currentSpot) return { x: currentSpot.mapX, y: currentSpot.mapY };
    if (minimap) return { x: Math.round(minimap.canvasWidth / 2), y: Math.round(minimap.canvasHeight / 2) };
    return null;
  }, [currentSpot, minimap]);

  const fovConePath = useMemo(() => {
    if (!minimap || !radarOrigin) return null;
    const cx = radarOrigin.x;
    const cy = radarOrigin.y;
    const len = 160;
    const halfFov = fov / 2;
    const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
    const a1 = rad(cameraInfo.yaw - halfFov);
    const a2 = rad(cameraInfo.yaw + halfFov);
    const x1 = cx + Math.cos(a1) * len;
    const y1 = cy + Math.sin(a1) * len;
    const x2 = cx + Math.cos(a2) * len;
    const y2 = cy + Math.sin(a2) * len;
    return `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
  }, [minimap, radarOrigin, cameraInfo.yaw, fov]);

  const filteredJumpTables = useMemo(() => {
    if (!jumpAvailOnly || mode !== 'public') return allPinnedTables;
    return allPinnedTables.filter((t) => {
      if (t.status !== 'AVAILABLE') return false;
      if (typeof partySize === 'number' && (partySize > t.seats || partySize < t.minSeats)) {
        return false;
      }
      return true;
    });
  }, [allPinnedTables, jumpAvailOnly, mode, partySize]);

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
        ref={stageRef}
        onPointerDown={() => {
          if (showHint) setShowHint(false);
        }}
        className={`pano-stage ${isFullscreen ? 'is-fullscreen' : ''} ${mode === 'calibrate' && (pinningTableId || pinningLinkLabel) ? 'is-calibrating' : ''}`}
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
          ) : mode === 'calibrate' ? (
            <div className="pano-hud-pill">
              <span>
                {floorName}
                {currentSpot ? ` · ${currentSpot.name}` : ''} · 360° Calibration
              </span>
              <small style={{ color: '#D9D3C8' }}>
                {cameraInfo.yaw}°, {cameraInfo.pitch}°
              </small>
            </div>
          ) : (
            <div className="pano-hud-pill">
              <span>
                {floorName}
                {currentSpot ? ` · ${currentSpot.name}` : ''}
              </span>
              <small style={{ color: '#A3E0B4' }}>
                {fittingAvailableCount} available{typeof partySize === 'number' ? ` for ${partySize}` : ''}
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
            <button
              type="button"
              className="pano-ctrl-btn"
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen 360° view'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen 360° view'}
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? 'Exit' : 'Full'}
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
                      panToTable(tb);
                      lastAutoPannedRef.current = tb.tableNumber;
                      onSelectTable?.(tb);
                    }}
                  >
                    <i
                      className={`dot ${isSel ? 'selected' : stCls}`}
                      style={isSel ? { background: '#fff' } : undefined}
                    />
                    <b>T{tb.tableNumber}</b>
                    <small>
                      {isSel && tb.zoneName
                        ? `${tb.zoneName} · ${tb.seats}s`
                        : unfitReason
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
                  <i className={`dot ${isSel ? 'selected' : stCls}`} />
                  <b>T{tb.tableNumber}</b>
                  <small>{tb.seats}s</small>
                </button>
              );
            })}
          </div>
        )}

        {showHint && mode === 'public' && !isSelectedOffscreen && (
          <div className="pano-hint-toast">← Drag or press ← → keys to look around →</div>
        )}

        {isSelectedOffscreen && selectedPin && (
          <button
            type="button"
            className="pano-offscreen-cta"
            onClick={() => panToTable(selectedPin)}
          >
            Selected: T{selectedPin.tableNumber} · Look at T{selectedPin.tableNumber} →
          </button>
        )}

        {minimap && radarOrigin && (
          showMinimap ? (
            <div className="pano-minimap" aria-label="Interactive floor radar mini-map">
              <div className="pano-minimap-hdr">
                <span>MAP</span>
                <button
                  type="button"
                  style={{
                    pointerEvents: 'auto',
                    color: '#D9D3C8',
                    fontSize: 10,
                    fontWeight: 700,
                  }}
                  onClick={() => setShowMinimap(false)}
                >
                  ×
                </button>
              </div>
              <svg
                viewBox={`0 0 ${minimap.canvasWidth} ${minimap.canvasHeight}`}
                width="100%"
                height="100%"
                preserveAspectRatio="xMidYMid meet"
              >
                {fovConePath && <path d={fovConePath} fill="#9E1B1B" opacity={0.45} />}
                {minimap.tables.map((t) => {
                  const full = tables.find((x) => x.id === t.id);
                  const isSel =
                    full && selectedTableNumber != null && full.tableNumber === selectedTableNumber;
                  const fill = isSel
                    ? '#FFFFFF'
                    : t.status === 'AVAILABLE'
                      ? '#2B6E3F'
                      : t.status === 'RESERVED'
                        ? '#B86E1D'
                        : '#9E1B1B';
                  return (
                    <circle
                      key={t.id}
                      cx={t.posX + 40}
                      cy={t.posY + 30}
                      r={isSel ? 22 : 15}
                      fill={fill}
                      stroke={isSel ? '#1A1918' : 'none'}
                      strokeWidth={isSel ? 6 : 0}
                      style={{ cursor: full?.panoYaw != null ? 'pointer' : 'default' }}
                      onClick={() => {
                        if (full) panToTable(full);
                      }}
                    >
                      <title>
                        {full ? `Look towards Table ${full.tableNumber}` : 'Table'}
                      </title>
                    </circle>
                  );
                })}
                <circle
                  cx={radarOrigin.x}
                  cy={radarOrigin.y}
                  r={18}
                  fill="#FFFFFF"
                  stroke="#9E1B1B"
                  strokeWidth={8}
                />
              </svg>
            </div>
          ) : (
            <button
              type="button"
              className="pano-ctrl-btn pano-minimap-toggle"
              onClick={() => setShowMinimap(true)}
            >
              Map
            </button>
          )
        )}
      </div>

      {/* Selected Table In-Stage Summary Bar */}
      {mode === 'public' && selectedPin && (
        <div className="pano-seat-bar">
          <div>
            <b>Table {selectedPin.tableNumber}</b>
            {selectedPin.zoneName ? ` · ${selectedPin.zoneName}` : ''} ·{' '}
            {selectedPin.minSeats > 1
              ? `${selectedPin.minSeats}–${selectedPin.seats}`
              : selectedPin.seats}{' '}
            {seatsLabel}
            {holdSecondsLeft > 0 && (
              <span className="ml-2 text-res font-bold num">
                · Held {Math.floor(holdSecondsLeft / 60)}:
                {String(holdSecondsLeft % 60).padStart(2, '0')}
              </span>
            )}
          </div>
          {onContinueToForm && (
            <button type="button" className="btn sm" onClick={onContinueToForm}>
              Continue to Booking ↓
            </button>
          )}
        </div>
      )}

      {/* Quick-Jump Pills with status dots & Available-only filter */}
      <div className="pano-jump-bar">
        <div className="pano-jump-head">
          <span className="pano-jump-lbl">Jump to table:</span>
          {mode === 'public' && (
            <button
              type="button"
              className={`zone-filter-pill ${jumpAvailOnly ? 'active' : ''}`}
              style={{ height: 26, fontSize: 11 }}
              onClick={() => setJumpAvailOnly((v) => !v)}
            >
              Available only
            </button>
          )}
        </div>
        <div className="pano-jump-pills">
          {filteredJumpTables.length === 0 ? (
            <span className="text-[12px] text-stone">
              {allPinnedTables.length === 0
                ? 'No 360° table pins calibrated for this floor yet.'
                : 'No available matching tables calibrated on this view.'}
            </span>
          ) : (
            filteredJumpTables.map((tb) => {
              const unfit =
                mode === 'public' &&
                typeof partySize === 'number' &&
                (partySize > tb.seats || partySize < tb.minSeats);
              const active =
                mode === 'public'
                  ? selectedTableNumber === tb.tableNumber
                  : pinningTableId === tb.id;
              const unavailable = mode === 'public' && (tb.status !== 'AVAILABLE' || unfit);
              const stCls = statusClass(tb.status);
              return (
                <button
                  key={tb.id}
                  type="button"
                  className={`pano-jump-pill ${active ? 'active' : ''} ${unavailable ? 'disabled' : ''}`}
                  onClick={() => jumpToTable(tb)}
                >
                  <i
                    className={`dot ${active ? 'selected' : stCls}`}
                    style={active ? { background: '#fff' } : undefined}
                  />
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
    </div>
  );
}
