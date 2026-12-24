import { randomBytes } from 'node:crypto';
import {
  ClaimWaitlistResponseSchema,
  ReservationPassResponseSchema,
  WaitlistEntryViewSchema,
  type ClaimWaitlistResponse,
  type JoinWaitlistRequest,
  type ReservationPassResponse,
  type WaitlistEntryView,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { sendEmail } from '../lib/email.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import { getNowInTimezone, zonedDateTimeToUtc } from '../lib/timezone.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';

function getPrimaryFrontendOrigin(): string {
  const env = loadEnv();
  return env.CORS_ORIGIN.split(',')[0]?.trim().replace(/\/$/, '') || 'http://localhost:3000';
}

function serializeWaitlistEntry(
  row: {
    id: string;
    date: string;
    time: string;
    partySize: number;
    preferredFloorId: string | null;
    preferredZoneId: string | null;
    guestName: string;
    guestPhone: string;
    guestEmail: string;
    notes: string | null;
    status: WaitlistEntryView['status'];
    offeredTableId: string | null;
    offerExpiresAt: Date | null;
    createdAt: Date;
  },
  offeredTableNumber: number | null,
  includeContact = true,
): WaitlistEntryView {
  return WaitlistEntryViewSchema.parse({
    id: row.id,
    date: row.date,
    time: row.time,
    partySize: row.partySize,
    preferredFloorId: row.preferredFloorId,
    preferredZoneId: row.preferredZoneId,
    guestName: row.guestName,
    ...(includeContact ? { guestPhone: row.guestPhone, guestEmail: row.guestEmail } : {}),
    notes: row.notes,
    status: row.status,
    offeredTableId: row.offeredTableId,
    offeredTableNumber,
    offerExpiresAt: row.offerExpiresAt ? row.offerExpiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  });
}

export async function joinWaitlist(
  ctx: RequestContext,
  input: JoinWaitlistRequest,
): Promise<WaitlistEntryView> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const slotStartAt = zonedDateTimeToUtc(input.date, input.time, settings.timezone);
  if (slotStartAt.getTime() < Date.now() - 15 * 60_000) {
    throw new ValidationError('Cannot join a waitlist in the past');
  }

  const claimToken = randomBytes(20).toString('hex');
  const entry = await ctx.db.waitlistEntry.create({
    data: {
      date: input.date,
      time: input.time,
      partySize: input.partySize,
      preferredFloorId: input.preferredFloorId ?? null,
      preferredZoneId: input.preferredZoneId ?? null,
      guestName: input.guestName.trim(),
      guestPhone: input.guestPhone.trim(),
      guestEmail: input.guestEmail.trim().toLowerCase(),
      notes: input.notes?.trim() || null,
      status: 'WAITING',
      claimToken,
    },
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'WAITLIST_UPDATED', { date: entry.date });
  return serializeWaitlistEntry(entry, null, false);
}

export async function listWaitlistForDate(
  ctx: RequestContext,
  dateYmd: string,
): Promise<WaitlistEntryView[]> {
  if (!ctx.db.waitlistEntry?.findMany) return [];
  const rows = await ctx.db.waitlistEntry.findMany({
    where: {
      date: dateYmd,
      status: { in: ['WAITING', 'OFFERED'] },
    },
    orderBy: [{ time: 'asc' }, { createdAt: 'asc' }],
  });
  const tableIds = rows.map((r) => r.offeredTableId).filter((id): id is string => Boolean(id));
  const tables =
    tableIds.length > 0
      ? await ctx.db.diningTable.findMany({
          where: { id: { in: tableIds } },
          select: { id: true, tableNumber: true },
        })
      : [];
  const numMap = new Map(tables.map((t) => [t.id, t.tableNumber]));

  return rows.map((r) =>
    serializeWaitlistEntry(r, r.offeredTableId ? (numMap.get(r.offeredTableId) ?? null) : null, true),
  );
}

export async function offerWaitlistForFreedTable(
  ctx: RequestContext,
  tableId: string,
  dateYmd: string,
  preferredTime?: string,
): Promise<WaitlistEntryView | null> {
  if (!ctx.db.waitlistEntry?.findMany) return null;

  const [settings, table] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.diningTable.findUnique({ where: { id: tableId } }),
  ]);
  if (!settings || !table || !table.isActive) return null;

  const candidates = await ctx.db.waitlistEntry.findMany({
    where: {
      date: dateYmd,
      status: 'WAITING',
      partySize: { lte: table.seats },
    },
    orderBy: [{ createdAt: 'asc' }],
  });

  const matching = candidates.find((c) => {
    if (c.partySize < (table.minSeats ?? 1)) return false;
    if (c.preferredFloorId && table.floorId && c.preferredFloorId !== table.floorId) return false;
    if (c.preferredZoneId && table.zoneId !== c.preferredZoneId) return false;
    if (preferredTime && Math.abs(timeDiffMin(c.time, preferredTime)) > settings.bookingMinutes) {
      return false;
    }
    return true;
  });

  if (!matching) return null;

  const now = new Date();
  const offerExpiresAt = new Date(now.getTime() + 10 * 60_000);
  const updated = await ctx.db.waitlistEntry.update({
    where: { id: matching.id },
    data: {
      status: 'OFFERED',
      offeredTableId: table.id,
      offeredAt: now,
      offerExpiresAt,
    },
  });

  const claimUrl = `${getPrimaryFrontendOrigin()}/reservations/waitlist/${updated.claimToken}`;
  try {
    await sendEmail({
      to: updated.guestEmail,
      subject: `[${settings.name}] Table ${table.tableNumber} just opened for you (${updated.time})`,
      text: `Hello ${updated.guestName},\n\nGood news! Table ${table.tableNumber} at ${settings.name} is now available for ${updated.partySize} guest(s) on ${updated.date} at ${updated.time}.\n\nClaim your table within 10 minutes:\n${claimUrl}\n\n${settings.name}\n${settings.phone}`,
    });
  } catch (err) {
    console.warn('Waitlist offer email failed:', err);
  }

  realtimeBus.publish(ctx.tenant.id, 'floor', 'WAITLIST_UPDATED', {
    waitlistId: updated.id,
    date: updated.date,
    tableNumber: table.tableNumber,
  });

  return serializeWaitlistEntry(updated, table.tableNumber, true);
}

