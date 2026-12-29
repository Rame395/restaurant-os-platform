import {
  CashDrawerShiftViewSchema,
  CashShiftStatusResponseSchema,
  DailySalesSummaryResponseSchema,
  formatMoney,
  PaymentSummarySchema,
  ReceiptResponseSchema,
  SettlePaymentResponseSchema,
  type CashShiftStatusResponse,
  type CloseCashShiftRequest,
  type DailySalesSummaryResponse,
  type OpenCashShiftRequest,
  type OrderSource,
  type OrderType,
  type PaymentMethod,
  type ReceiptResponse,
  type RefundPaymentRequest,
  type SettlePaymentRequest,
  type SettlePaymentResponse,
  type TableStatus,
  VisitRecordSummarySchema,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../lib/errors.js';
import { getNowInTimezone, zonedDateTimeToUtc } from '../lib/timezone.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';
import { verifySecret } from './auth.service.js';
import { resolvePaymentProvider } from './payment-provider.js';
import { serializeOrder, STAFF_ORDER_INCLUDE } from './pos.service.js';
import { escapeCsvCell } from './reports.service.js';
import { offerWaitlistForFreedTable } from './waitlist.service.js';

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

function getLocalHourInTimezone(date: Date, timeZone: string): number {
  const raw = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false,
  }).format(date);
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return 0;
  return parsed === 24 ? 0 : Math.min(23, Math.max(0, parsed));
}

