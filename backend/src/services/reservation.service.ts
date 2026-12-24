import { randomBytes } from 'node:crypto';
import {
  FloorAvailabilityResponseSchema,
  FloorFixtureSchema,
  ManageReservationResponseSchema,
  PublicFloorSchema,
  ReservationPassResponseSchema,
  StaffFloorResponseSchema,
  type CreateReservationRequest,
  type FloorAvailabilityResponse,
  type ManageReservationResponse,
  type ReservationPassResponse,
  type StaffFloorResponse,
  type UpdateReservationRequest,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { sendEmail } from '../lib/email.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../lib/errors.js';
import {
  generateTimeSlots,
  getNowInTimezone,
  getWeekdayForYmd,
  timeToMinutes,
  zonedDateTimeToUtc,
} from '../lib/timezone.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';

function formatGuestInitial(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Guest';
  const first = parts[0]!;
  const second = parts[1];
  return second ? `${first} ${second[0]!.toUpperCase()}.` : first;
}

function generateBookingRef(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[bytes[i]! % chars.length];
  }
  return `SBK-${code}`;
}

function isPgExclusionViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; meta?: { code?: string; message?: string } };
  const msg = `${e.message ?? ''} ${e.meta?.message ?? ''}`;
  return (
    e.code === '23P01' ||
    e.code === '40P01' ||
    e.meta?.code === '23P01' ||
    e.meta?.code === '40P01' ||
    msg.includes('23P01') ||
    msg.includes('40P01') ||
    msg.includes('reservation_no_overlap_excl') ||
    msg.includes('table_session_one_open_per_table')
  );
}

function getPrimaryFrontendOrigin(): string {
  const env = loadEnv();
  return env.CORS_ORIGIN.split(',')[0]?.trim().replace(/\/$/, '') || 'http://localhost:3000';
}

async function resolveHoursForDate(ctx: RequestContext, dateYmd: string) {
  const special = await ctx.db.specialDay.findUnique({
    where: { date: new Date(`${dateYmd}T00:00:00.000Z`) },
  });
  if (special) {
    return {
      isClosed: special.isClosed,
      openTime: special.openTime ?? '12:00',
      closeTime: special.closeTime ?? '22:00',
      closedReason: special.isClosed ? special.label : null,
    };
  }

  const weekday = getWeekdayForYmd(dateYmd);
  const regular = await ctx.db.openingHours.findUnique({ where: { weekday } });
  if (!regular) {
    return {
      isClosed: true,
      openTime: '12:00',
      closeTime: '22:00',
      closedReason: 'Opening hours not configured',
    };
  }
  return {
    isClosed: regular.isClosed,
    openTime: regular.openTime,
    closeTime: regular.closeTime,
    closedReason: regular.isClosed ? 'Closed on this day' : null,
  };
}

function validateBookingTiming(
  settings: {
    timezone: string;
    bookingCutoffMin: number;
    bookingSlotIntervalMin: number;
    bookingMinutes: number;
  },
  hours: { isClosed: boolean; openTime: string; closeTime: string; closedReason: string | null },
  dateYmd: string,
  timeHhmm: string,
): { slotStartAt: Date; slotEndAt: Date } {
  if (hours.isClosed) {
    throw new ValidationError(hours.closedReason || 'Restaurant is closed on this date');
  }

  const slots = generateTimeSlots(hours.openTime, hours.closeTime, settings.bookingSlotIntervalMin);
  if (!slots.includes(timeHhmm)) {
    throw new ValidationError('Selected time is outside booking hours');
  }

  const slotStartAt = zonedDateTimeToUtc(dateYmd, timeHhmm, settings.timezone);
  const minAllowedMs = Date.now() + settings.bookingCutoffMin * 60_000;
  if (slotStartAt.getTime() < minAllowedMs) {
    throw new ValidationError(
      `Bookings must be made at least ${settings.bookingCutoffMin} minutes in advance`,
    );
  }

  const slotEndAt = new Date(slotStartAt.getTime() + settings.bookingMinutes * 60_000);
  return { slotStartAt, slotEndAt };
}

