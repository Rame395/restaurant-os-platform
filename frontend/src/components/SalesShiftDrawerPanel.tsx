'use client';

import { useMemo, useState } from 'react';
import {
  CashShiftStatusResponseSchema,
  formatMoney,
  type CashDrawerShiftView,
  type CashShiftStatusResponse,
} from '@shabankyo/shared';
import { apiFetch, ApiClientError } from '@/lib/api-client';

interface SalesShiftDrawerPanelProps {
  shiftStatus: CashShiftStatusResponse | null;
  canCloseShift: boolean;
  tz: string;
  onShiftUpdated: (next: CashShiftStatusResponse, closedShift?: CashDrawerShiftView) => void;
  onOpenZRead: (shift: CashDrawerShiftView) => void;
  onToast: (msg: string) => void;
}

const FLOAT_PRESETS_POUNDS = ['50.00', '100.00', '150.00', '200.00'] as const;

const DENOMINATIONS: ReadonlyArray<{ minor: number; shortLabel: string }> = [
  { minor: 5000, shortLabel: '50' },
  { minor: 2000, shortLabel: '20' },
  { minor: 1000, shortLabel: '10' },
  { minor: 500, shortLabel: '5' },
  { minor: 200, shortLabel: '2' },
  { minor: 100, shortLabel: '1' },
  { minor: 50, shortLabel: '0.50' },
  { minor: 20, shortLabel: '0.20' },
  { minor: 10, shortLabel: '0.10' },
  { minor: 5, shortLabel: '0.05' },
];