function buildReceiptPlainText(
  settings: {
    name: string;
    tagline: string;
    addressLine1: string;
    cityPostcode: string;
    phone: string;
    vatNumber: string | null;
    currencySymbol: string;
    vatRateBp: number;
    pricesIncludeVat: boolean;
    timezone: string;
  },
  order: ReturnType<typeof serializeOrder>,
): string {
  const sym = settings.currencySymbol;
  const line = '-'.repeat(42);
  const pad = (left: string, right: string) => {
    const gap = Math.max(1, 42 - left.length - right.length);
    return `${left}${' '.repeat(gap)}${right}`;
  };

  const rows: string[] = [
    settings.name.toUpperCase(),
    settings.tagline.toUpperCase(),
    `${settings.addressLine1}, ${settings.cityPostcode}`,
    ...(settings.vatNumber ? [`VAT No. ${settings.vatNumber}`] : []),
    line,
    pad(
      order.orderNumber ? `Order #${order.orderNumber}` : 'BILL',
      new Date(order.receivedAt).toLocaleString('en-GB', {
        timeZone: settings.timezone,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    ),
    `${order.type.replace('_', '-')}${order.tableNumber ? ` · TABLE ${order.tableNumber}` : ''}`,
    line,
  ];

  for (const l of order.lines) {
    rows.push(pad(`${l.qty} x ${l.name}`, formatMoney(l.unitPriceMinor * l.qty, sym)));
    for (const m of l.modifiers) {
      rows.push(`  ${m}`);
    }
    if (l.kitchenNote) {
      rows.push(`  * ${l.kitchenNote}`);
    }
  }

  rows.push(line);
  rows.push(pad('Subtotal', formatMoney(order.subtotalMinor, sym)));
  if (order.discountMinor > 0) {
    const dLabel = order.discountLabel ? `Discount (${order.discountLabel})` : 'Discount';
    rows.push(pad(dLabel, `-${formatMoney(order.discountMinor, sym)}`));
  }
  if (order.serviceMinor > 0) {
    const pct = (order.serviceChargeBp / 100).toFixed(order.serviceChargeBp % 100 ? 1 : 0);
    rows.push(pad(`Service ${pct}%`, formatMoney(order.serviceMinor, sym)));
  }
  rows.push(pad('TOTAL', formatMoney(order.totalMinor, sym)));
  const vatPct = Math.round(settings.vatRateBp / 100);
  rows.push(
    pad(
      `VAT (${vatPct}% ${settings.pricesIncludeVat ? 'incl.' : 'excl.'})`,
      formatMoney(order.vatMinor, sym),
    ),
  );
  rows.push(line);

  const lastPayment = order.payments[order.payments.length - 1];
  if (order.isPaid && lastPayment) {
    rows.push(pad('Paid by', lastPayment.method));
    if (lastPayment.method === 'CASH' && lastPayment.tenderedMinor !== null) {
      rows.push(pad('Tendered', formatMoney(lastPayment.tenderedMinor, sym)));
      rows.push(pad('Change', formatMoney(lastPayment.changeMinor ?? 0, sym)));
    }
    if (lastPayment.method === 'SPLIT' && lastPayment.splitGuests) {
      const perGuestMinor = Math.round(order.totalMinor / lastPayment.splitGuests);
      rows.push(pad(`Split x ${lastPayment.splitGuests}`, `${formatMoney(perGuestMinor, sym)} each`));
    }
  } else {
    rows.push('** NOT YET PAID **');
  }

  rows.push(line);
  rows.push('Thank you for dining with us');
  return rows.join('\n');
}

export async function settleOrderPayment(
  ctx: RequestContext,
  orderId: string,
  input: SettlePaymentRequest,
  options?: { beforeCommitHook?: (tx: unknown) => Promise<void> },
): Promise<SettlePaymentResponse> {
  const [settings, flags] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
  ]);
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  if (input.idempotencyKey) {
    const existingPayment = await ctx.db.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existingPayment) {
      if (existingPayment.orderId !== orderId) {
        throw new ConflictError('Idempotency key already used for a different order');
      }
      const existingOrder = await ctx.db.order.findUniqueOrThrow({
        where: { id: orderId },
        include: {
          ...STAFF_ORDER_INCLUDE,
          table: true,
          tableSession: { include: { visitRecord: true } },
        },
      });
      const visit = existingOrder.tableSession?.visitRecord ?? null;
      return SettlePaymentResponseSchema.parse({
        order: serializeOrder(existingOrder),
        payment: PaymentSummarySchema.parse({
          id: existingPayment.id,
          method: existingPayment.method,
          status: existingPayment.status,
          amountMinor: existingPayment.amountMinor,
          tenderedMinor: existingPayment.tenderedMinor,
          changeMinor: existingPayment.changeMinor,
          splitGuests: existingPayment.splitGuests,
          providerRef: existingPayment.providerRef,
          paidAt: existingPayment.paidAt.toISOString(),
        }),
        tableSessionClosed: existingOrder.tableSession?.status === 'CLOSED',
        freedTableNumber:
          existingOrder.tableSession?.status === 'CLOSED'
            ? (existingOrder.table?.tableNumber ?? null)
            : null,
        newTableStatus:
          existingOrder.tableSession?.status === 'CLOSED'
            ? (existingOrder.table?.status ?? null)
            : null,
        completedReservationId: existingOrder.tableSession?.reservationId ?? null,
        visitRecord: visit
          ? VisitRecordSummarySchema.parse({
              id: visit.id,
              tableSessionId: visit.tableSessionId,
              tableNumber: visit.tableNumber,
              guestName: visit.guestName,
              partySize: visit.partySize,
              itemsCount: visit.itemsCount,
              totalMinor: visit.totalMinor,
              paymentMethods: visit.paymentMethods,
              durationMin: visit.durationMin,
              visitedAt: visit.visitedAt.toISOString(),
            })
          : null,
      });
    }
  }

  const env = loadEnv();
  const provider = resolvePaymentProvider(input.method, {
    stripeEnabled: Boolean(flags?.stripe),
    stripeSecretKey: env.STRIPE_SECRET_KEY,
  });

  // Pre-fetch order snapshot for provider capture (supports partial & mixed-tender payments)
  const preOrder = await ctx.db.order.findUnique({
    where: { id: orderId },
    include: {
      lines: true,
      payments: true,
    },
  });
  if (!preOrder) throw new NotFoundError('Order not found');
  if (preOrder.status === 'CANCELLED' || preOrder.status === 'VOIDED') {
    throw new ValidationError(`Cannot pay an order in ${preOrder.status} status`);
  }
  if (preOrder.isPaid) {
    throw new ConflictError('Order is already paid');
  }
  if (input.expectedVersion !== undefined && preOrder.version !== input.expectedVersion) {
    throw new ConflictError('Order was modified by another screen. Refreshing latest state.');
  }
  if (preOrder.lines.some((l) => l.isAskPrice && l.unitPriceMinor <= 0)) {
    throw new ValidationError('All "Ask us" items must be priced before completing payment');
  }

  const alreadyPaidMinor = (preOrder.payments ?? [])
    .filter((p) => p.status === 'SUCCEEDED')
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const remainingBeforeMinor = Math.max(0, preOrder.totalMinor - alreadyPaidMinor);
  const chargeMinor = input.amountMinor ?? remainingBeforeMinor;

  if (chargeMinor <= 0) {
    throw new ValidationError('Order balance is already settled');
  }
  if (chargeMinor > remainingBeforeMinor) {
    throw new ValidationError(
      `Payment amount (${formatMoney(chargeMinor, settings.currencySymbol)}) exceeds remaining balance (${formatMoney(remainingBeforeMinor, settings.currencySymbol)})`,
    );
  }

  const isFinalPayment = alreadyPaidMinor + chargeMinor >= preOrder.totalMinor;
  const remainingAfterMinor = Math.max(0, preOrder.totalMinor - (alreadyPaidMinor + chargeMinor));

  const captureResult = await provider.capturePayment({
    orderId: preOrder.id,
    orderNumber: preOrder.orderNumber,
    amountMinor: chargeMinor,
    currency: settings.currency,
    method: input.method,
    tenderedMinor: input.tenderedMinor,
    splitGuests: input.splitGuests,
    providerRef: input.providerRef,
  });

  const now = new Date();

  const txResult = await ctx.db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        ...STAFF_ORDER_INCLUDE,
        table: true,
        tableSession: { include: { reservation: true } },
      },
    });

    if (!order) throw new NotFoundError('Order not found');
    if (order.status === 'CANCELLED' || order.status === 'VOIDED') {
      throw new ValidationError(`Cannot pay an order in ${order.status} status`);
    }
    if (order.isPaid) {
      throw new ConflictError('Order is already paid');
    }
    if (order.version !== preOrder.version) {
      throw new ConflictError('Order was modified concurrently before payment completed.');
    }

    const payment = await tx.payment.create({
      data: {
        orderId: order.id,
        method: input.method,
        status: captureResult.status,
        amountMinor: chargeMinor,
        tenderedMinor: captureResult.tenderedMinor,
        changeMinor: captureResult.changeMinor,
        splitGuests: captureResult.splitGuests,
        providerRef: captureResult.providerRef,
        idempotencyKey: input.idempotencyKey ?? null,
        staffId: ctx.user?.id ?? null,
        paidAt: now,
      },
    });

    const shouldComplete =
      isFinalPayment && (order.status === 'SERVED' || order.status === 'COLLECTED');
    const orderUpdate = await tx.order.updateMany({
      where: { id: order.id, version: order.version, isPaid: false },
      data: {
        ...(isFinalPayment ? { isPaid: true, paidAt: now } : {}),
        version: order.version + 1,
        ...(shouldComplete ? { status: 'COMPLETED', completedAt: now } : {}),
      },
    });
    if (orderUpdate.count === 0) {
      throw new ConflictError('Order was modified concurrently while recording payment.');
    }

    if (shouldComplete) {
      await tx.orderStatusEvent.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: 'COMPLETED',
          staffId: ctx.user?.id ?? null,
          reason: `Completed upon ${input.method} payment`,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: isFinalPayment ? 'PAYMENT_COMPLETED' : 'PAYMENT_PARTIAL',
        entityType: 'Order',
        entityId: order.id,
        ip: ctx.ip,
        details: {
          orderNumber: order.orderNumber,
          method: input.method,
          amountMinor: chargeMinor,
          remainingMinor: remainingAfterMinor,
          tenderedMinor: captureResult.tenderedMinor,
          changeMinor: captureResult.changeMinor,
          splitGuests: captureResult.splitGuests,
        },
      },
    });

    if (order.discountMinor > 0) {
      await tx.auditLog.create({
        data: {
          actorId: ctx.user?.id ?? null,
          actorEmail: ctx.user?.email ?? null,
          action: 'DISCOUNT_APPLIED',
          entityType: 'Order',
          entityId: order.id,
          ip: ctx.ip,
          details: {
            orderNumber: order.orderNumber,
            discountMinor: order.discountMinor,
            discountLabel: order.discountLabel,
            promoCode: order.promoCode,
          },
        },
      });
    }

    let tableSessionClosed = false;
    let freedTableId: string | null = null;
    let freedTableNumber: number | null = null;
    let newTableStatus: TableStatus | null = null;
    let completedReservationId: string | null = null;
    let createdVisitRecord: {
      id: string;
      tableSessionId: string;
      tableNumber: number;
      guestName: string | null;
      partySize: number | null;
      itemsCount: number;
      totalMinor: number;
      paymentMethods: string[];
      durationMin: number;
      visitedAt: Date;
    } | null = null;

    if (isFinalPayment && order.tableSessionId && order.tableSession?.status === 'OPEN') {
      const remainingUnpaid = await tx.order.count({
        where: {
          tableSessionId: order.tableSessionId,
          isPaid: false,
          status: { notIn: ['CANCELLED', 'VOIDED'] },
        },
      });

      if (remainingUnpaid === 0) {
        const session = order.tableSession;
        const sessionOrders = await tx.order.findMany({
          where: {
            tableSessionId: session.id,
            status: { notIn: ['CANCELLED', 'VOIDED'] },
          },
          include: {
            lines: { select: { qty: true } },
            payments: { where: { status: 'SUCCEEDED' }, select: { method: true } },
          },
        });

        const totalPaidMinor = sessionOrders.reduce((s, o) => s + o.totalMinor, 0);
        const itemsCount = sessionOrders.reduce(
          (s, o) => s + o.lines.reduce((ls, l) => ls + l.qty, 0),
          0,
        );
        const paymentMethods = Array.from(
          new Set(sessionOrders.flatMap((o) => o.payments.map((p) => p.method))),
        );
        const durationMin = Math.max(
          1,
          Math.round((now.getTime() - session.openedAt.getTime()) / 60_000),
        );
        const customerId =
          sessionOrders.find((o) => o.customerId)?.customerId ??
          session.reservation?.customerId ??
          null;
        const guestName =
          session.reservation?.guestName ??
          sessionOrders.find((o) => o.guestName)?.guestName ??
          null;
        const partySize = session.partySize ?? session.reservation?.partySize ?? null;

        await tx.tableSession.update({
          where: { id: session.id },
          data: {
            status: 'CLOSED',
            closedAt: now,
            totalPaidMinor,
          },
        });

        if (
          session.reservationId &&
          session.reservation &&
          ['CONFIRMED', 'SEATED'].includes(session.reservation.status)
        ) {
          await tx.reservation.update({
            where: { id: session.reservationId },
            data: { status: 'COMPLETED', completedAt: now },
          });
          completedReservationId = session.reservationId;
        }

        const nextStatus: TableStatus = settings.requireTableCleaning
          ? 'NEEDS_CLEANING'
          : 'AVAILABLE';
        const targetTable =
          order.table ??
          (await tx.diningTable.findUniqueOrThrow({ where: { id: session.tableId } }));

        await tx.diningTable.update({
          where: { id: session.tableId },
          data: { status: nextStatus },
        });

        createdVisitRecord = await tx.visitRecord.create({
          data: {
            tableSessionId: session.id,
            tableNumber: targetTable.tableNumber,
            customerId,
            guestName,
            partySize,
            itemsCount,
            totalMinor: totalPaidMinor,
            paymentMethods,
            durationMin,
            visitedAt: session.openedAt,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: ctx.user?.id ?? null,
            actorEmail: ctx.user?.email ?? null,
            action: 'TABLE_SESSION_AUTO_CLOSED',
            entityType: 'TableSession',
            entityId: session.id,
            ip: ctx.ip,
            details: {
              tableNumber: targetTable.tableNumber,
              newTableStatus: nextStatus,
              reservationId: completedReservationId,
              totalPaidMinor,
              visitRecordId: createdVisitRecord.id,
            },
          },
        });

        tableSessionClosed = true;
        freedTableId = targetTable.id;
        freedTableNumber = targetTable.tableNumber;
        newTableStatus = nextStatus;
      }
    }

    if (options?.beforeCommitHook) {
      await options.beforeCommitHook(tx);
    }

    const updatedOrder = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      include: STAFF_ORDER_INCLUDE,
    });

    return {
      updatedOrder,
      payment,
      tableSessionClosed,
      freedTableId,
      freedTableNumber,
      newTableStatus,
      completedReservationId,
      createdVisitRecord,
    };
  });

  const serializedOrder = serializeOrder(txResult.updatedOrder);

  realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_PAID', {
    orderId: serializedOrder.id,
    orderNumber: serializedOrder.orderNumber,
    isPaid: true,
    status: serializedOrder.status,
  });
  realtimeBus.publish(ctx.tenant.id, 'pos', 'ORDER_PAID', serializedOrder);
  realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_PAID', {
    orderId: serializedOrder.id,
    orderNumber: serializedOrder.orderNumber,
    status: serializedOrder.status,
  });

  if (txResult.tableSessionClosed) {
    realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_AUTO_FREED', {
      tableNumber: txResult.freedTableNumber,
      newTableStatus: txResult.newTableStatus,
      completedReservationId: txResult.completedReservationId,
    });
    realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
    if (txResult.newTableStatus === 'AVAILABLE' && txResult.freedTableId) {
      offerWaitlistForFreedTable(
        ctx,
        txResult.freedTableId,
        getNowInTimezone(settings.timezone).date,
      ).catch((err) => {
        console.warn('Waitlist auto-offer after table settlement failed:', err);
      });
    }
  }

  return SettlePaymentResponseSchema.parse({
    order: serializedOrder,
    payment: PaymentSummarySchema.parse({
      id: txResult.payment.id,
      method: txResult.payment.method,
      status: txResult.payment.status,
      amountMinor: txResult.payment.amountMinor,
      tenderedMinor: txResult.payment.tenderedMinor,
      changeMinor: txResult.payment.changeMinor,
      splitGuests: txResult.payment.splitGuests,
      providerRef: txResult.payment.providerRef,
      paidAt: txResult.payment.paidAt.toISOString(),
    }),
    paidMinor: alreadyPaidMinor + chargeMinor,
    remainingMinor: remainingAfterMinor,
    tableSessionClosed: txResult.tableSessionClosed,
    freedTableNumber: txResult.freedTableNumber,
    newTableStatus: txResult.newTableStatus,
    completedReservationId: txResult.completedReservationId,
    visitRecord: txResult.createdVisitRecord
      ? VisitRecordSummarySchema.parse({
          id: txResult.createdVisitRecord.id,
          tableSessionId: txResult.createdVisitRecord.tableSessionId,
          tableNumber: txResult.createdVisitRecord.tableNumber,
          guestName: txResult.createdVisitRecord.guestName,
          partySize: txResult.createdVisitRecord.partySize,
          itemsCount: txResult.createdVisitRecord.itemsCount,
          totalMinor: txResult.createdVisitRecord.totalMinor,
          paymentMethods: txResult.createdVisitRecord.paymentMethods,
          durationMin: txResult.createdVisitRecord.durationMin,
          visitedAt: txResult.createdVisitRecord.visitedAt.toISOString(),
        })
      : null,
  });
}