function serializePublicFloors(
  floors: Array<{
    id: string;
    key: string;
    name: string;
    level: number;
    canvasWidth: number;
    canvasHeight: number;
    fixtures: unknown;
    panorama360Url?: string | null;
    sortOrder: number;
  }>,
) {
  return floors.map((f) => {
    const rawFx = Array.isArray(f.fixtures) ? f.fixtures : [];
    const fixtures = rawFx
      .map((item) => FloorFixtureSchema.safeParse(item))
      .filter((r) => r.success)
      .map((r) => r.data);
    return PublicFloorSchema.parse({
      id: f.id,
      key: f.key,
      name: f.name,
      level: f.level,
      canvasWidth: f.canvasWidth,
      canvasHeight: f.canvasHeight,
      fixtures,
      panorama360Url: f.panorama360Url ?? null,
      sortOrder: f.sortOrder,
    });
  });
}

export async function getPublicAvailability(
  ctx: RequestContext,
  query: { date?: string; time?: string },
): Promise<FloorAvailabilityResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const nowTz = getNowInTimezone(settings.timezone);
  const dateYmd = query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date) ? query.date : nowTz.date;
  const hours = await resolveHoursForDate(ctx, dateYmd);
  const slots = hours.isClosed
    ? []
    : generateTimeSlots(hours.openTime, hours.closeTime, settings.bookingSlotIntervalMin);

  const requestedTime =
    query.time && slots.includes(query.time)
      ? query.time
      : slots.includes('19:00')
        ? '19:00'
        : (slots[0] ?? '19:00');

  const slotStartAt = zonedDateTimeToUtc(dateYmd, requestedTime, settings.timezone);
  const slotEndAt = new Date(slotStartAt.getTime() + settings.bookingMinutes * 60_000);

  const [flags, floors, zones, tables, openSessions, reservationsOnDate] = await Promise.all([
    ctx.db.featureFlags?.findUnique
      ? ctx.db.featureFlags.findUnique({ where: { id: 'default' } })
      : Promise.resolve(null),
    ctx.db.floor?.findMany
      ? ctx.db.floor.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { level: 'asc' }],
        })
      : Promise.resolve([]),
    ctx.db.floorZone.findMany({ orderBy: { sortOrder: 'asc' } }),
    ctx.db.diningTable.findMany({
      where: { isActive: true },
      orderBy: { tableNumber: 'asc' },
    }),
    dateYmd === nowTz.date
      ? ctx.db.tableSession.findMany({ where: { status: 'OPEN' }, select: { tableId: true } })
      : Promise.resolve([]),
    ctx.db.reservation.findMany({
      where: {
        date: dateYmd,
        status: { in: ['CONFIRMED', 'SEATED'] },
      },
      orderBy: [{ time: 'asc' }, { table: { tableNumber: 'asc' } }],
      include: { table: { select: { tableNumber: true } } },
    }),
  ]);

  const openSessionTableIds = new Set(openSessions.map((s) => s.tableId));
  const isToday = dateYmd === nowTz.date;

  const zoneViews = zones.map((zone) => {
    const zoneTables = tables
      .filter((t) => t.zoneId === zone.id)
      .map((t) => {
        const isOccupiedToday =
          isToday && (openSessionTableIds.has(t.id) || t.status === 'OCCUPIED');
        const isNeedsCleaningToday = isToday && t.status === 'NEEDS_CLEANING';

        const overlapping = reservationsOnDate.find(
          (r) =>
            r.tableId === t.id && r.slotStartAt < slotEndAt && r.slotEndAt > slotStartAt,
        );

        let status: 'AVAILABLE' | 'RESERVED' | 'OCCUPIED' | 'NEEDS_CLEANING' = 'AVAILABLE';
        if (isOccupiedToday) status = 'OCCUPIED';
        else if (isNeedsCleaningToday) status = 'NEEDS_CLEANING';
        else if (overlapping) status = 'RESERVED';

        return {
          id: t.id,
          tableNumber: t.tableNumber,
          label: t.label ?? null,
          minSeats: t.minSeats ?? 1,
          seats: t.seats,
          floorId: t.floorId ?? zone.floorId ?? null,
          zoneId: zone.id,
          zoneName: zone.name,
          shape: t.shape ?? 'RECTANGLE',
          posX: t.posX,
          posY: t.posY,
          width: t.width ?? 124,
          height: t.height ?? 84,
          rotationDeg: t.rotationDeg ?? 0,
          panoYaw: t.panoYaw ?? null,
          panoPitch: t.panoPitch ?? null,
          viewPhotoUrl: t.viewPhotoUrl ?? null,
          status,
          reservedTime: overlapping ? overlapping.time : null,
        };
      });

    return {
      id: zone.id,
      key: zone.key,
      name: zone.name,
      floorId: zone.floorId ?? null,
      sortOrder: zone.sortOrder,
      translations: (zone.translations ?? {}) as Record<string, string>,
      tables: zoneTables,
    };
  });

  const maxPartySize = tables.reduce((max, t) => Math.max(max, t.seats), 6);
  const reqMin = timeToMinutes(requestedTime);

  const upcomingBookings = reservationsOnDate.map((r) => ({
    time: r.time,
    tableNumber: r.table.tableNumber,
    guestInitial: formatGuestInitial(r.guestName),
    partySize: r.partySize,
    isThisSlot: Math.abs(timeToMinutes(r.time) - reqMin) < settings.bookingMinutes,
  }));

  return FloorAvailabilityResponseSchema.parse({
    date: dateYmd,
    time: requestedTime,
    slots,
    isClosed: hours.isClosed,
    closedReason: hours.closedReason,
    bookingMinutes: settings.bookingMinutes,
    maxPartySize,
    allowGuestTablePick: settings.allowGuestTablePick ?? true,
    floor360Enabled: flags?.floor360 ?? true,
    floors: serializePublicFloors(floors),
    zones: zoneViews,
    upcomingBookings,
  });
}

