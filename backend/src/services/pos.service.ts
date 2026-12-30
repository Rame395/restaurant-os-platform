import { randomBytes } from 'node:crypto';
import {
  calculateTotalsMinor,
  HeldTicketSchema,
  HeldTicketsListResponseSchema,
  KitchenOrdersResponseSchema,
  PrintJobLineSnapshotSchema,
  resolveMenuItemPricing,
  StaffOrderViewSchema,
  type CreateHeldTicketRequest,
  type HeldTicket,
  type HeldTicketsListResponse,
  type KitchenOrdersResponse,
  type PosOrderLineInput,
  type PrintJobLineSnapshot,
  type StaffOrderView,
  type UpsertPosOrderRequest,
} from '@shabankyo/shared';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { decrementStockForOrder } from '../lib/stock.js';
import { getNowInTimezone, zonedDateTimeToUtc } from '../lib/timezone.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';
import { validatePromo } from './offers.service.js';
import {
  computeKotLineDelta,
  enqueueKotJobsForOrder,
  parsePrintConfig,
} from './print.service.js';

function formatGuestInitial(name: string | null): string | null {
  if (!name) return null;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const first = parts[0]!;
  const second = parts[1];
  return second ? `${first} ${second[0]!.toUpperCase()}.` : first;
}

export const STAFF_ORDER_INCLUDE = {
  table: { select: { tableNumber: true } },
  lines: { orderBy: { createdAt: 'asc' as const } },
  statusEvents: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { paidAt: 'asc' as const } },
};

export function serializeOrder(o: {
  id: string;
  orderNumber: number;
  type: StaffOrderView['type'];
  source: StaffOrderView['source'];
  status: StaffOrderView['status'];
  version: number;
  isUpdated: boolean;
  requiresApproval?: boolean;
  geoDistanceMeters?: number | null;
  geoWarning?: string | null;
  table: { tableNumber: number } | null;
  guestName: string | null;
  subtotalMinor: number;
  discountMinor: number;
  discountLabel: string | null;
  serviceChargeBp: number;
  serviceMinor: number;
  netMinor: number;
  vatMinor: number;
  totalMinor: number;
  isPaid: boolean;
  paidAt?: Date | null;
  receivedAt: Date;
  preparingAt: Date | null;
  readyAt: Date | null;
  servedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  lines: Array<{
    id: string;
    menuItemId: string | null;
    itemNameSnapshot: string;
    unitPriceMinor: number;
    qty: number;
    isAskPrice: boolean;
    selectedModifiers: unknown;
    allergensSnapshot: StaffOrderView['lines'][number]['allergens'];
    kitchenNote: string | null;
    prepStation: StaffOrderView['lines'][number]['prepStation'];
    status: StaffOrderView['lines'][number]['status'];
    isUpdatedLine: boolean;
  }>;
  statusEvents: Array<{
    id: string;
    fromStatus: StaffOrderView['status'] | null;
    toStatus: StaffOrderView['status'];
    staffId: string | null;
    reason: string | null;
    createdAt: Date;
  }>;
  payments?: Array<{
    id: string;
    method: StaffOrderView['payments'][number]['method'];
    status: StaffOrderView['payments'][number]['status'];
    amountMinor: number;
    tenderedMinor: number | null;
    changeMinor: number | null;
    splitGuests: number | null;
    providerRef: string | null;
    paidAt: Date;
  }>;
}): StaffOrderView {
  return StaffOrderViewSchema.parse({
    id: o.id,
    orderNumber: o.orderNumber,
    type: o.type,
    source: o.source,
    status: o.status,
    version: o.version,
    isUpdated: o.isUpdated,
    requiresApproval: o.requiresApproval ?? false,
    geoDistanceMeters: o.geoDistanceMeters ?? null,
    geoWarning: o.geoWarning ?? null,
    tableNumber: o.table?.tableNumber ?? null,
    guestInitial: formatGuestInitial(o.guestName),
    subtotalMinor: o.subtotalMinor,
    discountMinor: o.discountMinor,
    discountLabel: o.discountLabel,
    serviceChargeBp: o.serviceChargeBp,
    serviceMinor: o.serviceMinor,
    netMinor: o.netMinor,
    vatMinor: o.vatMinor,
    totalMinor: o.totalMinor,
    isPaid: o.isPaid,
    paidAt: o.paidAt ? o.paidAt.toISOString() : null,
    payments: (o.payments ?? []).map((p) => ({
      id: p.id,
      method: p.method,
      status: p.status,
      amountMinor: p.amountMinor,
      tenderedMinor: p.tenderedMinor,
      changeMinor: p.changeMinor,
      splitGuests: p.splitGuests,
      providerRef: p.providerRef,
      paidAt: p.paidAt.toISOString(),
    })),
    receivedAt: o.receivedAt.toISOString(),
    preparingAt: o.preparingAt ? o.preparingAt.toISOString() : null,
    readyAt: o.readyAt ? o.readyAt.toISOString() : null,
    servedAt: o.servedAt ? o.servedAt.toISOString() : null,
    completedAt: o.completedAt ? o.completedAt.toISOString() : null,
    cancelledAt: o.cancelledAt ? o.cancelledAt.toISOString() : null,
    lines: o.lines.map((l) => ({
      id: l.id,
      menuItemId: l.menuItemId,
      name: l.itemNameSnapshot,
      unitPriceMinor: l.unitPriceMinor,
      qty: l.qty,
      isAskPrice: l.isAskPrice,
      modifiers: Array.isArray(l.selectedModifiers) ? (l.selectedModifiers as string[]) : [],
      allergens: l.allergensSnapshot,
      kitchenNote: l.kitchenNote,
      prepStation: l.prepStation,
      status: l.status,
      isUpdatedLine: l.isUpdatedLine,
    })),
    statusEvents: o.statusEvents.map((e) => ({
      id: e.id,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      staffId: e.staffId,
      reason: e.reason,
      createdAt: e.createdAt.toISOString(),
    })),
  });
}