export async function getOrderReceipt(
  ctx: RequestContext,
  orderId: string,
): Promise<ReceiptResponse> {
  const [settings, order] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.order.findUnique({
      where: { id: orderId },
      include: STAFF_ORDER_INCLUDE,
    }),
  ]);
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');
  if (!order) throw new NotFoundError('Order not found');

  const serialized = serializeOrder(order);
  const printCfg = (settings as { printConfig?: Record<string, unknown> }).printConfig ?? {};
  const qrEnabled = printCfg.qrPayEnabled !== false;
  const qrPayLabel =
    qrEnabled && typeof printCfg.qrPayLabel === 'string' && printCfg.qrPayLabel.trim()
      ? printCfg.qrPayLabel.trim()
      : qrEnabled
        ? 'Scan to Pay (Fonepay / eSewa / QR)'
        : null;
  const qrPayImageUrl =
    qrEnabled && typeof printCfg.qrPayImageUrl === 'string' && printCfg.qrPayImageUrl.trim()
      ? printCfg.qrPayImageUrl.trim()
      : null;

  return ReceiptResponseSchema.parse({
    restaurant: {
      name: settings.name,
      tagline: settings.tagline,
      addressLine1: settings.addressLine1,
      cityPostcode: settings.cityPostcode,
      phone: settings.phone,
      vatNumber: settings.vatNumber,
      currencySymbol: settings.currencySymbol,
      vatRateBp: settings.vatRateBp,
      pricesIncludeVat: settings.pricesIncludeVat,
      timezone: settings.timezone,
      qrPayLabel,
      qrPayImageUrl,
    },
    order: serialized,
    plainText: buildReceiptPlainText(settings, serialized),
  });
}