async function sendBookingEmail(
  settings: { name: string; addressLine1: string; cityPostcode: string; phone: string },
  reservation: {
    ref: string;
    date: string;
    time: string;
    partySize: number;
    guestName: string;
    guestEmail: string;
    manageToken: string;
    tableNumber: number;
  },
  kind: 'CONFIRMED' | 'UPDATED' | 'CANCELLED',
): Promise<void> {
  const manageUrl = `${getPrimaryFrontendOrigin()}/reservations/manage/${reservation.manageToken}`;
  const subject =
    kind === 'CANCELLED'
      ? `[${settings.name}] Booking ${reservation.ref} cancelled`
      : kind === 'UPDATED'
        ? `[${settings.name}] Booking ${reservation.ref} updated`
        : `[${settings.name}] Booking confirmed · ${reservation.ref}`;

  const text =
    kind === 'CANCELLED'
      ? `Hello ${reservation.guestName},\n\nYour reservation ${reservation.ref} for ${reservation.date} at ${reservation.time} (Table ${reservation.tableNumber}) has been cancelled.\n\n${settings.name}\n${settings.phone}`
      : `Hello ${reservation.guestName},\n\nYour table reservation at ${settings.name} is ${kind === 'UPDATED' ? 'updated' : 'confirmed'}.\n\nReference: ${reservation.ref}\nDate: ${reservation.date}\nTime: ${reservation.time}\nTable: ${reservation.tableNumber}\nGuests: ${reservation.partySize}\n\nModify or cancel your booking:\n${manageUrl}\n\n${settings.addressLine1}, ${settings.cityPostcode}\n${settings.phone}`;

  try {
    await sendEmail({
      to: reservation.guestEmail,
      subject,
      text,
    });
  } catch (err) {
    console.warn('Reservation email notification failed:', err);
  }
}

