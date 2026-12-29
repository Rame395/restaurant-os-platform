import {
  PrintJobLineSnapshotSchema,
  type CancelOrderRequest,
  type OrderLineStatus,
  type OrderStatus,
  type PrintJobLineSnapshot,
  type TransitionOrderRequest,
} from '@shabankyo/shared';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';
import { verifySecret } from './auth.service.js';
import { enqueueKotJobsForOrder, parsePrintConfig } from './print.service.js';

export const ALLOWED_FORWARD: Record<OrderStatus, readonly OrderStatus[]> = {
  RECEIVED: ['PREPARING'],
  PREPARING: ['READY'],
  READY: ['SERVED', 'COLLECTED', 'COMPLETED'],
  SERVED: ['COMPLETED'],
  COLLECTED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  VOIDED: [],
};

export const ALLOWED_UNDO: Partial<Record<OrderStatus, OrderStatus>> = {
  PREPARING: 'RECEIVED',
  READY: 'PREPARING',
  SERVED: 'READY',
  COLLECTED: 'READY',
  COMPLETED: 'READY',
};

export const CANCELLABLE_FROM: readonly OrderStatus[] = ['RECEIVED', 'PREPARING'];

export function assertValidOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
  opts: { isUndo?: boolean } = {},
): void {
  if (opts.isUndo) {
    const expectedPrev = ALLOWED_UNDO[from];
    if (!expectedPrev || expectedPrev !== to) {
      throw new ValidationError(`Cannot undo order from ${from} to ${to}`);
    }
    return;
  }

  const allowed = ALLOWED_FORWARD[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ValidationError(`Invalid order status transition from ${from} to ${to}`);
  }
}

export async function transitionOrderStatus(
  ctx: RequestContext,
  orderId: string,
  input: TransitionOrderRequest,
): Promise<{ id: string; status: OrderStatus; version: number }> {
  const order = await ctx.db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new NotFoundError('Order not found');

  if (input.expectedVersion !== undefined && order.version !== input.expectedVersion) {
    throw new ConflictError('Order was modified by another screen. Refreshing latest state.');
  }

  assertValidOrderTransition(order.status, input.targetStatus, { isUndo: input.isUndo });

  const now = new Date();
  const nextVersion = order.version + 1;

  await ctx.db.$transaction(async (tx) => {
    const data: Record<string, unknown> = {
      status: input.targetStatus,
      version: nextVersion,
    };

    if (!input.isUndo) {
      if (input.targetStatus === 'PREPARING') {
        data.preparingAt = order.preparingAt ?? now;
        data.isUpdated = false;
      } else if (input.targetStatus === 'READY') {
        data.readyAt = order.readyAt ?? now;
        data.isUpdated = false;
      } else if (input.targetStatus === 'SERVED' || input.targetStatus === 'COLLECTED') {
        data.servedAt = order.servedAt ?? now;
        data.isUpdated = false;
      } else if (input.targetStatus === 'COMPLETED') {
        data.completedAt = now;
        data.readyAt = order.readyAt ?? now;
        data.servedAt = order.servedAt ?? now;
        data.isUpdated = false;
      }
    }

    const updated = await tx.order.updateMany({
      where: { id: orderId, version: order.version },
      data,
    });
    if (updated.count === 0) {
      throw new ConflictError('Order was modified concurrently by another screen.');
    }

    if (!input.isUndo) {
      if (input.targetStatus === 'PREPARING') {
        await tx.orderLine.updateMany({
          where: { orderId, status: 'RECEIVED' },
          data: { status: 'PREPARING', isUpdatedLine: false },
        });
      } else if (input.targetStatus === 'READY') {
        await tx.orderLine.updateMany({
          where: { orderId, status: { in: ['RECEIVED', 'PREPARING'] } },
          data: { status: 'READY', isUpdatedLine: false },
        });
      } else if (
        input.targetStatus === 'SERVED' ||
        input.targetStatus === 'COLLECTED' ||
        input.targetStatus === 'COMPLETED'
      ) {
        await tx.orderLine.updateMany({
          where: { orderId, status: { not: 'CANCELLED' } },
          data: { status: 'SERVED', isUpdatedLine: false },
        });
      }
    }

    await tx.orderStatusEvent.create({
      data: {
        orderId,
        fromStatus: order.status,
        toStatus: input.targetStatus,
        staffId: ctx.user?.id ?? null,
        reason: input.reason ?? (input.isUndo ? 'Kitchen undo' : null),
      },
    });

    if (input.isUndo) {
      await tx.auditLog.create({
        data: {
          actorId: ctx.user?.id ?? null,
          actorEmail: ctx.user?.email ?? null,
          action: 'ORDER_STATUS_UNDO',
          entityType: 'Order',
          entityId: orderId,
          ip: ctx.ip,
          details: {
            orderNumber: order.orderNumber,
            fromStatus: order.status,
            toStatus: input.targetStatus,
          },
        },
      });
    }
  });

  const payload = {
    orderId,
    orderNumber: order.orderNumber,
    fromStatus: order.status,
    toStatus: input.targetStatus,
    version: nextVersion,
  };
  realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_STATUS_CHANGED', payload);
  realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_STATUS_CHANGED', payload);

  return { id: orderId, status: input.targetStatus, version: nextVersion };
}

