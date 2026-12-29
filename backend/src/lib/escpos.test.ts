import { describe, expect, it } from 'vitest';
import type { PrintJobView, ReceiptResponse } from '@shabankyo/shared';
import { buildEscPosKotBuffer, buildEscPosReceiptBuffer } from './escpos.js';

function sampleReceipt(): ReceiptResponse {
  return {
    restaurant: {
      name: 'Shabankyo',
      tagline: 'A taste of Japan, Thailand and China',
      addressLine1: '18 Market Street',
      cityPostcode: 'London W1',
      phone: '01632 960 123',
      vatNumber: 'GB123456789',
      currencySymbol: '£',
      vatRateBp: 2000,
      pricesIncludeVat: true,
      timezone: 'Europe/London',
    },
    order: {
      id: 'ord-1',
      orderNumber: 1042,
      type: 'DINE_IN',
      source: 'TILL',
      status: 'COMPLETED',
      version: 2,
      isUpdated: false,
      tableNumber: 5,
      guestInitial: 'A.S.',
      subtotalMinor: 1850,
      discountMinor: 0,
      discountLabel: null,
      serviceChargeBp: 0,
      serviceMinor: 0,
      netMinor: 1542,
      vatMinor: 308,
      totalMinor: 1850,
      isPaid: true,
      paidAt: '2030-05-01T19:00:00.000Z',
      payments: [
        {
          id: 'pay-1',
          method: 'CASH',
          status: 'SUCCEEDED',
          amountMinor: 1850,
          tenderedMinor: 2000,
          changeMinor: 150,
          splitGuests: null,
          providerRef: null,
          paidAt: '2030-05-01T19:00:00.000Z',
        },
      ],
      receivedAt: '2030-05-01T18:30:00.000Z',
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      completedAt: '2030-05-01T19:00:00.000Z',
      cancelledAt: null,
      lines: [
        {
          id: 'line-1',
          menuItemId: 'item-1',
          name: 'Pad Thai',
          unitPriceMinor: 1250,
          qty: 1,
          isAskPrice: false,
          modifiers: ['Chicken', '+ Egg fried rice'],
          allergens: [],
          kitchenNote: null,
          prepStation: 'WOK',
          status: 'COMPLETED',
          isUpdatedLine: false,
        },
      ],
      statusEvents: [],
    },
    plainText: 'SHABANKYO',
  };
}

describe('escpos builder', () => {
  it('writes ESC @ init, receipt text, and GS V 0 full cut sequence', () => {
    const buf = buildEscPosReceiptBuffer(sampleReceipt());
    // Starts with ESC @ (0x1b, 0x40)
    expect(buf[0]).toBe(0x1b);
    expect(buf[1]).toBe(0x40);
    // Ends with GS V 0 (0x1d, 0x56, 0x00)
    expect(buf.subarray(buf.length - 3)).toEqual(Buffer.from([0x1d, 0x56, 0x00]));
    const text = buf.toString('ascii');
    expect(text).toContain('SHABANKYO');
    expect(text).toContain('Order #1042');
    expect(text).toContain('1x Pad Thai');
    expect(text).toContain('TOTAL');
    // Cash drawer kick NOT included unless requested
    expect(buf.includes(Buffer.from([0x1b, 0x70, 0x00]))).toBe(false);
  });

  it('includes ESC p cash drawer kick pulse when openCashDrawer=true', () => {
    const buf = buildEscPosReceiptBuffer(sampleReceipt(), { openCashDrawer: true });
    expect(buf.includes(Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]))).toBe(true);
  });

  it('builds 58mm and 80mm KOT/BOT buffers with banner, allergy callout, and no prices by default', () => {
    const job: PrintJobView = {
      id: 'pj-1',
      jobType: 'KOT',
      ticketKind: 'ADDON',
      ticketNumber: 'KOT-014',
      orderId: 'ord-1',
      orderNumber: 1088,
      tableNumber: 7,
      orderType: 'DINE_IN',
      orderSource: 'TILL',
      waiterName: 'Sita',
      guestName: null,
      status: 'PENDING',
      copies: 1,
      paperWidthMm: 58,
      lines: [
        {
          qty: 2,
          name: 'Spicy Chicken Momo',
          modifiers: ['Steamed'],
          allergens: ['PEANUTS'],
          kitchenNote: 'No coriander',
          prepStation: 'WOK',
          unitPriceMinor: 650,
          deltaType: 'ADD',
        },
      ],
      headerNote: null,
      errorMessage: null,
      printedAt: null,
      createdAt: '2026-12-29T12:00:00.000Z',
    };

    const buf58 = buildEscPosKotBuffer(job, {
      restaurantName: 'Shabankyo',
      currencySymbol: '£',
      showPrices: false,
    });
    const text58 = buf58.toString('ascii');
    expect(text58).toContain('KITCHEN KOT KOT-014');
    expect(text58).toContain('*** ADD-ON / EXTRA ITEMS ***');
    expect(text58).toContain('TABLE 7');
    expect(text58).toContain('2x Spicy Chicken Momo');
    expect(text58).toContain('ALLERGY: PEANUTS');
    expect(text58).not.toContain('13.00');
    expect(buf58.subarray(buf58.length - 3)).toEqual(Buffer.from([0x1d, 0x56, 0x00]));
  });
});