export async function createReservation(
  ctx: RequestContext,
  input: CreateReservationRequest,
): Promise<ReservationPassResponse> {
  const [flags, settings] = await Promise.all([
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
  ]);

  if (!flags?.reservations) {
    throw new ForbiddenError('Table reservations are currently disabled');
  }
  if (!settings) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }

  const hours = await resolveHoursForDate(ctx, input.date);
  const { slotStartAt, slotEndAt } = validateBookingTiming(settings, hours, input.date, input.time);

  const allowPick = settings.allowGuestTablePick ?? true;
  let table: { id: string; tableNumber: number; seats: number; minSeats?: number; isActive: boolean } | null =
    null;

  if (input.tableNumber && allowPick) {
    const picked = await ctx.db.diningTable.findUnique({
      where: { tableNumber: input.tableNumber },
    });
    if (!picked || !picked.isActive) {
      throw new ValidationError(`Table ${input.tableNumber} is not available`);
    }
    if (picked.seats < input.partySize) {
      throw new ValidationError('That table seats fewer than your party.');
    }
    const minSeats = picked.minSeats ?? 1;
    if (input.partySize < minSeats) {
      throw new ValidationError(
        `Table ${input.tableNumber} requires at least ${minSeats} guests.`,
      );
    }

    const conflict = await ctx.db.reservation.findFirst({
      where: {
        tableId: picked.id,
        status: { in: ['CONFIRMED', 'SEATED'] },
        slotStartAt: { lt: slotEndAt },
        slotEndAt: { gt: slotStartAt },
      },
      select: { id: true },
    });
    if (conflict) {
      throw new ConflictError('That table has just been taken for this time.');
    }
    table = picked;
  } else {
    const nowTz = getNowInTimezone(settings.timezone);
    const isToday = input.date === nowTz.date;
    const [candidates, overlapping, openSessions] = await Promise.all([
      ctx.db.diningTable.findMany({
        where: {
          isActive: true,
          seats: { gte: input.partySize },
          ...(input.preferredFloorId ? { floorId: input.preferredFloorId } : {}),
          ...(input.preferredZoneId ? { zoneId: input.preferredZoneId } : {}),
        },
        orderBy: [{ seats: 'asc' }, { tableNumber: 'asc' }],
      }),
      ctx.db.reservation.findMany({
        where: {
          status: { in: ['CONFIRMED', 'SEATED'] },
          slotStartAt: { lt: slotEndAt },
          slotEndAt: { gt: slotStartAt },
        },
        select: { tableId: true },
      }),
      isToday
        ? ctx.db.tableSession.findMany({ where: { status: 'OPEN' }, select: { tableId: true } })
        : Promise.resolve([]),
    ]);

    const busyIds = new Set([
      ...overlapping.map((r) => r.tableId),
      ...openSessions.map((s) => s.tableId),
    ]);
    const match = candidates.find(
      (c) => (c.minSeats ?? 1) <= input.partySize && !busyIds.has(c.id),
    );
    if (!match) {
      throw new ConflictError('No suitable table is available for your party at this time.');
    }
    table = match;
  }

  const normalizedEmail = input.guestEmail.trim().toLowerCase();
  const manageToken = randomBytes(24).toString('hex');
  const ref = generateBookingRef();

  const customer = await ctx.db.customer.upsert({
    where: { email: normalizedEmail },
    update: {
      name: input.guestName.trim(),
      phone: input.guestPhone.trim(),
      ...(input.marketingConsent
        ? { marketingConsent: true, consentAt: new Date() }
        : {}),
    },
    create: {
      name: input.guestName.trim(),
      email: normalizedEmail,
      phone: input.guestPhone.trim(),
      marketingConsent: Boolean(input.marketingConsent),
      consentAt: input.marketingConsent ? new Date() : null,
    },
  });

  let created;
  try {
    created = await ctx.db.reservation.create({
      data: {
        ref,
        tableId: table.id,
        customerId: customer.id,
        date: input.date,
        time: input.time,
        slotStartAt,
        slotEndAt,
        partySize: input.partySize,
        guestName: input.guestName.trim(),
        guestPhone: input.guestPhone.trim(),
        guestEmail: normalizedEmail,
        notes: input.notes?.trim() || null,
        status: 'CONFIRMED',
        source: 'ONLINE',
        manageToken,
      },
    });
  } catch (err) {
    if (isPgExclusionViolation(err)) {
      throw new ConflictError('That table has just been taken for this time.');
    }
    throw err;
  }

  await sendBookingEmail(
    settings,
    {
      ref: created.ref,
      date: created.date,
      time: created.time,
      partySize: created.partySize,
      guestName: created.guestName,
      guestEmail: created.guestEmail,
      manageToken: created.manageToken,
      tableNumber: table.tableNumber,
    },
    'CONFIRMED',
  );

  realtimeBus.publish(ctx.tenant.id, 'floor', 'RESERVATION_CREATED', {
    reservationId: created.id,
    ref: created.ref,
    tableNumber: table.tableNumber,
    date: created.date,
    time: created.time,
  });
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

export async function getReservationByManageToken(
  ctx: RequestContext,
  manageToken: string,
): Promise<ManageReservationResponse> {
  const r = await ctx.db.reservation.findUnique({
    where: { manageToken },
    include: { table: { select: { tableNumber: true, seats: true } } },
  });
  if (!r) throw new NotFoundError('Reservation not found');

  const isConfirmedFuture = r.status === 'CONFIRMED' && r.slotStartAt.getTime() > Date.now();
  return ManageReservationResponseSchema.parse({
    ref: r.ref,
    status: r.status,
    tableNumber: r.table.tableNumber,
    seats: r.table.seats,
    date: r.date,
    time: r.time,
    partySize: r.partySize,
    guestName: r.guestName,
    notes: r.notes,
    canModify: isConfirmedFuture,
    canCancel: isConfirmedFuture,
  });
}

