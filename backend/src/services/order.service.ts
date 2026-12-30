import { randomBytes } from 'node:crypto';
import {
  calculateTotalsMinor,
  CreateOnlineOrderResponseSchema,
  OrderTrackResponseSchema,
  PrintJobLineSnapshotSchema,
  QrOrderGuardConfigSchema,
  resolveMenuItemPricing,
  type CreateOnlineOrderRequest,
  type CreateOnlineOrderResponse,
  type OrderTrackResponse,
  type PrintJobLineSnapshot,
} from '@shabankyo/shared';
import { ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
import { evaluateQrOrderGeoGuard } from '../lib/geo.js';
import { verifyTableQrToken } from '../lib/qr-token.js';
import { decrementStockForOrder } from '../lib/stock.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';
import { validatePromo } from './offers.service.js';
import { enqueueKotJobsForOrder, parsePrintConfig } from './print.service.js';

function formatGuestInitial(name: string | null): string | null {
  if (!name) return null;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const first = parts[0]!;
  const second = parts[1];
  return second ? `${first} ${second[0]!.toUpperCase()}.` : first;
}

export async function createOnlineOrder(
  ctx: RequestContext,
  input: CreateOnlineOrderRequest,
): Promise<CreateOnlineOrderResponse> {
  const [flags, settings] = await Promise.all([
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
  ]);

  if (!flags?.onlineOrdering) {
    throw new ForbiddenError('Online ordering is currently disabled');
  }
  if (!settings) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }

  const guard = QrOrderGuardConfigSchema.parse(
    (settings as { qrOrderGuardConfig?: unknown }).qrOrderGuardConfig ?? {},
  );

  // Resolve table if Dine-In with tableNumber (and verify QR signature & anti-fake rules when provided)
  let resolvedTableId: string | null = null;
  let orderSource: 'ONLINE' | 'QR' = 'ONLINE';
  if (input.type === 'DINE_IN' && input.tableNumber != null) {
    if (input.qrSig) {
      if (!verifyTableQrToken(ctx.tenant.id, input.tableNumber, input.qrSig)) {
        throw new ForbiddenError('Invalid table QR signature');
      }
      orderSource = 'QR';
    }
    const table = await ctx.db.diningTable.findUnique({
      where: { tableNumber: input.tableNumber },
    });
    if (!table || !table.isActive) {
      throw new ValidationError(`Table ${input.tableNumber} is not available`);
    }
    resolvedTableId = table.id;

    if (guard.requireSeatedTableForQr && ctx.db.tableSession?.findFirst) {
      const openSession = await ctx.db.tableSession.findFirst({
        where: { tableId: resolvedTableId, status: 'OPEN' },
      });
      if (!openSession) {
        throw new ForbiddenError(
          'Table is not open yet — please ask a staff member to seat your table before ordering.',
        );
      }
    }

    if (guard.requireDailyTableCode && guard.dailyTableCode.trim()) {
      const expectedCode = guard.dailyTableCode.trim().toUpperCase();
      const providedCode = (input.tableCode ?? '').trim().toUpperCase();
      if (providedCode !== expectedCode) {
        throw new ForbiddenError(
          'Invalid table ordering code — please check today’s code with your server.',
        );
      }
    }

    if (guard.maxPendingQrOrdersPerTable > 0 && ctx.db.order?.count) {
      const pendingCount = await ctx.db.order.count({
        where: {
          tableId: resolvedTableId,
          requiresApproval: true,
          status: 'RECEIVED',
        },
      });
      if (pendingCount >= guard.maxPendingQrOrdersPerTable) {
        throw new ForbiddenError(
          'This table already has pending orders awaiting counter confirmation.',
        );
      }
    }
  }

  const geoResult = evaluateQrOrderGeoGuard({
    orderType: input.type,
    guard,
    guestLat: input.guestLat,
    guestLng: input.guestLng,
    clientIp: ctx.ip ?? '',
  });
  if (geoResult.blockedMessage) {
    throw new ForbiddenError(geoResult.blockedMessage);
  }

  // Fetch all referenced menu items and their valid modifier options
  const requestedItemIds = Array.from(new Set(input.lines.map((l) => l.menuItemId)));
  const dbItems = await ctx.db.menuItem.findMany({
    where: { id: { in: requestedItemIds } },
    include: {
      modifierGroups: {
        orderBy: { sortOrder: 'asc' },
        include: {
          modifierGroup: {
            include: {
              options: {
                orderBy: { sortOrder: 'asc' },
              },
            },
          },
        },
      },
    },
  });

  const itemMap = new Map(dbItems.map((i) => [i.id, i]));

  const preparedLines = input.lines.map((line) => {
    const item = itemMap.get(line.menuItemId);
    if (!item) {
      throw new ValidationError(`Menu item "${line.menuItemId}" not found`);
    }
    if (!item.isAvailable) {
      throw new ValidationError(`"${item.name}" is currently unavailable`);
    }

    const validOptionsById = new Map<
      string,
      { groupKey: string; label: string; priceMinor: number }
    >();
    const defaultOptionsByGroup = new Map<
      string,
      { id: string; groupKey: string; label: string; priceMinor: number }
    >();

    for (const link of item.modifierGroups) {
      const group = link.modifierGroup;
      for (const opt of group.options) {
        validOptionsById.set(opt.id, {
          groupKey: group.key,
          label: opt.label,
          priceMinor: opt.priceMinor,
        });
        if (opt.isDefault && !defaultOptionsByGroup.has(group.key)) {
          defaultOptionsByGroup.set(group.key, {
            id: opt.id,
            groupKey: group.key,
            label: opt.label,
            priceMinor: opt.priceMinor,
          });
        }
      }
    }

    const chosenOptionIds = new Set<string>();
    const chosenDetails: Array<{ groupKey: string; label: string; priceMinor: number }> = [];

    for (const optId of line.selectedOptionIds) {
      const opt = validOptionsById.get(optId);
      if (!opt) {
        throw new ValidationError(
          `Invalid modifier option "${optId}" for "${item.name}"`,
        );
      }
      if (!chosenOptionIds.has(optId)) {
        chosenOptionIds.add(optId);
        chosenDetails.push(opt);
      }
    }

    // Ensure required modifier groups have at least their default if caller omitted one
    for (const link of item.modifierGroups) {
      const group = link.modifierGroup;
      if (group.required && !chosenDetails.some((d) => d.groupKey === group.key)) {
        const def = defaultOptionsByGroup.get(group.key);
        if (def) {
          chosenDetails.push({
            groupKey: def.groupKey,
            label: def.label,
            priceMinor: def.priceMinor,
          });
        }
      }
    }

    const modifierExtraMinor = chosenDetails.reduce((s, d) => s + d.priceMinor, 0);
    const isAskPrice = item.priceMinor === null;
    const baseMinor = isAskPrice ? 0 : (resolveMenuItemPricing(item).effectivePriceMinor ?? 0);
    const unitPriceMinor = isAskPrice ? 0 : baseMinor + modifierExtraMinor;

    const modifierLabels = chosenDetails.map((d) => {
      if (d.groupKey === 'base' && d.priceMinor > 0) {
        return `+ ${d.label}`;
      }
      return d.label;
    });

    return {
      menuItemId: item.id,
      itemNameSnapshot: item.name,
      unitPriceMinor,
      qty: line.qty,
      isAskPrice,
      selectedModifiers: modifierLabels,
      allergensSnapshot: item.allergens,
      kitchenNote: line.kitchenNote?.trim() || null,
      prepStation: item.prepStation,
    };
  });

  const subtotalOnly = calculateTotalsMinor(
    preparedLines.map((l) => ({ unitPriceMinor: l.unitPriceMinor, qty: l.qty })),
    { vatRateBp: settings.vatRateBp, pricesIncludeVat: settings.pricesIncludeVat },
  );

  let promoPercentOff = 0;
  let promoAmountOffMinor = 0;
  let appliedPromoCode: string | null = null;

  if (input.promoCode && input.promoCode.trim()) {
    const promoResult = await validatePromo(ctx, {
      code: input.promoCode,
      subtotalMinor: subtotalOnly.subtotalMinor,
    });
    if (!promoResult.valid) {
      throw new ValidationError(promoResult.reason || 'Invalid promo code');
    }
    promoPercentOff = promoResult.percentOff;
    promoAmountOffMinor = promoResult.amountOffMinor;
    appliedPromoCode = promoResult.code;
  }

  const totals = calculateTotalsMinor(
    preparedLines.map((l) => ({ unitPriceMinor: l.unitPriceMinor, qty: l.qty })),
    {
      promoPercentOff,
      discountFixedMinor: promoAmountOffMinor,
      vatRateBp: settings.vatRateBp,
      pricesIncludeVat: settings.pricesIncludeVat,
    },
  );

  const publicToken = randomBytes(24).toString('hex');
  const now = new Date();
  let openedNewSession = false;
  const printConfig = parsePrintConfig((settings as { printConfig?: unknown }).printConfig);
  const autoAcceptOnlineOrders =
    (settings as { autoAcceptOnlineOrders?: boolean }).autoAcceptOnlineOrders !== false;
  const exceedsUnapprovedCap =
    guard.maxUnapprovedOrderMinor > 0 && totals.totalMinor > guard.maxUnapprovedOrderMinor;
  const requiresApproval =
    !autoAcceptOnlineOrders || exceedsUnapprovedCap || Boolean(geoResult.geoWarning);

  const createdOrder = await ctx.db.$transaction(async (tx) => {
    const auto86Slugs = await decrementStockForOrder(tx, ctx, input.lines, itemMap);

    let tableSessionId: string | null = null;
    if (resolvedTableId) {
      let openSession = await tx.tableSession.findFirst({
        where: { tableId: resolvedTableId, status: 'OPEN' },
      });
      if (!openSession && !requiresApproval) {
        openSession = await tx.tableSession.create({
          data: { tableId: resolvedTableId, status: 'OPEN' },
        });
        await tx.diningTable.update({
          where: { id: resolvedTableId },
          data: { status: 'OCCUPIED' },
        });
        openedNewSession = true;
      }
      tableSessionId = openSession?.id ?? null;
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
        source: orderSource,
        status: 'RECEIVED',
        tableId: resolvedTableId,
        tableSessionId,
        guestName: input.guestName.trim(),
        guestPhone: input.guestPhone?.trim() || null,
        deliveryAddress: input.type === 'DELIVERY' ? input.deliveryAddress?.trim() || null : null,
        promoCode: appliedPromoCode,
        discountLabel: appliedPromoCode,
        serviceChargeBp: 0,
        subtotalMinor: totals.subtotalMinor,
        discountMinor: totals.discountMinor,
        netMinor: totals.netMinor,
        serviceMinor: totals.serviceMinor,
        vatMinor: totals.vatMinor,
        totalMinor: totals.totalMinor,
        isPaid: false,
        requiresApproval,
        geoDistanceMeters: geoResult.distanceMeters,
        geoWarning: geoResult.geoWarning,
        receivedAt: now,
        lines: {
          create: preparedLines.map((l) => ({
            menuItemId: l.menuItemId,
            itemNameSnapshot: l.itemNameSnapshot,
            unitPriceMinor: l.unitPriceMinor,
            qty: l.qty,
            isAskPrice: l.isAskPrice,
            selectedModifiers: l.selectedModifiers,
            allergensSnapshot: l.allergensSnapshot,
            kitchenNote: l.kitchenNote,
            prepStation: l.prepStation,
            status: 'RECEIVED',
            printedQty: !requiresApproval && printConfig.autoPrintOnlineOrders ? l.qty : 0,
          })),
        },
        statusEvents: {
          create: {
            fromStatus: null,
            toStatus: 'RECEIVED',
            reason: requiresApproval
              ? 'Online/QR order queued for counter approval'
              : 'Online order submitted',
          },
        },
      },
    });

    return { order, auto86Slugs };
  });

  for (const slug of createdOrder.auto86Slugs) {
    realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { slug, isAvailable: false });
  }

  if (requiresApproval) {
    realtimeBus.publish(ctx.tenant.id, 'pos', 'ORDER_PENDING_APPROVAL', {
      orderId: createdOrder.order.id,
      orderNumber: createdOrder.order.orderNumber,
      source: createdOrder.order.source,
      type: createdOrder.order.type,
      geoWarning: geoResult.geoWarning,
    });
    realtimeBus.publish(ctx.tenant.id, 'print', 'ORDER_PENDING_APPROVAL', {
      orderId: createdOrder.order.id,
      orderNumber: createdOrder.order.orderNumber,
    });
  } else {
    realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_CREATED', {
      orderId: createdOrder.order.id,
      orderNumber: createdOrder.order.orderNumber,
      source: createdOrder.order.source,
      type: createdOrder.order.type,
    });
    realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_CREATED', {
      orderId: createdOrder.order.id,
      orderNumber: createdOrder.order.orderNumber,
    });
    if (openedNewSession && resolvedTableId) {
      realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_SEATED', {
        tableId: resolvedTableId,
        orderId: createdOrder.order.id,
      });
      realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
    }

    if (printConfig.autoPrintOnlineOrders) {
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
          orderId: createdOrder.order.id,
          orderNumber: createdOrder.order.orderNumber,
          tableNumber: input.type === 'DINE_IN' ? (input.tableNumber ?? null) : null,
          orderType: createdOrder.order.type,
          orderSource: createdOrder.order.source,
          waiterName: orderSource === 'QR' ? 'Table QR' : 'Online',
          guestName: formatGuestInitial(input.guestName),
        },
        snapshots,
        'NEW',
        printConfig,
      );
    }
  }

  return CreateOnlineOrderResponseSchema.parse({
    orderId: createdOrder.order.id,
    orderNumber: createdOrder.order.orderNumber,
    publicToken: createdOrder.order.publicToken,
    status: createdOrder.order.status,
    requiresApproval,
    subtotalMinor: createdOrder.order.subtotalMinor,
    discountMinor: createdOrder.order.discountMinor,
    discountLabel: createdOrder.order.discountLabel,
    vatMinor: createdOrder.order.vatMinor,
    totalMinor: createdOrder.order.totalMinor,
    createdAt: createdOrder.order.createdAt.toISOString(),
  });
}

