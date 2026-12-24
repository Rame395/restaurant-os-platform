'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  FloorAvailabilityResponseSchema,
  ReservationPassResponseSchema,
  TableHoldResponseSchema,
  WaitlistEntryViewSchema,
  type FloorAvailabilityResponse,
  type FloorTableSlot,
  type ReservationPassResponse,
} from '@shabankyo/shared';
import { LOCALE_TO_INTL, type AppLocale } from '@/i18n/locales';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { connectPublicFloorStream } from '@/lib/realtime';
import { useBasket } from './BasketProvider';
import { BrandLogo } from './BrandLogo';
import type { Floor360PinNode } from './Floor360Canvas';
import { Floor360Viewer } from './Floor360Viewer';
import { FloorMapCanvas, type FloorMapTableNode } from './FloorMapCanvas';
import { Icon } from './Icon';

interface ReservationsClientProps {
  initialAvailability: FloorAvailabilityResponse;
  initialParty?: number;
  initialNotes?: string;
}

interface PassMeta {
  email: string;
  zoneName: string;
  bookingMinutes: number;
}

/**
 * Computes an HH:mm end time given a start time and duration in minutes.
 */
function computeEndTime(startHHmm: string, durationMin: number): string {
  const [hStr, mStr] = startHHmm.split(':');
  const startTotal = Number(hStr) * 60 + Number(mStr);
  if (!Number.isFinite(startTotal)) return startHHmm;
  const endTotal = (startTotal + durationMin) % (24 * 60);
  const hh = String(Math.floor(endTotal / 60)).padStart(2, '0');
  const mm = String(endTotal % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function makeClientHoldToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `hold_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function downloadBookingIcs(params: {
  pass: ReservationPassResponse;
  meta: PassMeta | null;
  restaurantName: string;
  location: string;
  phone: string;
  timezone: string;
}): void {
  const { pass, meta, restaurantName, location, phone, timezone } = params;
  const durationMin = meta?.bookingMinutes ?? 120;
  const endHHmm = computeEndTime(pass.time, durationMin);
  const [sh = 0, sm = 0] = pass.time.split(':').map(Number);
  const [eh = 0, em = 0] = endHHmm.split(':').map(Number);
  const crossesMidnight = eh * 60 + em <= sh * 60 + sm;
  const endYmd = crossesMidnight ? addDaysYmd(pass.date, 1) : pass.date;

  const dtStart = `${pass.date.replace(/-/g, '')}T${pass.time.replace(':', '')}00`;
  const dtEnd = `${endYmd.replace(/-/g, '')}T${endHHmm.replace(':', '')}00`;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const manageUrl = `${origin}${pass.managePath}`;

  const descLines = [
    `Booking Reference: ${pass.ref}`,
    `Table ${pass.tableNumber}${meta?.zoneName ? ` (${meta.zoneName})` : ''} · ${pass.partySize} guests`,
    pass.notes ? `Special Requests: ${pass.notes}` : null,
    `Tel: ${phone}`,
    `Manage or cancel: ${manageUrl}`,
  ].filter(Boolean) as string[];

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shabankyo//Reservation Pass//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${pass.ref}@shabankyo`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
    `DTSTART;TZID=${timezone}:${dtStart}`,
    `DTEND;TZID=${timezone}:${dtEnd}`,
    `SUMMARY:${escapeIcsText(`${restaurantName} — Table ${pass.tableNumber} (${pass.ref})`)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(descLines.join('\n'))}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `booking-${pass.ref}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ReservationsClient({
  initialAvailability,
  initialParty = 2,
  initialNotes = '',
}: ReservationsClientProps) {
  const t = useTranslations();
  const locale = (useLocale() as AppLocale) || 'en';
  const intlLocale = LOCALE_TO_INTL[locale] ?? 'en-GB';
  const { settings } = useBasket();

  const [availability, setAvailability] = useState<FloorAvailabilityResponse>(initialAvailability);
  const [date, setDate] = useState(initialAvailability.date);
  const [time, setTime] = useState(initialAvailability.time);
  const [partySize, setPartySize] = useState(
    Math.min(initialAvailability.maxPartySize, Math.max(1, initialParty)),
  );
  const [activeFloorId, setActiveFloorId] = useState<string>(
    initialAvailability.floors[0]?.id ?? '',
  );
  const [preferredZoneId, setPreferredZoneId] = useState<string>('');
  const [viewMode, setViewMode] = useState<'map' | '360' | 'list'>(
    initialAvailability.floors.length > 0 ? 'map' : 'list',
  );
  const [zoneFilter, setZoneFilter] = useState<string>('all');
  const [listAvailOnly, setListAvailOnly] = useState<boolean>(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const [selectedTableNumber, setSelectedTableNumber] = useState<number | null>(null);
  const [selectedCombinationId, setSelectedCombinationId] = useState<string | null>(null);
  const [holdToken, setHoldToken] = useState<string | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState<number>(0);
  const [waitlistName, setWaitlistName] = useState('');
  const [waitlistPhone, setWaitlistPhone] = useState('');
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistNotes, setWaitlistNotes] = useState('');
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const [waitlistSuccess, setWaitlistSuccess] = useState<string | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [notes, setNotes] = useState(initialNotes);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pass, setPass] = useState<ReservationPassResponse | null>(null);
  const [passMeta, setPassMeta] = useState<PassMeta | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!pass) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPass(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pass]);

  const dateRef = useRef(date);
  const timeRef = useRef(time);
  const holdTokenRef = useRef(holdToken);
  useEffect(() => {
    dateRef.current = date;
    timeRef.current = time;
  }, [date, time]);
  useEffect(() => {
    holdTokenRef.current = holdToken;
  }, [holdToken]);

  useEffect(() => {
    if (!holdExpiresAt) {
      setHoldSecondsLeft(0);
      return;
    }
    const updateTick = () => {
      const rem = Math.max(0, Math.floor((new Date(holdExpiresAt).getTime() - Date.now()) / 1000));
      setHoldSecondsLeft(rem);
      if (rem === 0) {
        setHoldExpiresAt(null);
        setHoldToken(null);
      }
    };
    updateTick();
    const timer = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timer);
  }, [holdExpiresAt]);

  const refreshAvailability = useCallback(async (nextDate: string, nextTime: string) => {
    try {
      const qs = new URLSearchParams({ date: nextDate, time: nextTime });
      if (holdTokenRef.current) qs.set('holdToken', holdTokenRef.current);
      const data = await apiFetch(`/api/v1/reservations/availability?${qs.toString()}`, {
        schema: FloorAvailabilityResponseSchema,
      });
      setAvailability(data);
      setTime(data.time);
    } catch {
      // Keep previous availability on transient network error
    }
  }, []);

  const releaseActiveHold = useCallback(async () => {
    const token = holdTokenRef.current;
    holdTokenRef.current = null;
    setHoldToken(null);
    setHoldExpiresAt(null);
    if (!token) return;
    try {
      await apiFetch(`/api/v1/reservations/holds/${token}`, { method: 'DELETE' });
    } catch {
      // Hold expires naturally on server
    }
  }, []);

  useEffect(() => {
    return () => {
      const token = holdTokenRef.current;
      if (token) {
        void apiFetch(`/api/v1/reservations/holds/${token}`, { method: 'DELETE' }).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    return connectPublicFloorStream({
      onEvent: () => {
        void refreshAvailability(dateRef.current, timeRef.current);
      },
    });
  }, [refreshAvailability]);

  useEffect(() => {
    // Clear selected table if it is no longer available
    if (!selectedTableNumber) return;
    const allTables = availability.zones.flatMap((z) => z.tables);
    const match = allTables.find((tb) => tb.tableNumber === selectedTableNumber);
    if (!match || match.status !== 'AVAILABLE') {
      setSelectedTableNumber(null);
    }
  }, [availability, selectedTableNumber]);

  const selectedTable: FloorTableSlot | null = useMemo(() => {
    if (!selectedTableNumber) return null;
    return (
      availability.zones
        .flatMap((z) => z.tables)
        .find((tb) => tb.tableNumber === selectedTableNumber) ?? null
    );
  }, [availability, selectedTableNumber]);

  const matchingCombinations = useMemo(
    () =>
      availability.combinations.filter(
        (c) => partySize >= c.minSeats && partySize <= c.maxSeats,
      ),
    [availability.combinations, partySize],
  );

  const selectedCombination = useMemo(
    () => matchingCombinations.find((c) => c.id === selectedCombinationId) ?? null,
    [matchingCombinations, selectedCombinationId],
  );

  const hasAnyFittingSeat = useMemo(() => {
    const anySingle = availability.zones.some((z) =>
      z.tables.some(
        (tb) =>
          tb.status === 'AVAILABLE' &&
          partySize >= (tb.minSeats ?? 1) &&
          partySize <= tb.seats,
      ),
    );
    const anyCombo = matchingCombinations.some((c) => c.available);
    return anySingle || anyCombo;
  }, [availability.zones, matchingCombinations, partySize]);

  const acquireTableHold = useCallback(
    async (opts: { tableNumber?: number; combinationId?: string }) => {
      const clientToken = holdTokenRef.current ?? makeClientHoldToken();
      holdTokenRef.current = clientToken;
      setHoldToken(clientToken);
      try {
        const res = await apiFetch('/api/v1/reservations/holds', {
          method: 'POST',
          body: {
            ...opts,
            date,
            time,
            partySize,
            holdToken: clientToken,
          },
          schema: TableHoldResponseSchema,
        });
        holdTokenRef.current = res.holdToken;
        setHoldToken(res.holdToken);
        setHoldExpiresAt(res.expiresAt);
      } catch {
        // Non-fatal: selection still proceeds without soft-hold
      }
    },
    [date, time, partySize],
  );

  const handleToggleTable = (tb: { tableNumber: number; status: FloorTableSlot['status']; seats: number; minSeats?: number }) => {
    if (tb.status !== 'AVAILABLE') return;
    if (partySize > tb.seats || partySize < (tb.minSeats ?? 1)) return;
    setError(null);
    setSelectedCombinationId(null);
    if (selectedTableNumber === tb.tableNumber) {
      setSelectedTableNumber(null);
      void releaseActiveHold();
    } else {
      setSelectedTableNumber(tb.tableNumber);
      void acquireTableHold({ tableNumber: tb.tableNumber });
    }
  };

  const activeFloor = useMemo(() => {
    if (availability.floors.length === 0) return null;
    return availability.floors.find((f) => f.id === activeFloorId) ?? availability.floors[0]!;
  }, [availability.floors, activeFloorId]);

  const floorZones = useMemo(() => {
    if (!activeFloor) return availability.zones;
    const matched = availability.zones.filter(
      (z) => !z.floorId || z.floorId === activeFloor.id || z.tables.some((t) => t.floorId === activeFloor.id),
    );
    return matched.length > 0 ? matched : availability.zones;
  }, [availability.zones, activeFloor]);

  const activeFloorMapTables: FloorMapTableNode[] = useMemo(() => {
    const allTables = availability.zones.flatMap((z) => z.tables);
    const filtered = activeFloor
      ? allTables.filter((tb) => (tb.floorId ?? availability.floors[0]?.id) === activeFloor.id)
      : allTables;
    return filtered.map((tb) => ({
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
      panoYaw: tb.panoYaw ?? null,
      panoPitch: tb.panoPitch ?? null,
      status: tb.status,
      reservedTime: tb.reservedTime,
    }));
  }, [availability.zones, availability.floors, activeFloor]);

  const activeFloorCombinations = useMemo(() => {
    if (!activeFloor) return availability.combinations;
    return availability.combinations.filter(
      (c) => !c.floorId || c.floorId === activeFloor.id,
    );
  }, [availability.combinations, activeFloor]);

  const fittingAvailableTables = useMemo(() => {
    return availability.zones
      .flatMap((z) => z.tables)
      .filter(
        (tb) =>
          tb.status === 'AVAILABLE' &&
          partySize >= (tb.minSeats ?? 1) &&
          partySize <= tb.seats,
      )
      .sort((a, b) => a.seats - b.seats || a.tableNumber - b.tableNumber);
  }, [availability.zones, partySize]);

  const handleAutoPickBestTable = () => {
    const floorMatch = fittingAvailableTables.find(
      (tb) => !activeFloor || (tb.floorId ?? availability.floors[0]?.id) === activeFloor.id,
    );
    const pick = floorMatch ?? fittingAvailableTables[0];
    if (!pick) return;
    if (pick.floorId && pick.floorId !== activeFloor?.id) {
      setActiveFloorId(pick.floorId);
    }
    setSelectedCombinationId(null);
    setSelectedTableNumber(pick.tableNumber);
    setError(null);
    void acquireTableHold({ tableNumber: pick.tableNumber });
  };

  const handlePreviewTableIn360 = (tb: {
    tableNumber: number;
    status: FloorTableSlot['status'];
    seats: number;
    minSeats?: number;
  }) => {
    if (tb.status === 'AVAILABLE' && partySize <= tb.seats && partySize >= (tb.minSeats ?? 1)) {
      if (selectedTableNumber !== tb.tableNumber) {
        setSelectedCombinationId(null);
        setSelectedTableNumber(tb.tableNumber);
        setError(null);
        void acquireTableHold({ tableNumber: tb.tableNumber });
      }
    }
    setViewMode('360');
  };

  const scrollToForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const activeFloor360Enabled =
    availability.floor360Enabled && Boolean(activeFloor?.panorama360Url);

  const activeFloor360Pins: Floor360PinNode[] = useMemo(() => {
    const allTables = availability.zones.flatMap((z) => z.tables);
    const filtered = activeFloor
      ? allTables.filter((tb) => (tb.floorId ?? availability.floors[0]?.id) === activeFloor.id)
      : allTables;
    return filtered.map((tb) => ({
      id: tb.id,
      tableNumber: tb.tableNumber,
      label: tb.label ?? null,
      minSeats: tb.minSeats ?? 1,
      seats: tb.seats,
      zoneName: tb.zoneName,
      status: tb.status,
      reservedTime: tb.reservedTime,
      panoYaw: tb.panoYaw ?? null,
      panoPitch: tb.panoPitch ?? null,
      panoSpotId: tb.panoSpotId ?? null,
      viewPhotoUrl: tb.viewPhotoUrl ?? null,
    }));
  }, [availability.zones, availability.floors, activeFloor]);

  useEffect(() => {
    if (viewMode === '360' && !activeFloor360Enabled) {
      setViewMode('map');
    }
  }, [viewMode, activeFloor360Enabled]);

  const formattedDate = useMemo(() => {
    return new Date(`${date}T12:00:00Z`).toLocaleDateString(intlLocale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  }, [date, intlLocale]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (availability.allowGuestTablePick) {
      if (!selectedTable && !selectedCombination) {
        setError(t('err_table'));
        return;
      }
      if (selectedTable) {
        if (selectedTable.seats < partySize) {
          setError(t('err_small'));
          return;
        }
        if (partySize < (selectedTable.minSeats ?? 1)) {
          setError(
            `Table ${selectedTable.tableNumber} requires at least ${selectedTable.minSeats} guests.`,
          );
          return;
        }
      }
    }
    if (
      !guestName.trim() ||
      guestPhone.replace(/\D/g, '').length < 7 ||
      !/^\S+@\S+\.\S+$/.test(guestEmail.trim())
    ) {
      setError(t('err_required'));
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch('/api/v1/reservations', {
        method: 'POST',
        body: {
          ...(availability.allowGuestTablePick && selectedCombination
            ? { combinationId: selectedCombination.id }
            : availability.allowGuestTablePick && selectedTable
              ? { tableNumber: selectedTable.tableNumber }
              : {
                  preferredFloorId: activeFloor?.id,
                  preferredZoneId: preferredZoneId || undefined,
                }),
          ...(holdToken ? { holdToken } : {}),
          date,
          time,
          partySize,
          guestName: guestName.trim(),
          guestPhone: guestPhone.trim(),
          guestEmail: guestEmail.trim(),
          notes: notes.trim() || undefined,
          marketingConsent,
        },
        schema: ReservationPassResponseSchema,
      });

      const matchedZone = availability.zones.find((z) =>
        z.tables.some((tb) => tb.tableNumber === created.tableNumber),
      );
      setPassMeta({
        email: guestEmail.trim(),
        zoneName: matchedZone ? matchedZone.translations[locale] || matchedZone.name : '',
        bookingMinutes: availability.bookingMinutes,
      });
      setCopiedRef(false);
      setCopiedLink(false);
      setPass(created);
      setSelectedTableNumber(null);
      setSelectedCombinationId(null);
      setHoldToken(null);
      setHoldExpiresAt(null);
      setGuestName('');
      setGuestPhone('');
      setGuestEmail('');
      setNotes('');
      await refreshAvailability(date, time);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setError(t('err_taken'));
        await refreshAvailability(date, time);
      } else {
        setError(err instanceof ApiClientError ? err.message : t('err_required'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const statusCss = (s: FloorTableSlot['status']) =>
    s === 'AVAILABLE'
      ? 'available'
      : s === 'RESERVED'
        ? 'reserved'
        : s === 'OCCUPIED'
          ? 'occupied'
          : 'cleaning';

  const statusLabel = (tb: FloorTableSlot, isSelected: boolean) => {
    if (isSelected) return t('st_selected');
    if (tb.status === 'RESERVED') {
      if (tb.heldUntil) return 'Held';
      return tb.reservedTime ? `${t('st_reserved')} · ${tb.reservedTime}` : t('st_reserved');
    }
    if (tb.status === 'OCCUPIED') return t('st_occupied');
    if (tb.status === 'NEEDS_CLEANING') return t('st_cleaning');
    return t('st_available');
  };

  const partyOptions = Array.from(
    { length: Math.max(6, availability.maxPartySize) },
    (_, i) => i + 1,
  );

  return (
    <>
      <div className="res-grid">
        <div className="grid gap-6">
          <div className="panel">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h2 className="h3" style={{ marginBottom: 0 }}>
                {t('floor')}
              </h2>
              {availability.floors.length > 0 && (
                <div className="seg sm view-seg">
                  <button
                    type="button"
                    className={viewMode === 'map' ? 'active' : ''}
                    onClick={() => setViewMode('map')}
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                      <rect x="2" y="2" width="5" height="5" />
                      <rect x="9" y="2" width="5" height="5" />
                      <rect x="2" y="9" width="12" height="5" />
                    </svg>
                    <span>Floor Map</span>
                  </button>
                  {activeFloor360Enabled && (
                    <button
                      type="button"
                      className={viewMode === '360' ? 'active' : ''}
                      onClick={() => setViewMode('360')}
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                        <circle cx="8" cy="8" r="6" />
                        <ellipse cx="8" cy="8" rx="6" ry="2.4" />
                      </svg>
                      <span>360° Room</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={viewMode === 'list' ? 'active' : ''}
                    onClick={() => setViewMode('list')}
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                      <path d="M3 4h10M3 8h10M3 12h10" />
                    </svg>
                    <span>Zone List</span>
                  </button>
                </div>
              )}
            </div>

            {!availability.isClosed && (
              <div className="res-ctx-bar">
                <div className="res-ctx-meta">
                  <span>{formattedDate}</span>
                  <span>·</span>
                  <span className="num">{time}</span>
                  <span>·</span>
                  <span>
                    {partySize} {t('guests')}
                  </span>
                  <span>·</span>
                  <span className="res-ctx-count">
                    {fittingAvailableTables.length} {fittingAvailableTables.length === 1 ? 'table' : 'tables'} available
                  </span>
                </div>
                {availability.allowGuestTablePick && fittingAvailableTables.length > 0 && (
                  <button
                    type="button"
                    className="mini"
                    onClick={handleAutoPickBestTable}
                  >
                    Pick best table
                  </button>
                )}
              </div>
            )}

            {availability.floors.length > 1 && (
              <div className="floor-tabs" role="tablist" aria-label="Select floor">
                {availability.floors.map((fl) => (
                  <button
                    key={fl.id}
                    type="button"
                    role="tab"
                    aria-selected={activeFloor?.id === fl.id}
                    className={`floor-tab ${activeFloor?.id === fl.id ? 'active' : ''}`}
                    onClick={() => setActiveFloorId(fl.id)}
                  >
                    <span>{fl.name}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="legend">
              <span>
                <i className="dot" />
                <span>{t('st_available')}</span>
              </span>
              <span>
                <i className="dot reserved" />
                <span>{t('st_reserved')}</span>
              </span>
              <span>
                <i className="dot occupied" />
                <span>{t('st_occupied')}</span>
              </span>
              <span>
                <i className="dot selected" />
                <span>{t('st_selected')}</span>
              </span>
            </div>

            {holdToken && holdSecondsLeft > 0 && (selectedCombination || selectedTableNumber != null) && (
              <div className="hold-banner" data-testid="table-hold-banner">
                <span>
                  <b>Seat hold active</b> —{' '}
                  {selectedCombination
                    ? `${selectedCombination.name} (Tables ${selectedCombination.tableNumbers.join(' + ')})`
                    : `Table ${selectedTableNumber}`}{' '}
                  is held for you for{' '}
                  <b className="num">
                    {Math.floor(holdSecondsLeft / 60)}:{String(holdSecondsLeft % 60).padStart(2, '0')}
                  </b>
                </span>
                <button
                  type="button"
                  className="mini"
                  onClick={() => {
                    setSelectedTableNumber(null);
                    setSelectedCombinationId(null);
                    void releaseActiveHold();
                  }}
                >
                  Release hold
                </button>
              </div>
            )}

            {availability.isClosed ? (
              <p className="err">{availability.closedReason || t('closed')}</p>
            ) : !availability.allowGuestTablePick ? (
              <div className="p-4 border border-line rounded-[4px] bg-canvas text-[14px] text-stone grid gap-2">
                <b className="text-ink">Automatic best-table assignment is active.</b>
                <p>
                  Choose your preferred floor and area on the right, and our host team will assign the best matching table for your party.
                </p>
              </div>
            ) : viewMode === '360' && activeFloor && (activeFloor.panorama360Url || (activeFloor.panoramaSpots?.length ?? 0) > 0) ? (
              <Floor360Viewer
                floorName={activeFloor.name}
                panorama360Url={activeFloor.panorama360Url || activeFloor.panoramaSpots?.[0]?.panorama360Url || ''}
                spots={activeFloor.panoramaSpots}
                minimap={{
                  canvasWidth: activeFloor.canvasWidth,
                  canvasHeight: activeFloor.canvasHeight,
                  tables: activeFloorMapTables.map((t) => ({
                    id: t.id,
                    tableNumber: t.tableNumber,
                    posX: t.posX,
                    posY: t.posY,
                    status: t.status,
                  })),
                }}
                tables={activeFloor360Pins}
                mode="public"
                partySize={partySize}
                selectedTableNumber={selectedTableNumber}
                holdSecondsLeft={holdSecondsLeft}
                seatsLabel={t('seats')}
                onSelectTable={(tb) => handleToggleTable(tb)}
                onContinueToForm={scrollToForm}
              />
            ) : viewMode === 'map' && activeFloor ? (
              <FloorMapCanvas
                floor={activeFloor}
                tables={activeFloorMapTables}
                mode="public"
                partySize={partySize}
                selectedTableNumber={selectedTableNumber}
                combinations={activeFloorCombinations}
                selectedCombinationId={selectedCombinationId}
                enableZoomControls
                canPreview360={activeFloor360Enabled}
                seatsLabel={t('seats')}
                formatPublicStatus={(tb, isSel, unfitReason) => {
                  if (unfitReason) return unfitReason;
                  const slot = availability.zones.flatMap((z) => z.tables).find((x) => x.id === tb.id);
                  return statusLabel(
                    slot ?? {
                      id: tb.id,
                      tableNumber: tb.tableNumber,
                      label: tb.label,
                      minSeats: tb.minSeats,
                      seats: tb.seats,
                      floorId: activeFloor.id,
                      zoneId: '',
                      zoneName: tb.zoneName ?? '',
                      shape: tb.shape,
                      posX: tb.posX,
                      posY: tb.posY,
                      width: tb.width,
                      height: tb.height,
                      rotationDeg: tb.rotationDeg,
                      panoYaw: null,
                      panoPitch: null,
                      panoSpotId: null,
                      viewPhotoUrl: null,
                      heldUntil: null,
                      status: tb.status,
                      reservedTime: tb.reservedTime ?? null,
                    },
                    isSel,
                  );
                }}
                onSelectTable={(tb) => handleToggleTable(tb)}
                onSelectCombination={(c) => {
                  if (!c.available) return;
                  setSelectedTableNumber(null);
                  setError(null);
                  if (selectedCombinationId === c.id) {
                    setSelectedCombinationId(null);
                    void releaseActiveHold();
                  } else {
                    setSelectedCombinationId(c.id);
                    void acquireTableHold({ combinationId: c.id });
                  }
                }}
                onPreviewTable360={(num) => {
                  const found = activeFloorMapTables.find((t) => t.tableNumber === num);
                  if (found) handlePreviewTableIn360(found);
                }}
              />
            ) : (
              <div>
                <div className="zone-filters">
                  <button
                    type="button"
                    className={`zone-filter-pill ${zoneFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setZoneFilter('all')}
                  >
                    All zones
                  </button>
                  {floorZones.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      className={`zone-filter-pill ${zoneFilter === z.id ? 'active' : ''}`}
                      onClick={() => setZoneFilter(z.id)}
                    >
                      {z.translations[locale] || z.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`zone-filter-pill ${listAvailOnly ? 'active' : ''}`}
                    onClick={() => setListAvailOnly((v) => !v)}
                  >
                    Available only
                  </button>
                </div>

                {floorZones
                  .filter((z) => zoneFilter === 'all' || z.id === zoneFilter)
                  .map((zone) => {
                    const zoneLabel = zone.translations[locale] || zone.name;
                    const zoneTables = (activeFloor
                      ? zone.tables.filter(
                          (tb) => (tb.floorId ?? availability.floors[0]?.id) === activeFloor.id,
                        )
                      : zone.tables
                    ).filter((tb) => {
                      if (!listAvailOnly) return true;
                      return (
                        tb.status === 'AVAILABLE' &&
                        partySize <= tb.seats &&
                        partySize >= (tb.minSeats ?? 1)
                      );
                    });
                    if (zoneTables.length === 0) return null;
                    const zoneKeyLower = zone.key.toLowerCase();
                    const atmoHint = zoneKeyLower.includes('window')
                      ? 'Natural daylight · Street view'
                      : zoneKeyLower.includes('bar') || zoneKeyLower.includes('sushi')
                        ? 'Open kitchen · Counter seating'
                        : zoneKeyLower.includes('patio') || zoneKeyLower.includes('garden')
                          ? 'Lantern courtyard · Relaxed dining'
                          : 'Central dining room';

                    return (
                      <div key={zone.id}>
                        <div className="zone-head-row">
                          <div className="zone">{zoneLabel}</div>
                          <span className="zone-atmo">{atmoHint}</span>
                        </div>
                        <div className="tables">
                          {zoneTables.map((tb) => {
                            const isSel = selectedTableNumber === tb.tableNumber;
                            const stCls = statusCss(tb.status);
                            const unfit = partySize > tb.seats || partySize < (tb.minSeats ?? 1);
                            const disabled = tb.status !== 'AVAILABLE' || unfit;
                            return (
                              <div key={tb.id} className="tbl-wrap">
                                <button
                                  type="button"
                                  data-testid={`res-table-${tb.tableNumber}`}
                                  className={`tbl ${stCls} ${tb.heldUntil ? 'is-held' : ''} ${isSel ? 'sel' : ''} ${unfit ? 'unfit' : ''}`}
                                  aria-disabled={disabled}
                                  onClick={() => handleToggleTable(tb)}
                                >
                                  {tb.label && <span className="floor-tbl-lbl">{tb.label}</span>}
                                  <b>{tb.tableNumber}</b>
                                  <small>
                                    {(tb.minSeats ?? 1) > 1 ? `${tb.minSeats}–${tb.seats}` : tb.seats}{' '}
                                    {t('seats')}
                                  </small>
                                  <em>
                                    <i
                                      className={`dot ${isSel ? 'selected' : stCls}`}
                                      style={isSel ? { background: '#fff' } : undefined}
                                    />
                                    {unfit
                                      ? partySize > tb.seats
                                        ? `Max ${tb.seats}`
                                        : `Min ${tb.minSeats}`
                                      : statusLabel(tb, isSel)}
                                  </em>
                                </button>
                                {activeFloor360Enabled && tb.panoYaw != null && (
                                  <button
                                    type="button"
                                    className="tbl-360-btn"
                                    title={`Preview Table ${tb.tableNumber} in 360°`}
                                    onClick={() => handlePreviewTableIn360(tb)}
                                  >
                                    360°
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}

            {!availability.isClosed &&
              availability.allowGuestTablePick &&
              matchingCombinations.length > 0 && (
                <div className="mt-4 pt-4 border-t border-line grid gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone">
                    Joined table options for {partySize} guests
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {matchingCombinations.map((c) => {
                      const active = selectedCombinationId === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={!c.available}
                          className={`chip ${active ? 'active' : ''}`}
                          onClick={() => {
                            if (!c.available) return;
                            setSelectedTableNumber(null);
                            setError(null);
                            if (active) {
                              setSelectedCombinationId(null);
                              void releaseActiveHold();
                            } else {
                              setSelectedCombinationId(c.id);
                              void acquireTableHold({ combinationId: c.id });
                            }
                          }}
                        >
                          {c.name} ({c.minSeats}–{c.maxSeats} {t('seats')})
                          {!c.available ? ' · Unavailable' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>

          <div className="panel">
            <h2 className="h3">
              <span>{t('upcoming')}</span>{' '}
              <span
                style={{
                  color: 'var(--stone)',
                  fontFamily: 'var(--sans)',
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                · {formattedDate}
              </span>
            </h2>
            <ul className="booked">
              {availability.upcomingBookings.length === 0 ? (
                <li style={{ display: 'block', color: 'var(--stone)' }}>{t('none_booked')}</li>
              ) : (
                availability.upcomingBookings.map((b, idx) => (
                  <li key={`${b.time}-${b.tableNumber}-${idx}`}>
                    <b>{b.time}</b>
                    <span>
                      {t('table')} {b.tableNumber}
                    </span>
                    <span>
                      {b.guestInitial} · {b.partySize} {t('guests')}
                    </span>
                    {b.isThisSlot ? <span className="now">{t('this_time')}</span> : <span />}
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>

        <form ref={formRef} className="panel form" onSubmit={(e) => void handleSubmit(e)} noValidate>
          <h2 className="h3">{t('cta_book')}</h2>
          <div className="grid2">
            <label className="field">
              <span>{t('date')}</span>
              <input
                type="date"
                value={date}
                min={initialAvailability.date}
                onChange={(e) => {
                  const next = e.target.value || initialAvailability.date;
                  setDate(next);
                  void refreshAvailability(next, time);
                }}
              />
            </label>
            <label className="field">
              <span>{t('time')}</span>
              <select
                value={time}
                disabled={availability.isClosed}
                onChange={(e) => {
                  const next = e.target.value;
                  setTime(next);
                  void refreshAvailability(date, next);
                }}
              >
                {availability.slots.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span>{t('party')}</span>
            <select value={partySize} onChange={(e) => setPartySize(Number(e.target.value))}>
              {partyOptions.map((n) => (
                <option key={n} value={n}>
                  {n} {t('guests')}
                </option>
              ))}
            </select>
          </label>

          {availability.allowGuestTablePick ? (
            <div className="grid gap-2">
              <div className="selrow">
                <span>{t('selected_table')}</span>
                <b>
                  {selectedCombination
                    ? `${selectedCombination.name} · Tables ${selectedCombination.tableNumbers.join(' + ')}`
                    : selectedTable
                      ? `${t('table')} ${selectedTable.tableNumber} · ${selectedTable.seats} ${t('seats')}`
                      : '—'}
                </b>
              </div>
              {selectedTable?.viewPhotoUrl && (
                <div className="p-2 border border-line rounded-[4px] bg-canvas grid gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone">
                    View from Table {selectedTable.tableNumber}
                  </span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={selectedTable.viewPhotoUrl}
                    alt={`View from Table ${selectedTable.tableNumber}`}
                    className="w-full h-32 object-cover rounded-[3px] border border-line"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="grid2">
              {availability.floors.length > 0 && (
                <label className="field">
                  <span>Floor preference</span>
                  <select
                    value={activeFloor?.id ?? ''}
                    onChange={(e) => setActiveFloorId(e.target.value)}
                  >
                    {availability.floors.map((fl) => (
                      <option key={fl.id} value={fl.id}>
                        {fl.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="field">
                <span>Area preference</span>
                <select
                  value={preferredZoneId}
                  onChange={(e) => setPreferredZoneId(e.target.value)}
                >
                  <option value="">Any available area</option>
                  {floorZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.translations[locale] || z.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <label className="field">
            <span>{t('name')}</span>
            <input
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              autoComplete="name"
            />
          </label>

          <div className="grid2">
            <label className="field">
              <span>{t('phone')}</span>
              <input
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                autoComplete="tel"
              />
            </label>
            <label className="field">
              <span>{t('email')}</span>
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                autoComplete="email"
              />
            </label>
          </div>

          <label className="field">
            <span>{t('notes_res')}</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </label>

          <label className="flex items-start gap-2.5 text-[12px] text-stone cursor-pointer">
            <input
              type="checkbox"
              checked={marketingConsent}
              onChange={(e) => setMarketingConsent(e.target.checked)}
              className="mt-0.5"
            />
            <span>{t('marketing_consent')}</span>
          </label>

          {error && <p className="err">{error}</p>}

          <button className="btn block" type="submit" disabled={submitting || availability.isClosed}>
            {t('confirm_booking')}
          </button>
        </form>
      </div>

      {!availability.isClosed && !hasAnyFittingSeat && (
        <div className="panel mt-6" data-testid="waitlist-panel">
          <h2 className="h3">Join the Waitlist for {date} at {time}</h2>
          <p className="text-[14px] text-stone mb-4">
            No tables are currently free for {partySize} guests at {time}. Join our waitlist and we will automatically email you a 10-minute priority claim link if a suitable table opens up.
          </p>
          {waitlistSuccess ? (
            <div className="p-4 border border-ok rounded-[4px] bg-[#ECF5EE] text-ok font-semibold text-[14px]">
              {waitlistSuccess}
            </div>
          ) : (
            <form
              className="form"
              onSubmit={async (e) => {
                e.preventDefault();
                setWaitlistBusy(true);
                try {
                  await apiFetch('/api/v1/waitlist', {
                    method: 'POST',
                    body: {
                      date,
                      time,
                      partySize,
                      preferredFloorId: activeFloor?.id,
                      preferredZoneId: preferredZoneId || undefined,
                      guestName: waitlistName.trim(),
                      guestPhone: waitlistPhone.trim(),
                      guestEmail: waitlistEmail.trim(),
                      notes: waitlistNotes.trim() || undefined,
                    },
                    schema: WaitlistEntryViewSchema,
                  });
                  setWaitlistSuccess(
                    `You are on the waitlist for ${partySize} guests at ${time}. Check ${waitlistEmail.trim()} if a table opens up!`,
                  );
                } catch (err) {
                  setError(err instanceof ApiClientError ? err.message : 'Could not join waitlist');
                } finally {
                  setWaitlistBusy(false);
                }
              }}
            >
              <div className="grid2">
                <label className="field">
                  <span>{t('name')}</span>
                  <input
                    required
                    value={waitlistName}
                    onChange={(e) => setWaitlistName(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>{t('phone')}</span>
                  <input
                    required
                    type="tel"
                    value={waitlistPhone}
                    onChange={(e) => setWaitlistPhone(e.target.value)}
                  />
                </label>
              </div>
              <div className="grid2">
                <label className="field">
                  <span>{t('email')}</span>
                  <input
                    required
                    type="email"
                    value={waitlistEmail}
                    onChange={(e) => setWaitlistEmail(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>{t('notes_res')}</span>
                  <input
                    value={waitlistNotes}
                    onChange={(e) => setWaitlistNotes(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" className="btn" disabled={waitlistBusy}>
                {waitlistBusy ? 'Joining waitlist…' : 'Join Waitlist'}
              </button>
            </form>
          )}
        </div>
      )}

      {!pass && (selectedTable != null || selectedCombination != null) && (
        <div className="res-mobile-sticky">
          <div>
            <b>
              {selectedCombination
                ? selectedCombination.name
                : `Table ${selectedTable?.tableNumber}`}
            </b>
            {holdSecondsLeft > 0 && (
              <span className="ml-2 text-[#D9D3C8] text-[12px] num">
                Held {Math.floor(holdSecondsLeft / 60)}:
                {String(holdSecondsLeft % 60).padStart(2, '0')}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn sm"
            style={{ background: '#fff', color: '#1A1918', borderColor: '#fff' }}
            onClick={scrollToForm}
          >
            Continue ↓
          </button>
        </div>
      )}

      {/* Booking Confirmation Pass Modal */}
      <div id="passModal" className={`ov ${pass ? 'open' : ''}`}>
        <div className="ov-bg" onClick={() => setPass(null)} />
        <div className="modal pass-modal" role="dialog" aria-modal="true" aria-labelledby="passHeading">
          <div className="ov-head">
            <h2 id="passHeading">{t('booking_confirmed')}</h2>
            <button
              type="button"
              className="xbtn"
              onClick={() => setPass(null)}
              aria-label={t('close')}
            >
              <Icon name="x" />
            </button>
          </div>
          {pass && (() => {
            const durationMin = passMeta?.bookingMinutes ?? settings.bookingMinutes ?? 120;
            const endTime = computeEndTime(pass.time, durationMin);
            const venueLocation = [settings.addressLine1, settings.cityPostcode, settings.country]
              .filter(Boolean)
              .join(', ');

            const copyBookingRef = async () => {
              try {
                await navigator.clipboard.writeText(pass.ref);
                setCopiedRef(true);
                setTimeout(() => setCopiedRef(false), 2500);
              } catch {
                // Clipboard unavailable
              }
            };

            const copyManageLink = async () => {
              try {
                const fullUrl =
                  typeof window !== 'undefined'
                    ? `${window.location.origin}${pass.managePath}`
                    : pass.managePath;
                await navigator.clipboard.writeText(fullUrl);
                setCopiedLink(true);
                setTimeout(() => setCopiedLink(false), 2500);
              } catch {
                // Clipboard unavailable
              }
            };

            return (
              <div className="ov-body">
                <div className="pass" data-testid="booking-pass">
                  <div className="pass-top">
                    <div>
                      <div className="pass-badge">CONFIRMED</div>
                      <b className="uppercase">{settings.name}</b>
                      <span className="pass-tag">{settings.tagline}</span>
                    </div>
                    <BrandLogo className="w-10 h-10 flex-none" inverted />
                  </div>

                  <div className="pass-mid">
                    <div>
                      <small>{t('date')}</small>
                      <b>
                        {new Date(`${pass.date}T12:00:00Z`).toLocaleDateString(intlLocale, {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                          timeZone: 'UTC',
                        })}
                      </b>
                    </div>
                    <div>
                      <small>{t('time')}</small>
                      <b className="num">
                        {pass.time} – {endTime}
                      </b>
                      <span className="pass-sub">{durationMin} min reservation</span>
                    </div>
                    <div>
                      <small>{t('table')}</small>
                      <b>
                        {t('table')} {pass.tableNumber}
                      </b>
                      <span className="pass-sub">
                        {[passMeta?.zoneName, `${pass.seats} ${t('seats')}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                    <div>
                      <small>{t('party')}</small>
                      <b>
                        {pass.partySize} {t('guests')}
                      </b>
                    </div>
                    <div style={{ gridColumn: '1/-1' }}>
                      <small>{t('name')}</small>
                      <b className="capitalize">{pass.guestName}</b>
                    </div>

                    {pass.notes && (
                      <div className="pass-note-box">
                        <small>{t('notes_res')}</small>
                        <p>{pass.notes}</p>
                      </div>
                    )}
                  </div>

                  <div className="pass-meta">
                    <div className="pass-meta-row">
                      <Icon name="pin" />
                      <span>
                        {venueLocation} · Tel: {settings.phone}
                      </span>
                    </div>
                    {passMeta?.email && (
                      <div className="pass-meta-row">
                        <Icon name="mail" />
                        <span>Confirmation sent to {passMeta.email}</span>
                      </div>
                    )}
                    <div className="pass-meta-row">
                      <Icon name="clock" />
                      <span>
                        Tables are held for 20 minutes after your booking time. Payment is settled in
                        the restaurant.
                      </span>
                    </div>
                  </div>

                  <div className="pass-bot">
                    <div>
                      <small>{t('ref')}</small>
                      <div className="pass-ref-row">
                        <b>{pass.ref}</b>
                        <button
                          type="button"
                          className="pass-copy"
                          onClick={() => void copyBookingRef()}
                        >
                          <Icon name={copiedRef ? 'check' : 'copy'} />
                          <span>{copiedRef ? 'Copied!' : 'Copy Ref'}</span>
                        </button>
                      </div>
                    </div>
                    <small style={{ maxWidth: '17ch', textAlign: 'right' }}>
                      {t('pass_note')}
                    </small>
                  </div>
                </div>

                <div className="pass-actions">
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() =>
                      downloadBookingIcs({
                        pass,
                        meta: passMeta,
                        restaurantName: settings.name,
                        location: venueLocation,
                        phone: settings.phone,
                        timezone: settings.timezone,
                      })
                    }
                  >
                    <Icon name="clock" />
                    <span>Add to Calendar (.ics)</span>
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => void copyManageLink()}
                  >
                    <Icon name={copiedLink ? 'check' : 'copy'} />
                    <span>{copiedLink ? 'Link copied' : 'Copy Manage Link'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => window.print()}
                  >
                    <Icon name="print" />
                    <span>Print Pass</span>
                  </button>
                </div>

                <div className="mt-4 pt-3 border-t border-line flex flex-wrap gap-3 justify-between items-center pass-footer">
                  <Link
                    href={pass.managePath}
                    className="btn ghost sm"
                    onClick={() => setPass(null)}
                  >
                    {t('manage_booking')}
                  </Link>
                  <button type="button" className="btn sm" onClick={() => setPass(null)}>
                    {t('close')}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </>
  );
}