export async function updateReservationByManageToken(
  ctx: RequestContext,
  manageToken: string,
  input: UpdateReservationRequest,
): Promise<ManageReservationResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const existing = await ctx.db.reservation.findUnique({
    where: { manageToken },
    include: { table: true },
  });
  if (!existing) throw new NotFoundError('Reservation not found');
  if (existing.status !== 'CONFIRMED') {
    throw new ValidationError(`Cannot modify a reservation with status ${existing.status}`);
  }

  const nextDate = input.date ?? existing.date;
  const nextTime = input.time ?? existing.time;
  const nextParty = input.partySize ?? existing.partySize;
  const nextNotes = input.notes !== undefined ? input.notes?.trim() || null : existing.notes;

  const targetTable = input.tableNumber
    ? await ctx.db.diningTable.findUnique({ where: { tableNumber: input.tableNumber } })
    : existing.table;

  if (!targetTable || !targetTable.isActive) {
    throw new ValidationError('Selected table is not available');
  }
  if (targetTable.seats < nextParty) {
    throw new ValidationError('That table seats fewer than your party.');
  }
  const minSeats = targetTable.minSeats ?? 1;
  if (nextParty < minSeats) {
    throw new ValidationError(
      `Table ${targetTable.tableNumber} requires at least ${minSeats} guests.`,
    );
  }

  const hours = await resolveHoursForDate(ctx, nextDate);
  const { slotStartAt, slotEndAt } = validateBookingTiming(settings, hours, nextDate, nextTime);

  const overlap = await ctx.db.reservation.findFirst({
    where: {
      id: { not: existing.id },
      tableId: targetTable.id,
      status: { in: ['CONFIRMED', 'SEATED'] },
      slotStartAt: { lt: slotEndAt },
      slotEndAt: { gt: slotStartAt },
    },
    select: { id: true },
  });
  if (overlap) {
    throw new ConflictError('That table has just been taken for this time.');
  }

  let updated;
  try {
    updated = await ctx.db.reservation.update({
      where: { id: existing.id },
      data: {
        tableId: targetTable.id,
        date: nextDate,
        time: nextTime,
        slotStartAt,
        slotEndAt,
        partySize: nextParty,
        notes: nextNotes,
      },
    });
  } catch (err) {
    if (isPgExclusionViolation(err)) {
      throw new ConflictError('That table has just been taken for this time.');
    }
    throw err;
  }

  await sendBookingEmail(
    settings,
    {
      ref: updated.ref,
      date: updated.date,
      time: updated.time,
      partySize: updated.partySize,
      guestName: updated.guestName,
      guestEmail: updated.guestEmail,
      manageToken: updated.manageToken,
      tableNumber: targetTable.tableNumber,
    },
    'UPDATED',
  );

  realtimeBus.publish(ctx.tenant.id, 'floor', 'RESERVATION_UPDATED', {
    reservationId: updated.id,
    ref: updated.ref,
    tableNumber: targetTable.tableNumber,
  });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', { date: updated.date });

  return ManageReservationResponseSchema.parse({
    ref: updated.ref,
    status: updated.status,
    tableNumber: targetTable.tableNumber,
    seats: targetTable.seats,
    date: updated.date,
    time: updated.time,
    partySize: updated.partySize,
    guestName: updated.guestName,
    notes: updated.notes,
    canModify: true,
    canCancel: true,
  });
}

export async function cancelReservationByManageToken(
  ctx: RequestContext,
  manageToken: string,
): Promise<ManageReservationResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  if (!settings) throw new NotFoundError('Tenant settings have not been seeded');

  const existing = await ctx.db.reservation.findUnique({
    where: { manageToken },
    include: { table: true },
  });
  if (!existing) throw new NotFoundError('Reservation not found');
  if (existing.status !== 'CONFIRMED') {
    throw new ValidationError(`Cannot cancel a reservation with status ${existing.status}`);
  }

  const cancelled = await ctx.db.reservation.update({
    where: { id: existing.id },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });

  await sendBookingEmail(
    settings,
    {
      ref: cancelled.ref,
      date: cancelled.date,
      time: cancelled.time,
      partySize: cancelled.partySize,
      guestName: cancelled.guestName,
      guestEmail: cancelled.guestEmail,
      manageToken: cancelled.manageToken,
      tableNumber: existing.table.tableNumber,
    },
    'CANCELLED',
  );

  realtimeBus.publish(ctx.tenant.id, 'floor', 'RESERVATION_CANCELLED', {
    reservationId: cancelled.id,
    ref: cancelled.ref,
    tableNumber: existing.table.tableNumber,
  });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', { date: cancelled.date });

  return ManageReservationResponseSchema.parse({
    ref: cancelled.ref,
    status: cancelled.status,
    tableNumber: existing.table.tableNumber,
    seats: existing.table.seats,
    date: cancelled.date,
    time: cancelled.time,
    partySize: cancelled.partySize,
    guestName: cancelled.guestName,
    notes: cancelled.notes,
    canModify: false,
    canCancel: false,
  });
}

