'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  TableQrLinkResponseSchema,
  type AdminFloorView,
  type AdminTablesResponse,
  type AdminTableView,
  type FloorFixture,
  type FloorFixtureType,
  type PanoramaSpot,
  type TableShape,
} from '@shabankyo/shared';
import { apiFetch } from '@/lib/api-client';
import { uploadAdminMedia } from '@/lib/media-upload';
import type { Floor360PinNode } from './Floor360Canvas';
import { Floor360Viewer } from './Floor360Viewer';
import { FloorMapCanvas, type FloorMapTableNode } from './FloorMapCanvas';

async function compressPanoramaFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read panorama image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted panorama image'));
      img.onload = () => {
        const presets: Array<[number, number]> = [
          [2048, 0.82],
          [1600, 0.76],
          [1280, 0.7],
        ];
        for (const [maxW, quality] of presets) {
          const scale = Math.min(1, maxW / img.width);
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (dataUrl.length <= 2_200_000) {
            resolve(dataUrl);
            return;
          }
        }
        reject(new Error('Panorama image exceeds 2.2MB compressed limit; use an https:// URL'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface AdminFloorDesignerProps {
  tablesData: AdminTablesResponse;
  onReload: () => Promise<void>;
  onFlash: (msg: string) => void;
  onFail: (err: unknown) => void;
}

const TABLE_SHAPES: TableShape[] = ['RECTANGLE', 'SQUARE', 'ROUND', 'BOOTH', 'BAR'];
const FIXTURE_TYPES: Array<{ type: FloorFixtureType; defaultLabel: string; w: number; h: number }> = [
  { type: 'WINDOW', defaultLabel: 'Window', w: 240, h: 24 },
  { type: 'BAR', defaultLabel: 'Drinks Bar', w: 120, h: 220 },
  { type: 'ENTRANCE', defaultLabel: 'Entrance', w: 140, h: 32 },
  { type: 'KITCHEN', defaultLabel: 'Kitchen Pass', w: 200, h: 48 },
  { type: 'STAIRS', defaultLabel: 'Stairs / Lift', w: 100, h: 80 },
  { type: 'STAGE', defaultLabel: 'Stage', w: 180, h: 90 },
  { type: 'PATIO', defaultLabel: 'Terrace', w: 220, h: 120 },
  { type: 'WALL', defaultLabel: 'Wall', w: 160, h: 20 },
];

function slugifyKey(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'floor'
  );
}

export function AdminFloorDesigner({
  tablesData,
  onReload,
  onFlash,
  onFail,
}: AdminFloorDesignerProps) {
  const [activeFloorId, setActiveFloorId] = useState<string>(tablesData.floors[0]?.id ?? '');
  const [designerMode, setDesignerMode] = useState<'2d' | '360'>('2d');
  const [draftFixtures, setDraftFixtures] = useState<FloorFixture[]>([]);
  const [draftTables, setDraftTables] = useState<AdminTableView[]>([]);
  const [draftBlueprintUrl, setDraftBlueprintUrl] = useState<string>('');
  const [draftPanoramaUrl, setDraftPanoramaUrl] = useState<string>('');
  const [draftSpots, setDraftSpots] = useState<PanoramaSpot[]>([]);
  const [activeSpotId, setActiveSpotId] = useState<string>('');
  const [pinningTableId, setPinningTableId] = useState<string | null>(null);
  const [pinningLinkTargetId, setPinningLinkTargetId] = useState<string | null>(null);
  const [newSpotForm, setNewSpotForm] = useState({ name: '', panorama360Url: '/panoramas/shabankyo-ground-360.jpg', mapX: '480', mapY: '280' });
  const [comboForm, setComboForm] = useState({ name: '', tableIds: [] as string[], minSeats: '5', maxSeats: '8' });
  const [dirty360, setDirty360] = useState(false);
  const [saving360, setSaving360] = useState(false);
  const [dirtyLayout, setDirtyLayout] = useState(false);
  const [undoStack, setUndoStack] = useState<Array<{ fixtures: FloorFixture[]; tables: AdminTableView[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ fixtures: FloorFixture[]; tables: AdminTableView[] }>>([]);
  const gestureSavedRef = useRef(false);
  const [snapGrid, setSnapGrid] = useState(20);
  const [selectedItem, setSelectedItem] = useState<{ kind: 'table' | 'fixture'; id: string } | null>(
    null,
  );
  const [savingLayout, setSavingLayout] = useState(false);

  const [showNewFloor, setShowNewFloor] = useState(false);
  const [floorForm, setFloorForm] = useState({ name: '', level: '1', width: '960', height: '560' });
  const [floorEditForm, setFloorEditForm] = useState({ name: '', level: '0', width: '960', height: '560' });

  const [zoneForm, setZoneForm] = useState({ key: '', name: '', sortOrder: '10' });
  const [newTableForm, setNewTableForm] = useState({
    tableNumber: '',
    label: '',
    minSeats: '1',
    seats: '4',
    zoneId: tablesData.zones[0]?.id ?? '',
    shape: 'RECTANGLE' as TableShape,
  });
  const [newFixtureType, setNewFixtureType] = useState<FloorFixtureType>('WINDOW');

  const [inspectorTable, setInspectorTable] = useState<{
    tableNumber: string;
    label: string;
    minSeats: string;
    seats: string;
    floorId: string;
    zoneId: string;
    shape: TableShape;
    width: string;
    height: string;
    rotationDeg: string;
    viewPhotoUrl: string;
    isActive: boolean;
  } | null>(null);

  const activeFloor: AdminFloorView | null = useMemo(() => {
    if (tablesData.floors.length === 0) return null;
    return tablesData.floors.find((f) => f.id === activeFloorId) ?? tablesData.floors[0]!;
  }, [tablesData.floors, activeFloorId]);

  useEffect(() => {
    if (!activeFloor) return;
    if (activeFloor.id !== activeFloorId) {
      setActiveFloorId(activeFloor.id);
    }
    setDraftFixtures(activeFloor.fixtures.map((fx) => ({ ...fx })));
    setDraftTables(
      tablesData.tables
        .filter((t) => (t.floorId ?? tablesData.floors[0]?.id) === activeFloor.id)
        .map((t) => ({ ...t })),
    );
    setDraftBlueprintUrl(activeFloor.blueprintUrl ?? '');
    setDraftPanoramaUrl(activeFloor.panorama360Url ?? '');
    const loadedSpots = (activeFloor.panoramaSpots ?? []).map((s) => ({
      ...s,
      links: (s.links ?? []).map((l) => ({ ...l })),
    }));
    setDraftSpots(loadedSpots);
    setActiveSpotId(loadedSpots[0]?.id ?? '');
    setPinningTableId(null);
    setPinningLinkTargetId(null);
    setUndoStack([]);
    setRedoStack([]);
    setDirty360(false);
    setFloorEditForm({
      name: activeFloor.name,
      level: String(activeFloor.level),
      width: String(activeFloor.canvasWidth),
      height: String(activeFloor.canvasHeight),
    });
    setDirtyLayout(false);
    setSelectedItem(null);
  }, [activeFloor, tablesData.tables, tablesData.floors, activeFloorId]);

  const pushUndoSnapshot = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-24),
      {
        fixtures: draftFixtures.map((fx) => ({ ...fx })),
        tables: draftTables.map((t) => ({ ...t })),
      },
    ]);
    setRedoStack([]);
  }, [draftFixtures, draftTables]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      setRedoStack((r) => [
        ...r.slice(-24),
        {
          fixtures: draftFixtures.map((fx) => ({ ...fx })),
          tables: draftTables.map((t) => ({ ...t })),
        },
      ]);
      setDraftFixtures(last.fixtures);
      setDraftTables(last.tables);
      setDirtyLayout(true);
      return prev.slice(0, -1);
    });
  }, [draftFixtures, draftTables]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1]!;
      setUndoStack((u) => [
        ...u.slice(-24),
        {
          fixtures: draftFixtures.map((fx) => ({ ...fx })),
          tables: draftTables.map((t) => ({ ...t })),
        },
      ]);
      setDraftFixtures(next.fixtures);
      setDraftTables(next.tables);
      setDirtyLayout(true);
      return prev.slice(0, -1);
    });
  }, [draftFixtures, draftTables]);

  useEffect(() => {
    const onPointerUp = () => {
      gestureSavedRef.current = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (designerMode !== '2d') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [designerMode, handleUndo, handleRedo]);

  useEffect(() => {
    if (!newTableForm.zoneId && tablesData.zones[0]?.id) {
      setNewTableForm((f) => ({ ...f, zoneId: tablesData.zones[0]!.id }));
    }
  }, [tablesData.zones, newTableForm.zoneId]);

  const selectedTable = useMemo(() => {
    if (selectedItem?.kind !== 'table') return null;
    return draftTables.find((t) => t.id === selectedItem.id) ?? null;
  }, [selectedItem, draftTables]);

  const selectedFixture = useMemo(() => {
    if (selectedItem?.kind !== 'fixture') return null;
    return draftFixtures.find((fx) => fx.id === selectedItem.id) ?? null;
  }, [selectedItem, draftFixtures]);

  useEffect(() => {
    if (!selectedTable) {
      setInspectorTable(null);
      return;
    }
    setInspectorTable({
      tableNumber: String(selectedTable.tableNumber),
      label: selectedTable.label ?? '',
      minSeats: String(selectedTable.minSeats),
      seats: String(selectedTable.seats),
      floorId: selectedTable.floorId ?? activeFloor?.id ?? '',
      zoneId: selectedTable.zoneId,
      shape: selectedTable.shape,
      width: String(selectedTable.width),
      height: String(selectedTable.height),
      rotationDeg: String(selectedTable.rotationDeg),
      viewPhotoUrl: selectedTable.viewPhotoUrl ?? '',
      isActive: selectedTable.isActive,
    });
  }, [selectedTable, activeFloor?.id]);

  const panoPins: Floor360PinNode[] = useMemo(
    () =>
      draftTables.map((t) => ({
        id: t.id,
        tableNumber: t.tableNumber,
        label: t.label,
        minSeats: t.minSeats,
        seats: t.seats,
        zoneName: t.zoneName,
        status: t.status,
        panoYaw: t.panoYaw ?? null,
        panoPitch: t.panoPitch ?? null,
        panoSpotId: t.panoSpotId ?? null,
        viewPhotoUrl: t.viewPhotoUrl ?? null,
      })),
    [draftTables],
  );

  const canvasWidth = Math.max(480, Math.min(2000, Number(floorEditForm.width) || 960));
  const canvasHeight = Math.max(320, Math.min(1400, Number(floorEditForm.height) || 560));

  const mapNodes: FloorMapTableNode[] = useMemo(
    () =>
      draftTables.map((t) => ({
        id: t.id,
        tableNumber: t.tableNumber,
        label: t.label,
        minSeats: t.minSeats,
        seats: t.seats,
        zoneName: t.zoneName,
        shape: t.shape,
        posX: t.posX,
        posY: t.posY,
        width: t.width,
        height: t.height,
        rotationDeg: t.rotationDeg,
        status: t.status,
        isActive: t.isActive,
      })),
    [draftTables],
  );

  const handleSaveLayout = async () => {
    if (!activeFloor) return;
    setSavingLayout(true);
    try {
      await apiFetch(`/api/v1/admin/floors/${activeFloor.id}/layout`, {
        method: 'PUT',
        body: {
          canvasWidth,
          canvasHeight,
          fixtures: draftFixtures,
          blueprintUrl: draftBlueprintUrl.trim() || null,
          tables: draftTables.map((t) => ({
            id: t.id,
            posX: t.posX,
            posY: t.posY,
            width: t.width,
            height: t.height,
            rotationDeg: t.rotationDeg,
            shape: t.shape,
          })),
        },
      });
      setDirtyLayout(false);
      onFlash(`Saved "${activeFloor.name}" visual floor layout`);
      await onReload();
    } catch (err) {
      onFail(err);
    } finally {
      setSavingLayout(false);
    }
  };

  const handleCreateFloor = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const name = floorForm.name.trim();
      const created = await apiFetch<AdminFloorView>('/api/v1/admin/floors', {
        method: 'POST',
        body: {
          key: slugifyKey(name),
          name,
          level: Number(floorForm.level) || 0,
          canvasWidth: Number(floorForm.width) || 960,
          canvasHeight: Number(floorForm.height) || 560,
          fixtures: [],
          isActive: true,
          sortOrder: tablesData.floors.length + 1,
        },
      });
      setShowNewFloor(false);
      setFloorForm({ name: '', level: String(tablesData.floors.length + 1), width: '960', height: '560' });
      onFlash(`Created floor "${created.name}"`);
      await onReload();
      setActiveFloorId(created.id);
    } catch (err) {
      onFail(err);
    }
  };

  const handleAddFixture = () => {
    pushUndoSnapshot();
    const preset = FIXTURE_TYPES.find((f) => f.type === newFixtureType) ?? FIXTURE_TYPES[0]!;
    const fx: FloorFixture = {
      id: `fx-${Date.now()}`,
      type: preset.type,
      label: preset.defaultLabel,
      x: 40,
      y: 40,
      width: preset.w,
      height: preset.h,
      rotationDeg: 0,
    };
    setDraftFixtures((prev) => [...prev, fx]);
    setSelectedItem({ kind: 'fixture', id: fx.id });
    setDirtyLayout(true);
  };

  const handleSaveSelectedTable = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTable || !inspectorTable) return;
    try {
      await apiFetch(`/api/v1/admin/tables/${selectedTable.id}`, {
        method: 'PUT',
        body: {
          tableNumber: Number(inspectorTable.tableNumber),
          label: inspectorTable.label.trim() || null,
          minSeats: Number(inspectorTable.minSeats) || 1,
          seats: Number(inspectorTable.seats),
          floorId: inspectorTable.floorId || null,
          zoneId: inspectorTable.zoneId,
          shape: inspectorTable.shape,
          posX: selectedTable.posX,
          posY: selectedTable.posY,
          width: Math.max(44, Number(inspectorTable.width) || 124),
          height: Math.max(44, Number(inspectorTable.height) || 84),
          rotationDeg: Number(inspectorTable.rotationDeg) || 0,
          viewPhotoUrl: inspectorTable.viewPhotoUrl.trim() || null,
          isActive: inspectorTable.isActive,
        },
      });
      onFlash(`Updated Table ${inspectorTable.tableNumber}`);
      await onReload();
    } catch (err) {
      onFail(err);
    }
  };

  const handleDuplicateSelectedTable = async () => {
    if (!selectedTable) return;
    const nextNum = Math.max(0, ...tablesData.tables.map((t) => t.tableNumber)) + 1;
    try {
      const created = await apiFetch<AdminTableView>('/api/v1/admin/tables', {
        method: 'POST',
        body: {
          tableNumber: nextNum,
          label: selectedTable.label ? `${selectedTable.label}-B` : null,
          minSeats: selectedTable.minSeats,
          seats: selectedTable.seats,
          floorId: selectedTable.floorId ?? activeFloor?.id ?? null,
          zoneId: selectedTable.zoneId,
          shape: selectedTable.shape,
          posX: Math.min(canvasWidth - selectedTable.width, selectedTable.posX + 24),
          posY: Math.min(canvasHeight - selectedTable.height, selectedTable.posY + 24),
          width: selectedTable.width,
          height: selectedTable.height,
          rotationDeg: selectedTable.rotationDeg,
          isActive: selectedTable.isActive,
        },
      });
      onFlash(`Duplicated Table ${selectedTable.tableNumber} → Table ${created.tableNumber}`);
      await onReload();
      setSelectedItem({ kind: 'table', id: created.id });
    } catch (err) {
      onFail(err);
    }
  };

  const handleSave360Calibration = async () => {
    if (!activeFloor) return;
    setSaving360(true);
    try {
      await apiFetch(`/api/v1/admin/floors/${activeFloor.id}/360`, {
        method: 'PUT',
        body: {
          panorama360Url: draftPanoramaUrl.trim() || null,
          panoramaSpots: draftSpots,
          pins: draftTables.map((t) => ({
            tableId: t.id,
            panoYaw: t.panoYaw ?? null,
            panoPitch: t.panoPitch ?? null,
            panoSpotId: t.panoSpotId ?? null,
          })),
        },
      });
      setDirty360(false);
      setPinningTableId(null);
      setPinningLinkTargetId(null);
      onFlash(`Saved 360° walkthrough and table pins for "${activeFloor.name}"`);
      await onReload();
    } catch (err) {
      onFail(err);
    } finally {
      setSaving360(false);
    }
  };

  const handlePanoramaUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await uploadAdminMedia(file, 'panoramas');
      if (uploaded) {
        setDraftPanoramaUrl(uploaded.url);
        setDirty360(true);
        onFlash('Uploaded 360° panorama to cloud storage — click Save 360° Calibration to publish');
        return;
      }
      const dataUrl = await compressPanoramaFile(file);
      setDraftPanoramaUrl(dataUrl);
      setDirty360(true);
      onFlash('Panorama compressed & loaded — click Save 360° Calibration to publish');
    } catch (err) {
      onFail(err);
    }
  };

  const handleBlueprintUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await uploadAdminMedia(file, 'floors');
      if (uploaded) {
        setDraftBlueprintUrl(uploaded.url);
        setDirtyLayout(true);
        onFlash('Uploaded floor blueprint to cloud storage — click Save Layout to publish');
        return;
      }
      const dataUrl = await compressPanoramaFile(file);
      setDraftBlueprintUrl(dataUrl);
      setDirtyLayout(true);
      onFlash('Loaded floor blueprint — click Save Layout to publish');
    } catch (err) {
      onFail(err);
    }
  };

  const handleSpotPanoramaUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await uploadAdminMedia(file, 'panoramas');
      if (uploaded) {
        setNewSpotForm((f) => ({ ...f, panorama360Url: uploaded.url }));
        onFlash('Uploaded spot 360° photo to cloud storage');
        return;
      }
      const dataUrl = await compressPanoramaFile(file);
      setNewSpotForm((f) => ({ ...f, panorama360Url: dataUrl }));
      onFlash('Compressed & loaded spot 360° photo');
    } catch (err) {
      onFail(err);
    }
  };

  return (
    <div className="grid gap-5">
      {/* Floor Tabs & Creation */}
      <div className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="h3" style={{ marginBottom: 2 }}>
              Floors &amp; Visual Venue Designer
            </h2>
            <p className="text-[13px] text-stone">
              Drag tables on the 2D layout or switch to <b>360° Panorama &amp; Pins</b> to calibrate clickable room hotspots.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg sm" style={{ width: 'auto' }}>
              <button
                type="button"
                className={designerMode === '2d' ? 'active' : ''}
                onClick={() => setDesignerMode('2d')}
              >
                2D Floor Layout
              </button>
              <button
                type="button"
                className={designerMode === '360' ? 'active' : ''}
                onClick={() => setDesignerMode('360')}
              >
                360° Panorama &amp; Pins
              </button>
            </div>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => setShowNewFloor((v) => !v)}
            >
              {showNewFloor ? 'Close' : '+ Add Floor'}
            </button>
          </div>
        </div>

        <div className="floor-tabs" role="tablist" aria-label="Floors">
          {tablesData.floors.map((fl) => (
            <button
              key={fl.id}
              type="button"
              role="tab"
              aria-selected={activeFloor?.id === fl.id}
              className={`floor-tab ${activeFloor?.id === fl.id ? 'active' : ''}`}
              onClick={() => setActiveFloorId(fl.id)}
            >
              <span>{fl.name}</span>
              <small>L{fl.level} · {fl.tableCount}t</small>
            </button>
          ))}
        </div>

        {showNewFloor && (
          <form onSubmit={(e) => void handleCreateFloor(e)} className="admin-subpanel mb-4">
            <div className="grid grid-cols-[1.5fr_90px_100px_100px_auto] gap-2 items-end">
              <label className="field">
                <span>Floor Name</span>
                <input
                  required
                  placeholder="e.g. 1st Floor or Rooftop Terrace"
                  value={floorForm.name}
                  onChange={(e) => setFloorForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Level</span>
                <input
                  type="number"
                  min="-5"
                  max="50"
                  value={floorForm.level}
                  onChange={(e) => setFloorForm((f) => ({ ...f, level: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Width (px)</span>
                <input
                  type="number"
                  min="480"
                  max="2000"
                  value={floorForm.width}
                  onChange={(e) => setFloorForm((f) => ({ ...f, width: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Height (px)</span>
                <input
                  type="number"
                  min="320"
                  max="1400"
                  value={floorForm.height}
                  onChange={(e) => setFloorForm((f) => ({ ...f, height: e.target.value }))}
                />
              </label>
              <button type="submit" className="btn sm">
                Create Floor
              </button>
            </div>
          </form>
        )}

        {activeFloor && designerMode === '2d' && (
          <>
            <div className="designer-toolbar">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="inp"
                  aria-label="Landmark type"
                  value={newFixtureType}
                  onChange={(e) => setNewFixtureType(e.target.value as FloorFixtureType)}
                  style={{ height: 34, width: 145 }}
                >
                  {FIXTURE_TYPES.map((fx) => (
                    <option key={fx.type} value={fx.type}>
                      {fx.defaultLabel}
                    </option>
                  ))}
                </select>
                <button type="button" className="mini" onClick={handleAddFixture}>
                  + Add Landmark
                </button>
                <button
                  type="button"
                  className="mini"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Undo layout change (Ctrl+Z)"
                >
                  Undo ({undoStack.length})
                </button>
                <button
                  type="button"
                  className="mini"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  title="Redo layout change (Ctrl+Y)"
                >
                  Redo
                </button>
                <label className="text-[12px] font-semibold flex items-center gap-1.5 ml-2">
                  <input
                    type="checkbox"
                    checked={snapGrid > 1}
                    onChange={(e) => setSnapGrid(e.target.checked ? 20 : 1)}
                  />
                  Snap 20px
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="mini"
                  onClick={async () => {
                    try {
                      await apiFetch(`/api/v1/admin/floors/${activeFloor.id}`, {
                        method: 'PUT',
                        body: {
                          name: floorEditForm.name.trim() || activeFloor.name,
                          level: Number(floorEditForm.level) || 0,
                          canvasWidth,
                          canvasHeight,
                        },
                      });
                      onFlash(`Updated "${floorEditForm.name}" metadata`);
                      await onReload();
                    } catch (err) {
                      onFail(err);
                    }
                  }}
                >
                  Rename / Resize Floor
                </button>
                {tablesData.floors.length > 1 && (
                  <button
                    type="button"
                    className="mini"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/v1/admin/floors/${activeFloor.id}`, {
                          method: 'DELETE',
                        });
                        onFlash(`Deleted floor "${activeFloor.name}"`);
                        setActiveFloorId('');
                        await onReload();
                      } catch (err) {
                        onFail(err);
                      }
                    }}
                  >
                    Delete Floor
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingLayout}
                  className={`btn sm ${dirtyLayout ? '' : 'dark'}`}
                  onClick={() => void handleSaveLayout()}
                >
                  {savingLayout ? 'Saving…' : dirtyLayout ? 'Save Layout *' : 'Layout Saved'}
                </button>
              </div>
            </div>

            <div className="designer-grid">
              <div>
                <FloorMapCanvas
                  floor={{
                    id: activeFloor.id,
                    name: activeFloor.name,
                    canvasWidth,
                    canvasHeight,
                    fixtures: draftFixtures,
                    blueprintUrl: draftBlueprintUrl.trim() || null,
                  }}
                  tables={mapNodes}
                  mode="editor"
                  snapGrid={snapGrid}
                  selectedEditorItem={selectedItem}
                  onSelectTable={(tb) => setSelectedItem({ kind: 'table', id: tb.id })}
                  onSelectFixture={(fx) => setSelectedItem({ kind: 'fixture', id: fx.id })}
                  onMoveTable={(tableId, posX, posY) => {
                    if (!gestureSavedRef.current) {
                      gestureSavedRef.current = true;
                      pushUndoSnapshot();
                    }
                    setDraftTables((prev) =>
                      prev.map((t) => (t.id === tableId ? { ...t, posX, posY } : t)),
                    );
                    setDirtyLayout(true);
                  }}
                  onMoveFixture={(fixtureId, x, y) => {
                    if (!gestureSavedRef.current) {
                      gestureSavedRef.current = true;
                      pushUndoSnapshot();
                    }
                    setDraftFixtures((prev) =>
                      prev.map((fx) => (fx.id === fixtureId ? { ...fx, x, y } : fx)),
                    );
                    setDirtyLayout(true);
                  }}
                />

                <label className="field mt-3">
                  <span>Blueprint Underlay URL (25% trace guide, optional)</span>
                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      className="flex-1 min-w-[220px]"
                      placeholder="https://... or /panoramas/blueprint.png"
                      value={draftBlueprintUrl}
                      onChange={(e) => {
                        setDraftBlueprintUrl(e.target.value);
                        setDirtyLayout(true);
                      }}
                    />
                    <label className="mini inline-flex items-center cursor-pointer">
                      Upload Blueprint
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => void handleBlueprintUpload(e)}
                      />
                    </label>
                  </div>
                </label>

                <div className="grid grid-cols-4 gap-2 mt-3">
                  <label className="field">
                    <span>Floor Name</span>
                    <input
                      value={floorEditForm.name}
                      onChange={(e) => setFloorEditForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Level</span>
                    <input
                      type="number"
                      value={floorEditForm.level}
                      onChange={(e) => setFloorEditForm((f) => ({ ...f, level: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Canvas Width</span>
                    <input
                      type="number"
                      min="480"
                      max="2000"
                      value={floorEditForm.width}
                      onChange={(e) => {
                        setFloorEditForm((f) => ({ ...f, width: e.target.value }));
                        setDirtyLayout(true);
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Canvas Height</span>
                    <input
                      type="number"
                      min="320"
                      max="1400"
                      value={floorEditForm.height}
                      onChange={(e) => {
                        setFloorEditForm((f) => ({ ...f, height: e.target.value }));
                        setDirtyLayout(true);
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Right Inspector */}
              <div className="designer-inspector">
                {selectedTable && inspectorTable ? (
                  <form className="form" onSubmit={(e) => void handleSaveSelectedTable(e)}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="h3" style={{ marginBottom: 0 }}>
                        Table {selectedTable.tableNumber}
                      </h3>
                      <span className="text-[11px] font-bold text-stone">
                        ({selectedTable.posX}, {selectedTable.posY})
                      </span>
                    </div>

                    <div className="grid2">
                      <label className="field">
                        <span>Number</span>
                        <input
                          type="number"
                          min="1"
                          required
                          value={inspectorTable.tableNumber}
                          onChange={(e) =>
                            setInspectorTable((f) => f && { ...f, tableNumber: e.target.value })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Display Label</span>
                        <input
                          placeholder="e.g. G-01"
                          value={inspectorTable.label}
                          onChange={(e) =>
                            setInspectorTable((f) => f && { ...f, label: e.target.value })
                          }
                        />
                      </label>
                    </div>

                    <div className="grid2">
                      <label className="field">
                        <span>Min Guests</span>
                        <input
                          type="number"
                          min="1"
                          max="30"
                          value={inspectorTable.minSeats}
                          onChange={(e) =>
                            setInspectorTable((f) => f && { ...f, minSeats: e.target.value })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Max Seats</span>
                        <input
                          type="number"
                          min="1"
                          max="30"
                          value={inspectorTable.seats}
                          onChange={(e) =>
                            setInspectorTable((f) => f && { ...f, seats: e.target.value })
                          }
                        />
                      </label>
                    </div>

                    <div className="grid2">
                      <label className="field">
                        <span>Floor</span>
                        <select
                          value={inspectorTable.floorId}
                          onChange={(e) =>
                            setInspectorTable((f) => f && { ...f, floorId: e.target.value })
                          }
                        >
                          {tablesData.floors.map((fl) => (
                            <option key={fl.id} value={fl.id}>
                              {fl.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>Zone</span>
                        <select
                          value={inspectorTable.zoneId}
                          onChange={(e) =>
                            setInspectorTable((f) => f && { ...f, zoneId: e.target.value })
                          }
                        >
                          {tablesData.zones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="field">
                      <span>Shape</span>
                      <select
                        value={inspectorTable.shape}
                        onChange={(e) => {
                          const nextShape = e.target.value as TableShape;
                          setInspectorTable((f) => f && { ...f, shape: nextShape });
                          setDraftTables((prev) =>
                            prev.map((t) =>
                              t.id === selectedTable.id ? { ...t, shape: nextShape } : t,
                            ),
                          );
                        }}
                      >
                        {TABLE_SHAPES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="field">
                        <span>Width</span>
                        <input
                          type="number"
                          min="44"
                          max="400"
                          value={inspectorTable.width}
                          onChange={(e) => {
                            const w = Number(e.target.value) || 44;
                            setInspectorTable((f) => f && { ...f, width: e.target.value });
                            setDraftTables((prev) =>
                              prev.map((t) => (t.id === selectedTable.id ? { ...t, width: w } : t)),
                            );
                          }}
                        />
                      </label>
                      <label className="field">
                        <span>Height</span>
                        <input
                          type="number"
                          min="44"
                          max="400"
                          value={inspectorTable.height}
                          onChange={(e) => {
                            const h = Number(e.target.value) || 44;
                            setInspectorTable((f) => f && { ...f, height: e.target.value });
                            setDraftTables((prev) =>
                              prev.map((t) =>
                                t.id === selectedTable.id ? { ...t, height: h } : t,
                              ),
                            );
                          }}
                        />
                      </label>
                      <label className="field">
                        <span>Rotate°</span>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            value={inspectorTable.rotationDeg}
                            onChange={(e) => {
                              const deg = Number(e.target.value) || 0;
                              setInspectorTable((f) => f && { ...f, rotationDeg: e.target.value });
                              setDraftTables((prev) =>
                                prev.map((t) =>
                                  t.id === selectedTable.id ? { ...t, rotationDeg: deg } : t,
                                ),
                              );
                            }}
                          />
                          <button
                            type="button"
                            className="mini"
                            title="Rotate +45°"
                            onClick={() => {
                              const deg = ((Number(inspectorTable.rotationDeg) || 0) + 45) % 360;
                              setInspectorTable((f) => f && { ...f, rotationDeg: String(deg) });
                              setDraftTables((prev) =>
                                prev.map((t) =>
                                  t.id === selectedTable.id ? { ...t, rotationDeg: deg } : t,
                                ),
                              );
                              setDirtyLayout(true);
                            }}
                          >
                            +45°
                          </button>
                        </div>
                      </label>
                    </div>

                    <label className="field">
                      <span>View from Table Photo URL (optional)</span>
                      <input
                        placeholder="https://... or /panoramas/..."
                        value={inspectorTable.viewPhotoUrl}
                        onChange={(e) =>
                          setInspectorTable((f) => f && { ...f, viewPhotoUrl: e.target.value })
                        }
                      />
                    </label>

                    <label className="flex items-center gap-2 text-[13px] font-semibold">
                      <input
                        type="checkbox"
                        checked={inspectorTable.isActive}
                        onChange={(e) =>
                          setInspectorTable((f) => f && { ...f, isActive: e.target.checked })
                        }
                      />
                      Active &amp; Bookable
                    </label>

                    <div className="flex flex-wrap gap-2">
                      <button type="submit" className="btn sm flex-1">
                        Save Table
                      </button>
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => void handleDuplicateSelectedTable()}
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={async () => {
                          try {
                            const qr = await apiFetch(
                              `/api/v1/admin/tables/${selectedTable.id}/qr-link`,
                              { schema: TableQrLinkResponseSchema },
                            );
                            const url = `${window.location.origin}${qr.path}`;
                            await navigator.clipboard.writeText(url);
                            onFlash(`Copied signed QR URL for Table ${qr.tableNumber}`);
                          } catch (err) {
                            onFail(err);
                          }
                        }}
                      >
                        QR Link
                      </button>
                    </div>
                  </form>
                ) : selectedFixture ? (
                  <div className="form">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="h3" style={{ marginBottom: 0 }}>
                        Landmark: {selectedFixture.type}
                      </h3>
                      <button
                        type="button"
                        className="mini"
                        onClick={() => {
                          pushUndoSnapshot();
                          setDraftFixtures((prev) =>
                            prev.filter((fx) => fx.id !== selectedFixture.id),
                          );
                          setSelectedItem(null);
                          setDirtyLayout(true);
                        }}
                      >
                        Remove
                      </button>
                    </div>
                    <label className="field">
                      <span>Label</span>
                      <input
                        value={selectedFixture.label}
                        onChange={(e) => {
                          const label = e.target.value;
                          setDraftFixtures((prev) =>
                            prev.map((fx) =>
                              fx.id === selectedFixture.id ? { ...fx, label } : fx,
                            ),
                          );
                          setDirtyLayout(true);
                        }}
                      />
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="field">
                        <span>Width</span>
                        <input
                          type="number"
                          min="16"
                          max="1600"
                          value={selectedFixture.width}
                          onChange={(e) => {
                            const w = Math.max(16, Number(e.target.value) || 16);
                            setDraftFixtures((prev) =>
                              prev.map((fx) =>
                                fx.id === selectedFixture.id ? { ...fx, width: w } : fx,
                              ),
                            );
                            setDirtyLayout(true);
                          }}
                        />
                      </label>
                      <label className="field">
                        <span>Height</span>
                        <input
                          type="number"
                          min="16"
                          max="1200"
                          value={selectedFixture.height}
                          onChange={(e) => {
                            const h = Math.max(16, Number(e.target.value) || 16);
                            setDraftFixtures((prev) =>
                              prev.map((fx) =>
                                fx.id === selectedFixture.id ? { ...fx, height: h } : fx,
                              ),
                            );
                            setDirtyLayout(true);
                          }}
                        />
                      </label>
                      <label className="field">
                        <span>Rotate°</span>
                        <input
                          type="number"
                          value={selectedFixture.rotationDeg}
                          onChange={(e) => {
                            const deg = Number(e.target.value) || 0;
                            setDraftFixtures((prev) =>
                              prev.map((fx) =>
                                fx.id === selectedFixture.id ? { ...fx, rotationDeg: deg } : fx,
                              ),
                            );
                            setDirtyLayout(true);
                          }}
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => void handleSaveLayout()}
                    >
                      Save Landmarks to Floor
                    </button>
                  </div>
                ) : (
                  <div className="text-[13px] text-stone grid gap-2">
                    <h3 className="h3" style={{ marginBottom: 4 }}>
                      Inspector
                    </h3>
                    <p>
                      Click any table or landmark on the canvas to edit its label, min/max seats, shape, rotation, or floor assignment.
                    </p>
                    <p>
                      Drag items to reposition them, then click <b>Save Layout</b>.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {activeFloor && designerMode === '360' && (
          <div className="grid gap-4">
            <div className="designer-toolbar">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                <input
                  className="inp"
                  style={{ flex: 1, minWidth: 220, height: 36 }}
                  placeholder="360° equirectangular panorama URL (https://... or /panoramas/shabankyo-ground-360.jpg)"
                  value={draftPanoramaUrl}
                  onChange={(e) => {
                    setDraftPanoramaUrl(e.target.value);
                    setDirty360(true);
                  }}
                />
                <label className="mini inline-flex items-center cursor-pointer">
                  Upload 360° Photo
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => void handlePanoramaUpload(e)}
                  />
                </label>
                <button
                  type="button"
                  className="mini"
                  onClick={() => {
                    setDraftPanoramaUrl('/panoramas/shabankyo-ground-360.jpg');
                    setDirty360(true);
                  }}
                >
                  Use Demo 360°
                </button>
                {draftPanoramaUrl && (
                  <button
                    type="button"
                    className="mini"
                    onClick={() => {
                      setDraftPanoramaUrl('');
                      setPinningTableId(null);
                      setDirty360(true);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={saving360}
                className={`btn sm ${dirty360 ? '' : 'dark'}`}
                onClick={() => void handleSave360Calibration()}
              >
                {saving360 ? 'Saving…' : dirty360 ? 'Save 360° Calibration *' : '360° Saved'}
              </button>
            </div>

            <div className="designer-grid">
              <div>
                {draftPanoramaUrl.trim() || draftSpots.length > 0 ? (
                  <Floor360Viewer
                    floorName={activeFloor.name}
                    panorama360Url={draftPanoramaUrl.trim() || draftSpots[0]?.panorama360Url || ''}
                    spots={draftSpots}
                    activeSpotId={activeSpotId}
                    onChangeSpot={(sid) => setActiveSpotId(sid)}
                    minimap={{
                      canvasWidth,
                      canvasHeight,
                      tables: draftTables.map((t) => ({
                        id: t.id,
                        posX: t.posX,
                        posY: t.posY,
                        status: t.status,
                      })),
                    }}
                    tables={panoPins}
                    mode="calibrate"
                    pinningTableId={pinningTableId}
                    pinningLinkLabel={
                      pinningLinkTargetId
                        ? draftSpots.find((s) => s.id === pinningLinkTargetId)?.name ?? null
                        : null
                    }
                    onSelectTable={(tb) => setPinningTableId(tb.id)}
                    onPinPoint={(tableId, yaw, pitch) => {
                      const currentSpotId = activeSpotId || draftSpots[0]?.id || null;
                      setDraftTables((prev) =>
                        prev.map((t) =>
                          t.id === tableId
                            ? { ...t, panoYaw: yaw, panoPitch: pitch, panoSpotId: currentSpotId }
                            : t,
                        ),
                      );
                      setPinningTableId(null);
                      setDirty360(true);
                      onFlash(
                        `Pinned table to (${yaw}°, ${pitch}°) — click Save 360° Calibration to publish`,
                      );
                    }}
                    onPinLinkPoint={(yaw, pitch) => {
                      const target = draftSpots.find((s) => s.id === pinningLinkTargetId);
                      const sourceId = activeSpotId || draftSpots[0]?.id;
                      if (!target || !sourceId || target.id === sourceId) return;
                      setDraftSpots((prev) =>
                        prev.map((sp) =>
                          sp.id === sourceId
                            ? {
                                ...sp,
                                links: [
                                  ...sp.links,
                                  { targetSpotId: target.id, label: target.name, yaw, pitch },
                                ],
                              }
                            : sp,
                        ),
                      );
                      setPinningLinkTargetId(null);
                      setDirty360(true);
                      onFlash(`Placed teleport link to "${target.name}" at (${yaw}°, ${pitch}°)`);
                    }}
                  />
                ) : (
                  <div className="p-8 border border-line rounded-[4px] bg-canvas text-center text-[14px] text-stone grid gap-3">
                    <b className="text-ink">No 360° panorama attached to {activeFloor.name} yet</b>
                    <p>
                      Paste a 360° equirectangular photo URL, upload a photo above, or click{' '}
                      <b>Use Demo 360°</b> to preview and place clickable table hotspots.
                    </p>
                  </div>
                )}

                {/* Multi-spot walkthrough manager */}
                <div className="panel mt-4 grid gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="h3" style={{ marginBottom: 0 }}>
                      Multi-Spot 360° Walkthrough ({draftSpots.length})
                    </h3>
                    {draftSpots.length === 0 && draftPanoramaUrl.trim() && (
                      <button
                        type="button"
                        className="mini"
                        onClick={() => {
                          const firstId = `spot-${Date.now().toString(36)}`;
                          setDraftSpots([
                            {
                              id: firstId,
                              name: 'Entrance / Centre',
                              panorama360Url: draftPanoramaUrl.trim(),
                              mapX: Math.round(canvasWidth / 2),
                              mapY: Math.round(canvasHeight / 2),
                              links: [],
                            },
                          ]);
                          setActiveSpotId(firstId);
                          setDirty360(true);
                        }}
                      >
                        Convert Main 360° to Spot 1
                      </button>
                    )}
                  </div>

                  {draftSpots.length > 0 && (
                    <div className="grid gap-2">
                      {draftSpots.map((sp) => (
                        <div
                          key={sp.id}
                          className={`p-2.5 border rounded-[4px] flex flex-wrap items-center justify-between gap-2 text-[12.5px] ${activeSpotId === sp.id ? 'border-crimson bg-[#FDF4F4]' : 'border-line bg-canvas'}`}
                        >
                          <div>
                            <b>{sp.name}</b>{' '}
                            <small className="text-stone">
                              ({sp.mapX}, {sp.mapY}) · {sp.links.length} link(s)
                            </small>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              className="mini"
                              onClick={() => setActiveSpotId(sp.id)}
                            >
                              {activeSpotId === sp.id ? 'Viewing' : 'View'}
                            </button>
                            {activeSpotId === sp.id &&
                              draftSpots
                                .filter((other) => other.id !== sp.id)
                                .map((other) => (
                                  <button
                                    key={other.id}
                                    type="button"
                                    className="mini"
                                    onClick={() => {
                                      setPinningTableId(null);
                                      setPinningLinkTargetId((prev) =>
                                        prev === other.id ? null : other.id,
                                      );
                                    }}
                                  >
                                    {pinningLinkTargetId === other.id
                                      ? `Click 360° for → ${other.name}`
                                      : `+ Link → ${other.name}`}
                                  </button>
                                ))}
                            <button
                              type="button"
                              className="mini"
                              onClick={() => {
                                setDraftSpots((prev) => prev.filter((x) => x.id !== sp.id));
                                setDirty360(true);
                              }}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-[1fr_1.4fr_76px_76px_auto] gap-2 items-end">
                    <label className="field">
                      <span>Spot Name</span>
                      <input
                        placeholder="e.g. Window Booths"
                        value={newSpotForm.name}
                        onChange={(e) => setNewSpotForm((f) => ({ ...f, name: e.target.value }))}
                      />
                    </label>
                    <label className="field">
                      <span>Panorama URL</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          className="flex-1 min-w-0"
                          value={newSpotForm.panorama360Url}
                          onChange={(e) =>
                            setNewSpotForm((f) => ({ ...f, panorama360Url: e.target.value }))
                          }
                        />
                        <label className="mini inline-flex items-center cursor-pointer whitespace-nowrap">
                          Upload
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={(e) => void handleSpotPanoramaUpload(e)}
                          />
                        </label>
                      </div>
                    </label>
                    <label className="field">
                      <span>Map X</span>
                      <input
                        type="number"
                        value={newSpotForm.mapX}
                        onChange={(e) => setNewSpotForm((f) => ({ ...f, mapX: e.target.value }))}
                      />
                    </label>
                    <label className="field">
                      <span>Map Y</span>
                      <input
                        type="number"
                        value={newSpotForm.mapY}
                        onChange={(e) => setNewSpotForm((f) => ({ ...f, mapY: e.target.value }))}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => {
                        if (!newSpotForm.name.trim() || !newSpotForm.panorama360Url.trim()) return;
                        const sid = `spot-${Date.now().toString(36)}`;
                        setDraftSpots((prev) => [
                          ...prev,
                          {
                            id: sid,
                            name: newSpotForm.name.trim(),
                            panorama360Url: newSpotForm.panorama360Url.trim(),
                            mapX: Math.max(0, Number(newSpotForm.mapX) || 480),
                            mapY: Math.max(0, Number(newSpotForm.mapY) || 280),
                            links: [],
                          },
                        ]);
                        setActiveSpotId(sid);
                        setNewSpotForm((f) => ({ ...f, name: '' }));
                        setDirty360(true);
                      }}
                    >
                      + Add Spot
                    </button>
                  </div>
                </div>
              </div>

              <div className="designer-inspector">
                <div>
                  <h3 className="h3" style={{ marginBottom: 4 }}>
                    Table Pin Calibration
                  </h3>
                  <p className="text-[12.5px] text-stone">
                    Click <b>Pin on 360°</b> next to any table, then click directly on that table in the 360° room view.
                  </p>
                </div>

                <div className="pano-cal-list">
                  {draftTables.map((tb) => {
                    const isPinning = pinningTableId === tb.id;
                    const isPinned = tb.panoYaw != null && tb.panoPitch != null;
                    return (
                      <div
                        key={tb.id}
                        className={`pano-cal-row ${isPinning ? 'is-pinning' : ''}`}
                      >
                        <div>
                          <b>
                            Table {tb.tableNumber}
                            {tb.label ? ` (${tb.label})` : ''}
                          </b>
                          <small className="block text-[11px] text-stone">
                            {isPinned
                              ? `${tb.panoYaw!.toFixed(1)}°, ${tb.panoPitch!.toFixed(1)}°`
                              : 'Unpinned'}
                          </small>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            className="mini"
                            onClick={() => {
                              setPinningLinkTargetId(null);
                              setPinningTableId((prev) => (prev === tb.id ? null : tb.id));
                            }}
                          >
                            {isPinning ? 'Cancel' : 'Pin on 360°'}
                          </button>
                          {isPinned && (
                            <button
                              type="button"
                              className="mini"
                              onClick={() => {
                                setDraftTables((prev) =>
                                  prev.map((x) =>
                                    x.id === tb.id
                                      ? { ...x, panoYaw: null, panoPitch: null, panoSpotId: null }
                                      : x,
                                  ),
                                );
                                setDirty360(true);
                              }}
                            >
                              Unpin
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add Zones, Add Tables, and Tabular Management */}
      <div className="admin-split">
        <div className="grid gap-5">
          <form
            className="panel form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/v1/admin/zones', {
                  method: 'POST',
                  body: {
                    key: zoneForm.key,
                    name: zoneForm.name,
                    floorId: activeFloor?.id ?? null,
                    sortOrder: Number(zoneForm.sortOrder) || 10,
                  },
                });
                onFlash(`Created zone "${zoneForm.name}"`);
                setZoneForm({ key: '', name: '', sortOrder: '10' });
                await onReload();
              } catch (err) {
                onFail(err);
              }
            }}
          >
            <h2 className="h3">Add zone {activeFloor ? `(${activeFloor.name})` : ''}</h2>
            <label className="field">
              <span>Key (lowercase)</span>
              <input
                required
                value={zoneForm.key}
                onChange={(e) => setZoneForm((f) => ({ ...f, key: e.target.value }))}
              />
            </label>
            <label className="field">
              <span>Name</span>
              <input
                required
                value={zoneForm.name}
                onChange={(e) => setZoneForm((f) => ({ ...f, name: e.target.value }))}
              />
            </label>
            <button type="submit" className="btn">
              Add zone
            </button>
          </form>

          <form
            className="panel form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/v1/admin/tables', {
                  method: 'POST',
                  body: {
                    tableNumber: Number(newTableForm.tableNumber),
                    label: newTableForm.label.trim() || null,
                    minSeats: Number(newTableForm.minSeats) || 1,
                    seats: Number(newTableForm.seats),
                    floorId: activeFloor?.id ?? null,
                    zoneId: newTableForm.zoneId,
                    shape: newTableForm.shape,
                    posX: 60,
                    posY: 60,
                    width: newTableForm.shape === 'ROUND' ? 96 : newTableForm.shape === 'BOOTH' ? 156 : 124,
                    height: newTableForm.shape === 'ROUND' ? 96 : 84,
                    rotationDeg: 0,
                    isActive: true,
                  },
                });
                onFlash(`Added Table ${newTableForm.tableNumber}`);
                setNewTableForm((f) => ({ ...f, tableNumber: '', label: '' }));
                await onReload();
              } catch (err) {
                onFail(err);
              }
            }}
          >
            <h2 className="h3">Add table {activeFloor ? `to ${activeFloor.name}` : ''}</h2>
            <div className="grid2">
              <label className="field">
                <span>Number</span>
                <input
                  type="number"
                  min="1"
                  required
                  value={newTableForm.tableNumber}
                  onChange={(e) => setNewTableForm((f) => ({ ...f, tableNumber: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Label (optional)</span>
                <input
                  placeholder="e.g. R-01"
                  value={newTableForm.label}
                  onChange={(e) => setNewTableForm((f) => ({ ...f, label: e.target.value }))}
                />
              </label>
            </div>
            <div className="grid2">
              <label className="field">
                <span>Min Guests</span>
                <input
                  type="number"
                  min="1"
                  required
                  value={newTableForm.minSeats}
                  onChange={(e) => setNewTableForm((f) => ({ ...f, minSeats: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Max Seats</span>
                <input
                  type="number"
                  min="1"
                  required
                  value={newTableForm.seats}
                  onChange={(e) => setNewTableForm((f) => ({ ...f, seats: e.target.value }))}
                />
              </label>
            </div>
            <div className="grid2">
              <label className="field">
                <span>Zone</span>
                <select
                  value={newTableForm.zoneId}
                  onChange={(e) => setNewTableForm((f) => ({ ...f, zoneId: e.target.value }))}
                >
                  {tablesData.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Shape</span>
                <select
                  value={newTableForm.shape}
                  onChange={(e) =>
                    setNewTableForm((f) => ({ ...f, shape: e.target.value as TableShape }))
                  }
                >
                  {TABLE_SHAPES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button type="submit" className="btn">
              Add table
            </button>
          </form>
        </div>

        <div className="panel" style={{ overflowX: 'auto' }}>
          <h2 className="h3">All Tables ({tablesData.tables.length})</h2>
          <table className="hist">
            <thead>
              <tr>
                <th>Table</th>
                <th>Floor</th>
                <th>Zone</th>
                <th>Capacity</th>
                <th>Shape</th>
                <th>Active</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tablesData.tables.map((t) => (
                <tr key={t.id}>
                  <td>
                    <b>Table {t.tableNumber}</b>
                    {t.label && <small className="text-stone block">{t.label}</small>}
                  </td>
                  <td>{t.floorName || '—'}</td>
                  <td>{t.zoneName}</td>
                  <td>{t.minSeats > 1 ? `${t.minSeats}–${t.seats}` : t.seats}</td>
                  <td>{t.shape}</td>
                  <td>
                    <button
                      type="button"
                      className={`pill ${t.isActive ? 'paid' : 'unpaid'}`}
                      style={{ cursor: 'pointer', background: 'var(--white)' }}
                      onClick={async () => {
                        try {
                          await apiFetch(`/api/v1/admin/tables/${t.id}`, {
                            method: 'PUT',
                            body: {
                              tableNumber: t.tableNumber,
                              label: t.label,
                              minSeats: t.minSeats,
                              seats: t.seats,
                              floorId: t.floorId,
                              zoneId: t.zoneId,
                              shape: t.shape,
                              posX: t.posX,
                              posY: t.posY,
                              width: t.width,
                              height: t.height,
                              rotationDeg: t.rotationDeg,
                              isActive: !t.isActive,
                            },
                          });
                          onFlash(`Updated Table ${t.tableNumber}`);
                          await onReload();
                        } catch (err) {
                          onFail(err);
                        }
                      }}
                    >
                      {t.isActive ? 'ACTIVE' : 'DISABLED'}
                    </button>
                  </td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      className="mini"
                      onClick={() => {
                        if (t.floorId) setActiveFloorId(t.floorId);
                        setSelectedItem({ kind: 'table', id: t.id });
                      }}
                    >
                      Inspect
                    </button>{' '}
                    <button
                      type="button"
                      className="mini"
                      onClick={async () => {
                        try {
                          const qr = await apiFetch(`/api/v1/admin/tables/${t.id}/qr-link`, {
                            schema: TableQrLinkResponseSchema,
                          });
                          const url = `${window.location.origin}${qr.path}`;
                          await navigator.clipboard.writeText(url);
                          onFlash(`Copied signed QR URL for Table ${qr.tableNumber}`);
                        } catch (err) {
                          onFail(err);
                        }
                      }}
                    >
                      QR Link
                    </button>{' '}
                    <button
                      type="button"
                      className="mini"
                      onClick={async () => {
                        try {
                          await apiFetch(`/api/v1/admin/tables/${t.id}`, { method: 'DELETE' });
                          onFlash(`Deleted Table ${t.tableNumber}`);
                          await onReload();
                        } catch (err) {
                          onFail(err);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Combinable Table Groups for Large Parties */}
      <div className="panel grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="h3" style={{ marginBottom: 2 }}>
              Combinable Table Groups ({tablesData.combinations.length})
            </h2>
            <p className="text-[13px] text-stone">
              Join adjacent tables for larger parties when both tables are free in the same slot.
            </p>
          </div>
        </div>

        <form
          className="admin-subpanel"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/api/v1/admin/tables/combinations', {
                method: 'POST',
                body: {
                  name: comboForm.name.trim(),
                  floorId: activeFloor?.id ?? null,
                  tableIds: comboForm.tableIds,
                  minSeats: Number(comboForm.minSeats) || 5,
                  maxSeats: Number(comboForm.maxSeats) || 8,
                  isActive: true,
                },
              });
              onFlash(`Created combinable group "${comboForm.name}"`);
              setComboForm({ name: '', tableIds: [], minSeats: '5', maxSeats: '8' });
              await onReload();
            } catch (err) {
              onFail(err);
            }
          }}
        >
          <div className="grid grid-cols-[1.4fr_90px_90px_auto] gap-2 items-end">
            <label className="field">
              <span>Group Name</span>
              <input
                required
                placeholder="e.g. Tables 5 + 6"
                value={comboForm.name}
                onChange={(e) => setComboForm((f) => ({ ...f, name: e.target.value }))}
              />
            </label>
            <label className="field">
              <span>Min Guests</span>
              <input
                type="number"
                min="1"
                value={comboForm.minSeats}
                onChange={(e) => setComboForm((f) => ({ ...f, minSeats: e.target.value }))}
              />
            </label>
            <label className="field">
              <span>Max Guests</span>
              <input
                type="number"
                min="2"
                value={comboForm.maxSeats}
                onChange={(e) => setComboForm((f) => ({ ...f, maxSeats: e.target.value }))}
              />
            </label>
            <button type="submit" className="btn sm" disabled={comboForm.tableIds.length < 2}>
              Add Combination
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {draftTables.map((t) => {
              const checked = comboForm.tableIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`admin-chip ${checked ? 'active' : ''}`}
                  onClick={() =>
                    setComboForm((f) => ({
                      ...f,
                      tableIds: checked
                        ? f.tableIds.filter((id) => id !== t.id)
                        : [...f.tableIds, t.id],
                    }))
                  }
                >
                  T{t.tableNumber} ({t.seats}s)
                </button>
              );
            })}
          </div>
        </form>

        {tablesData.combinations.length > 0 && (
          <div className="grid gap-2">
            {tablesData.combinations.map((c) => (
              <div
                key={c.id}
                className="p-3 border border-line rounded-[4px] bg-canvas flex flex-wrap items-center justify-between gap-2 text-[13px]"
              >
                <div>
                  <b>{c.name}</b> · Tables {c.tableNumbers.join(' + ')} · {c.minSeats}–{c.maxSeats}{' '}
                  guests
                </div>
                <button
                  type="button"
                  className="mini"
                  onClick={async () => {
                    try {
                      await apiFetch(`/api/v1/admin/tables/combinations/${c.id}`, {
                        method: 'DELETE',
                      });
                      onFlash(`Removed combination "${c.name}"`);
                      await onReload();
                    } catch (err) {
                      onFail(err);
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