export async function offerWaitlistEntryManual(
  ctx: RequestContext,
  waitlistId: string,
): Promise<WaitlistEntryView> {
  const [settings, entry] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.waitlistEntry.findUnique({ where: { id: waitlistId } }),
  ]);
  if (!settings) throw new NotFoundError('Tenant settings not found');
  if (!entry) throw new NotFoundError('Waitlist entry not found');
  if (entry.status !== 'WAITING') {
    throw new ValidationError(`Waitlist entry is already ${entry.status}`);
  }

  const slotStartAt = zonedDateTimeToUtc(entry.date, entry.time, settings.timezone);
  const slotEndAt = new Date(slotStartAt.getTime() + settings.bookingMinutes * 60_000);
  const isToday = entry.date === getNowInTimezone(settings.timezone).date;

  const [tables, overlapping, openSessions] = await Promise.all([
    ctx.db.diningTable.findMany({
      where: {
        isActive: true,
        seats: { gte: entry.partySize },
        ...(entry.preferredFloorId ? { floorId: entry.preferredFloorId } : {}),
        ...(entry.preferredZoneId ? { zoneId: entry.preferredZoneId } : {}),
      },
      orderBy: [{ seats: 'asc' }, { tableNumber: 'asc' }],
    }),
    ctx.db.reservation.findMany({
      where: {
        status: { in: ['CONFIRMED', 'SEATED'] },
        slotStartAt: { lt: slotEndAt },
        slotEndAt: { gt: slotStartAt },
      },
      select: { tableId: true, combinedTableIds: true },
    }),
    isToday
      ? ctx.db.tableSession.findMany({ where: { status: 'OPEN' }, select: { tableId: true } })
      : Promise.resolve([]),
  ]);

  const busy = new Set<string>();
  for (const r of overlapping) {
    busy.add(r.tableId);
    for (const cid of r.combinedTableIds ?? []) busy.add(cid);
  }
  for (const s of openSessions) busy.add(s.tableId);

  const freeTable = tables.find(
    (t) => (t.minSeats ?? 1) <= entry.partySize && !busy.has(t.id),
  );
  if (!freeTable) {
    throw new ConflictError('No free matching table is currently available for this slot');
  }

  const now = new Date();
  const offerExpiresAt = new Date(now.getTime() + 10 * 60_000);
  const updated = await ctx.db.waitlistEntry.update({
    where: { id: entry.id },
    data: {
      status: 'OFFERED',
      offeredTableId: freeTable.id,
      offeredAt: now,
      offerExpiresAt,
    },
  });

  const claimUrl = `${getPrimaryFrontendOrigin()}/reservations/waitlist/${updated.claimToken}`;
  try {
    await sendEmail({
      to: updated.guestEmail,
      subject: `[${settings.name}] Table ${freeTable.tableNumber} available (${updated.time})`,
      text: `Hello ${updated.guestName},\n\nTable ${freeTable.tableNumber} is available for your party of ${updated.partySize} on ${updated.date} at ${updated.time}.\n\nClaim within 10 minutes:\n${claimUrl}`,
    });
  } catch {
    // Non-fatal in dev
  }

  realtimeBus.publish(ctx.tenant.id, 'floor', 'WAITLIST_UPDATED', { date: updated.date });
  return serializeWaitlistEntry(updated, freeTable.tableNumber, true);
}

export async function cancelWaitlistEntry(ctx: RequestContext, waitlistId: string): Promise<void> {
  const existing = await ctx.db.waitlistEntry.findUnique({ where: { id: waitlistId } });
  if (!existing) throw new NotFoundError('Waitlist entry not found');
  await ctx.db.waitlistEntry.update({
    where: { id: waitlistId },
    data: { status: 'CANCELLED' },
  });
  realtimeBus.publish(ctx.tenant.id, 'floor', 'WAITLIST_UPDATED', { date: existing.date });
}

