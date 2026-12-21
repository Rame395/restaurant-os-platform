'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  FloorAvailabilityResponseSchema,
  ManageReservationResponseSchema,
  type FloorAvailabilityResponse,
  type ManageReservationResponse,
} from '@shabankyo/shared';
import { useBasket } from '@/components/BasketProvider';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch, ApiClientError } from '@/lib/api-client';

export default function ManageReservationPage() {
  const t = useTranslations();
  const params = useParams<{ token: string }>();
  const { settings } = useBasket();

  const [booking, setBooking] = useState<ManageReservationResponse | null>(null);
  const [availability, setAvailability] = useState<FloorAvailabilityResponse | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [tableNumber, setTableNumber] = useState(1);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadSlotOptions = useCallback(async (d: string, tm: string) => {
    try {
      const qs = new URLSearchParams({ date: d, time: tm });
      const avail = await apiFetch(`/api/v1/reservations/availability?${qs.toString()}`, {
        schema: FloorAvailabilityResponseSchema,
      });
      setAvailability(avail);
    } catch {
      // Ignore slot lookup failure
    }
  }, []);

  const loadBooking = useCallback(async () => {
    if (!params?.token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch(
        `/api/v1/reservations/manage/${encodeURIComponent(params.token)}`,
        { schema: ManageReservationResponseSchema },
      );
      setBooking(data);
      setDate(data.date);
      setTime(data.time);
      setPartySize(data.partySize);
      setTableNumber(data.tableNumber);
      setNotes(data.notes ?? '');
      await loadSlotOptions(data.date, data.time);
    } catch {
      setError('Reservation not found.');
    } finally {
      setLoading(false);
    }
  }, [params?.token, loadSlotOptions]);

  useEffect(() => {
    void loadBooking();
  }, [loadBooking]);

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!params?.token) return;
    setError(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const updated = await apiFetch(
        `/api/v1/reservations/manage/${encodeURIComponent(params.token)}`,
        {
          method: 'PATCH',
          body: {
            date,
            time,
            partySize,
            tableNumber,
            notes: notes.trim() || null,
          },
          schema: ManageReservationResponseSchema,
        },
      );
      setBooking(updated);
      setStatusMsg(t('booking_updated'));
      await loadSlotOptions(updated.date, updated.time);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('err_taken'));
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!params?.token) return;
    setError(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const cancelled = await apiFetch(
        `/api/v1/reservations/manage/${encodeURIComponent(params.token)}/cancel`,
        {
          method: 'POST',
          schema: ManageReservationResponseSchema,
        },
      );
      setBooking(cancelled);
      setStatusMsg(t('booking_cancelled'));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to cancel booking');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{t('h_res')}</span>
          <h1>{booking ? booking.ref : t('manage_booking')}</h1>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 40 }}>
        <div className="wrap max-w-[680px]">
          {loading ? (
            <div className="panel">Loading…</div>
          ) : !booking ? (
            <div className="panel">
              <p className="err">{error || 'Reservation not found.'}</p>
              <Link href="/reservations" className="btn sm" style={{ marginTop: 16 }}>
                {t('cta_book')}
              </Link>
            </div>
          ) : (
            <div className="grid gap-6">
              <div className="pass">
                <div className="pass-top">
                  <div>
                    <small style={{ color: '#F3DADA' }}>{booking.status}</small>
                    <b className="uppercase">{settings.name}</b>
                  </div>
                  <BrandLogo className="w-9 h-9" inverted />
                </div>
                <div className="pass-mid">
                  <div>
                    <small>{t('date')}</small>
                    <b>{booking.date}</b>
                  </div>
                  <div>
                    <small>{t('time')}</small>
                    <b>{booking.time}</b>
                  </div>
                  <div>
                    <small>{t('table')}</small>
                    <b>{booking.tableNumber}</b>
                  </div>
                  <div>
                    <small>{t('party')}</small>
                    <b>
                      {booking.partySize} {t('guests')}
                    </b>
                  </div>
                  <div style={{ gridColumn: '1/-1' }}>
                    <small>{t('name')}</small>
                    <b>{booking.guestName}</b>
                  </div>
                </div>
                <div className="pass-bot">
                  <div>
                    <small>{t('ref')}</small>
                    <b>{booking.ref}</b>
                  </div>
                  <small>{booking.status}</small>
                </div>
              </div>

              {booking.canModify && (
                <form className="panel form" onSubmit={(e) => void handleUpdate(e)}>
                  <h2 className="h3">{t('manage_booking')}</h2>
                  <div className="grid2">
                    <label className="field">
                      <span>{t('date')}</span>
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => {
                          setDate(e.target.value);
                          void loadSlotOptions(e.target.value, time);
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>{t('time')}</span>
                      <select
                        value={time}
                        onChange={(e) => {
                          setTime(e.target.value);
                          void loadSlotOptions(date, e.target.value);
                        }}
                      >
                        {(availability?.slots ?? [time]).map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid2">
                    <label className="field">
                      <span>{t('party')}</span>
                      <select
                        value={partySize}
                        onChange={(e) => setPartySize(Number(e.target.value))}
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n} {t('guests')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{t('table')}</span>
                      <select
                        value={tableNumber}
                        onChange={(e) => setTableNumber(Number(e.target.value))}
                      >
                        {(availability?.zones.flatMap((z) => z.tables) ?? []).map((tb) => (
                          <option key={tb.id} value={tb.tableNumber}>
                            {t('table')} {tb.tableNumber} ({tb.seats} {t('seats')})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="field">
                    <span>{t('notes_res')}</span>
                    <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </label>

                  {error && <p className="err">{error}</p>}
                  {statusMsg && <p className="okmsg">{statusMsg}</p>}

                  <div className="grid2">
                    <button type="submit" className="btn" disabled={saving}>
                      {t('save_changes')}
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={saving}
                      onClick={() => void handleCancel()}
                    >
                      {t('cancel_booking')}
                    </button>
                  </div>
                </form>
              )}

              {!booking.canModify && statusMsg && (
                <div className="panel">
                  <p className="okmsg">{statusMsg}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
