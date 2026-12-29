import { formatMoney, type PrintJobView, type ReceiptResponse } from '@shabankyo/shared';

const ESC = 0x1b;
const GS = 0x1d;

function toAscii(text: string): string {
  return text
    .replace(/£/g, 'GBP ')
    .replace(/₹/g, 'INR ')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e]/g, '?');
}

function padCols(left: string, right: string, width: number): string {
  const l = toAscii(left);
  const r = toAscii(right);
  const gap = Math.max(1, width - l.length - r.length);
  return `${l}${' '.repeat(gap)}${r}\n`;
}

function wrapText(text: string, width: number): string[] {
  const clean = toAscii(text).trim();
  if (!clean) return [];
  if (clean.length <= width) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.slice(0, width);
    } else if (current.length + 1 + word.length <= width) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, width);
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function buildEscPosReceiptBuffer(
  receipt: ReceiptResponse,
  options?: { openCashDrawer?: boolean; paperWidthMm?: 58 | 80 },
): Buffer {
  const width = options?.paperWidthMm === 58 ? 32 : 42;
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
  pushLine('-'.repeat(width));

  const sym = receipt.restaurant.currencySymbol;
  pushLine(
    padCols(
      `Order #${receipt.order.orderNumber} (${receipt.order.type})`,
      receipt.order.tableNumber ? `Table ${receipt.order.tableNumber}` : 'Counter',
      width,
    ).trimEnd(),
  );
  pushLine('-'.repeat(width));

  for (const line of receipt.order.lines) {
    const lineTotal = formatMoney(line.unitPriceMinor * line.qty, sym);
    pushText(padCols(`${line.qty}x ${line.name}`, lineTotal, width));
    if (line.modifiers.length > 0) {
      for (const wrapped of wrapText(`  ${line.modifiers.join(', ')}`, width)) {
        pushLine(wrapped);
      }
    }
    if (line.kitchenNote) {
      for (const wrapped of wrapText(`  * ${line.kitchenNote}`, width)) {
        pushLine(wrapped);
      }
    }
  }

  pushLine('-'.repeat(width));
  pushText(padCols('Subtotal', formatMoney(receipt.order.subtotalMinor, sym), width));
  if (receipt.order.discountMinor > 0) {
    pushText(
      padCols(
        `Discount${receipt.order.discountLabel ? ` (${receipt.order.discountLabel})` : ''}`,
        `-${formatMoney(receipt.order.discountMinor, sym)}`,
        width,
      ),
    );
  }
  if (receipt.order.serviceMinor > 0) {
    pushText(padCols('Service charge', formatMoney(receipt.order.serviceMinor, sym), width));
  }

  chunks.push(Buffer.from([ESC, 0x45, 0x01]));
  pushText(padCols('TOTAL', formatMoney(receipt.order.totalMinor, sym), width));
  chunks.push(Buffer.from([ESC, 0x45, 0x00]));

  pushText(
    padCols(
      `VAT ${Math.round(receipt.restaurant.vatRateBp / 100)}% ${receipt.restaurant.pricesIncludeVat ? 'incl.' : 'excl.'}`,
      formatMoney(receipt.order.vatMinor, sym),
      width,
    ),
  );
  pushLine('-'.repeat(width));

  const lastPayment = receipt.order.payments[receipt.order.payments.length - 1];
  if (receipt.order.isPaid && lastPayment) {
    pushText(padCols('Paid by', lastPayment.method, width));
    if (lastPayment.method === 'CASH' && lastPayment.tenderedMinor !== null) {
      pushText(padCols('Tendered', formatMoney(lastPayment.tenderedMinor, sym), width));
      pushText(padCols('Change', formatMoney(lastPayment.changeMinor ?? 0, sym), width));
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

export function buildEscPosKotBuffer(
  job: PrintJobView,
  opts: {
    restaurantName: string;
    currencySymbol?: string;
    showPrices?: boolean;
    timezone?: string;
  },
): Buffer {
  const width = job.paperWidthMm <= 58 ? 32 : 42;
  const sym = opts.currencySymbol ?? '£';
  const tz = opts.timezone ?? 'Europe/London';
  const chunks: Buffer[] = [];
  const pushText = (s: string) => {
    chunks.push(Buffer.from(toAscii(s), 'ascii'));
  };
  const pushLine = (s = '') => {
    pushText(`${s}\n`);
  };

  // Initialize printer: ESC @
  chunks.push(Buffer.from([ESC, 0x40]));

  // Header centered
  chunks.push(Buffer.from([ESC, 0x61, 0x01]));
  pushLine(opts.restaurantName.toUpperCase());

  // Large bold KOT/BOT + Ticket Number
  chunks.push(Buffer.from([ESC, 0x45, 0x01]));
  chunks.push(Buffer.from([GS, 0x21, 0x11])); // 2x width & 2x height
  const dept = job.jobType === 'BOT' ? 'BAR BOT' : 'KITCHEN KOT';
  pushLine(`${dept} ${job.ticketNumber}`);
  chunks.push(Buffer.from([GS, 0x21, 0x00]));

  if (job.ticketKind === 'ADDON') {
    pushLine('*** ADD-ON / EXTRA ITEMS ***');
  } else if (job.ticketKind === 'VOID') {
    pushLine('*** VOID / CANCEL ITEM ***');
  } else if (job.ticketKind === 'REPRINT') {
    pushLine('*** DUPLICATE / REPRINT ***');
  }

  // Table / Type prominent banner
  chunks.push(Buffer.from([GS, 0x21, 0x01])); // 2x height
  const targetLabel = job.tableNumber
    ? `TABLE ${job.tableNumber}`
    : job.orderType.replace('_', ' ');
  pushLine(targetLabel);
  chunks.push(Buffer.from([GS, 0x21, 0x00]));
  chunks.push(Buffer.from([ESC, 0x45, 0x00]));

  // Left align meta
  chunks.push(Buffer.from([ESC, 0x61, 0x00]));
  pushLine('='.repeat(width));

  const timeStr = new Date(job.createdAt).toLocaleTimeString('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
  });
  pushText(padCols(`Order #${job.orderNumber} (${job.orderSource})`, timeStr, width));
  if (job.waiterName) {
    pushLine(`Staff: ${job.waiterName}`);
  }
  if (job.guestName) {
    pushLine(`Guest: ${job.guestName}`);
  }
  pushLine('-'.repeat(width));

  for (const line of job.lines) {
    const isVoid = line.deltaType === 'VOID' || job.ticketKind === 'VOID';
    const prefix = isVoid ? `VOID ${line.qty}x` : `${line.qty}x`;
    const priceSuffix =
      opts.showPrices && line.unitPriceMinor != null
        ? formatMoney(line.unitPriceMinor * line.qty, sym)
        : '';

    chunks.push(Buffer.from([ESC, 0x45, 0x01]));
    if (priceSuffix) {
      pushText(padCols(`${prefix} ${line.name}`.slice(0, width - priceSuffix.length - 1), priceSuffix, width));
    } else {
      for (const wrapped of wrapText(`${prefix} ${line.name}`, width)) {
        pushLine(wrapped);
      }
    }
    chunks.push(Buffer.from([ESC, 0x45, 0x00]));

    if (line.modifiers.length > 0) {
      for (const wrapped of wrapText(`  + ${line.modifiers.join(', ')}`, width)) {
        pushLine(wrapped);
      }
    }
    if (line.kitchenNote) {
      chunks.push(Buffer.from([ESC, 0x45, 0x01]));
      for (const wrapped of wrapText(`  *** NOTE: ${line.kitchenNote} ***`, width)) {
        pushLine(wrapped);
      }
      chunks.push(Buffer.from([ESC, 0x45, 0x00]));
    }
    if (line.allergens.length > 0) {
      chunks.push(Buffer.from([ESC, 0x45, 0x01]));
      for (const wrapped of wrapText(`  !!! ALLERGY: ${line.allergens.join(', ')} !!!`, width)) {
        pushLine(wrapped);
      }
      chunks.push(Buffer.from([ESC, 0x45, 0x00]));
    }
  }

  pushLine('='.repeat(width));
  if (job.headerNote) {
    chunks.push(Buffer.from([ESC, 0x61, 0x01]));
    for (const wrapped of wrapText(job.headerNote, width)) {
      pushLine(wrapped);
    }
  }
  pushLine('\n\n\n');

  // Full paper cut (GS V 0)
  chunks.push(Buffer.from([GS, 0x56, 0x00]));
  return Buffer.concat(chunks);
}
