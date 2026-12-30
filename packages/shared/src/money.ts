export interface MoneyLineInput {
  /** Unit price in minor units (pence), inclusive of VAT when pricesIncludeVat is true. */
  unitPriceMinor: number;
  qty: number;
}

export interface CalculateTotalsInput {
  /** Promo percentage off (0-100). */
  promoPercentOff?: number;
  /** Additional manual discount percentage off (0-100). */
  discountPercentOff?: number;
  /** Fixed discount amount in minor units (pence). */
  discountFixedMinor?: number;
  /** Service charge in basis points (e.g. 1000 = 10%, 1250 = 12.5%). */
  serviceChargeBp?: number;
  /** VAT rate in basis points (e.g. 2000 = 20%). */
  vatRateBp: number;
  /** Whether menu prices include VAT (UK default: true). */
  pricesIncludeVat?: boolean;
}

export interface CalculatedTotalsMinor {
  subtotalMinor: number;
  discountMinor: number;
  /** Discounted food/drink total (VAT-inclusive if pricesIncludeVat is true). */
  netMinor: number;
  serviceMinor: number;
  totalMinor: number;
  /** VAT portion included in netMinor (or added if pricesIncludeVat is false). */
  vatMinor: number;
  /** Net excluding VAT (netMinor - vatMinor when VAT-inclusive). */
  exVatMinor: number;
}

/**
 * Computes order totals strictly in integer minor units (pence) with basis-point rates.
 * Mirrors the prototype's calculation: service is charged on the discounted food total,
 * and UK VAT is extracted from the VAT-inclusive food total.
 */
export function calculateTotalsMinor(
  lines: readonly MoneyLineInput[],
  options: CalculateTotalsInput,
): CalculatedTotalsMinor {
  const subtotalMinor = lines.reduce((sum, line) => {
    const unit = Math.max(0, Math.round(line.unitPriceMinor));
    const qty = Math.max(0, Math.round(line.qty));
    return sum + unit * qty;
  }, 0);

  const combinedPercent = Math.max(
    0,
    Math.min(100, (options.promoPercentOff ?? 0) + (options.discountPercentOff ?? 0)),
  );
  const fixedMinor = Math.max(0, Math.round(options.discountFixedMinor ?? 0));

  const rawDiscount = Math.round((subtotalMinor * combinedPercent) / 100) + fixedMinor;
  const discountMinor = Math.min(subtotalMinor, rawDiscount);
  const netMinor = subtotalMinor - discountMinor;

  const serviceBp = Math.max(0, Math.round(options.serviceChargeBp ?? 0));
  const serviceMinor = Math.round((netMinor * serviceBp) / 10000);

  const vatRateBp = Math.max(0, Math.round(options.vatRateBp));
  const pricesIncludeVat = options.pricesIncludeVat ?? true;

  if (pricesIncludeVat) {
    const vatMinor =
      vatRateBp > 0 ? Math.round((netMinor * vatRateBp) / (10000 + vatRateBp)) : 0;
    const exVatMinor = netMinor - vatMinor;
    const totalMinor = netMinor + serviceMinor;
    return {
      subtotalMinor,
      discountMinor,
      netMinor,
      serviceMinor,
      totalMinor,
      vatMinor,
      exVatMinor,
    };
  }

  const vatMinor = vatRateBp > 0 ? Math.round((netMinor * vatRateBp) / 10000) : 0;
  const totalMinor = netMinor + vatMinor + serviceMinor;
  return {
    subtotalMinor,
    discountMinor,
    netMinor,
    serviceMinor,
    totalMinor,
    vatMinor,
    exVatMinor: netMinor,
  };
}

/**
 * Formats integer minor units (e.g. 999 -> "£9.99") at the display edge only.
 */
export function formatMoney(
  amountMinor: number,
  currencySymbol = '£',
  fractionDigits = 2,
): string {
  const safe = Number.isFinite(amountMinor) ? Math.round(amountMinor) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe) / 100;
  return `${negative ? '-' : ''}${currencySymbol}${abs.toFixed(fractionDigits)}`;
}

export interface MenuItemOfferFields {
  priceMinor: number | null;
  offerPriceMinor?: number | null;
  offerPercentOff?: number | null;
  offerLabel?: string | null;
  offerStartsAt?: Date | string | null;
  offerEndsAt?: Date | string | null;
}

export interface ResolvedMenuItemPricing {
  effectivePriceMinor: number | null;
  originalPriceMinor: number | null;
  hasActiveOffer: boolean;
  offerBadge: string | null;
  savingsMinor: number;
}

function toEpochMs(v: Date | string | null | undefined): number | null {
  if (v == null) return null;
  const ms = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Resolves the active sell price and promotional badge for a menu item,
 * taking optional sale price, percentage off, and start/end schedule into account.
 */
export function resolveMenuItemPricing(
  item: MenuItemOfferFields,
  now: Date = new Date(),
): ResolvedMenuItemPricing {
  const base = item.priceMinor;
  if (base == null || base <= 0) {
    return {
      effectivePriceMinor: base,
      originalPriceMinor: null,
      hasActiveOffer: false,
      offerBadge: null,
      savingsMinor: 0,
    };
  }

  const nowMs = now.getTime();
  const startMs = toEpochMs(item.offerStartsAt);
  const endMs = toEpochMs(item.offerEndsAt);
  const inSchedule =
    (startMs === null || nowMs >= startMs) && (endMs === null || nowMs < endMs);

  if (!inSchedule) {
    return {
      effectivePriceMinor: base,
      originalPriceMinor: null,
      hasActiveOffer: false,
      offerBadge: null,
      savingsMinor: 0,
    };
  }

  let saleMinor: number | null = null;
  let computedPct: number | null = null;

  if (
    item.offerPriceMinor != null &&
    Number.isInteger(item.offerPriceMinor) &&
    item.offerPriceMinor >= 0 &&
    item.offerPriceMinor < base
  ) {
    saleMinor = item.offerPriceMinor;
    computedPct = Math.max(1, Math.round(((base - saleMinor) / base) * 100));
  } else if (
    item.offerPercentOff != null &&
    item.offerPercentOff >= 1 &&
    item.offerPercentOff <= 90
  ) {
    const pct = Math.round(item.offerPercentOff);
    const discounted = Math.max(0, Math.round((base * (100 - pct)) / 100));
    if (discounted < base) {
      saleMinor = discounted;
      computedPct = pct;
    }
  }

  if (saleMinor === null || saleMinor >= base) {
    return {
      effectivePriceMinor: base,
      originalPriceMinor: null,
      hasActiveOffer: false,
      offerBadge: null,
      savingsMinor: 0,
    };
  }

  const trimmedLabel = item.offerLabel?.trim() || '';
  const offerBadge = trimmedLabel || `${computedPct}% off`;

  return {
    effectivePriceMinor: saleMinor,
    originalPriceMinor: base,
    hasActiveOffer: true,
    offerBadge,
    savingsMinor: base - saleMinor,
  };
}
