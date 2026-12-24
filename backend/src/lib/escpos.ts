import { formatMoney, type ReceiptResponse } from '@shabankyo/shared';

const ESC = 0x1b;
const GS = 0x1d;
const LINE_WIDTH = 42;

function toAscii(text: string): string {
  return text
    .replace(/£/g, 'GBP ')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e]/g, '?');
}

function padCols(left: string, right: string): string {
  const l = toAscii(left);
  const r = toAscii(right);
  const gap = Math.max(1, LINE_WIDTH - l.length - r.length);
  return `${l}${' '.repeat(gap)}${r}\n`;
}

export function buildEscPosReceiptBuffer(
  receipt: ReceiptResponse,
  options?: { openCashDrawer?: boolean },
): Buffer {
  const chunks: Buffer[] = [];
  const pushText = (s: string) => {
    chunks.push(Buffer.from(toAscii(s), 'ascii'));
  };
  const pushLine = (s = '') => {
    pushText(`${s}\n`);
  };

  // Initialize printer: ESC @
  chunks.push(Buffer.from([ESC, 0x40]));

  // Align center + bold ON
  chunks.push(Buffer.from([ESC, 0x61, 0x01]));
  chunks.push(Buffer.from([ESC, 0x45, 0x01]));
  pushLine(receipt.restaurant.name.toUpperCase());
  chunks.push(Buffer.from([ESC, 0x45, 0x00]));

  pushLine(receipt.restaurant.addressLine1);
  pushLine(receipt.restaurant.cityPostcode);
  pushLine(`Tel: ${receipt.restaurant.phone}`);
  if (receipt.restaurant.vatNumber) {
    pushLine(`VAT: ${receipt.restaurant.vatNumber}`);
  }

  // Align left
  chunks.push(Buffer.from([ESC, 0x61, 0x00]));
  pushLine('-'.repeat(LINE_WIDTH));

  const sym = receipt.restaurant.currencySymbol;
  pushLine(
    padCols(
      `Order #${receipt.order.orderNumber} (${receipt.order.type})`,
      receipt.order.tableNumber ? `Table ${receipt.order.tableNumber}` : 'Counter',
    ).trimEnd(),
  );
  pushLine('-'.repeat(LINE_WIDTH));

  for (const line of receipt.order.lines) {
    const lineTotal = formatMoney(line.unitPriceMinor * line.qty, sym);
    pushText(padCols(`${line.qty}x ${line.name}`, lineTotal));
    if (line.modifiers.length > 0) {
      pushLine(`   ${line.modifiers.join(', ')}`);
    }
    if (line.kitchenNote) {
      pushLine(`   * ${line.kitchenNote}`);
    }
  }

  pushLine('-'.repeat(LINE_WIDTH));
  pushText(padCols('Subtotal', formatMoney(receipt.order.subtotalMinor, sym)));
  if (receipt.order.discountMinor > 0) {
    pushText(
      padCols(
        `Discount${receipt.order.discountLabel ? ` (${receipt.order.discountLabel})` : ''}`,
        `-${formatMoney(receipt.order.discountMinor, sym)}`,
      ),
    );
  }
  if (receipt.order.serviceMinor > 0) {
    pushText(padCols('Service charge', formatMoney(receipt.order.serviceMinor, sym)));
  }

  chunks.push(Buffer.from([ESC, 0x45, 0x01]));
  pushText(padCols('TOTAL', formatMoney(receipt.order.totalMinor, sym)));
  chunks.push(Buffer.from([ESC, 0x45, 0x00]));

  pushText(
    padCols(
      `VAT ${Math.round(receipt.restaurant.vatRateBp / 100)}% ${receipt.restaurant.pricesIncludeVat ? 'incl.' : 'excl.'}`,
      formatMoney(receipt.order.vatMinor, sym),
    ),
  );
  pushLine('-'.repeat(LINE_WIDTH));

  const lastPayment = receipt.order.payments[receipt.order.payments.length - 1];
  if (receipt.order.isPaid && lastPayment) {
    pushText(padCols('Paid by', lastPayment.method));
    if (lastPayment.method === 'CASH' && lastPayment.tenderedMinor !== null) {
      pushText(padCols('Tendered', formatMoney(lastPayment.tenderedMinor, sym)));
      pushText(padCols('Change', formatMoney(lastPayment.changeMinor ?? 0, sym)));
    }
  } else {
    pushLine('** NOT YET PAID **');
  }

  chunks.push(Buffer.from([ESC, 0x61, 0x01]));
  pushLine('');
  pushLine('Thank you for dining with us');
  pushLine('\n\n\n');

  // Optional cash drawer kick pulse on pin 2 (ESC p 0 25 250)
  if (options?.openCashDrawer) {
    chunks.push(Buffer.from([ESC, 0x70, 0x00, 0x19, 0xfa]));
  }

  // Full paper cut (GS V 0)
  chunks.push(Buffer.from([GS, 0x56, 0x00]));

  return Buffer.concat(chunks);
}
