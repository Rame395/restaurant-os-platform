import { createHash, randomBytes } from 'node:crypto';
import {
  CreateDeviceTokenResponseSchema,
  DeviceTokenListResponseSchema,
  DeviceTokenViewSchema,
  DisplayBoardResponseSchema,
  type CreateDeviceTokenRequest,
  type CreateDeviceTokenResponse,
  type DeviceTokenListResponse,
  type DisplayBoardResponse,
} from '@shabankyo/shared';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../lib/errors.js';
import { getNowInTimezone, zonedDateTimeToUtc } from '../lib/timezone.js';
import type { RequestContext } from '../tenant/context.js';

export const DEFAULT_DEV_DISPLAY_TOKEN = 'sbk_disp_dev_shabankyo_hall_0001';

export function hashDeviceToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Exposes strictly the guest's first initial + period (e.g. "Maya Patel" -> "M.").
 * Never exposes full first name, surname, phone, email, or address on public displays.
 */
export function formatFirstNameInitial(name: string | null | undefined): string | null {
  if (!name) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  return `${trimmed[0]!.toUpperCase()}.`;
}

export async function verifyDeviceToken(
  ctx: RequestContext,
  rawToken: string | undefined,
  purpose = 'HALL_DISPLAY',
): Promise<{ id: string; name: string; purpose: string }> {
  if (purpose === 'HALL_DISPLAY') {
    const flags = await ctx.db.featureFlags.findUnique({ where: { id: 'default' } });
    if (!flags?.hallScreen) {
      throw new ForbiddenError('Customer hall display is disabled for this restaurant');
    }
  }

  const trimmed = rawToken?.trim();
  if (!trimmed) {
    throw new UnauthorizedError('Device token is required');
  }

  const tokenHash = hashDeviceToken(trimmed);
  const record = await ctx.db.deviceToken.findUnique({
    where: { tokenHash },
  });

  if (!record || !record.active || record.purpose !== purpose) {
    throw new UnauthorizedError('Invalid or revoked device token');
  }

  const now = new Date();
  if (!record.lastSeenAt || now.getTime() - record.lastSeenAt.getTime() > 60_000) {
    await ctx.db.deviceToken
      .update({
        where: { id: record.id },
        data: { lastSeenAt: now },
      })
      .catch(() => {
        // Non-blocking telemetry update
      });
  }

  return { id: record.id, name: record.name, purpose: record.purpose };
}

/**
 * Aggregates non-PII dish progress counts from order lines.
 */
function countItems(
  lines: ReadonlyArray<{ qty: number; status: string }>,
  forceAllReady: boolean,
): { itemsTotal: number; itemsReady: number } {
  const itemsTotal = lines.reduce((sum, l) => sum + l.qty, 0);
  if (forceAllReady) {
    return { itemsTotal, itemsReady: itemsTotal };
  }
  const itemsReady = lines.reduce(
    (sum, l) => (l.status === 'READY' || l.status === 'SERVED' ? sum + l.qty : sum),
    0,
  );
  return { itemsTotal, itemsReady };
}