async function preparePosLinesAndTotals(
  ctx: RequestContext,
  input: UpsertPosOrderRequest,
  settings: { vatRateBp: number; pricesIncludeVat: boolean; currencySymbol: string },
) {
  const requestedIds = Array.from(new Set(input.lines.map((l) => l.menuItemId)));
  const dbItems = await ctx.db.menuItem.findMany({
    where: { id: { in: requestedIds } },
    include: {
      modifierGroups: {
        orderBy: { sortOrder: 'asc' },
        include: {
          modifierGroup: {
            include: {
              options: { orderBy: { sortOrder: 'asc' } },
            },
          },
        },
      },
    },
  });

  const itemMap = new Map(dbItems.map((i) => [i.id, i]));

  const preparedLines = input.lines.map((line: PosOrderLineInput) => {
    const item = itemMap.get(line.menuItemId);
    if (!item) throw new ValidationError(`Menu item "${line.menuItemId}" not found`);

    const validOptions = new Map<string, { groupKey: string; label: string; priceMinor: number }>();
    const defaultOptions = new Map<string, { groupKey: string; label: string; priceMinor: number }>();

    for (const link of item.modifierGroups) {
      const group = link.modifierGroup;
      for (const opt of group.options) {
        validOptions.set(opt.id, { groupKey: group.key, label: opt.label, priceMinor: opt.priceMinor });
        if (opt.isDefault && !defaultOptions.has(group.key)) {
          defaultOptions.set(group.key, { groupKey: group.key, label: opt.label, priceMinor: opt.priceMinor });
        }
      }
    }

    const seen = new Set<string>();
    const chosen: Array<{ groupKey: string; label: string; priceMinor: number }> = [];
    for (const optId of line.selectedOptionIds) {
      const found = validOptions.get(optId);
      if (!found) throw new ValidationError(`Invalid modifier option for "${item.name}"`);
      if (!seen.has(optId)) {
        seen.add(optId);
        chosen.push(found);
      }
    }

    for (const link of item.modifierGroups) {
      const group = link.modifierGroup;
      if (group.required && !chosen.some((d) => d.groupKey === group.key)) {
        const def = defaultOptions.get(group.key);
        if (def) chosen.push(def);
      }
    }

    const extraMinor = chosen.reduce((s, c) => s + c.priceMinor, 0);
    let baseMinor: number;
    if (item.priceMinor === null) {
      if (!line.askPriceMinor || line.askPriceMinor <= 0) {
        throw new ValidationError(`Set a price for "${item.name}" before sending`);
      }
      baseMinor = line.askPriceMinor;
    } else {
      baseMinor = resolveMenuItemPricing(item).effectivePriceMinor ?? item.priceMinor;
    }

    const unitPriceMinor = baseMinor + extraMinor;
    const modifiers = chosen.map((d) => (d.groupKey === 'base' && d.priceMinor > 0 ? `+ ${d.label}` : d.label));

    return {
      menuItemId: item.id,
      itemNameSnapshot: item.name,
      unitPriceMinor,
      qty: line.qty,
      isAskPrice: false,
      selectedModifiers: modifiers,
      allergensSnapshot: item.allergens,
      kitchenNote: line.kitchenNote?.trim() || null,
      prepStation: item.prepStation,
    };
  });

  const subOnly = calculateTotalsMinor(
    preparedLines.map((l) => ({ unitPriceMinor: l.unitPriceMinor, qty: l.qty })),
    { vatRateBp: settings.vatRateBp, pricesIncludeVat: settings.pricesIncludeVat },
  );

  let promoPercentOff = 0;
  let promoFixedMinor = 0;
  let appliedPromo: string | null = null;

  if (input.promoCode && input.promoCode.trim()) {
    const promo = await validatePromo(ctx, {
      code: input.promoCode,
      subtotalMinor: subOnly.subtotalMinor,
    });
    if (!promo.valid) throw new ValidationError(promo.reason || 'Invalid promo code');
    promoPercentOff = promo.percentOff;
    promoFixedMinor = promo.amountOffMinor;
    appliedPromo = promo.code;
  }

  const totals = calculateTotalsMinor(
    preparedLines.map((l) => ({ unitPriceMinor: l.unitPriceMinor, qty: l.qty })),
    {
      promoPercentOff,
      discountPercentOff: input.discountPercentOff,
      discountFixedMinor: input.discountFixedMinor + promoFixedMinor,
      serviceChargeBp: input.serviceChargeBp,
      vatRateBp: settings.vatRateBp,
      pricesIncludeVat: settings.pricesIncludeVat,
    },
  );

  const labelParts = [
    appliedPromo && promoPercentOff ? `${appliedPromo} ${promoPercentOff}%` : appliedPromo,
    input.discountPercentOff ? `${input.discountPercentOff}%` : '',
    input.discountFixedMinor ? `${settings.currencySymbol}${(input.discountFixedMinor / 100).toFixed(2)} off` : '',
  ].filter(Boolean);

  return {
    preparedLines,
    totals,
    promoCode: appliedPromo,
    discountLabel: labelParts.length > 0 ? labelParts.join(' + ') : null,
    itemMap,
  };
}