export async function getDailySalesSummary(
  ctx: RequestContext,
  dateQuery?: string,
): Promise<DailySalesSummaryResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const tz = settings.timezone;
  const dateYmd =
    dateQuery && /^\d{4}-\d{2}-\d{2}$/.test(dateQuery) ? dateQuery : getNowInTimezone(tz).date;
  const startUtc = zonedDateTimeToUtc(dateYmd, '00:00', tz);
  const endUtc = zonedDateTimeToUtc(addDaysYmd(dateYmd, 1), '00:00', tz);

  const allDayOrders = await ctx.db.order.findMany({
    where: {
      receivedAt: { gte: startUtc, lt: endUtc },
    },
    orderBy: { receivedAt: 'desc' },
    include: STAFF_ORDER_INCLUDE,
  });

  const serializedAll = allDayOrders.map(serializeOrder);
  const activeOrders = serializedAll.filter(
    (o) => o.status !== 'CANCELLED' && o.status !== 'VOIDED',
  );
  const voidedOrders = serializedAll.filter(
    (o) => o.status === 'CANCELLED' || o.status === 'VOIDED',
  );

  const methods: PaymentMethod[] = ['CASH', 'CARD', 'QR_PAY', 'SPLIT', 'STRIPE'];
  const paymentMethodMap = new Map<PaymentMethod, { count: number; amountMinor: number }>(
    methods.map((m) => [m, { count: 0, amountMinor: 0 }]),
  );

  const channels: OrderType[] = ['DINE_IN', 'TAKEAWAY', 'COLLECTION', 'DELIVERY'];
  const channelMap = new Map<
    OrderType,
    { ordersCount: number; paidOrdersCount: number; revenueMinor: number }
  >(channels.map((c) => [c, { ordersCount: 0, paidOrdersCount: 0, revenueMinor: 0 }]));

  const sources: OrderSource[] = ['TILL', 'ONLINE', 'QR'];
  const sourceMap = new Map<
    OrderSource,
    { ordersCount: number; paidOrdersCount: number; revenueMinor: number }
  >(sources.map((s) => [s, { ordersCount: 0, paidOrdersCount: 0, revenueMinor: 0 }]));

  const hourlyBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    ordersCount: 0,
    revenueMinor: 0,
  }));

  let unpaidMinor = 0;
  let refundedMinor = 0;
  let refundedCount = 0;

  for (const o of serializedAll) {
    for (const p of o.payments) {
      if (p.status === 'REFUNDED') {
        refundedCount += 1;
        refundedMinor += p.amountMinor;
      }
    }
  }

  for (const o of activeOrders) {
    let paidOnOrder = 0;
    for (const p of o.payments) {
      if (p.status === 'SUCCEEDED') {
        paidOnOrder += p.amountMinor;
        const entry = paymentMethodMap.get(p.method);
        if (entry) {
          entry.count += 1;
          entry.amountMinor += p.amountMinor;
        }
      }
    }

    if (!o.isPaid) {
      unpaidMinor += Math.max(0, o.totalMinor - paidOnOrder);
    }

    const ch = channelMap.get(o.type);
    if (ch) {
      ch.ordersCount += 1;
      if (o.isPaid) ch.paidOrdersCount += 1;
      ch.revenueMinor += paidOnOrder;
    }

    const src = sourceMap.get(o.source);
    if (src) {
      src.ordersCount += 1;
      if (o.isPaid) src.paidOrdersCount += 1;
      src.revenueMinor += paidOnOrder;
    }

    const hour = getLocalHourInTimezone(new Date(o.receivedAt), tz);
    const hBucket = hourlyBuckets[hour];
    if (hBucket) {
      hBucket.ordersCount += 1;
      hBucket.revenueMinor += paidOnOrder;
    }
  }

  const paidOrders = activeOrders.filter((o) => o.isPaid);
  const unpaidOrders = activeOrders.filter((o) => !o.isPaid);

  const cashMinor = paymentMethodMap.get('CASH')?.amountMinor ?? 0;
  const cardMinor = paymentMethodMap.get('CARD')?.amountMinor ?? 0;
  const qrPayMinor = paymentMethodMap.get('QR_PAY')?.amountMinor ?? 0;
  const splitMinor = paymentMethodMap.get('SPLIT')?.amountMinor ?? 0;
  const stripeMinor = paymentMethodMap.get('STRIPE')?.amountMinor ?? 0;
  const revenueMinor = cashMinor + cardMinor + qrPayMinor + splitMinor + stripeMinor;

  const grossSalesMinor = paidOrders.reduce((s, o) => s + o.subtotalMinor, 0);
  const discountsMinor = paidOrders.reduce((s, o) => s + o.discountMinor, 0);
  const serviceChargeMinor = paidOrders.reduce((s, o) => s + o.serviceMinor, 0);
  const netSalesMinor = paidOrders.reduce(
    (s, o) => s + (settings.pricesIncludeVat ? Math.max(0, o.netMinor - o.vatMinor) : o.netMinor),
    0,
  );
  const vatMinor = paidOrders.reduce((s, o) => s + o.vatMinor, 0);
  const voidedMinor = voidedOrders.reduce((s, o) => s + o.totalMinor, 0);

  const dishMap = new Map<string, { qty: number; revenueMinor: number }>();
  for (const o of paidOrders) {
    for (const l of o.lines) {
      const cur = dishMap.get(l.name) ?? { qty: 0, revenueMinor: 0 };
      cur.qty += l.qty;
      cur.revenueMinor += l.unitPriceMinor * l.qty;
      dishMap.set(l.name, cur);
    }
  }
  const topItems = Array.from(dishMap.entries())
    .map(([name, vals]) => ({ name, qty: vals.qty, revenueMinor: vals.revenueMinor }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.qty - a.qty)
    .slice(0, 10);

  return DailySalesSummaryResponseSchema.parse({
    date: dateYmd,
    restaurantName: settings.name,
    timezone: settings.timezone,
    currencySymbol: settings.currencySymbol,
    vatRateBp: settings.vatRateBp,
    pricesIncludeVat: settings.pricesIncludeVat,
    revenueMinor,
    grossSalesMinor,
    discountsMinor,
    serviceChargeMinor,
    netSalesMinor,
    ordersCount: activeOrders.length,
    paidOrdersCount: paidOrders.length,
    unpaidOrdersCount: unpaidOrders.length,
    unpaidMinor,
    cashMinor,
    cardMinor,
    qrPayMinor,
    splitMinor,
    stripeMinor,
    vatMinor,
    refundedMinor,
    refundedCount,
    voidedCount: voidedOrders.length,
    voidedMinor,
    averageOrderMinor:
      paidOrders.length > 0
        ? Math.round(paidOrders.reduce((s, o) => s + o.totalMinor, 0) / paidOrders.length)
        : 0,
    paymentBreakdown: methods.map((method) => ({
      method,
      count: paymentMethodMap.get(method)?.count ?? 0,
      amountMinor: paymentMethodMap.get(method)?.amountMinor ?? 0,
    })),
    channelBreakdown: channels.map((type) => ({
      type,
      ordersCount: channelMap.get(type)?.ordersCount ?? 0,
      paidOrdersCount: channelMap.get(type)?.paidOrdersCount ?? 0,
      revenueMinor: channelMap.get(type)?.revenueMinor ?? 0,
    })),
    sourceBreakdown: sources.map((source) => ({
      source,
      ordersCount: sourceMap.get(source)?.ordersCount ?? 0,
      paidOrdersCount: sourceMap.get(source)?.paidOrdersCount ?? 0,
      revenueMinor: sourceMap.get(source)?.revenueMinor ?? 0,
    })),
    hourlyBreakdown: hourlyBuckets,
    topItems,
    orders: activeOrders,
    voidedOrders,
  });
}