export async function cancelOrVoidOrder(
  ctx: RequestContext,
  orderId: string,
  input: CancelOrderRequest,
): Promise<{ id: string; status: OrderStatus; version: number }> {
  const order = await ctx.db.order.findUnique({
    where: { id: orderId },
    include: {
      table: { select: { tableNumber: true } },
      lines: true,
    },
  });
  if (!order) throw new NotFoundError('Order not found');

  if (input.expectedVersion !== undefined && order.version !== input.expectedVersion) {
    throw new ConflictError('Order was modified by another screen.');
  }
  if (!CANCELLABLE_FROM.includes(order.status)) {
    throw new ValidationError(`Cannot ${input.targetStatus.toLowerCase()} an order in ${order.status} status`);
  }

  // Verify manager or owner PIN on the server
  const managers = await ctx.db.staffUser.findMany({
    where: { active: true, role: { in: ['OWNER', 'MANAGER'] } },
  });
  let authorizedManager: { id: string; email: string } | null = null;
  for (const m of managers) {
    if (await verifySecret(m.pinHash, input.managerPin)) {
      authorizedManager = { id: m.id, email: m.email };
      break;
    }
  }
  if (!authorizedManager) {
    throw new ForbiddenError('Valid Manager or Owner PIN is required');
  }

  const nextVersion = order.version + 1;
  const now = new Date();

  await ctx.db.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: { id: orderId, version: order.version },
      data: {
        status: input.targetStatus,
        cancelledAt: now,
        cancelReason: input.reason.trim(),
        version: nextVersion,
      },
    });
    if (updated.count === 0) {
      throw new ConflictError('Order was modified concurrently.');
    }

    await tx.orderLine.updateMany({
      where: { orderId },
      data: { status: 'CANCELLED' },
    });

    await tx.orderStatusEvent.create({
      data: {
        orderId,
        fromStatus: order.status,
        toStatus: input.targetStatus,
        staffId: ctx.user?.id ?? authorizedManager.id,
        reason: input.reason.trim(),
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? authorizedManager.id,
        actorEmail: ctx.user?.email ?? authorizedManager.email,
        action: `ORDER_${input.targetStatus}`,
        entityType: 'Order',
        entityId: orderId,
        ip: ctx.ip,
        details: {
          orderNumber: order.orderNumber,
          reason: input.reason.trim(),
          approvedById: authorizedManager.id,
        },
      },
    });
  });

  const payload = { orderId, orderNumber: order.orderNumber, toStatus: input.targetStatus };
  realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_CANCELLED', payload);
  realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_CANCELLED', payload);

  const activeLines = (order.lines ?? []).filter((l) => l.status !== 'CANCELLED');
  if (activeLines.length > 0 && ctx.db.settings) {
    const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
    const printConfig = parsePrintConfig(settings?.printConfig);
    if (printConfig.autoPrintKotOnOrder) {
      const voidSnapshots: PrintJobLineSnapshot[] = activeLines.map((l) =>
        PrintJobLineSnapshotSchema.parse({
          menuItemId: l.menuItemId,
          qty: l.qty,
          name: l.itemNameSnapshot,
          modifiers: Array.isArray(l.selectedModifiers) ? (l.selectedModifiers as string[]) : [],
          allergens: l.allergensSnapshot,
          kitchenNote: l.kitchenNote,
          prepStation: l.prepStation,
          unitPriceMinor: l.unitPriceMinor,
          deltaType: 'VOID',
        }),
      );
      await enqueueKotJobsForOrder(
        ctx,
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          tableNumber: order.table?.tableNumber ?? null,
          orderType: order.type,
          orderSource: order.source,
          waiterName: ctx.user?.name ?? authorizedManager.email,
          guestName: order.guestName,
        },
        voidSnapshots,
        'VOID',
        printConfig,
      );
    }
  }

  return { id: orderId, status: input.targetStatus, version: nextVersion };
}

export async function updateOrderLineStatus(
  ctx: RequestContext,
  orderId: string,
  lineId: string,
  status: OrderLineStatus,
): Promise<{ id: string; status: OrderLineStatus }> {
  const line = await ctx.db.orderLine.findFirst({
    where: { id: lineId, orderId },
  });
  if (!line) throw new NotFoundError('Order line not found');

  await ctx.db.$transaction([
    ctx.db.orderLine.update({
      where: { id: lineId },
      data: { status },
    }),
    ctx.db.order.update({
      where: { id: orderId },
      data: { version: { increment: 1 } },
    }),
  ]);

  realtimeBus.publish(ctx.tenant.id, 'kitchen', 'ORDER_LINE_UPDATED', {
    orderId,
    lineId,
    status,
  });
  realtimeBus.publish(ctx.tenant.id, 'display', 'ORDER_LINE_UPDATED', {
    orderId,
    status,
  });

  return { id: lineId, status };
}