export async function listKitchenAndPosOrders(ctx: RequestContext): Promise<KitchenOrdersResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const tz = settings?.timezone ?? 'Europe/London';
  const todayStr = getNowInTimezone(tz).date;
  const startOfTodayUtc = zonedDateTimeToUtc(todayStr, '00:00', tz);

  const orders = await ctx.db.order.findMany({
    where: {
      OR: [
        { createdAt: { gte: startOfTodayUtc } },
        { status: { in: ['RECEIVED', 'PREPARING', 'READY', 'SERVED', 'COLLECTED'] } },
      ],
    },
    orderBy: { receivedAt: 'asc' },
    include: STAFF_ORDER_INCLUDE,
  });

  return KitchenOrdersResponseSchema.parse({
    orders: orders.map(serializeOrder),
    kdsWarnMinutes: settings?.kdsWarnMinutes ?? 15,
    kdsLateMinutes: settings?.kdsLateMinutes ?? 25,
    kdsCompletedHideMinutes: settings?.kdsCompletedHideMinutes ?? 10,
    serverTime: new Date().toISOString(),
  });
}

export async function createPosOrder(
  ctx: RequestContext,
  input: UpsertPosOrderRequest,
): Promise<StaffOrderView> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  let tableId: string | null = null;
  if (input.type === 'DINE_IN' && input.tableNumber != null) {
    const table = await ctx.db.diningTable.findUnique({
      where: { tableNumber: input.tableNumber },
    });
    if (!table || !table.isActive) {
      throw new ValidationError(`Table ${input.tableNumber} is not available`);
    }
    tableId = table.id;
  }

  const { preparedLines, totals, promoCode, discountLabel, itemMap } = await preparePosLinesAndTotals(
    ctx,
    input,
    settings,
  );

  const publicToken = randomBytes(24).toString('hex');
  const now = new Date();
  let openedNewSession = false;
  const printConfig = parsePrintConfig((settings as { printConfig?: unknown }).printConfig);

  const txResult = await ctx.db.$transaction(async (tx) => {
    const auto86Slugs = await decrementStockForOrder(tx, ctx, input.lines, itemMap);
    let tableSessionId: string | null = null;
    let reservationId: string | null = null;
    if (tableId) {
      let openSession = await tx.tableSession.findFirst({
        where: { tableId, status: 'OPEN' },
      });
      if (!openSession) {
        const activeReservation = tx.reservation
          ? await tx.reservation.findFirst({
              where: {
                tableId,
                status: 'CONFIRMED',
                slotStartAt: { lte: new Date(now.getTime() + 30 * 60_000) },
                slotEndAt: { gt: now },
              },
              orderBy: { slotStartAt: 'asc' },
            })
          : null;

        if (activeReservation) {
          await tx.reservation.update({
            where: { id: activeReservation.id },
            data: { status: 'SEATED', seatedAt: now },
          });
          reservationId = activeReservation.id;
        }

        openSession = await tx.tableSession.create({
          data: {
            tableId,
            reservationId,
            partySize: activeReservation?.partySize ?? null,
            status: 'OPEN',
          },
        });
        await tx.diningTable.update({
          where: { id: tableId },
          data: { status: 'OCCUPIED' },
        });
        openedNewSession = true;
      } else {
        reservationId = openSession.reservationId ?? null;
      }
      tableSessionId = openSession.id;
    }

    const seq = await tx.orderSequence.upsert({
      where: { id: 'default' },
      update: { lastNumber: { increment: 1 } },
      create: { id: 'default', lastNumber: 1043 },
    });

    const order = await tx.order.create({
      data: {
        orderNumber: seq.lastNumber,
        publicToken,
        type: input.type,
        source: 'TILL',
        status: 'RECEIVED',
        tableId,
        tableSessionId,
        reservationId,
        staffId: ctx.user?.id ?? null,
        guestName: input.guestName?.trim() || null,
        promoCode,
        discountLabel,
        serviceChargeBp: input.serviceChargeBp,
        subtotalMinor: totals.subtotalMinor,
        discountMinor: totals.discountMinor,
        netMinor: totals.netMinor,
        serviceMinor: totals.serviceMinor,
        vatMinor: totals.vatMinor,
        totalMinor: totals.totalMinor,
        isPaid: false,
        receivedAt: now,
        lines: {
          create: preparedLines.map((l) => ({
            ...l,
            status: 'RECEIVED',
            printedQty: printConfig.autoPrintKotOnOrder ? l.qty : 0,
          })),
        },
        statusEvents: {
          create: {
            fromStatus: null,
            toStatus: 'RECEIVED',
            staffId: ctx.user?.id ?? null,
            reason: 'Created at POS till',
          },
        },
      },
      include: STAFF_ORDER_INCLUDE,
    });
    return { order, auto86Slugs };
  });

  for (const slug of txResult.auto86Slugs) {
    realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { slug, isAvailable: false });
  }

  const serialized = serializeOrder(txResult.order);
  realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_CREATED', serialized);
  realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_CREATED', {
    orderId: serialized.id,
    orderNumber: serialized.orderNumber,
  });
  if (openedNewSession) {
    realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_SEATED', {
      tableNumber: input.tableNumber,
      orderId: serialized.id,
    });
    realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
  }

  if (printConfig.autoPrintKotOnOrder) {
    const snapshots: PrintJobLineSnapshot[] = preparedLines.map((l) =>
      PrintJobLineSnapshotSchema.parse({
        menuItemId: l.menuItemId,
        qty: l.qty,
        name: l.itemNameSnapshot,
        modifiers: l.selectedModifiers,
        allergens: l.allergensSnapshot,
        kitchenNote: l.kitchenNote,
        prepStation: l.prepStation,
        unitPriceMinor: l.unitPriceMinor,
        deltaType: 'ADD',
      }),
    );
    await enqueueKotJobsForOrder(
      ctx,
      {
        orderId: serialized.id,
        orderNumber: serialized.orderNumber,
        tableNumber: serialized.tableNumber,
        orderType: serialized.type,
        orderSource: serialized.source,
        waiterName: ctx.user?.name ?? null,
        guestName: serialized.guestInitial,
      },
      snapshots,
      'NEW',
      printConfig,
    );
  }

  return serialized;
}