/* ---------- Staff Floor Management ---------- */

export async function getStaffFloorState(
  ctx: RequestContext,
  dateQuery?: string,
): Promise<StaffFloorResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const tz = settings?.timezone ?? 'Europe/London';
  const dateYmd =
    dateQuery && /^\d{4}-\d{2}-\d{2}$/.test(dateQuery) ? dateQuery : getNowInTimezone(tz).date;

  const [floors, zones, tables, openSessions, reservations] = await Promise.all([
    ctx.db.floor?.findMany
      ? ctx.db.floor.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { level: 'asc' }],
        })
      : Promise.resolve([]),
    ctx.db.floorZone.findMany({ orderBy: { sortOrder: 'asc' } }),
    ctx.db.diningTable.findMany({
      where: { isActive: true },
      orderBy: { tableNumber: 'asc' },
      include: { zone: true, floor: { select: { name: true } } },
    }),
    ctx.db.tableSession.findMany({
      where: { status: 'OPEN' },
      include: {
        orders: {
          where: { status: { notIn: ['COMPLETED', 'CANCELLED', 'VOIDED'] } },
          select: { id: true },
        },
      },
    }),
    ctx.db.reservation.findMany({
      where: { date: dateYmd },
      orderBy: [{ time: 'asc' }, { table: { tableNumber: 'asc' } }],
      include: { table: { select: { tableNumber: true } } },
    }),
  ]);

  const sessionByTable = new Map(openSessions.map((s) => [s.tableId, s]));

  return StaffFloorResponseSchema.parse({
    date: dateYmd,
    floors: serializePublicFloors(floors),
    zones: zones.map((z) => ({
      id: z.id,
      key: z.key,
      name: z.name,
      floorId: z.floorId ?? null,
      sortOrder: z.sortOrder,
    })),
    tables: tables.map((t) => {
      const activeSession = sessionByTable.get(t.id);
      const upcomingRes = reservations.find(
        (r) => r.tableId === t.id && r.status === 'CONFIRMED',
      );
      const derivedStatus = activeSession
        ? 'OCCUPIED'
        : t.status === 'NEEDS_CLEANING'
          ? 'NEEDS_CLEANING'
          : upcomingRes
            ? 'RESERVED'
            : t.status;

      return {
        id: t.id,
        tableNumber: t.tableNumber,
        label: t.label ?? null,
        minSeats: t.minSeats ?? 1,
        seats: t.seats,
        floorId: t.floorId ?? t.zone.floorId ?? null,
        floorName: t.floor?.name ?? '',
        zoneKey: t.zone.key,
        zoneName: zName(t.zone.name),
        shape: t.shape ?? 'RECTANGLE',
        posX: t.posX,
        posY: t.posY,
        width: t.width ?? 124,
        height: t.height ?? 84,
        rotationDeg: t.rotationDeg ?? 0,
        panoYaw: t.panoYaw ?? null,
        panoPitch: t.panoPitch ?? null,
        viewPhotoUrl: t.viewPhotoUrl ?? null,
        status: derivedStatus,
        mergedGroupId: t.mergedGroupId,
        activeSessionId: activeSession?.id ?? null,
        activeReservationId: activeSession?.reservationId ?? upcomingRes?.id ?? null,
        openOrdersCount: activeSession?.orders.length ?? 0,
      };
    }),
    reservations: reservations.map((r) => ({
      id: r.id,
      ref: r.ref,
      tableId: r.tableId,
      tableNumber: r.table.tableNumber,
      date: r.date,
      time: r.time,
      partySize: r.partySize,
      guestName: r.guestName,
      guestPhone: r.guestPhone,
      guestEmail: r.guestEmail,
      notes: r.notes,
      status: r.status,
      source: r.source,
    })),
  });
}

function zName(name: string): string {
  return name;
}