export async function exportDailySalesCsv(
  ctx: RequestContext,
  dateQuery?: string,
): Promise<{ filename: string; csv: string }> {
  const summary = await getDailySalesSummary(ctx, dateQuery);
  const toDecimal = (minor: number) => (minor / 100).toFixed(2);
  const vatPct = (summary.vatRateBp / 100).toFixed(summary.vatRateBp % 100 ? 1 : 0);

  const rows: Array<Array<string | number>> = [
    ['DAILY SALES & X-READ REPORT'],
    ['Restaurant', summary.restaurantName || ctx.tenant.name],
    ['Date', summary.date],
    ['Timezone', summary.timezone],
    ['Currency Symbol', summary.currencySymbol],
    [],
    ['FINANCIAL SUMMARY (X-READ)'],
    ['Collected Revenue', toDecimal(summary.revenueMinor)],
    ['Gross Menu Sales (Paid Orders)', toDecimal(summary.grossSalesMinor)],
    ['Discounts & Promos', toDecimal(summary.discountsMinor)],
    ['Service Charge / Tips', toDecimal(summary.serviceChargeMinor)],
    ['Net Sales (ex-VAT)', toDecimal(summary.netSalesMinor)],
    [`VAT (${vatPct}% ${summary.pricesIncludeVat ? 'incl.' : 'excl.'})`, toDecimal(summary.vatMinor)],
    ['Unpaid Open Balance', toDecimal(summary.unpaidMinor)],
    ['Refunds Count', summary.refundedCount],
    ['Refunds Amount', toDecimal(summary.refundedMinor)],
    ['Voided / Cancelled Orders', summary.voidedCount],
    ['Voided / Cancelled Value', toDecimal(summary.voidedMinor)],
    ['Active Orders', summary.ordersCount],
    ['Paid Orders', summary.paidOrdersCount],
    ['Unpaid Orders', summary.unpaidOrdersCount],
    ['Average Paid Order', toDecimal(summary.averageOrderMinor)],
    [],
    ['PAYMENT TENDER BREAKDOWN'],
    ['Method', 'Transactions', 'Collected'],
    ...summary.paymentBreakdown.map((p) => [p.method, p.count, toDecimal(p.amountMinor)]),
    [],
    ['CHANNEL BREAKDOWN'],
    ['Channel', 'Orders', 'Paid Orders', 'Collected'],
    ...summary.channelBreakdown.map((c) => [
      c.type,
      c.ordersCount,
      c.paidOrdersCount,
      toDecimal(c.revenueMinor),
    ]),
    [],
    ['ORDER SOURCE BREAKDOWN'],
    ['Source', 'Orders', 'Paid Orders', 'Collected'],
    ...summary.sourceBreakdown.map((s) => [
      s.source,
      s.ordersCount,
      s.paidOrdersCount,
      toDecimal(s.revenueMinor),
    ]),
    [],
    ['HOURLY BREAKDOWN'],
    ['Hour', 'Orders', 'Collected'],
    ...summary.hourlyBreakdown
      .filter((h) => h.ordersCount > 0 || h.revenueMinor > 0)
      .map((h) => [h.label, h.ordersCount, toDecimal(h.revenueMinor)]),
    [],
    ['TOP SELLING DISHES'],
    ['Dish', 'Qty Sold', 'Gross Sales'],
    ...summary.topItems.map((item) => [item.name, item.qty, toDecimal(item.revenueMinor)]),
    [],
    ['ORDER & AUDIT LEDGER'],
    [
      'Order #',
      'Time',
      'Status',
      'Type',
      'Table',
      'Source',
      'Items',
      'Subtotal',
      'Discount',
      'Service',
      'VAT',
      'Total',
      'Paid',
      'Remaining',
      'Tenders',
      'Refunded',
    ],
    ...[...summary.orders, ...summary.voidedOrders].map((o) => {
      const paidMinor = o.payments
        .filter((p) => p.status === 'SUCCEEDED')
        .reduce((s, p) => s + p.amountMinor, 0);
      const refundedOrderMinor = o.payments
        .filter((p) => p.status === 'REFUNDED')
        .reduce((s, p) => s + p.amountMinor, 0);
      const tenders = Array.from(
        new Set(o.payments.filter((p) => p.status === 'SUCCEEDED').map((p) => p.method)),
      ).join(' + ');
      const timeLocal = new Date(o.receivedAt).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: summary.timezone,
      });
      const itemsText = o.lines.map((l) => `${l.qty}x ${l.name}`).join('; ');
      return [
        `#${o.orderNumber}`,
        timeLocal,
        o.status,
        o.type,
        o.tableNumber ?? '',
        o.source,
        itemsText,
        toDecimal(o.subtotalMinor),
        toDecimal(o.discountMinor),
        toDecimal(o.serviceMinor),
        toDecimal(o.vatMinor),
        toDecimal(o.totalMinor),
        toDecimal(paidMinor),
        toDecimal(Math.max(0, o.totalMinor - paidMinor)),
        tenders || (o.status === 'CANCELLED' || o.status === 'VOIDED' ? o.status : 'UNPAID'),
        toDecimal(refundedOrderMinor),
      ];
    }),
  ];

  return {
    filename: `${ctx.tenant.slug}-daily-sales-${summary.date}.csv`,
    csv: rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n'),
  };
}