function lineSignature(
  lines: Array<{
    menuItemId: string | null;
    qty: number;
    selectedModifiers: string[];
    kitchenNote: string | null;
  }>,
): string {
  return JSON.stringify(
    lines.map((l) => [l.menuItemId, l.qty, l.selectedModifiers, l.kitchenNote ?? '']),
  );
}

export async function updatePosOrder(
  ctx: RequestContext,
  orderId: string,
  input: UpsertPosOrderRequest,
): Promise<StaffOrderView> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const existing = await ctx.db.order.findUnique({
    where: { id: orderId },
    include: { lines: { orderBy: { createdAt: 'asc' } } },
  });
  if (!existing) throw new NotFoundError('Order not found');
  if (['COMPLETED', 'CANCELLED', 'VOIDED'].includes(existing.status)) {
    throw new ValidationError(`Cannot edit an order in ${existing.status} status`);
  }
  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ConflictError('Order was modified by another screen.');
  }

  let tableId: string | null = null;
  if (input.type === 'DINE_IN' && input.tableNumber != null) {
    const table = await ctx.db.diningTable.findUnique({
      where: { tableNumber: input.tableNumber },
    });
    if (!table || !table.isActive) {
      throw new ValidationError(`Table ${input.tableNumber} is not available`);
    }
    tableId = table.id;
  }

  const { preparedLines, totals, promoCode, discountLabel } = await preparePosLinesAndTotals(
    ctx,
    input,
    settings,
  );
  const printConfig = parsePrintConfig((settings as { printConfig?: unknown }).printConfig);

  const prevSnapshots: PrintJobLineSnapshot[] = existing.lines
    .filter((l) => l.status !== 'CANCELLED')
    .map((l) =>
      PrintJobLineSnapshotSchema.parse({
        menuItemId: l.menuItemId ?? null,
        qty: l.qty,
        name: l.itemNameSnapshot ?? l.menuItemId ?? 'Item',
        modifiers: Array.isArray(l.selectedModifiers) ? (l.selectedModifiers as string[]) : [],
        allergens: Array.isArray(l.allergensSnapshot) ? l.allergensSnapshot : [],
        kitchenNote: l.kitchenNote ?? null,
        prepStation: l.prepStation ?? 'WOK',
        unitPriceMinor: l.unitPriceMinor ?? 0,
        deltaType: 'ADD',
      }),
    );
  const nextSnapshots: PrintJobLineSnapshot[] = preparedLines.map((l) =>
    PrintJobLineSnapshotSchema.parse({
      menuItemId: l.menuItemId,
      qty: l.qty,
      name: l.itemNameSnapshot,
      modifiers: l.selectedModifiers,
      allergens: l.allergensSnapshot ?? [],
      kitchenNote: l.kitchenNote,
      prepStation: l.prepStation ?? 'WOK',
      unitPriceMinor: l.unitPriceMinor,
      deltaType: 'ADD',
    }),
  );
  const kotDelta = computeKotLineDelta(prevSnapshots, nextSnapshots);

  const prevSig = lineSignature(
    existing.lines.map((l) => ({
      menuItemId: l.menuItemId,
      qty: l.qty,
      selectedModifiers: Array.isArray(l.selectedModifiers) ? (l.selectedModifiers as string[]) : [],
      kitchenNote: l.kitchenNote,
    })),
  );
  const nextSig = lineSignature(
    preparedLines.map((l) => ({
      menuItemId: l.menuItemId,
      qty: l.qty,
      selectedModifiers: l.selectedModifiers,
      kitchenNote: l.kitchenNote,
    })),
  );

  const itemsChanged = prevSig !== nextSig;
  const shouldRequeue =
    itemsChanged && ['PREPARING', 'READY', 'SERVED', 'COLLECTED'].includes(existing.status);

  const updated = await ctx.db.$transaction(async (tx) => {
    const nextStatus = shouldRequeue ? 'RECEIVED' : existing.status;

    let nextSessionId = existing.tableSessionId;
    let nextReservationId = existing.reservationId;
    if (tableId && tableId !== existing.tableId) {
      let openSession = await tx.tableSession.findFirst({
        where: { tableId, status: 'OPEN' },
      });
      if (!openSession) {
        openSession = await tx.tableSession.create({
          data: { tableId, status: 'OPEN' },
        });
        await tx.diningTable.update({
          where: { id: tableId },
          data: { status: 'OCCUPIED' },
        });
      }
      nextSessionId = openSession.id;
      nextReservationId = openSession.reservationId ?? null;
    } else if (!tableId) {
      nextSessionId = null;
    }

    const orderUpdate = await tx.order.updateMany({
      where: { id: orderId, version: existing.version },
      data: {
        type: input.type,
        tableId,
        tableSessionId: nextSessionId,
        reservationId: nextReservationId,
        guestName: input.guestName?.trim() || existing.guestName,
        promoCode,
        discountLabel,
        serviceChargeBp: input.serviceChargeBp,
        subtotalMinor: totals.subtotalMinor,
        discountMinor: totals.discountMinor,
        netMinor: totals.netMinor,
        serviceMinor: totals.serviceMinor,
        vatMinor: totals.vatMinor,
        totalMinor: totals.totalMinor,
        status: nextStatus,
        isUpdated: shouldRequeue ? true : existing.isUpdated,
        version: existing.version + 1,
      },
    });
    if (orderUpdate.count === 0) {
      throw new ConflictError('Order was modified concurrently.');
    }

    await tx.orderLine.deleteMany({ where: { orderId } });
    await tx.orderLine.createMany({
      data: preparedLines.map((l) => ({
        orderId,
        ...l,
        status: 'RECEIVED',
        isUpdatedLine: shouldRequeue,
        printedQty: printConfig.autoPrintKotOnOrder ? l.qty : 0,
      })),
    });

    if (shouldRequeue) {
      await tx.orderStatusEvent.create({
        data: {
          orderId,
          fromStatus: existing.status,
          toStatus: 'RECEIVED',
          staffId: ctx.user?.id ?? null,
          reason: 'Order edited after send to kitchen',
        },
      });
    }

    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: STAFF_ORDER_INCLUDE,
    });
  });

  const serialized = serializeOrder(updated);
  realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_UPDATED', serialized);
  realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_UPDATED', {
    orderId: serialized.id,
    orderNumber: serialized.orderNumber,
  });

  if (printConfig.autoPrintKotOnOrder) {
    const orderMeta = {
      orderId: serialized.id,
      orderNumber: serialized.orderNumber,
      tableNumber: serialized.tableNumber,
      orderType: serialized.type,
      orderSource: serialized.source,
      waiterName: ctx.user?.name ?? null,
      guestName: serialized.guestInitial,
    };
    if (kotDelta.added.length > 0) {
      await enqueueKotJobsForOrder(ctx, orderMeta, kotDelta.added, 'ADDON', printConfig);
    }
    if (kotDelta.voided.length > 0) {
      await enqueueKotJobsForOrder(ctx, orderMeta, kotDelta.voided, 'VOID', printConfig);
    }
  }

  return serialized;
}

