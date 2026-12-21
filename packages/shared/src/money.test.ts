import { describe, expect, it } from 'vitest';
import { calculateTotalsMinor, formatMoney } from './money.js';

describe('calculateTotalsMinor', () => {
  it('calculates VAT-inclusive totals with no discount or service', () => {
    const result = calculateTotalsMinor(
      [
        { unitPriceMinor: 999, qty: 2 }, // 1998
        { unitPriceMinor: 399, qty: 1 }, // 399
      ],
      { vatRateBp: 2000 },
    );

    expect(result.subtotalMinor).toBe(2397);
    expect(result.discountMinor).toBe(0);
    expect(result.netMinor).toBe(2397);
    expect(result.serviceMinor).toBe(0);
    expect(result.totalMinor).toBe(2397);
    // 2397 * 2000 / 12000 = 399.5 -> 400
    expect(result.vatMinor).toBe(400);
    expect(result.exVatMinor).toBe(1997);
  });

  it('applies promo + percentage + fixed discount clamped to subtotal and service on net', () => {
    const result = calculateTotalsMinor([{ unitPriceMinor: 2000, qty: 1 }], {
      promoPercentOff: 10,
      discountPercentOff: 5,
      discountFixedMinor: 100,
      serviceChargeBp: 1250, // 12.5%
      vatRateBp: 2000,
    });

    // 15% of 2000 = 300 + 100 = 400 discount -> net 1600
    expect(result.discountMinor).toBe(400);
    expect(result.netMinor).toBe(1600);
    // 12.5% of 1600 = 200
    expect(result.serviceMinor).toBe(200);
    expect(result.totalMinor).toBe(1800);
    // VAT included in 1600 at 20% = 267
    expect(result.vatMinor).toBe(267);
    expect(result.exVatMinor).toBe(1333);
  });

  it('never allows discount to exceed subtotal', () => {
    const result = calculateTotalsMinor([{ unitPriceMinor: 500, qty: 1 }], {
      promoPercentOff: 50,
      discountFixedMinor: 1000,
      vatRateBp: 2000,
    });

    expect(result.discountMinor).toBe(500);
    expect(result.netMinor).toBe(0);
    expect(result.totalMinor).toBe(0);
    expect(result.vatMinor).toBe(0);
  });
});

describe('formatMoney', () => {
  it('formats positive and negative pence values', () => {
    expect(formatMoney(999)).toBe('£9.99');
    expect(formatMoney(0)).toBe('£0.00');
    expect(formatMoney(-150)).toBe('-£1.50');
  });
});