export async function trackOrderByToken(
  ctx: RequestContext,
  token: string,
): Promise<OrderTrackResponse> {
  const order = await ctx.db.order.findUnique({
    where: { publicToken: token },
    include: {
      table: { select: { tableNumber: true } },
      lines: { orderBy: { createdAt: 'asc' } },
    },
  });

  if (!order) {
    throw new NotFoundError('Order not found');
  }

  return OrderTrackResponseSchema.parse({
    orderNumber: order.orderNumber,
    status: order.status,
    requiresApproval: (order as { requiresApproval?: boolean }).requiresApproval ?? false,
    type: order.type,
    tableNumber: order.table?.tableNumber ?? null,
    guestInitial: formatGuestInitial(order.guestName),
    receivedAt: order.receivedAt.toISOString(),
    preparingAt: order.preparingAt ? order.preparingAt.toISOString() : null,
    readyAt: order.readyAt ? order.readyAt.toISOString() : null,
    completedAt: order.completedAt ? order.completedAt.toISOString() : null,
    subtotalMinor: order.subtotalMinor,
    discountMinor: order.discountMinor,
    discountLabel: order.discountLabel,
    vatMinor: order.vatMinor,
    totalMinor: order.totalMinor,
    isPaid: order.isPaid,
    lines: order.lines.map((l) => ({
      id: l.id,
      name: l.itemNameSnapshot,
      qty: l.qty,
      unitPriceMinor: l.unitPriceMinor,
      isAskPrice: l.isAskPrice,
      modifiers: Array.isArray(l.selectedModifiers) ? (l.selectedModifiers as string[]) : [],
      allergens: l.allergensSnapshot,
      kitchenNote: l.kitchenNote,
      status: l.status,
    })),
  });
}