export async function listHeldTickets(ctx: RequestContext): Promise<HeldTicketsListResponse> {
  const held = await ctx.db.heldTicket.findMany({
    orderBy: { heldAt: 'desc' },
  });
  return HeldTicketsListResponseSchema.parse({
    held: held.map((h) => ({
      id: h.id,
      label: h.label,
      payload: (h.payload ?? {}) as Record<string, unknown>,
      heldAt: h.heldAt.toISOString(),
    })),
  });
}

export async function createHeldTicket(
  ctx: RequestContext,
  input: CreateHeldTicketRequest,
): Promise<HeldTicket> {
  const created = await ctx.db.heldTicket.create({
    data: {
      label: input.label,
      payload: input.payload as object,
      staffId: ctx.user?.id ?? null,
    },
  });
  return HeldTicketSchema.parse({
    id: created.id,
    label: created.label,
    payload: (created.payload ?? {}) as Record<string, unknown>,
    heldAt: created.heldAt.toISOString(),
  });
}

export async function deleteHeldTicket(ctx: RequestContext, id: string): Promise<void> {
  await ctx.db.heldTicket.delete({ where: { id } }).catch(() => {
    throw new NotFoundError('Held ticket not found');
  });
}

export async function approvePendingOrder(
  ctx: RequestContext,
  orderId: string,
): Promise<StaffOrderView> {
  const [existing, settings] = await Promise.all([
    ctx.db.order.findUnique({
      where: { id: orderId },
      include: STAFF_ORDER_INCLUDE,
    }),
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
  ]);

  if (!existing) throw new NotFoundError('Order not found');
  if (!existing.requiresApproval) {
    throw new ConflictError('Order is already approved');
  }
  if (existing.status !== 'RECEIVED') {
    throw new ConflictError(`Cannot approve order in status ${existing.status}`);
  }

  const printConfig = parsePrintConfig(
    (settings as { printConfig?: unknown } | null)?.printConfig,
  );
  const shouldPrintKot =
    printConfig.autoPrintKotOnOrder || printConfig.autoPrintOnlineOrders;
  const now = new Date();
  let openedNewSession = false;

  const updated = await ctx.db.$transaction(async (tx) => {
    let tableSessionId = existing.tableSessionId;
    if (existing.tableId && !tableSessionId) {
      let openSession = await tx.tableSession.findFirst({
        where: { tableId: existing.tableId, status: 'OPEN' },
      });
      if (!openSession) {
        openSession = await tx.tableSession.create({
          data: { tableId: existing.tableId, status: 'OPEN' },
        });
        await tx.diningTable.update({
          where: { id: existing.tableId },
          data: { status: 'OCCUPIED' },
        });
        openedNewSession = true;
      }
      tableSessionId = openSession.id;
    }

    await tx.order.update({
      where: { id: orderId },
      data: {
        requiresApproval: false,
        approvedAt: now,
        approvedById: ctx.user?.id ?? null,
        tableSessionId,
        version: { increment: 1 },
      },
    });

    if (shouldPrintKot) {
      for (const line of existing.lines) {
        await tx.orderLine.update({
          where: { id: line.id },
          data: { printedQty: line.qty },
        });
      }
    }

    await tx.orderStatusEvent.create({
      data: {
        orderId,
        fromStatus: 'RECEIVED',
        toStatus: 'RECEIVED',
        staffId: ctx.user?.id ?? null,
        reason: 'Approved at counter',
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'ORDER_APPROVED',
        entityType: 'Order',
        entityId: orderId,
        ip: ctx.ip,
        details: {
          orderNumber: existing.orderNumber,
          source: existing.source,
          geoWarning: existing.geoWarning ?? null,
        },
      },
    });

    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: STAFF_ORDER_INCLUDE,
    });
  });

  const serialized = serializeOrder(updated);

  realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_CREATED', serialized);
  realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_CREATED', {
    orderId: serialized.id,
    orderNumber: serialized.orderNumber,
  });
  realtimeBus.publish(ctx.tenant.id, 'pos', 'ORDER_UPDATED', serialized);
  if (openedNewSession && existing.tableId) {
    realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_SEATED', {
      tableId: existing.tableId,
      orderId: serialized.id,
    });
    realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
  }

  if (shouldPrintKot) {
    const snapshots: PrintJobLineSnapshot[] = updated.lines.map((l) =>
      PrintJobLineSnapshotSchema.parse({
        menuItemId: l.menuItemId,
        qty: l.qty,
        name: l.itemNameSnapshot,
        modifiers: Array.isArray(l.selectedModifiers) ? (l.selectedModifiers as string[]) : [],
        allergens: l.allergensSnapshot,
        kitchenNote: l.kitchenNote,
        prepStation: l.prepStation,
        unitPriceMinor: l.unitPriceMinor,
        deltaType: 'ADD',
      }),
    );
    await enqueueKotJobsForOrder(
      ctx,
      {
        orderId: serialized.id,
        orderNumber: serialized.orderNumber,
        tableNumber: serialized.tableNumber,
        orderType: serialized.type,
        orderSource: serialized.source,
        waiterName:
          serialized.source === 'QR'
            ? `Table QR (Approved by ${ctx.user?.name ?? 'Counter'})`
            : `Online (Approved by ${ctx.user?.name ?? 'Counter'})`,
        guestName: serialized.guestInitial,
      },
      snapshots,
      'NEW',
      printConfig,
    );
  }

  return serialized;
}