/**
 * Refunds an individual succeeded payment with mandatory Manager/Owner PIN authorization.
 * Re-opens `order.isPaid` if total remaining succeeded payments drop below `order.totalMinor`.
 */
export async function refundPayment(
  ctx: RequestContext,
  orderId: string,
  input: RefundPaymentRequest,
): Promise<{ order: ReturnType<typeof serializeOrder>; refundedPaymentId: string }> {
  const managers = await ctx.db.staffUser.findMany({
    where: { active: true, role: { in: ['OWNER', 'MANAGER'] } },
  });
  let authorizedManager = null;
  for (const mgr of managers) {
    if (await verifySecret(mgr.pinHash, input.managerPin)) {
      authorizedManager = mgr;
      break;
    }
  }
  if (!authorizedManager) {
    throw new UnauthorizedError('Invalid Manager / Owner PIN');
  }

  const now = new Date();
  const updatedOrder = await ctx.db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: STAFF_ORDER_INCLUDE,
    });
    if (!order) throw new NotFoundError('Order not found');

    const targetPayment = order.payments.find((p) => p.id === input.paymentId);
    if (!targetPayment) throw new NotFoundError('Payment record not found');
    if (targetPayment.status !== 'SUCCEEDED') {
      throw new ValidationError(`Payment is already in ${targetPayment.status} status`);
    }

    await tx.payment.update({
      where: { id: targetPayment.id },
      data: {
        status: 'REFUNDED',
        refundReason: input.reason.trim(),
        refundedAt: now,
      },
    });

    const remainingPaidMinor = order.payments
      .filter((p) => p.id !== targetPayment.id && p.status === 'SUCCEEDED')
      .reduce((sum, p) => sum + p.amountMinor, 0);
    const stillFullyPaid = remainingPaidMinor >= order.totalMinor;

    const refreshed = await tx.order.update({
      where: { id: order.id },
      data: {
        isPaid: stillFullyPaid,
        paidAt: stillFullyPaid ? order.paidAt : null,
        version: { increment: 1 },
      },
      include: STAFF_ORDER_INCLUDE,
    });

    await tx.auditLog.create({
      data: {
        actorId: authorizedManager.id,
        actorEmail: authorizedManager.email,
        action: 'PAYMENT_REFUNDED',
        entityType: 'Payment',
        entityId: targetPayment.id,
        ip: ctx.ip,
        details: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          method: targetPayment.method,
          amountMinor: targetPayment.amountMinor,
          reason: input.reason.trim(),
          authorizedBy: authorizedManager.name,
        },
      },
    });

    return refreshed;
  });

  const serialized = serializeOrder(updatedOrder);
  realtimeBus.publish(ctx.tenant.id, 'pos', 'ORDER_UPDATED', serialized);
  return { order: serialized, refundedPaymentId: input.paymentId };
}

