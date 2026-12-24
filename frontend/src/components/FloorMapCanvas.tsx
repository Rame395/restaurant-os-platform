'use client';

import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { FloorFixture, PublicFloor, TableShape, TableStatus } from '@shabankyo/shared';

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
  snapGrid?: number;
  seatsLabel?: string;
  testIdPrefix?: 'res-table' | 'floor-table' | 'editor-table';
  formatPublicStatus?: (tb: FloorMapTableNode, isSelected: boolean, unfitReason: string | null) => string;
  onSelectTable?: (tb: FloorMapTableNode) => void;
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

export function FloorMapCanvas({
  floor,
  tables,
  mode,
  partySize,
  selectedTableNumber = null,
  selectedEditorItem = null,
  snapGrid = 20,
  seatsLabel = 'seats',
  testIdPrefix,
  formatPublicStatus,
  onSelectTable,
  onSelectFixture,
  onMoveTable,
  onMoveFixture,
}: FloorMapCanvasProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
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

  return (
    <div className="floor-canvas-scroll">
      <div
        ref={canvasRef}
        className="floor-canvas"
        style={{ aspectRatio: `${width} / ${height}` }}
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
              className={`tbl floor-tbl-node shape-${tb.shape.toLowerCase()} ${stCls} ${isSelPublic ? 'sel' : ''} ${unfitReason ? 'unfit' : ''} ${mode === 'editor' ? 'is-editor' : ''} ${isSelEditor ? 'is-selected-editor' : ''} ${tb.isActive === false ? 'unfit' : ''}`}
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
  );
}
