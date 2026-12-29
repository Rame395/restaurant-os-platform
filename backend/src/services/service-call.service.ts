import type {
  ActiveServiceCallsResponse,
  CreateServiceCallRequest,
  CreateServiceCallResponse,
  ServiceCallView,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import { verifyTableQrToken } from '../lib/qr-token.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';

const DEDUPE_COOLDOWN_MS = 60_000;

function serializeServiceCall(row: {
  id: string;
  tableNumber: number;
  reason: ServiceCallView['reason'];
  note: string | null;
  status: ServiceCallView['status'];
  acknowledgedByName: string | null;
  createdAt: Date;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
}): ServiceCallView {
  return {
    id: row.id,
    tableNumber: row.tableNumber,
    reason: row.reason,
    note: row.note,
    status: row.status,
    acknowledgedByName: row.acknowledgedByName,
    createdAt: row.createdAt.toISOString(),
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

function publishServiceCallEvent(
  tenantId: string,
  type: 'SERVICE_CALL_CREATED' | 'SERVICE_CALL_UPDATED',
  view: ServiceCallView,
): void {
  realtimeBus.publish(tenantId, 'floor', type, view);
  realtimeBus.publish(tenantId, 'pos', type, view);
}

export async function createServiceCall(
  ctx: RequestContext,
  input: CreateServiceCallRequest,
  now = new Date(),
): Promise<CreateServiceCallResponse> {
  if (ctx.db.featureFlags?.findUnique) {
    const flags = await ctx.db.featureFlags.findUnique({ where: { id: 'default' } });
    if (flags && flags.serviceCalls === false) {
      throw new ForbiddenError('Call Staff bell is disabled for this restaurant');
    }
  }

  const table = await ctx.db.diningTable.findUnique({
    where: { tableNumber: input.tableNumber },
    select: { id: true, tableNumber: true, isActive: true },
  });

  if (!table || !table.isActive) {
    throw new NotFoundError(`Table ${input.tableNumber} is not available`);
  }

  if (input.qrSig) {
    const valid = verifyTableQrToken(ctx.tenant.id, input.tableNumber, input.qrSig);
    if (!valid) {
      throw new ForbiddenError('Invalid table QR code');
    }
  } else if (loadEnv().NODE_ENV === 'production') {
    const openSession = await ctx.db.tableSession.findFirst({
      where: { tableId: table.id, status: 'OPEN' },
      select: { id: true },
    });
    if (!openSession) {
      throw new ForbiddenError('Scan the QR code on your table to call staff');
    }
  }

  const cooldownStart = new Date(now.getTime() - DEDUPE_COOLDOWN_MS);
  const existing = await ctx.db.serviceCall.findFirst({
    where: {
      tableNumber: input.tableNumber,
      status: { in: ['OPEN', 'ACKNOWLEDGED'] },
      OR: [{ reason: input.reason }, { createdAt: { gte: cooldownStart } }],
    },
    orderBy: { createdAt: 'desc' },
  });

  if (existing) {
    return {
      call: serializeServiceCall(existing),
      deduplicated: true,
    };
  }

  const created = await ctx.db.serviceCall.create({
    data: {
      tableId: table.id,
      tableNumber: table.tableNumber,
      reason: input.reason,
      note: input.note?.trim() || null,
      status: 'OPEN',
    },
  });

  const view = serializeServiceCall(created);
  publishServiceCallEvent(ctx.tenant.id, 'SERVICE_CALL_CREATED', view);

  return {
    call: view,
    deduplicated: false,
  };
}

export async function getPublicServiceCallStatus(
  ctx: RequestContext,
  id: string,
): Promise<{ call: ServiceCallView }> {
  const row = await ctx.db.serviceCall.findUnique({ where: { id } });
  if (!row) {
    throw new NotFoundError('Service call not found');
  }
  return { call: serializeServiceCall(row) };
}

export async function listActiveServiceCalls(
  ctx: RequestContext,
): Promise<ActiveServiceCallsResponse> {
  const rows = await ctx.db.serviceCall.findMany({
    where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
    orderBy: { createdAt: 'asc' },
  });
  return { calls: rows.map(serializeServiceCall) };
}

export async function acknowledgeServiceCall(
  ctx: RequestContext,
  id: string,
): Promise<{ call: ServiceCallView }> {
  const existing = await ctx.db.serviceCall.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Service call not found');
  }
  if (existing.status === 'RESOLVED') {
    throw new ConflictError('Service call is already resolved');
  }
  if (existing.status === 'ACKNOWLEDGED') {
    return { call: serializeServiceCall(existing) };
  }

  const now = new Date();
  const updated = await ctx.db.$transaction(async (tx) => {
    const row = await tx.serviceCall.update({
      where: { id },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedById: ctx.user?.id ?? null,
        acknowledgedByName: ctx.user?.name ?? null,
        acknowledgedAt: now,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'SERVICE_CALL_ACKNOWLEDGED',
        entityType: 'ServiceCall',
        entityId: row.id,
        ip: ctx.ip,
        details: { tableNumber: row.tableNumber, reason: row.reason },
      },
    });
    return row;
  });

  const view = serializeServiceCall(updated);
  publishServiceCallEvent(ctx.tenant.id, 'SERVICE_CALL_UPDATED', view);
  return { call: view };
}

export async function resolveServiceCall(
  ctx: RequestContext,
  id: string,
): Promise<{ call: ServiceCallView }> {
  const existing = await ctx.db.serviceCall.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Service call not found');
  }
  if (existing.status === 'RESOLVED') {
    return { call: serializeServiceCall(existing) };
  }

  const now = new Date();
  const updated = await ctx.db.$transaction(async (tx) => {
    const row = await tx.serviceCall.update({
      where: { id },
      data: {
        status: 'RESOLVED',
        resolvedById: ctx.user?.id ?? null,
        resolvedAt: now,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'SERVICE_CALL_RESOLVED',
        entityType: 'ServiceCall',
        entityId: row.id,
        ip: ctx.ip,
        details: { tableNumber: row.tableNumber, reason: row.reason },
      },
    });
    return row;
  });

  const view = serializeServiceCall(updated);
  publishServiceCallEvent(ctx.tenant.id, 'SERVICE_CALL_UPDATED', view);
  return { call: view };
}