function serializeCashShift(row: {
  id: string;
  status: 'OPEN' | 'CLOSED';
  openingFloatMinor: number;
  expectedCashMinor: number | null;
  countedCashMinor: number | null;
  varianceMinor: number | null;
  cashSalesMinor: number;
  cardSalesMinor: number;
  qrPaySalesMinor?: number;
  splitSalesMinor: number;
  stripeSalesMinor: number;
  refundsMinor: number;
  notes: string | null;
  openedAt: Date;
  closedAt: Date | null;
}) {
  return CashDrawerShiftViewSchema.parse({
    id: row.id,
    status: row.status,
    openingFloatMinor: row.openingFloatMinor,
    expectedCashMinor: row.expectedCashMinor,
    countedCashMinor: row.countedCashMinor,
    varianceMinor: row.varianceMinor,
    cashSalesMinor: row.cashSalesMinor,
    cardSalesMinor: row.cardSalesMinor,
    qrPaySalesMinor: row.qrPaySalesMinor ?? 0,
    splitSalesMinor: row.splitSalesMinor,
    stripeSalesMinor: row.stripeSalesMinor,
    refundsMinor: row.refundsMinor,
    notes: row.notes,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  });
}

async function computeShiftTally(
  db: RequestContext['db'],
  openedAt: Date,
  openingFloatMinor: number,
) {
  const payments = await db.payment.findMany({
    where: {
      OR: [{ paidAt: { gte: openedAt } }, { refundedAt: { gte: openedAt } }],
    },
    select: {
      method: true,
      status: true,
      amountMinor: true,
      paidAt: true,
      refundedAt: true,
    },
  });

  let cashSalesMinor = 0;
  let cardSalesMinor = 0;
  let qrPaySalesMinor = 0;
  let splitSalesMinor = 0;
  let stripeSalesMinor = 0;
  let refundsMinor = 0;
  let cashRefundsMinor = 0;

  for (const p of payments) {
    if (p.paidAt >= openedAt && (p.status === 'SUCCEEDED' || p.status === 'REFUNDED')) {
      if (p.method === 'CASH') cashSalesMinor += p.amountMinor;
      else if (p.method === 'CARD') cardSalesMinor += p.amountMinor;
      else if (p.method === 'QR_PAY') qrPaySalesMinor += p.amountMinor;
      else if (p.method === 'SPLIT') splitSalesMinor += p.amountMinor;
      else if (p.method === 'STRIPE') stripeSalesMinor += p.amountMinor;
    }
    if (p.status === 'REFUNDED' && p.refundedAt && p.refundedAt >= openedAt) {
      refundsMinor += p.amountMinor;
      if (p.method === 'CASH') cashRefundsMinor += p.amountMinor;
    }
  }

  return {
    cashSalesMinor,
    cardSalesMinor,
    qrPaySalesMinor,
    splitSalesMinor,
    stripeSalesMinor,
    refundsMinor,
    expectedCashMinor: openingFloatMinor + cashSalesMinor - cashRefundsMinor,
  };
}