export async function seatReservation(
  ctx: RequestContext,
  reservationId: string,
): Promise<{ sessionId: string }> {
  const res = await ctx.db.reservation.findUnique({
    where: { id: reservationId },
    include: { table: true },
  });
  if (!res) throw new NotFoundError('Reservation not found');
  if (res.status !== 'CONFIRMED') {
    throw new ValidationError(`Reservation is already ${res.status}`);
  }

  let session;
  try {
    session = await ctx.db.$transaction(async (tx) => {
      const existingOpen = await tx.tableSession.findFirst({
        where: { tableId: res.tableId, status: 'OPEN' },
      });
      if (existingOpen) {
        throw new ConflictError(`Table ${res.table.tableNumber} already has an open session`);
      }

      await tx.reservation.update({
        where: { id: res.id },
        data: { status: 'SEATED', seatedAt: new Date() },
      });
      await tx.diningTable.update({
        where: { id: res.tableId },
        data: { status: 'OCCUPIED' },
      });
      return tx.tableSession.create({
        data: {
          tableId: res.tableId,
          reservationId: res.id,
          partySize: res.partySize,
          status: 'OPEN',
        },
      });
    });
  } catch (err) {
    if (isPgExclusionViolation(err)) {
      throw new ConflictError(`Table ${res.table.tableNumber} already has an open session`);
    }
    throw err;
  }

  realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_SEATED', {
    tableId: res.tableId,
    tableNumber: res.table.tableNumber,
    reservationId: res.id,
    sessionId: session.id,
  });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', { date: res.date });

  return { sessionId: session.id };
}

export async function seatWalkIn(
  ctx: RequestContext,
  tableId: string,
  partySize: number,
): Promise<{ sessionId: string }> {
  const table = await ctx.db.diningTable.findUnique({ where: { id: tableId } });
  if (!table || !table.isActive) throw new NotFoundError('Table not found');
  if (table.seats < partySize) {
    throw new ValidationError('Party size exceeds table seats');
  }

  let session;
  try {
    session = await ctx.db.$transaction(async (tx) => {
      const existingOpen = await tx.tableSession.findFirst({
        where: { tableId: table.id, status: 'OPEN' },
      });
      if (existingOpen) {
        throw new ConflictError(`Table ${table.tableNumber} already has an open session`);
      }
      await tx.diningTable.update({
        where: { id: table.id },
        data: { status: 'OCCUPIED' },
      });
      return tx.tableSession.create({
        data: {
          tableId: table.id,
          partySize,
          status: 'OPEN',
        },
      });
    });
  } catch (err) {
    if (isPgExclusionViolation(err)) {
      throw new ConflictError(`Table ${table.tableNumber} already has an open session`);
    }
    throw err;
  }

  realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_SEATED', {
    tableId: table.id,
    tableNumber: table.tableNumber,
    sessionId: session.id,
  });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return { sessionId: session.id };
}