export async function getWaitlistClaim(
  ctx: RequestContext,
  claimToken: string,
): Promise<ClaimWaitlistResponse> {
  const entry = await ctx.db.waitlistEntry.findUnique({ where: { claimToken } });
  if (!entry) throw new NotFoundError('Waitlist invite not found');

  const table = entry.offeredTableId
    ? await ctx.db.diningTable.findUnique({
        where: { id: entry.offeredTableId },
        select: { tableNumber: true },
      })
    : null;

  const isExpired =
    entry.offerExpiresAt != null && entry.offerExpiresAt.getTime() < Date.now();

  return ClaimWaitlistResponseSchema.parse({
    id: entry.id,
    date: entry.date,
    time: entry.time,
    partySize: entry.partySize,
    guestName: entry.guestName,
    status: isExpired && entry.status === 'OFFERED' ? 'EXPIRED' : entry.status,
    offeredTableNumber: table?.tableNumber ?? null,
    offerExpiresAt: entry.offerExpiresAt ? entry.offerExpiresAt.toISOString() : null,
    canClaim: entry.status === 'OFFERED' && !isExpired && Boolean(entry.offeredTableId),
  });
}

export async function claimWaitlistOffer(
  ctx: RequestContext,
  claimToken: string,
): Promise<ReservationPassResponse> {
  const [settings, entry] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.waitlistEntry.findUnique({ where: { claimToken } }),
  ]);
  if (!settings) throw new NotFoundError('Tenant settings not found');
  if (!entry) throw new NotFoundError('Waitlist invite not found');

  if (entry.status !== 'OFFERED' || !entry.offeredTableId) {
    throw new ConflictError(`Waitlist invite is ${entry.status.toLowerCase()} and cannot be claimed`);
  }
  if (entry.offerExpiresAt && entry.offerExpiresAt.getTime() < Date.now()) {
    await ctx.db.waitlistEntry.update({ where: { id: entry.id }, data: { status: 'EXPIRED' } });
    throw new ConflictError('This waitlist offer has expired');
  }

  const table = await ctx.db.diningTable.findUnique({ where: { id: entry.offeredTableId } });
  if (!table || !table.isActive) throw new NotFoundError('Offered table is no longer available');

  const slotStartAt = zonedDateTimeToUtc(entry.date, entry.time, settings.timezone);
  const slotEndAt = new Date(slotStartAt.getTime() + settings.bookingMinutes * 60_000);

  const overlap = await ctx.db.reservation.findFirst({
    where: {
      status: { in: ['CONFIRMED', 'SEATED'] },
      slotStartAt: { lt: slotEndAt },
      slotEndAt: { gt: slotStartAt },
      OR: [{ tableId: table.id }, { combinedTableIds: { has: table.id } }],
    },
    select: { id: true },
  });
  if (overlap) {
    throw new ConflictError('Sorry, that table has just been taken by another guest.');
  }

  const manageToken = randomBytes(24).toString('hex');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rbytes = randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[rbytes[i]! % chars.length];
  const ref = `SBK-${code}`;

  const customer = await ctx.db.customer.upsert({
    where: { email: entry.guestEmail },
    update: { name: entry.guestName, phone: entry.guestPhone },
    create: {
      name: entry.guestName,
      email: entry.guestEmail,
      phone: entry.guestPhone,
      marketingConsent: false,
    },
  });

  const created = await ctx.db.$transaction(async (tx) => {
    const res = await tx.reservation.create({
      data: {
        ref,
        tableId: table.id,
        customerId: customer.id,
        date: entry.date,
        time: entry.time,
        slotStartAt,
        slotEndAt,
        partySize: entry.partySize,
        guestName: entry.guestName,
        guestPhone: entry.guestPhone,
        guestEmail: entry.guestEmail,
        notes: entry.notes,
        status: 'CONFIRMED',
        source: 'ONLINE',
        manageToken,
      },
    });
    await tx.waitlistEntry.update({
      where: { id: entry.id },
      data: { status: 'CLAIMED' },
    });
    return res;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'RESERVATION_CREATED', {
    reservationId: created.id,
    ref: created.ref,
    tableNumber: table.tableNumber,
  });
  realtimeBus.publish(ctx.tenant.id, 'floor', 'WAITLIST_UPDATED', { date: created.date });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', { date: created.date });

  return ReservationPassResponseSchema.parse({
    id: created.id,
    ref: created.ref,
    status: created.status,
    tableNumber: table.tableNumber,
    seats: table.seats,
    date: created.date,
    time: created.time,
    partySize: created.partySize,
    guestName: created.guestName,
    notes: created.notes,
    manageToken: created.manageToken,
    managePath: `/reservations/manage/${created.manageToken}`,
  });
}

function timeDiffMin(a: string, b: string): number {
  const [ah = 0, am = 0] = a.split(':').map(Number);
  const [bh = 0, bm = 0] = b.split(':').map(Number);
  return ah * 60 + am - (bh * 60 + bm);
}
