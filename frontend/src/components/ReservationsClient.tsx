'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  FloorAvailabilityResponseSchema,
  ReservationPassResponseSchema,
  type FloorAvailabilityResponse,
  type FloorTableSlot,
  type ReservationPassResponse,
} from '@shabankyo/shared';
import { LOCALE_TO_INTL, type AppLocale } from '@/i18n/locales';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { connectPublicFloorStream } from '@/lib/realtime';
import { useBasket } from './BasketProvider';
import { BrandLogo } from './BrandLogo';
import { Icon } from './Icon';

interface ReservationsClientProps {
  initialAvailability: FloorAvailabilityResponse;
  initialParty?: number;
  initialNotes?: string;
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
  const [selectedTableNumber, setSelectedTableNumber] = useState<number | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [notes, setNotes] = useState(initialNotes);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pass, setPass] = useState<ReservationPassResponse | null>(null);

  const dateRef = useRef(date);
  const timeRef = useRef(time);
  useEffect(() => {
    dateRef.current = date;
    timeRef.current = time;
  }, [date, time]);

  const refreshAvailability = useCallback(async (nextDate: string, nextTime: string) => {
    try {
      const qs = new URLSearchParams({ date: nextDate, time: nextTime });
      const data = await apiFetch(`/api/v1/reservations/availability?${qs.toString()}`, {
        schema: FloorAvailabilityResponseSchema,
      });
      setAvailability(data);
      setTime(data.time);
    } catch {
      // Keep previous availability on transient network error
    }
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

    if (!selectedTable) {
      setError(t('err_table'));
      return;
    }
    if (
      !guestName.trim() ||
      guestPhone.replace(/\D/g, '').length < 7 ||
      !/^\S+@\S+\.\S+$/.test(guestEmail.trim())
    ) {
      setError(t('err_required'));
      return;
    }
    if (selectedTable.seats < partySize) {
      setError(t('err_small'));
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch('/api/v1/reservations', {
        method: 'POST',
        body: {
          tableNumber: selectedTable.tableNumber,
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

      setPass(created);
      setSelectedTableNumber(null);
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
            <h2 className="h3">{t('floor')}</h2>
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

            {availability.isClosed ? (
              <p className="err">{availability.closedReason || t('closed')}</p>
            ) : (
              <div>
                {availability.zones.map((zone) => {
                  const zoneLabel = zone.translations[locale] || zone.name;
                  return (
                    <div key={zone.id}>
                      <div className="zone">{zoneLabel}</div>
                      <div className="tables">
                        {zone.tables.map((tb) => {
                          const isSel = selectedTableNumber === tb.tableNumber;
                          const stCls = statusCss(tb.status);
                          const disabled = tb.status !== 'AVAILABLE';
                          return (
                            <button
                              key={tb.id}
                              type="button"
                              data-testid={`res-table-${tb.tableNumber}`}
                              className={`tbl ${stCls} ${isSel ? 'sel' : ''}`}
                              aria-disabled={disabled}
                              onClick={() => {
                                if (disabled) return;
                                setSelectedTableNumber((prev) =>
                                  prev === tb.tableNumber ? null : tb.tableNumber,
                                );
                                setError(null);
                              }}
                            >
                              <b>{tb.tableNumber}</b>
                              <small>
                                {tb.seats} {t('seats')}
                              </small>
                              <em>
                                <i
                                  className={`dot ${isSel ? 'selected' : stCls}`}
                                  style={isSel ? { background: '#fff' } : undefined}
                                />
                                {statusLabel(tb, isSel)}
                              </em>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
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

        <form className="panel form" onSubmit={(e) => void handleSubmit(e)} noValidate>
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

          <div className="selrow">
            <span>{t('selected_table')}</span>
            <b>
              {selectedTable
                ? `${t('table')} ${selectedTable.tableNumber} · ${selectedTable.seats} ${t('seats')}`
                : '—'}
            </b>
          </div>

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

      {/* Booking Confirmation Pass Modal */}
      <div className={`ov ${pass ? 'open' : ''}`}>
        <div className="ov-bg" onClick={() => setPass(null)} />
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="passHeading">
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
          {pass && (
            <div className="ov-body">
              <div className="pass">
                <div className="pass-top">
                  <div>
                    <small style={{ color: '#F3DADA' }}>{t('booking_confirmed')}</small>
                    <b className="uppercase">{settings.name}</b>
                  </div>
                  <BrandLogo className="w-9 h-9" inverted />
                </div>
                <div className="pass-mid">
                  <div>
                    <small>{t('date')}</small>
                    <b>
                      {new Date(`${pass.date}T12:00:00Z`).toLocaleDateString(intlLocale, {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                        timeZone: 'UTC',
                      })}
                    </b>
                  </div>
                  <div>
                    <small>{t('time')}</small>
                    <b>{pass.time}</b>
                  </div>
                  <div>
                    <small>{t('table')}</small>
                    <b>{pass.tableNumber}</b>
                  </div>
                  <div>
                    <small>{t('party')}</small>
                    <b>
                      {pass.partySize} {t('guests')}
                    </b>
                  </div>
                  <div style={{ gridColumn: '1/-1' }}>
                    <small>{t('name')}</small>
                    <b>{pass.guestName}</b>
                  </div>
                </div>
                <div className="pass-bot">
                  <div>
                    <small>{t('ref')}</small>
                    <b>{pass.ref}</b>
                  </div>
                  <small style={{ maxWidth: '15ch', textAlign: 'right' }}>{t('pass_note')}</small>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-3 justify-between items-center">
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
          )}
        </div>
      </div>
    </>
  );
}