export function SalesShiftDrawerPanel({
  shiftStatus,
  canCloseShift,
  tz,
  onShiftUpdated,
  onOpenZRead,
  onToast,
}: SalesShiftDrawerPanelProps) {
  const [floatPounds, setFloatPounds] = useState('100.00');
  const [countedPounds, setCountedPounds] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const [showDenomCounter, setShowDenomCounter] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, number>>({});

  const sym = shiftStatus?.currencySymbol ?? '£';

  const parsedCountedMinor = useMemo(() => {
    if (!countedPounds.trim()) return null;
    const val = parseFloat(countedPounds);
    if (!Number.isFinite(val) || val < 0) return null;
    return Math.round(val * 100);
  }, [countedPounds]);

  const liveVarianceMinor =
    shiftStatus?.activeShift && parsedCountedMinor != null
      ? parsedCountedMinor - shiftStatus.liveExpectedCashMinor
      : null;

  const denomTotalMinor = useMemo(
    () =>
      DENOMINATIONS.reduce(
        (sum, d) => sum + d.minor * (denomCounts[d.minor] ?? 0),
        0,
      ),
    [denomCounts],
  );

  const updateDenomCount = (minor: number, raw: string) => {
    const qty = Math.max(0, Math.min(9999, Math.trunc(Number(raw) || 0)));
    const next = { ...denomCounts, [minor]: qty };
    setDenomCounts(next);
    const total = DENOMINATIONS.reduce(
      (sum, d) => sum + d.minor * (next[d.minor] ?? 0),
      0,
    );
    setCountedPounds((total / 100).toFixed(2));
  };

  const clearDenoms = () => {
    setDenomCounts({});
    setCountedPounds('');
  };

  const handleOpenShift = async () => {
    setBusy(true);
    try {
      const openingFloatMinor = Math.max(0, Math.round((parseFloat(floatPounds) || 0) * 100));
      const res = await apiFetch('/api/v1/shifts/open', {
        method: 'POST',
        body: { openingFloatMinor, notes: notes.trim() || undefined },
        schema: CashShiftStatusResponseSchema,
      });
      setNotes('');
      onShiftUpdated(res);
      onToast('Cash drawer shift opened');
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Failed to open cash drawer shift');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async () => {
    if (!shiftStatus?.activeShift) return;
    setBusy(true);
    try {
      const countedCashMinor =
        parsedCountedMinor != null
          ? parsedCountedMinor
          : shiftStatus.liveExpectedCashMinor;
      const res = await apiFetch('/api/v1/shifts/close', {
        method: 'POST',
        body: { countedCashMinor, notes: notes.trim() || undefined },
        schema: CashShiftStatusResponseSchema,
      });
      const latestClosed = res.recentClosed[0];
      setCountedPounds('');
      setNotes('');
      setDenomCounts({});
      setShowDenomCounter(false);
      onShiftUpdated(res, latestClosed);
      onToast('Shift closed & Z-Read recorded');
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Failed to close shift');
    } finally {
      setBusy(false);
    }
  };

  if (!shiftStatus) {
    return (
      <div className="panel p-6 text-[13.5px] text-stone">
        Loading cash drawer status…
      </div>
    );
  }

  const active = shiftStatus.activeShift;
  const otherTendersMinor =
    shiftStatus.liveQrPaySalesMinor +
    shiftStatus.liveSplitSalesMinor +
    shiftStatus.liveStripeSalesMinor;

  return (
    <div className="grid gap-5">
      {!active ? (
        <div className="panel grid gap-4">
          <div>
            <h2 className="h3" style={{ marginBottom: 4 }}>
              Open Cash Drawer Shift
            </h2>
            <p className="text-[13px] text-stone">
              Count the starting till float before taking cash payments so end-of-day Z-Read
              tracks exact expected drawer cash.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold text-stone">Quick float:</span>
            {FLOAT_PRESETS_POUNDS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`mini num${floatPounds === preset ? ' border-ink bg-linen' : ''}`}
                onClick={() => setFloatPounds(preset)}
              >
                {sym}
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr_auto] gap-3 items-end">
            <label className="field">
              <span>Opening float ({sym})</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={floatPounds}
                onChange={(e) => setFloatPounds(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Shift note (optional)</span>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Morning float verified"
              />
            </label>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handleOpenShift()}
            >
              {busy ? 'Opening…' : 'Open Cash Drawer'}
            </button>
          </div>
        </div>
      ) : (
        <div className="panel grid gap-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="h3" style={{ marginBottom: 2 }}>
                Current Open Shift
              </h2>
              <p className="text-[12.5px] text-stone">
                Opened{' '}
                {new Date(active.openedAt).toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: tz,
                })}
                {active.notes ? ` · "${active.notes}"` : ''}
              </p>
            </div>
            <span className="stf-badge is-ops num">Live Drawer Tallies</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="admin-subpanel">
              <small className="text-[11px] font-semibold uppercase tracking-[0.04em] text-stone block">
                Opening Float
              </small>
              <b className="text-[18px] font-bold text-ink num">
                {formatMoney(active.openingFloatMinor, sym)}
              </b>
            </div>

            <div className="admin-subpanel">
              <small className="text-[11px] font-semibold uppercase tracking-[0.04em] text-stone block">
                Cash Sales
              </small>
              <b className="text-[18px] font-bold text-ink num">
                {formatMoney(shiftStatus.liveCashSalesMinor, sym)}
              </b>
            </div>

            <div className="admin-subpanel">
              <small className="text-[11px] font-semibold uppercase tracking-[0.04em] text-stone block">
                Card Sales
              </small>
              <b className="text-[18px] font-bold text-ink num">
                {formatMoney(shiftStatus.liveCardSalesMinor, sym)}
              </b>
            </div>

            <div className="admin-subpanel">
              <small className="text-[11px] font-semibold uppercase tracking-[0.04em] text-stone block">
                QR / Split / Other
              </small>
              <b className="text-[18px] font-bold text-ink num">
                {formatMoney(otherTendersMinor, sym)}
              </b>
            </div>

            <div className="admin-subpanel">
              <small className="text-[11px] font-semibold uppercase tracking-[0.04em] text-stone block">
                Refunds
              </small>
              <b
                className={`text-[18px] font-bold num ${
                  shiftStatus.liveRefundsMinor > 0 ? 'text-crimson' : 'text-ink'
                }`}
              >
                {formatMoney(shiftStatus.liveRefundsMinor, sym)}
              </b>
            </div>

            <div
              className="admin-subpanel"
              style={{
                borderColor: '#86EFAC',
                background: '#F0FDF4',
              }}
            >
              <small className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#15803D] block">
                Expected Cash
              </small>
              <b className="text-[18px] font-bold text-[#166534] num">
                {formatMoney(shiftStatus.liveExpectedCashMinor, sym)}
              </b>
            </div>
          </div>

          {canCloseShift && (
            <div className="admin-subpanel grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14.5px] font-bold text-ink">
                    Close Shift &amp; Count Drawer (Z-Read)
                  </h3>
                  <p className="text-[12px] text-stone">
                    Enter total cash counted in the till drawer or use the coin/note calculator.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="mini"
                    onClick={() =>
                      setCountedPounds((shiftStatus.liveExpectedCashMinor / 100).toFixed(2))
                    }
                  >
                    Match Expected ({formatMoney(shiftStatus.liveExpectedCashMinor, sym)})
                  </button>
                  <button
                    type="button"
                    className="mini"
                    onClick={() => setShowDenomCounter((v) => !v)}
                  >
                    {showDenomCounter ? 'Hide Cash Counter' : 'Use Cash Counter'}
                  </button>
                </div>
              </div>

              {showDenomCounter && (
                <div className="grid gap-2.5 p-3 rounded-[8px] border border-line bg-canvas">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold text-ink">
                      Denomination Count · Total:{' '}
                      <strong className="num">{formatMoney(denomTotalMinor, sym)}</strong>
                    </span>
                    <button type="button" className="mini" onClick={clearDenoms}>
                      Clear counts
                    </button>
                  </div>
                  <div className="sls-denom-grid">
                    {DENOMINATIONS.map((d) => (
                      <label key={d.minor} className="sls-denom-cell">
                        <span className="text-[11.5px] font-bold text-ink num">
                          {sym}
                          {d.shortLabel}
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={9999}
                          className="inp"
                          style={{ height: 34, fontSize: 13 }}
                          value={denomCounts[d.minor] ? String(denomCounts[d.minor]) : ''}
                          onChange={(e) => updateDenomCount(d.minor, e.target.value)}
                          placeholder="0"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr_auto] gap-3 items-end">
                <label className="field">
                  <span>Counted cash ({sym})</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={countedPounds}
                    onChange={(e) => setCountedPounds(e.target.value)}
                    placeholder={(shiftStatus.liveExpectedCashMinor / 100).toFixed(2)}
                  />
                </label>
                <label className="field">
                  <span>Closing notes</span>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="End of service reconciliation"
                  />
                </label>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => void handleCloseShift()}
                >
                  {busy ? 'Closing…' : 'Close Shift & Print Z-Read'}
                </button>
              </div>

              {liveVarianceMinor != null && (
                <div
                  className={`sls-variance-box ${
                    liveVarianceMinor === 0
                      ? 'is-exact'
                      : liveVarianceMinor > 0
                        ? 'is-over'
                        : 'is-short'
                  }`}
                >
                  <span>
                    {liveVarianceMinor === 0
                      ? 'Drawer Exact Match'
                      : liveVarianceMinor > 0
                        ? 'Cash Over Expected'
                        : 'Cash Short of Expected'}
                  </span>
                  <span className="num">
                    {liveVarianceMinor > 0 ? '+' : ''}
                    {formatMoney(liveVarianceMinor, sym)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Closed Shifts Z-Read History */}
      <div className="panel grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="h3" style={{ marginBottom: 2 }}>
              Closed Shifts &amp; Z-Reads ({shiftStatus.recentClosed.length})
            </h2>
            <p className="text-[12.5px] text-stone">
              Historical drawer closures with expected vs. counted variance and printable 80mm Z-Read slips.
            </p>
          </div>
        </div>

        {shiftStatus.recentClosed.length === 0 ? (
          <p className="text-[13.5px] text-stone py-6 text-center bg-canvas border border-line rounded-[8px]">
            No closed cash shifts recorded yet.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="hist">
              <thead>
                <tr>
                  <th>Closed</th>
                  <th className="r">Float</th>
                  <th className="r">Cash</th>
                  <th className="r">Card</th>
                  <th className="r">QR / Split / Other</th>
                  <th className="r">Refunds</th>
                  <th className="r">Expected</th>
                  <th className="r">Counted</th>
                  <th className="r">Variance</th>
                  <th className="r">Z-Read</th>
                </tr>
              </thead>
              <tbody>
                {shiftStatus.recentClosed.map((sh) => {
                  const other = sh.qrPaySalesMinor + sh.splitSalesMinor + sh.stripeSalesMinor;
                  const variance = sh.varianceMinor ?? 0;
                  return (
                    <tr key={sh.id}>
                      <td className="whitespace-nowrap">
                        {sh.closedAt
                          ? new Date(sh.closedAt).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                              timeZone: tz,
                            })
                          : '—'}
                      </td>
                      <td className="r num">{formatMoney(sh.openingFloatMinor, sym)}</td>
                      <td className="r num">{formatMoney(sh.cashSalesMinor, sym)}</td>
                      <td className="r num">{formatMoney(sh.cardSalesMinor, sym)}</td>
                      <td className="r num">{formatMoney(other, sym)}</td>
                      <td className="r num">{formatMoney(sh.refundsMinor, sym)}</td>
                      <td className="r num">{formatMoney(sh.expectedCashMinor ?? 0, sym)}</td>
                      <td className="r num">{formatMoney(sh.countedCashMinor ?? 0, sym)}</td>
                      <td className="r num">
                        <span
                          className={`stf-badge ${
                            variance === 0 ? 'is-ops' : variance > 0 ? 'is-partial' : 'is-full'
                          }`}
                        >
                          {variance === 0
                            ? 'Exact'
                            : `${variance > 0 ? '+' : ''}${formatMoney(variance, sym)}`}
                        </span>
                      </td>
                      <td className="r">
                        <button
                          type="button"
                          className="mini"
                          onClick={() => onOpenZRead(sh)}
                        >
                          Print Z-Read
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
