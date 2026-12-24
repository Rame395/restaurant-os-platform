'use client';

import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type {
  CombinableGroupView,
  FloorFixture,
  PublicFloor,
  TableShape,
  TableStatus,
} from '@shabankyo/shared';

export interface FloorMapTableNode {
  id: string;
  tableNumber: number;
  label: string | null;
  minSeats: number;
  seats: number;
  zoneName?: string;
  shape: TableShape;
  posX: number;
  posY: number;
  width: number;
  height: number;
  rotationDeg: number;
  panoYaw?: number | null;
  panoPitch?: number | null;
  status: TableStatus;
  reservedTime?: string | null;
  isActive?: boolean;
}

interface FloorMapCanvasProps {
  floor: Pick<PublicFloor, 'id' | 'name' | 'canvasWidth' | 'canvasHeight' | 'fixtures'> & {
    blueprintUrl?: string | null;
  };
  tables: FloorMapTableNode[];
  mode: 'public' | 'staff' | 'editor';
  partySize?: number;
  selectedTableNumber?: number | null;
  selectedEditorItem?: { kind: 'table' | 'fixture'; id: string } | null;
  combinations?: CombinableGroupView[];
  selectedCombinationId?: string | null;
  snapGrid?: number;
  seatsLabel?: string;
  testIdPrefix?: 'res-table' | 'floor-table' | 'editor-table';
  enableZoomControls?: boolean;
  canPreview360?: boolean;
  formatPublicStatus?: (tb: FloorMapTableNode, isSelected: boolean, unfitReason: string | null) => string;
  onSelectTable?: (tb: FloorMapTableNode) => void;
  onSelectCombination?: (combo: CombinableGroupView) => void;
  onPreviewTable360?: (tableNumber: number) => void;
  onSelectFixture?: (fx: FloorFixture) => void;
  onMoveTable?: (tableId: string, posX: number, posY: number) => void;
  onMoveFixture?: (fixtureId: string, x: number, y: number) => void;
}