export async function rejectPendingOrder(
  ctx: RequestContext,
  orderId: string,
  reason: string,
): Promise<StaffOrderView> {
  const existing = await ctx.db.order.findUnique({
    where: { id: orderId },
    include: STAFF_ORDER_INCLUDE,
  });

  if (!existing) throw new NotFoundError('Order not found');
  if (!existing.requiresApproval) {
    throw new ConflictError('Only unapproved pending orders can be rejected directly');
  }
  if (existing.status !== 'RECEIVED') {
    throw new ConflictError(`Cannot reject order in status ${existing.status}`);
  }

  const now = new Date();
  const cleanReason = reason.trim() || 'Rejected at counter';

  const updated = await ctx.db.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: 'CANCELLED',
        requiresApproval: false,
        cancelledAt: now,
        cancelReason: cleanReason,
        version: { increment: 1 },
      },
    });

    await tx.orderStatusEvent.create({
      data: {
        orderId,
        fromStatus: 'RECEIVED',
        toStatus: 'CANCELLED',
        staffId: ctx.user?.id ?? null,
        reason: cleanReason,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'ORDER_REJECTED',
        entityType: 'Order',
        entityId: orderId,
        ip: ctx.ip,
        details: {
          orderNumber: existing.orderNumber,
          source: existing.source,
          reason: cleanReason,
          geoWarning: existing.geoWarning ?? null,
        },
      },
    });

    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: STAFF_ORDER_INCLUDE,
    });
  });

  const serialized = serializeOrder(updated);
  realtimeBus.publish(ctx.tenant.id, 'pos', 'ORDER_CANCELLED', serialized);
  return serialized;
}