export async function getCashShiftStatus(ctx: RequestContext): Promise<CashShiftStatusResponse> {
  const [settings, activeShift, recentClosed] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.cashDrawerShift.findFirst({
      where: { status: 'OPEN' },
      orderBy: { openedAt: 'desc' },
    }),
    ctx.db.cashDrawerShift.findMany({
      where: { status: 'CLOSED' },
      orderBy: { closedAt: 'desc' },
      take: 10,
    }),
  ]);
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const tally = activeShift
    ? await computeShiftTally(ctx.db, activeShift.openedAt, activeShift.openingFloatMinor)
    : {
        cashSalesMinor: 0,
        cardSalesMinor: 0,
        qrPaySalesMinor: 0,
        splitSalesMinor: 0,
        stripeSalesMinor: 0,
        refundsMinor: 0,
        expectedCashMinor: 0,
      };

  return CashShiftStatusResponseSchema.parse({
    currencySymbol: settings.currencySymbol,
    activeShift: activeShift ? serializeCashShift(activeShift) : null,
    liveExpectedCashMinor: tally.expectedCashMinor,
    liveCashSalesMinor: tally.cashSalesMinor,
    liveCardSalesMinor: tally.cardSalesMinor,
    liveQrPaySalesMinor: tally.qrPaySalesMinor,
    liveSplitSalesMinor: tally.splitSalesMinor,
    liveStripeSalesMinor: tally.stripeSalesMinor,
    liveRefundsMinor: tally.refundsMinor,
    recentClosed: recentClosed.map(serializeCashShift),
  });
}

export async function openCashShift(
  ctx: RequestContext,
  input: OpenCashShiftRequest,
): Promise<CashShiftStatusResponse> {
  const existing = await ctx.db.cashDrawerShift.findFirst({ where: { status: 'OPEN' } });
  if (existing) {
    throw new ConflictError('A cash drawer shift is already open');
  }

  await ctx.db.$transaction(async (tx) => {
    const shift = await tx.cashDrawerShift.create({
      data: {
        status: 'OPEN',
        openingFloatMinor: input.openingFloatMinor,
        notes: input.notes?.trim() || null,
        openedById: ctx.user?.id ?? null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'CASH_SHIFT_OPENED',
        entityType: 'CashDrawerShift',
        entityId: shift.id,
        ip: ctx.ip,
        details: { openingFloatMinor: input.openingFloatMinor },
      },
    });
  });

  return getCashShiftStatus(ctx);
}

export async function closeCashShift(
  ctx: RequestContext,
  input: CloseCashShiftRequest,
): Promise<CashShiftStatusResponse> {
  const active = await ctx.db.cashDrawerShift.findFirst({
    where: { status: 'OPEN' },
    orderBy: { openedAt: 'desc' },
  });
  if (!active) {
    throw new ConflictError('No open cash drawer shift to close');
  }

  const tally = await computeShiftTally(ctx.db, active.openedAt, active.openingFloatMinor);
  const varianceMinor = input.countedCashMinor - tally.expectedCashMinor;
  const now = new Date();

  await ctx.db.$transaction(async (tx) => {
    await tx.cashDrawerShift.update({
      where: { id: active.id },
      data: {
        status: 'CLOSED',
        expectedCashMinor: tally.expectedCashMinor,
        countedCashMinor: input.countedCashMinor,
        varianceMinor,
        cashSalesMinor: tally.cashSalesMinor,
        cardSalesMinor: tally.cardSalesMinor,
        qrPaySalesMinor: tally.qrPaySalesMinor,
        splitSalesMinor: tally.splitSalesMinor,
        stripeSalesMinor: tally.stripeSalesMinor,
        refundsMinor: tally.refundsMinor,
        notes: input.notes?.trim() || active.notes,
        closedById: ctx.user?.id ?? null,
        closedAt: now,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'CASH_SHIFT_CLOSED',
        entityType: 'CashDrawerShift',
        entityId: active.id,
        ip: ctx.ip,
        details: {
          openingFloatMinor: active.openingFloatMinor,
          expectedCashMinor: tally.expectedCashMinor,
          countedCashMinor: input.countedCashMinor,
          varianceMinor,
          cashSalesMinor: tally.cashSalesMinor,
          cardSalesMinor: tally.cardSalesMinor,
          refundsMinor: tally.refundsMinor,
        },
      },
    });
  });

  return getCashShiftStatus(ctx);
}