export async function clearTable(ctx: RequestContext, tableId: string): Promise<void> {
  const table = await ctx.db.diningTable.findUnique({ where: { id: tableId } });
  if (!table) throw new NotFoundError('Table not found');

  await ctx.db.$transaction(async (tx) => {
    const openSession = await tx.tableSession.findFirst({
      where: { tableId: table.id, status: 'OPEN' },
      include: { orders: { where: { isPaid: false, status: { notIn: ['CANCELLED', 'VOIDED'] } } } },
    });

    if (openSession) {
      if (openSession.orders.length > 0) {
        throw new ConflictError('Cannot clear a table that still has unpaid orders');
      }
      await tx.tableSession.update({
        where: { id: openSession.id },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
      if (openSession.reservationId) {
        await tx.reservation.update({
          where: { id: openSession.reservationId },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
      }
    }

    await tx.diningTable.update({
      where: { id: table.id },
      data: { status: 'AVAILABLE' },
    });
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_CLEARED', {
    tableId: table.id,
    tableNumber: table.tableNumber,
  });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
}

export async function moveTable(
  ctx: RequestContext,
  fromTableId: string,
  targetTableId: string,
): Promise<void> {
  if (fromTableId === targetTableId) {
    throw new ValidationError('Source and target tables must differ');
  }

  const [fromTable, targetTable] = await Promise.all([
    ctx.db.diningTable.findUnique({ where: { id: fromTableId } }),
    ctx.db.diningTable.findUnique({ where: { id: targetTableId } }),
  ]);
  if (!fromTable || !targetTable || !targetTable.isActive) {
    throw new NotFoundError('Table not found');
  }

  await ctx.db.$transaction(async (tx) => {
    const [openSession, targetOpen] = await Promise.all([
      tx.tableSession.findFirst({ where: { tableId: fromTable.id, status: 'OPEN' } }),
      tx.tableSession.findFirst({ where: { tableId: targetTable.id, status: 'OPEN' } }),
    ]);

    if (!openSession) throw new ValidationError('Source table has no active session to move');
    if (targetOpen) throw new ConflictError(`Table ${targetTable.tableNumber} is already occupied`);

    await tx.tableSession.update({
      where: { id: openSession.id },
      data: { tableId: targetTable.id },
    });
    await tx.order.updateMany({
      where: { tableSessionId: openSession.id },
      data: { tableId: targetTable.id },
    });
    if (openSession.reservationId) {
      await tx.reservation.update({
        where: { id: openSession.reservationId },
        data: { tableId: targetTable.id },
      });
    }
    await tx.diningTable.update({
      where: { id: fromTable.id },
      data: { status: 'AVAILABLE' },
    });
    await tx.diningTable.update({
      where: { id: targetTable.id },
      data: { status: 'OCCUPIED' },
    });
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLE_MOVED', {
    fromTableId,
    targetTableId,
  });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
}

export async function mergeTables(
  ctx: RequestContext,
  tableIds: string[],
): Promise<{ mergedGroupId: string | null }> {
  const uniqueIds = Array.from(new Set(tableIds));
  if (uniqueIds.length === 1) {
    // Unmerge single table
    await ctx.db.diningTable.update({
      where: { id: uniqueIds[0]! },
      data: { mergedGroupId: null },
    });
    realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLES_MERGED', { tableIds: uniqueIds });
    return { mergedGroupId: null };
  }

  const groupId = `grp_${randomBytes(4).toString('hex')}`;
  await ctx.db.diningTable.updateMany({
    where: { id: { in: uniqueIds } },
    data: { mergedGroupId: groupId },
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'TABLES_MERGED', {
    tableIds: uniqueIds,
    mergedGroupId: groupId,
  });
  return { mergedGroupId: groupId };
}

export async function markReservationNoShow(
  ctx: RequestContext,
  reservationId: string,
): Promise<void> {
  const res = await ctx.db.reservation.findUnique({ where: { id: reservationId } });
  if (!res) throw new NotFoundError('Reservation not found');
  if (res.status !== 'CONFIRMED') {
    throw new ValidationError(`Reservation is already ${res.status}`);
  }

  await ctx.db.$transaction([
    ctx.db.reservation.update({
      where: { id: res.id },
      data: { status: 'NO_SHOW' },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'RESERVATION_NO_SHOW',
        entityType: 'Reservation',
        entityId: res.id,
        ip: ctx.ip,
        details: { ref: res.ref },
      },
    }),
  ]);

  realtimeBus.publish(ctx.tenant.id, 'floor', 'RESERVATION_NO_SHOW', {
    reservationId: res.id,
    ref: res.ref,
  });
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', { date: res.date });
}

/**
 * Finds CONFIRMED reservations past `Settings.noShowGraceMin` without a TableSession,
 * marks them NO_SHOW, writes an audit entry, and publishes floor updates.
 */
export async function processNoShowsForTenant(
  ctx: RequestContext,
  now = new Date(),
): Promise<number> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const graceMin = settings?.noShowGraceMin ?? 20;
  const cutoff = new Date(now.getTime() - graceMin * 60_000);

  const overdue = await ctx.db.reservation.findMany({
    where: {
      status: 'CONFIRMED',
      slotStartAt: { lte: cutoff },
      tableSession: { is: null },
    },
    select: { id: true, ref: true, tableId: true },
  });

  if (overdue.length === 0) return 0;

  await ctx.db.$transaction(async (tx) => {
    for (const r of overdue) {
      await tx.reservation.update({
        where: { id: r.id },
        data: { status: 'NO_SHOW' },
      });
      await tx.auditLog.create({
        data: {
          action: 'RESERVATION_AUTO_NO_SHOW',
          entityType: 'Reservation',
          entityId: r.id,
          details: { ref: r.ref, graceMin },
        },
      });
    }
  });

  for (const r of overdue) {
    realtimeBus.publish(ctx.tenant.id, 'floor', 'RESERVATION_NO_SHOW', {
      reservationId: r.id,
      ref: r.ref,
    });
  }
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return overdue.length;
}
