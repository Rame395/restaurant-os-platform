'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ClaimWaitlistResponseSchema,
  ReservationPassResponseSchema,
  type ClaimWaitlistResponse,
  type ReservationPassResponse,
} from '@shabankyo/shared';
import { apiFetch, ApiClientError } from '@/lib/api-client';

export default function WaitlistClaimPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [offer, setOffer] = useState<ClaimWaitlistResponse | null>(null);
  const [claimed, setClaimed] = useState<ReservationPassResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOffer = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch(`/api/v1/waitlist/claim/${token}`, {
        schema: ClaimWaitlistResponseSchema,
      });
      setOffer(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Waitlist offer not found');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadOffer();
  }, [loadOffer]);

  useEffect(() => {
    if (!offer?.offerExpiresAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(
        0,
        Math.floor((new Date(offer.offerExpiresAt!).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(rem);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [offer?.offerExpiresAt]);

  const handleClaim = async () => {
    setClaiming(true);
    setError(null);
    try {
      const pass = await apiFetch(`/api/v1/waitlist/claim/${token}`, {
        method: 'POST',
        schema: ReservationPassResponseSchema,
      });
      setClaimed(pass);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not claim this table');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">Waitlist Priority Offer</span>
          <h1>Claim Your Table</h1>
          <p className="lead">Confirm your offered table before the priority window closes.</p>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 40 }}>
        <div className="wrap" style={{ maxWidth: 640 }}>
          {loading ? (
            <div className="panel text-stone">Checking your waitlist offer…</div>
          ) : claimed ? (
            <div className="panel grid gap-4" data-testid="waitlist-claimed-pass">
              <h2 className="h3" style={{ color: 'var(--ok)', marginBottom: 0 }}>
                Booking Confirmed · {claimed.ref}
              </h2>
              <p className="text-[15px]">
                Table <b>{claimed.tableNumber}</b> is confirmed for <b>{claimed.guestName}</b> (
                {claimed.partySize} guests) on <b>{claimed.date}</b> at <b>{claimed.time}</b>.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href={claimed.managePath} className="btn sm">
                  Manage Booking
                </Link>
                <Link href="/reservations" className="btn ghost sm">
                  Back to Reservations
                </Link>
              </div>
            </div>
          ) : error && !offer ? (
            <div className="panel grid gap-3">
              <p className="err">{error}</p>
              <Link href="/reservations" className="btn ghost sm" style={{ justifySelf: 'start' }}>
                Return to Reservations
              </Link>
            </div>
          ) : offer ? (
            <div className="panel grid gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="h3" style={{ marginBottom: 0 }}>
                  Table {offer.offeredTableNumber ?? '—'} · {offer.date} at {offer.time}
                </h2>
                <span className="tagm">{offer.status}</span>
              </div>
              <p className="text-[14px] text-stone">
                Guest: <b>{offer.guestName}</b> · {offer.partySize} guests
              </p>
              {offer.canClaim && secondsLeft > 0 && (
                <div className="hold-banner" style={{ marginBottom: 0 }}>
                  <span>
                    Offer expires in{' '}
                    <b className="num">
                      {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
                    </b>
                  </span>
                </div>
              )}
              {error && <p className="err">{error}</p>}
              {offer.canClaim && secondsLeft > 0 ? (
                <button
                  type="button"
                  className="btn"
                  disabled={claiming}
                  onClick={() => void handleClaim()}
                >
                  {claiming ? 'Confirming table…' : 'Claim Table Now'}
                </button>
              ) : (
                <p className="text-[14px] text-stone">
                  This waitlist offer is no longer available to claim ({offer.status.toLowerCase()}).
                </p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
