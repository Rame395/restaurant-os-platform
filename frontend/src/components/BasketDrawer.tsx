'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  calculateTotalsMinor,
  CreateOnlineOrderResponseSchema,
  formatMoney,
  ValidatePromoResponseSchema,
  type OnlineOrderType,
} from '@shabankyo/shared';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { useBasket } from './BasketProvider';
import { Icon } from './Icon';

export function BasketDrawer() {
  const t = useTranslations();
  const {
    settings,
    tables,
    basket,
    basketOpen,
    lastOrder,
    closeBasket,
    updateLineQty,
    setOrderType,
    setTableNumber,
    applyPromoState,
    clearPromo,
    markOrderPlaced,
    showToast,
  } = useBasket();

  // Contact details are kept strictly in ephemeral React state (never localStorage)
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [promoInput, setPromoInput] = useState(basket.promoCode);
  const [tableCode, setTableCode] = useState('');
  const [guestCoords, setGuestCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestCoords = (): Promise<{ lat: number; lng: number } | null> => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setGuestCoords(coords);
          setGeoMsg('Location verified');
          resolve(coords);
        },
        () => {
          setGeoMsg('Location permission declined');
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 60_000 },
      );
    });
  };

  const totals = calculateTotalsMinor(
    basket.lines.map((l) => ({ unitPriceMinor: l.unitPriceMinor, qty: l.qty })),
    {
      promoPercentOff: basket.promoPercentOff,
      discountFixedMinor: basket.promoAmountOffMinor,
      vatRateBp: settings.vatRateBp,
      pricesIncludeVat: settings.pricesIncludeVat,
    },
  );

  const handleApplyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      clearPromo();
      setPromoInput('');
      return;
    }
    try {
      const res = await apiFetch('/api/v1/promos/validate', {
        method: 'POST',
        body: { code, subtotalMinor: totals.subtotalMinor },
        schema: ValidatePromoResponseSchema,
      });
      if (res.valid) {
        applyPromoState(res.code, res.percentOff, res.amountOffMinor);
        setPromoInput(res.code);
        showToast(t('promo_ok'));
      } else {
        showToast(res.reason || t('promo_bad'));
      }
    } catch {
      showToast(t('promo_bad'));
    }
  };

  const handleCheckout = async () => {
    setError(null);
    if (!basket.lines.length) return;
    if (
      !guestName.trim() ||
      (basket.type !== 'DINE_IN' && guestPhone.replace(/\D/g, '').length < 7) ||
      (basket.type === 'DELIVERY' && deliveryAddress.trim().length < 5)
    ) {
      setError(t('need_details'));
      return;
    }

    setSubmitting(true);
    try {
      const geo = settings.qrGuardPublic;
      const needsGeo =
        Boolean(geo && geo.geoMode !== 'OFF' && geo.hasVenueLocation) &&
        (basket.type === 'DINE_IN' || basket.type === 'DELIVERY');
      let resolvedCoords = guestCoords;
      if (needsGeo && !resolvedCoords) {
        resolvedCoords = await requestCoords();
      }

      const res = await apiFetch('/api/v1/orders/online', {
        method: 'POST',
        body: {
          type: basket.type,
          tableNumber: basket.type === 'DINE_IN' ? basket.tableNumber : null,
          qrSig:
            basket.type === 'DINE_IN' && basket.tableNumber && basket.qrSig
              ? basket.qrSig
              : undefined,
          tableCode:
            basket.type === 'DINE_IN' && tableCode.trim() ? tableCode.trim() : undefined,
          ...(resolvedCoords
            ? { guestLat: resolvedCoords.lat, guestLng: resolvedCoords.lng }
            : {}),
          guestName: guestName.trim(),
          guestPhone: basket.type !== 'DINE_IN' ? guestPhone.trim() : undefined,
          deliveryAddress: basket.type === 'DELIVERY' ? deliveryAddress.trim() : undefined,
          promoCode: basket.promoCode || undefined,
          marketingConsent,
          lines: basket.lines.map((l) => ({
            menuItemId: l.menuItemId,
            qty: l.qty,
            selectedOptionIds: l.selectedOptionIds,
            kitchenNote: l.kitchenNote || undefined,
          })),
        },
        schema: CreateOnlineOrderResponseSchema,
      });

      markOrderPlaced(res);
      setGuestName('');
      setGuestPhone('');
      setDeliveryAddress('');
      setPromoInput('');
      setTableCode('');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('need_details'));
    } finally {
      setSubmitting(false);
    }
  };

  const vatRatePct = Math.round(settings.vatRateBp / 100);
  const sym = settings.currencySymbol;
  const orderTypes: Array<[OnlineOrderType, string]> = [
    ['DINE_IN', 'dinein'],
    ['COLLECTION', 'collection'],
    ['DELIVERY', 'delivery'],
  ];

  return (
    <div className={`ov ${basketOpen ? 'open' : ''}`}>
      <div className="ov-bg" onClick={closeBasket} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={t('h_basket')}>
        <div className="ov-head">
          <h2>{t('h_basket')}</h2>
          <button className="xbtn" type="button" onClick={closeBasket} aria-label={t('close')}>
            <Icon name="x" />
          </button>
        </div>

        <div className="ov-body">
          {lastOrder ? (
            <div className="done">
              <span className="tick">
                <Icon name="check" />
              </span>
              <h3 className="h3">{t('order_sent')}</h3>
              <p className="eyebrow" style={{ marginTop: 18 }}>
                {t('order_no')}
              </p>
              <p className="big num">#{lastOrder.orderNumber}</p>
              {lastOrder.requiresApproval && (
                <div className="p-2.5 rounded-[4px] border border-res bg-canvas text-[12.5px] font-semibold text-ink mb-3">
                  Waiting for Counter Confirmation — the desk will send this to the kitchen
                  momentarily.
                </div>
              )}
              <p style={{ color: 'var(--stone)', marginBottom: 20 }}>{t('pay_note')}</p>
              <Link
                href={`/order/${lastOrder.publicToken}`}
                onClick={closeBasket}
                className="btn ghost sm"
              >
                {t('track_order')}
              </Link>
            </div>
          ) : basket.lines.length === 0 ? (
            <p className="empty">{t('empty')}</p>
          ) : (
            <>
              <div className="seg">
                {orderTypes.map(([val, labelKey]) => (
                  <button
                    key={val}
                    type="button"
                    className={basket.type === val ? 'active' : ''}
                    onClick={() => setOrderType(val)}
                  >
                    {t(labelKey)}
                  </button>
                ))}
              </div>

              <div style={{ marginTop: 8 }}>
                {basket.lines.map((line, idx) => (
                  <div key={line.key} className="bline">
                    <div>
                      <h4>{line.name}</h4>
                      {line.modifierLabels.length > 0 && (
                        <div className="tags">
                          {line.modifierLabels.map((m) => (
                            <span key={m} className="tagm">
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                      {line.kitchenNote && <div className="bnote">“{line.kitchenNote}”</div>}
                    </div>
                    <span className="price">
                      {line.isAskPrice
                        ? t('ask')
                        : formatMoney(line.unitPriceMinor * line.qty, sym)}
                    </span>
                    <div className="ctl">
                      <span className="qty">
                        <button
                          type="button"
                          onClick={() => updateLineQty(idx, -1)}
                          aria-label="-"
                        >
                          <Icon name="minus" />
                        </button>
                        <span>{line.qty}</span>
                        <button
                          type="button"
                          onClick={() => updateLineQty(idx, 1)}
                          aria-label="+"
                        >
                          <Icon name="plus" />
                        </button>
                      </span>
                      <button
                        type="button"
                        className="rm"
                        onClick={() => updateLineQty(idx, -999)}
                      >
                        {t('remove')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bk-sec">
                {basket.type === 'DINE_IN' && (
                  <label className="field">
                    <span>{t('table')}</span>
                    <select
                      value={basket.tableNumber ?? ''}
                      onChange={(e) =>
                        setTableNumber(e.target.value ? Number(e.target.value) : null)
                      }
                    >
                      <option value="">{t('table_any')}</option>
                      {tables.map((tb) => (
                        <option key={tb.id} value={tb.tableNumber}>
                          {t('table')} {tb.tableNumber}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {basket.type === 'DINE_IN' && settings.qrGuardPublic?.requireDailyTableCode && (
                  <label className="field">
                    <span>Table Ordering Code (ask server)</span>
                    <input
                      value={tableCode}
                      onChange={(e) => setTableCode(e.target.value)}
                      placeholder="4-digit code on table card"
                      autoComplete="off"
                    />
                  </label>
                )}

                {settings.qrGuardPublic?.geoMode !== 'OFF' &&
                  settings.qrGuardPublic?.hasVenueLocation &&
                  (basket.type === 'DINE_IN' || basket.type === 'DELIVERY') && (
                    <div className="p-2.5 rounded-[4px] border border-line bg-canvas flex items-center justify-between gap-2">
                      <span className="text-[12px] text-stone font-semibold">
                        {guestCoords
                          ? 'Location verified'
                          : geoMsg ||
                            (settings.qrGuardPublic.geoMode === 'STRICT'
                              ? 'Restaurant radius verification required'
                              : 'Share location for instant table confirm')}
                      </span>
                      <button
                        type="button"
                        className="btn ghost sm shrink-0"
                        disabled={locating}
                        onClick={async () => {
                          setLocating(true);
                          await requestCoords();
                          setLocating(false);
                        }}
                      >
                        {locating ? 'Checking…' : guestCoords ? 'Verified' : 'Verify Location'}
                      </button>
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

                {basket.type !== 'DINE_IN' && (
                  <label className="field">
                    <span>{t('phone')}</span>
                    <input
                      type="tel"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      autoComplete="tel"
                    />
                  </label>
                )}

                {basket.type === 'DELIVERY' && (
                  <label className="field">
                    <span>{t('address')}</span>
                    <input
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      autoComplete="street-address"
                    />
                  </label>
                )}

                <div className="field">
                  <span>{t('promo')}</span>
                  <div className="inline">
                    <input
                      className="inp"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="SHABANKYO10"
                      autoCapitalize="characters"
                    />
                    <button
                      type="button"
                      className="btn dark sm"
                      style={{ height: 42 }}
                      onClick={() => void handleApplyPromo()}
                    >
                      {t('apply')}
                    </button>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-[12px] text-stone mt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={marketingConsent}
                    onChange={(e) => setMarketingConsent(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>{t('marketing_consent')}</span>
                </label>
              </div>
            </>
          )}
        </div>

        <div className="ov-foot">
          {lastOrder ? (
            <button type="button" className="btn block" onClick={closeBasket}>
              {t('close')}
            </button>
          ) : basket.lines.length === 0 ? (
            <Link href="/menu" className="btn block" onClick={closeBasket}>
              {t('browse')}
            </Link>
          ) : (
            <>
              <div className="sum">
                <div>
                  <span>{t('subtotal')}</span>
                  <span className="num">{formatMoney(totals.subtotalMinor, sym)}</span>
                </div>
                {totals.discountMinor > 0 && (
                  <div style={{ color: 'var(--ok)' }}>
                    <span>
                      {t('discount')} ({basket.promoCode})
                    </span>
                    <span className="num">−{formatMoney(totals.discountMinor, sym)}</span>
                  </div>
                )}
                <div className="tot">
                  <span>{t('total')}</span>
                  <span className="num">{formatMoney(totals.totalMinor, sym)}</span>
                </div>
                <small>
                  {t('vat_note', { rate: vatRatePct })} ({formatMoney(totals.vatMinor, sym)}).{' '}
                  {t('pay_note')}
                </small>
              </div>
              {error && (
                <p className="err" style={{ marginTop: 8 }}>
                  {error}
                </p>
              )}
              <button
                type="button"
                className="btn block"
                style={{ marginTop: 12 }}
                disabled={submitting}
                onClick={() => void handleCheckout()}
              >
                {t('checkout')} · {formatMoney(totals.totalMinor, sym)}
              </button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
