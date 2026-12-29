'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  formatMoney,
  OrderTrackResponseSchema,
  type OrderTrackResponse,
} from '@shabankyo/shared';
import { useBasket } from '@/components/BasketProvider';
import { apiFetch } from '@/lib/api-client';

const STEPS = ['RECEIVED', 'PREPARING', 'READY', 'COMPLETED'] as const;

export default function OrderTrackingPage() {
  const t = useTranslations();
  const params = useParams<{ token: string }>();
  const { settings } = useBasket();
  const [order, setOrder] = useState<OrderTrackResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOrder = useCallback(async () => {
    if (!params?.token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch(`/api/v1/orders/track/${encodeURIComponent(params.token)}`, {
        schema: OrderTrackResponseSchema,
      });
      setOrder(data);
    } catch {
      setError('Order not found.');
    } finally {
      setLoading(false);
    }
  }, [params?.token]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const activeIdx = order
    ? Math.max(
        0,
        STEPS.indexOf(
          (order.status === 'SERVED' || order.status === 'COLLECTED'
            ? 'READY'
            : order.status) as (typeof STEPS)[number],
        ),
      )
    : 0;

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{t('track_title')}</span>
          <h1>{order ? `#${order.orderNumber}` : t('track_title')}</h1>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 40 }}>
        <div className="wrap max-w-[760px]">
          {loading && !order ? (
            <div className="panel">{t('track_title')}…</div>
          ) : error || !order ? (
            <div className="panel">
              <p className="err">{error || 'Order not found.'}</p>
              <Link href="/menu" className="btn sm" style={{ marginTop: 16 }}>
                {t('browse')}
              </Link>
            </div>
          ) : (
            <div className="panel grid gap-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="eyebrow">
                    {order.type.replace('_', ' ')}
                    {order.tableNumber ? ` · ${t('table')} ${order.tableNumber}` : ''}
                    {order.guestInitial ? ` · ${order.guestInitial}` : ''}
                  </span>
                  <h2 className="h3 mt-1">
                    {order.requiresApproval
                      ? 'Waiting for Counter Confirmation'
                      : t(`status_${STEPS[activeIdx]}`)}
                  </h2>
                </div>
                <button type="button" className="btn ghost sm" onClick={() => void loadOrder()}>
                  {t('track_refresh')}
                </button>
              </div>

              {order.requiresApproval && (
                <div className="p-3.5 rounded-[4px] border border-res bg-canvas text-ink text-[13.5px] font-medium">
                  The restaurant counter desk has received your order and will send it to the
                  kitchen after quick confirmation.
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {STEPS.map((step, idx) => {
                  const done = idx <= activeIdx;
                  return (
                    <div
                      key={step}
                      className={`p-3 rounded-[4px] border text-[13px] font-semibold ${
                        done
                          ? 'bg-ink text-white border-ink'
                          : 'bg-canvas text-stone border-line'
                      }`}
                    >
                      {t(`status_${step}`)}
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-line pt-4">
                {order.lines.map((line) => (
                  <div key={line.id} className="bline">
                    <div>
                      <h4>
                        {line.qty}× {line.name}
                      </h4>
                      {line.modifiers.length > 0 && (
                        <div className="tags">
                          {line.modifiers.map((m) => (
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
                        : formatMoney(line.unitPriceMinor * line.qty, settings.currencySymbol)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="sum">
                <div>
                  <span>{t('subtotal')}</span>
                  <span className="num">
                    {formatMoney(order.subtotalMinor, settings.currencySymbol)}
                  </span>
                </div>
                {order.discountMinor > 0 && (
                  <div style={{ color: 'var(--ok)' }}>
                    <span>
                      {t('discount')}
                      {order.discountLabel ? ` (${order.discountLabel})` : ''}
                    </span>
                    <span className="num">
                      −{formatMoney(order.discountMinor, settings.currencySymbol)}
                    </span>
                  </div>
                )}
                <div className="tot">
                  <span>{t('total')}</span>
                  <span className="num">
                    {formatMoney(order.totalMinor, settings.currencySymbol)}
                  </span>
                </div>
                <small>
                  {t('vat_incl')}: {formatMoney(order.vatMinor, settings.currencySymbol)} ·{' '}
                  {t('pay_note')}
                </small>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