function statusCssClass(status: TableStatus): string {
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

function fixtureCssClass(type: FloorFixture['type']): string {
  return `fx-${type.toLowerCase()}`;
}

interface ChairCoord {
  x: number;
  y: number;
  vert: boolean;
}

function computeChairCoords(tb: FloorMapTableNode): ChairCoord[] {
  const count = Math.min(8, Math.max(1, tb.seats));
  const coords: ChairCoord[] = [];

  if (tb.shape === 'BAR') {
    for (let i = 0; i < count; i++) {
      coords.push({
        x: tb.posX + ((i + 1) / (count + 1)) * tb.width,
        y: tb.posY + tb.height + 5,
        vert: false,
      });
    }
    return coords;
  }

  const topCount = Math.ceil(count / 2);
  const botCount = Math.floor(count / 2);
  for (let i = 0; i < topCount; i++) {
    coords.push({
      x: tb.posX + ((i + 1) / (topCount + 1)) * tb.width,
      y: tb.posY - 5,
      vert: false,
    });
  }
  for (let i = 0; i < botCount; i++) {
    coords.push({
      x: tb.posX + ((i + 1) / (botCount + 1)) * tb.width,
      y: tb.posY + tb.height + 5,
      vert: false,
    });
  }
  return coords;
}

export function FloorMapCanvas({
  floor,
  tables,
  mode,
  partySize,
  selectedTableNumber = null,
  selectedEditorItem = null,
  combinations = [],
  selectedCombinationId = null,
  snapGrid = 20,
  seatsLabel = 'seats',
  testIdPrefix,
  enableZoomControls = false,
  canPreview360 = false,
  formatPublicStatus,
  onSelectTable,
  onSelectCombination,
  onPreviewTable360,
  onSelectFixture,
  onMoveTable,
  onMoveFixture,
}: FloorMapCanvasProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [zoomMode, setZoomMode] = useState<'fit' | 1 | 1.25>(mode === 'public' ? 'fit' : 1);
  const dragStateRef = useRef<{
    kind: 'table' | 'fixture';
    id: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    itemW: number;
    itemH: number;
  } | null>(null);

  const width = Math.max(480, floor.canvasWidth);
  const height = Math.max(320, floor.canvasHeight);

  const bestFitSeats = useMemo(() => {
    if (mode !== 'public' || typeof partySize !== 'number') return null;
    const fitting = tables
      .filter((t) => t.status === 'AVAILABLE' && partySize >= t.minSeats && partySize <= t.seats)
      .map((t) => t.seats);
    return fitting.length > 0 ? Math.min(...fitting) : null;
  }, [mode, partySize, tables]);

  const zoneWatermarks = useMemo(() => {
    if (mode !== 'public') return [];
    const groups = new Map<string, { sumX: number; sumY: number; count: number }>();
    for (const t of tables) {
      if (!t.zoneName) continue;
      const g = groups.get(t.zoneName) ?? { sumX: 0, sumY: 0, count: 0 };
      g.sumX += t.posX + t.width / 2;
      g.sumY += t.posY + t.height / 2;
      g.count += 1;
      groups.set(t.zoneName, g);
    }
    return Array.from(groups.entries()).map(([name, g]) => ({
      name,
      x: g.sumX / g.count,
      y: Math.max(20, g.sumY / g.count - 52),
    }));
  }, [mode, tables]);

  const floorComboBridges = useMemo(() => {
    if (mode !== 'public' || combinations.length === 0) return [];
    const tableById = new Map(tables.map((t) => [t.id, t]));
    return combinations
      .filter((c) => {
        if (typeof partySize === 'number' && (partySize < c.minSeats || partySize > c.maxSeats)) {
          return false;
        }
        return c.tableIds.filter((id) => tableById.has(id)).length >= 2;
      })
      .map((c) => {
        const pts = c.tableIds
          .map((id) => tableById.get(id))
          .filter((t): t is FloorMapTableNode => Boolean(t))
          .map((t) => ({ x: t.posX + t.width / 2, y: t.posY + t.height / 2 }));
        const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
        return { combo: c, pts, cx, cy };
      });
  }, [mode, combinations, partySize, tables]);

  const selectedPublicTable = useMemo(
    () =>
      mode === 'public' && selectedTableNumber != null
        ? tables.find((t) => t.tableNumber === selectedTableNumber) ?? null
        : null,
    [mode, tables, selectedTableNumber],
  );

  const beginDrag = (
    e: ReactPointerEvent<HTMLElement>,
    kind: 'table' | 'fixture',
    id: string,
    originX: number,
    originY: number,
    itemW: number,
    itemH: number,
  ) => {
    if (mode !== 'editor') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      kind,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX,
      originY,
      itemW,
      itemH,
    };
  };

  const handleDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (mode !== 'editor' || !dragStateRef.current || !canvasRef.current) return;
    const d = dragStateRef.current;
    const rect = canvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxLogical = ((e.clientX - d.startClientX) / rect.width) * width;
    const dyLogical = ((e.clientY - d.startClientY) / rect.height) * height;

    let nextX = d.originX + dxLogical;
    let nextY = d.originY + dyLogical;

    if (snapGrid > 1 && !e.shiftKey) {
      nextX = Math.round(nextX / snapGrid) * snapGrid;
      nextY = Math.round(nextY / snapGrid) * snapGrid;
    } else {
      nextX = Math.round(nextX);
      nextY = Math.round(nextY);
    }

    nextX = Math.max(0, Math.min(width - d.itemW, nextX));
    nextY = Math.max(0, Math.min(height - d.itemH, nextY));

    if (d.kind === 'table') {
      onMoveTable?.(d.id, nextX, nextY);
    } else {
      onMoveFixture?.(d.id, nextX, nextY);
    }
  };

  const endDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragStateRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
  };

  const resolvedPrefix =
    testIdPrefix ??
    (mode === 'public' ? 'res-table' : mode === 'staff' ? 'floor-table' : 'editor-table');

  const canvasStyle =
    zoomMode === 'fit'
      ? { aspectRatio: `${width} / ${height}`, minWidth: '100%' }
      : zoomMode === 1.25
        ? { aspectRatio: `${width} / ${height}`, width: '125%', minWidth: '750px' }
        : { aspectRatio: `${width} / ${height}`, minWidth: '600px' };

  return (
    <div>
      {enableZoomControls && (
        <div className="floor-map-tools">
          <span className="text-[12px] text-stone font-semibold">
            {bestFitSeats != null && typeof partySize === 'number'
              ? `Tightest match for ${partySize}: ${bestFitSeats}-seat tables highlighted`
              : 'Tap any green table to hold & reserve'}
          </span>
          <div className="floor-zoom-bar" aria-label="Floor map zoom">
            <button
              type="button"
              className={`zone-filter-pill ${zoomMode === 'fit' ? 'active' : ''}`}
              style={{ height: 28, padding: '0 8px' }}
              onClick={() => setZoomMode('fit')}
            >
              Fit
            </button>
            <button
              type="button"
              className={`zone-filter-pill ${zoomMode === 1 ? 'active' : ''}`}
              style={{ height: 28, padding: '0 8px' }}
              onClick={() => setZoomMode(1)}
            >
              100%
            </button>
            <button
              type="button"
              className={`zone-filter-pill ${zoomMode === 1.25 ? 'active' : ''}`}
              style={{ height: 28, padding: '0 8px' }}
              onClick={() => setZoomMode(1.25)}
            >
              125%
            </button>
          </div>
        </div>
      )}

      <div className="floor-canvas-scroll">
        <div
          ref={canvasRef}
          className="floor-canvas"
          style={canvasStyle}
          aria-label={`${floor.name} floor map`}
        >
          {mode === 'editor' && floor.blueprintUrl && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={floor.blueprintUrl}
              alt={`${floor.name} architectural blueprint`}
              className="floor-blueprint-underlay"
              draggable={false}
            />
          )}

          {/* Zone Watermarks */}
          {zoneWatermarks.map((z) => (
            <div
              key={z.name}
              aria-hidden="true"
              className="floor-zone-watermark"
              style={{
                left: `${(z.x / width) * 100}%`,
                top: `${(z.y / height) * 100}%`,
              }}
            >
              {z.name}
            </div>
          ))}

          {/* Architectural Fixtures / Landmarks */}
          {floor.fixtures.map((fx) => {
            const isEditorSel =
              mode === 'editor' &&
              selectedEditorItem?.kind === 'fixture' &&
              selectedEditorItem.id === fx.id;

            return (
              <div
                key={fx.id}
                role={mode === 'editor' ? 'button' : undefined}
                tabIndex={mode === 'editor' ? 0 : undefined}
                className={`floor-fixture ${fixtureCssClass(fx.type)} ${mode === 'editor' ? 'is-editor' : ''} ${isEditorSel ? 'is-selected' : ''}`}
                style={{
                  left: `${(fx.x / width) * 100}%`,
                  top: `${(fx.y / height) * 100}%`,
                  width: `${(fx.width / width) * 100}%`,
                  height: `${(fx.height / height) * 100}%`,
                  transform: fx.rotationDeg ? `rotate(${fx.rotationDeg}deg)` : undefined,
                }}
                onClick={() => {
                  if (mode === 'editor') onSelectFixture?.(fx);
                }}
                onPointerDown={(e) => {
                  if (mode === 'editor') {
                    onSelectFixture?.(fx);
                    beginDrag(e, 'fixture', fx.id, fx.x, fx.y, fx.width, fx.height);
                  }
                }}
                onPointerMove={handleDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {fx.label}
              </div>
            );
          })}

          {/* Combinable Table Bridges */}
          {floorComboBridges.length > 0 && (
            <>
              <svg
                className="floor-combo-svg"
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {floorComboBridges.map(({ combo, pts }) => {
                  const first = pts[0]!;
                  const last = pts[pts.length - 1]!;
                  return (
                    <line
                      key={combo.id}
                      x1={first.x}
                      y1={first.y}
                      x2={last.x}
                      y2={last.y}
                      stroke={selectedCombinationId === combo.id ? '#1A1918' : '#6E685F'}
                      strokeWidth={3}
                      strokeDasharray="6 4"
                    />
                  );
                })}
              </svg>
              {floorComboBridges.map(({ combo, cx, cy }) => {
                const isActive = selectedCombinationId === combo.id;
                return (
                  <button
                    key={combo.id}
                    type="button"
                    disabled={!combo.available}
                    className={`floor-combo-bridge ${isActive ? 'active' : ''} ${!combo.available ? 'disabled' : ''}`}
                    style={{
                      left: `${(cx / width) * 100}%`,
                      top: `${(cy / height) * 100}%`,
                    }}
                    onClick={() => {
                      if (!combo.available) return;
                      onSelectCombination?.(combo);
                    }}
                  >
                    Join {combo.tableNumbers.join('+')} ({combo.minSeats}–{combo.maxSeats}s)
                  </button>
                );
              })}
            </>
          )}

          {/* Chair Ticks around Tables */}
          {mode === 'public' &&
            tables.flatMap((tb) => {
              const isSel = selectedTableNumber === tb.tableNumber;
              return computeChairCoords(tb).map((ch, idx) => (
                <span
                  key={`${tb.id}-ch-${idx}`}
                  aria-hidden="true"
                  className={`floor-chair-dot ${ch.vert ? 'is-vert' : ''} ${isSel ? 'is-sel' : ''}`}
                  style={{
                    left: `${(ch.x / width) * 100}%`,
                    top: `${(ch.y / height) * 100}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                />
              ));
            })}

          {/* Tables */}
          {tables.map((tb) => {
            const stCls = statusCssClass(tb.status);
            const isSelPublic = mode !== 'editor' && selectedTableNumber === tb.tableNumber;
            const isSelEditor =
              mode === 'editor' &&
              selectedEditorItem?.kind === 'table' &&
              selectedEditorItem.id === tb.id;

            let unfitReason: string | null = null;
            if (mode === 'public' && typeof partySize === 'number') {
              if (partySize > tb.seats) unfitReason = `Max ${tb.seats}`;
              else if (partySize < tb.minSeats) unfitReason = `Min ${tb.minSeats}`;
            }

            const disabledInPublic =
              mode === 'public' && (tb.status !== 'AVAILABLE' || Boolean(unfitReason));

            const isBestFit =
              mode === 'public' &&
              !disabledInPublic &&
              bestFitSeats != null &&
              tb.seats === bestFitSeats;

            const statusText =
              mode === 'public'
                ? formatPublicStatus
                  ? formatPublicStatus(tb, isSelPublic, unfitReason)
                  : unfitReason || tb.status.replace('_', ' ')
                : tb.status.replace('_', ' ');

            const seatsText =
              tb.minSeats > 1 && tb.minSeats < tb.seats
                ? `${tb.minSeats}–${tb.seats} ${seatsLabel}`
                : `${tb.seats} ${seatsLabel}`;

            return (
              <button
                key={tb.id}
                type="button"
                data-testid={`${resolvedPrefix}-${tb.tableNumber}`}
                aria-disabled={disabledInPublic || undefined}
                className={`tbl floor-tbl-node shape-${tb.shape.toLowerCase()} ${stCls} ${isSelPublic ? 'sel' : ''} ${unfitReason ? 'unfit' : ''} ${isBestFit ? 'is-best-fit' : ''} ${mode === 'editor' ? 'is-editor' : ''} ${isSelEditor ? 'is-selected-editor' : ''} ${tb.isActive === false ? 'unfit' : ''}`}
                style={{
                  left: `${(tb.posX / width) * 100}%`,
                  top: `${(tb.posY / height) * 100}%`,
                  width: `${(tb.width / width) * 100}%`,
                  height: `${(tb.height / height) * 100}%`,
                  transform: tb.rotationDeg ? `rotate(${tb.rotationDeg}deg)` : undefined,
                }}
                onClick={() => {
                  if (disabledInPublic) return;
                  onSelectTable?.(tb);
                }}
                onPointerDown={(e) => {
                  if (mode === 'editor') {
                    onSelectTable?.(tb);
                    beginDrag(e, 'table', tb.id, tb.posX, tb.posY, tb.width, tb.height);
                  }
                }}
                onPointerMove={handleDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {isBestFit && <span className="floor-best-tag">Best fit</span>}
                {tb.label && <span className="floor-tbl-lbl">{tb.label}</span>}
                <b>{tb.tableNumber}</b>
                <small>{seatsText}</small>
                <em>
                  <i
                    className={`dot ${isSelPublic ? 'selected' : stCls}`}
                    style={isSelPublic ? { background: '#fff' } : undefined}
                  />
                  {statusText}
                </em>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Table Detail & Preview in 360° Bar */}
      {mode === 'public' && selectedPublicTable && (
        <div className="floor-map-pop">
          <div>
            <b>Table {selectedPublicTable.tableNumber}</b>
            {selectedPublicTable.zoneName ? ` · ${selectedPublicTable.zoneName}` : ''} ·{' '}
            {selectedPublicTable.minSeats > 1
              ? `${selectedPublicTable.minSeats}–${selectedPublicTable.seats}`
              : selectedPublicTable.seats}{' '}
            {seatsLabel}
          </div>
          {canPreview360 && selectedPublicTable.panoYaw != null && onPreviewTable360 && (
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => onPreviewTable360(selectedPublicTable.tableNumber)}
            >
              See this table in 360° →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
