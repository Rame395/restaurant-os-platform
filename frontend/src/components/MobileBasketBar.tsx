'use client';

import { useTranslations } from 'next-intl';
import { calculateTotalsMinor, formatMoney } from '@shabankyo/shared';
import { useBasket } from './BasketProvider';
import { Icon } from './Icon';

export function MobileBasketBar() {
  const t = useTranslations();
  const { basket, itemCount, basketOpen, activeDish, openBasket, settings } = useBasket();

  if (!settings.featureFlags.onlineOrdering || itemCount === 0 || basketOpen || Boolean(activeDish)) {
    return null;
  }

  const totals = calculateTotalsMinor(
    basket.lines.map((l) => ({ unitPriceMinor: l.unitPriceMinor, qty: l.qty })),
    {
      promoPercentOff: basket.promoPercentOff,
      discountFixedMinor: basket.promoAmountOffMinor,
      vatRateBp: settings.vatRateBp,
      pricesIncludeVat: settings.pricesIncludeVat,
    },
  );

  return (
    <div className="mob-basket-bar">
      <button type="button" className="mob-basket-btn" onClick={openBasket}>
        <span className="mob-basket-left">
          <Icon name="bag" />
          <span>
            {t('h_basket')} · {itemCount} {itemCount === 1 ? 'item' : 'items'}
          </span>
        </span>
        <span className="mob-basket-right num">
          {formatMoney(totals.totalMinor, settings.currencySymbol)} →
        </span>
      </button>
    </div>
  );
}