export async function getHallDisplayBoard(
  ctx: RequestContext,
  now = new Date(),
): Promise<DisplayBoardResponse> {
  const [settings, offers] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.offer.findMany({
      where: { active: true },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        type: true,
        title: true,
        description: true,
        meta: true,
        promoCode: true,
      },
    }),
  ]);
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const todayYmd = getNowInTimezone(settings.timezone).date;
  const startOfTodayUtc = zonedDateTimeToUtc(todayYmd, '00:00', settings.timezone);

  const orders = await ctx.db.order.findMany({
    where: {
      requiresApproval: false,
      status: { in: ['RECEIVED', 'PREPARING', 'READY'] },
      OR: [{ receivedAt: { gte: startOfTodayUtc } }, { status: { in: ['RECEIVED', 'PREPARING'] } }],
    },
    orderBy: { receivedAt: 'asc' },
    select: {
      id: true,
      orderNumber: true,
      type: true,
      status: true,
      guestName: true,
      receivedAt: true,
      preparingAt: true,
      readyAt: true,
      updatedAt: true,
      table: { select: { tableNumber: true } },
      lines: { select: { qty: true, status: true } },
    },
  });

  const fadeMs = settings.displayFadeMinutes * 60_000;

  const preparing = orders
    .filter((o) => o.status === 'RECEIVED' || o.status === 'PREPARING')
    .sort((a, b) => {
      const aRank = a.status === 'PREPARING' ? 0 : 1;
      const bRank = b.status === 'PREPARING' ? 0 : 1;
      if (aRank !== bRank) return aRank - bRank;
      return a.receivedAt.getTime() - b.receivedAt.getTime();
    })
    .map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      type: o.type,
      tableNumber: o.table?.tableNumber ?? null,
      guestInitial: formatFirstNameInitial(o.guestName),
      status: 'PREPARING' as const,
      stage: o.status === 'PREPARING' ? ('PREPARING' as const) : ('RECEIVED' as const),
      ...countItems(o.lines, false),
      preparingAt: o.preparingAt ? o.preparingAt.toISOString() : null,
      readyAt: null,
      receivedAt: o.receivedAt.toISOString(),
    }));

  const ready = orders
    .filter((o) => {
      if (o.status !== 'READY') return false;
      const readySince = o.readyAt ?? o.updatedAt;
      return now.getTime() - readySince.getTime() <= fadeMs;
    })
    .sort((a, b) => {
      const aTime = (a.readyAt ?? a.updatedAt).getTime();
      const bTime = (b.readyAt ?? b.updatedAt).getTime();
      return bTime - aTime;
    })
    .map((o) => {
      const readyAt = o.readyAt ?? o.updatedAt;
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        type: o.type,
        tableNumber: o.table?.tableNumber ?? null,
        guestInitial: formatFirstNameInitial(o.guestName),
        status: 'READY' as const,
        stage: 'READY' as const,
        ...countItems(o.lines, true),
        preparingAt: o.preparingAt ? o.preparingAt.toISOString() : null,
        readyAt: readyAt.toISOString(),
        receivedAt: o.receivedAt.toISOString(),
      };
    });

  return DisplayBoardResponseSchema.parse({
    restaurant: {
      name: settings.name,
      tagline: settings.tagline,
      timezone: settings.timezone,
    },
    displayFadeMinutes: settings.displayFadeMinutes,
    serverTime: now.toISOString(),
    preparing,
    ready,
    offers,
  });
}

export async function listDeviceTokens(ctx: RequestContext): Promise<DeviceTokenListResponse> {
  const tokens = await ctx.db.deviceToken.findMany({
    orderBy: { createdAt: 'desc' },
  });
  return DeviceTokenListResponseSchema.parse({
    tokens: tokens.map((t) => ({
      id: t.id,
      name: t.name,
      purpose: t.purpose,
      active: t.active,
      lastSeenAt: t.lastSeenAt ? t.lastSeenAt.toISOString() : null,
      createdAt: t.createdAt.toISOString(),
    })),
  });
}

export async function createDeviceToken(
  ctx: RequestContext,
  input: CreateDeviceTokenRequest,
): Promise<CreateDeviceTokenResponse> {
  const rawToken = `sbk_disp_${randomBytes(24).toString('hex')}`;
  const tokenHash = hashDeviceToken(rawToken);

  const created = await ctx.db.$transaction(async (tx) => {
    const token = await tx.deviceToken.create({
      data: {
        name: input.name,
        purpose: input.purpose,
        tokenHash,
        active: true,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'DEVICE_TOKEN_CREATED',
        entityType: 'DeviceToken',
        entityId: token.id,
        ip: ctx.ip,
        details: { name: token.name, purpose: token.purpose },
      },
    });
    return token;
  });

  return CreateDeviceTokenResponseSchema.parse({
    token: DeviceTokenViewSchema.parse({
      id: created.id,
      name: created.name,
      purpose: created.purpose,
      active: created.active,
      lastSeenAt: created.lastSeenAt ? created.lastSeenAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
    }),
    rawToken,
  });
}

export async function revokeDeviceToken(ctx: RequestContext, tokenId: string): Promise<void> {
  const existing = await ctx.db.deviceToken.findUnique({ where: { id: tokenId } });
  if (!existing) throw new NotFoundError('Device token not found');

  await ctx.db.$transaction([
    ctx.db.deviceToken.update({
      where: { id: tokenId },
      data: { active: false },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'DEVICE_TOKEN_REVOKED',
        entityType: 'DeviceToken',
        entityId: tokenId,
        ip: ctx.ip,
        details: { name: existing.name },
      },
    }),
  ]);
}
