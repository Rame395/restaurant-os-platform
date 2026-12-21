import {
  AdminHoursResponseSchema,
  AdminMenuCategoryViewSchema,
  AdminMenuItemViewSchema,
  AdminMenuResponseSchema,
  AdminOffersResponseSchema,
  AdminOfferViewSchema,
  AdminPromosResponseSchema,
  AdminPromoViewSchema,
  AdminSettingsResponseSchema,
  AdminStaffListResponseSchema,
  AdminStaffViewSchema,
  AdminTablesResponseSchema,
  AdminTableViewSchema,
  AdminZoneViewSchema,
  FeatureFlagsSchema,
  ThemeTokensSchema,
  type AdminHoursResponse,
  type AdminMenuItemInput,
  type AdminMenuItemView,
  type AdminMenuResponse,
  type AdminOfferInput,
  type AdminOfferView,
  type AdminOffersResponse,
  type AdminPromoInput,
  type AdminPromoView,
  type AdminPromosResponse,
  type AdminSettingsResponse,
  type AdminStaffListResponse,
  type AdminStaffView,
  type AdminTableInput,
  type AdminTablesResponse,
  type AdminTableView,
  type AdminZoneInput,
  type AdminZoneView,
  type CreateSpecialDayRequest,
  type CreateStaffRequest,
  type UpdateAdminSettingsRequest,
  type UpdateOpeningHoursRequest,
  type UpdateStaffRequest,
} from '@shabankyo/shared';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../lib/errors.js';
import type { Prisma } from '../generated/tenant-client/index.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';
import { hashSecret } from './auth.service.js';

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'item'
  );
}

async function writeAudit(
  db: {
    auditLog: {
      create: (args: {
        data: {
          actorId: string | null;
          actorEmail: string | null;
          action: string;
          entityType: string;
          entityId: string | null;
          ip: string | null;
          details: Prisma.InputJsonValue;
        };
      }) => Promise<unknown>;
    };
  },
  ctx: RequestContext,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Prisma.InputJsonValue,
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: ctx.user?.id ?? null,
      actorEmail: ctx.user?.email ?? null,
      action,
      entityType,
      entityId,
      ip: ctx.ip,
      details,
    },
  });
}

/* ---------- Menu CRUD & 86 Toggle ---------- */

function serializeAdminMenuItem(item: {
  id: string;
  slug: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceMinor: number | null;
  subgroup: string | null;
  hasProtein: boolean;
  hasBase: boolean;
  hasSpice: boolean;
  isAvailable: boolean;
  isSpecial: boolean;
  sortOrder: number;
  prepStation: AdminMenuItemView['prepStation'];
  allergens: AdminMenuItemView['allergens'];
  category: { key: string; name: string };
}): AdminMenuItemView {
  return AdminMenuItemViewSchema.parse({
    id: item.id,
    slug: item.slug,
    categoryId: item.categoryId,
    categoryKey: item.category.key,
    categoryName: item.category.name,
    name: item.name,
    description: item.description,
    priceMinor: item.priceMinor,
    subgroup: item.subgroup,
    hasProtein: item.hasProtein,
    hasBase: item.hasBase,
    hasSpice: item.hasSpice,
    isAvailable: item.isAvailable,
    isSpecial: item.isSpecial,
    sortOrder: item.sortOrder,
    prepStation: item.prepStation,
    allergens: item.allergens,
  });
}

async function syncMenuItemModifierLinks(
  tx: RequestContext['db'],
  menuItemId: string,
  flags: { hasProtein: boolean; hasBase: boolean; hasSpice: boolean },
): Promise<void> {
  const desiredKeys: Array<{ key: string; sortOrder: number }> = [];
  if (flags.hasProtein) desiredKeys.push({ key: 'protein', sortOrder: 1 });
  if (flags.hasBase) desiredKeys.push({ key: 'base', sortOrder: 2 });
  if (flags.hasSpice) desiredKeys.push({ key: 'spice', sortOrder: 3 });

  await tx.menuItemModifierGroup.deleteMany({ where: { menuItemId } });
  if (desiredKeys.length === 0) return;

  const groups = await tx.modifierGroup.findMany({
    where: { key: { in: desiredKeys.map((d) => d.key) } },
  });
  const groupByKey = new Map(groups.map((g) => [g.key, g]));

  for (const desired of desiredKeys) {
    const group = groupByKey.get(desired.key);
    if (group) {
      await tx.menuItemModifierGroup.create({
        data: {
          menuItemId,
          modifierGroupId: group.id,
          sortOrder: desired.sortOrder,
        },
      });
    }
  }
}

export async function listAdminMenu(ctx: RequestContext): Promise<AdminMenuResponse> {
  const [categories, items] = await Promise.all([
    ctx.db.menuCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
    ctx.db.menuItem.findMany({
      orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      include: { category: { select: { key: true, name: true } } },
    }),
  ]);

  return AdminMenuResponseSchema.parse({
    categories: categories.map((c) =>
      AdminMenuCategoryViewSchema.parse({
        id: c.id,
        key: c.key,
        name: c.name,
        sortOrder: c.sortOrder,
        isActive: c.isActive,
      }),
    ),
    items: items.map(serializeAdminMenuItem),
  });
}

export async function createMenuItem(
  ctx: RequestContext,
  input: AdminMenuItemInput,
): Promise<AdminMenuItemView> {
  const category = await ctx.db.menuCategory.findUnique({ where: { id: input.categoryId } });
  if (!category) throw new NotFoundError('Menu category not found');

  const baseSlug = slugify(input.name);
  let candidate = baseSlug;
  let suffix = 1;
  while (await ctx.db.menuItem.findUnique({ where: { slug: candidate } })) {
    candidate = `${baseSlug}-${suffix++}`;
  }

  const created = await ctx.db.$transaction(async (tx) => {
    const maxSort = await tx.menuItem.aggregate({
      where: { categoryId: input.categoryId },
      _max: { sortOrder: true },
    });
    const item = await tx.menuItem.create({
      data: {
        slug: candidate,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description ?? null,
        priceMinor: input.priceMinor ?? null,
        subgroup: input.subgroup ?? null,
        hasProtein: input.hasProtein,
        hasBase: input.hasBase,
        hasSpice: input.hasSpice,
        isAvailable: input.isAvailable,
        isSpecial: input.isSpecial,
        prepStation: input.prepStation,
        allergens: input.allergens,
        sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
      },
      include: { category: { select: { key: true, name: true } } },
    });

    await syncMenuItemModifierLinks(tx as unknown as RequestContext['db'], item.id, {
      hasProtein: item.hasProtein,
      hasBase: item.hasBase,
      hasSpice: item.hasSpice,
    });

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_ITEM_CREATED',
      'MenuItem',
      item.id,
      { slug: item.slug, name: item.name, priceMinor: item.priceMinor },
    );

    return item;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { slug: created.slug });
  return serializeAdminMenuItem(created);
}

export async function updateMenuItem(
  ctx: RequestContext,
  id: string,
  input: AdminMenuItemInput,
): Promise<AdminMenuItemView> {
  const existing = await ctx.db.menuItem.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Menu item not found');

  const category = await ctx.db.menuCategory.findUnique({ where: { id: input.categoryId } });
  if (!category) throw new NotFoundError('Menu category not found');

  const updated = await ctx.db.$transaction(async (tx) => {
    const item = await tx.menuItem.update({
      where: { id },
      data: {
        categoryId: input.categoryId,
        name: input.name,
        description: input.description ?? null,
        priceMinor: input.priceMinor ?? null,
        subgroup: input.subgroup ?? null,
        hasProtein: input.hasProtein,
        hasBase: input.hasBase,
        hasSpice: input.hasSpice,
        isAvailable: input.isAvailable,
        isSpecial: input.isSpecial,
        prepStation: input.prepStation,
        allergens: input.allergens,
      },
      include: { category: { select: { key: true, name: true } } },
    });

    await syncMenuItemModifierLinks(tx as unknown as RequestContext['db'], item.id, {
      hasProtein: item.hasProtein,
      hasBase: item.hasBase,
      hasSpice: item.hasSpice,
    });

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_ITEM_UPDATED',
      'MenuItem',
      item.id,
      { slug: item.slug, name: item.name, priceMinor: item.priceMinor },
    );

    return item;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { slug: updated.slug });
  return serializeAdminMenuItem(updated);
}

export async function toggleMenuItemAvailability(
  ctx: RequestContext,
  id: string,
  isAvailable: boolean,
): Promise<AdminMenuItemView> {
  const existing = await ctx.db.menuItem.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Menu item not found');

  const updated = await ctx.db.$transaction(async (tx) => {
    const item = await tx.menuItem.update({
      where: { id },
      data: { isAvailable },
      include: { category: { select: { key: true, name: true } } },
    });

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_ITEM_86_TOGGLED',
      'MenuItem',
      item.id,
      { slug: item.slug, name: item.name, isAvailable },
    );

    return item;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', {
    itemId: updated.id,
    slug: updated.slug,
    isAvailable,
  });

  return serializeAdminMenuItem(updated);
}

export async function deleteMenuItem(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.menuItem.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Menu item not found');

  await ctx.db.$transaction(async (tx) => {
    await tx.menuItem.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_ITEM_DELETED',
      'MenuItem',
      id,
      { slug: existing.slug, name: existing.name },
    );
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { slug: existing.slug });
}

/* ---------- Tables & Zones CRUD ---------- */

export async function listAdminTables(ctx: RequestContext): Promise<AdminTablesResponse> {
  const [zones, tables] = await Promise.all([
    ctx.db.floorZone.findMany({ orderBy: { sortOrder: 'asc' } }),
    ctx.db.diningTable.findMany({
      orderBy: { tableNumber: 'asc' },
      include: { zone: { select: { name: true } } },
    }),
  ]);

  return AdminTablesResponseSchema.parse({
    zones: zones.map((z) =>
      AdminZoneViewSchema.parse({
        id: z.id,
        key: z.key,
        name: z.name,
        sortOrder: z.sortOrder,
      }),
    ),
    tables: tables.map((t) =>
      AdminTableViewSchema.parse({
        id: t.id,
        tableNumber: t.tableNumber,
        seats: t.seats,
        zoneId: t.zoneId,
        zoneName: t.zone.name,
        posX: t.posX,
        posY: t.posY,
        status: t.status,
        isActive: t.isActive,
      }),
    ),
  });
}

export async function createFloorZone(
  ctx: RequestContext,
  input: AdminZoneInput,
): Promise<AdminZoneView> {
  const exists = await ctx.db.floorZone.findUnique({ where: { key: input.key } });
  if (exists) throw new ConflictError(`Zone key "${input.key}" already exists`);

  const created = await ctx.db.$transaction(async (tx) => {
    const zone = await tx.floorZone.create({
      data: {
        key: input.key,
        name: input.name,
        sortOrder: input.sortOrder,
        translations: { en: input.name },
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'FLOOR_ZONE_CREATED',
      'FloorZone',
      zone.id,
      { key: zone.key, name: zone.name },
    );
    return zone;
  });

  return AdminZoneViewSchema.parse({
    id: created.id,
    key: created.key,
    name: created.name,
    sortOrder: created.sortOrder,
  });
}

export async function createDiningTable(
  ctx: RequestContext,
  input: AdminTableInput,
): Promise<AdminTableView> {
  const [zone, dup] = await Promise.all([
    ctx.db.floorZone.findUnique({ where: { id: input.zoneId } }),
    ctx.db.diningTable.findUnique({ where: { tableNumber: input.tableNumber } }),
  ]);
  if (!zone) throw new NotFoundError('Floor zone not found');
  if (dup) throw new ConflictError(`Table ${input.tableNumber} already exists`);

  const created = await ctx.db.$transaction(async (tx) => {
    const t = await tx.diningTable.create({
      data: {
        tableNumber: input.tableNumber,
        seats: input.seats,
        zoneId: input.zoneId,
        posX: input.posX,
        posY: input.posY,
        isActive: input.isActive,
      },
      include: { zone: { select: { name: true } } },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'DINING_TABLE_CREATED',
      'DiningTable',
      t.id,
      { tableNumber: t.tableNumber, seats: t.seats },
    );
    return t;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return AdminTableViewSchema.parse({
    id: created.id,
    tableNumber: created.tableNumber,
    seats: created.seats,
    zoneId: created.zoneId,
    zoneName: created.zone.name,
    posX: created.posX,
    posY: created.posY,
    status: created.status,
    isActive: created.isActive,
  });
}

export async function updateDiningTable(
  ctx: RequestContext,
  id: string,
  input: AdminTableInput,
): Promise<AdminTableView> {
  const [existing, zone, dup] = await Promise.all([
    ctx.db.diningTable.findUnique({ where: { id } }),
    ctx.db.floorZone.findUnique({ where: { id: input.zoneId } }),
    ctx.db.diningTable.findFirst({ where: { tableNumber: input.tableNumber, id: { not: id } } }),
  ]);
  if (!existing) throw new NotFoundError('Table not found');
  if (!zone) throw new NotFoundError('Floor zone not found');
  if (dup) throw new ConflictError(`Table ${input.tableNumber} already exists`);

  const updated = await ctx.db.$transaction(async (tx) => {
    const t = await tx.diningTable.update({
      where: { id },
      data: {
        tableNumber: input.tableNumber,
        seats: input.seats,
        zoneId: input.zoneId,
        posX: input.posX,
        posY: input.posY,
        isActive: input.isActive,
      },
      include: { zone: { select: { name: true } } },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'DINING_TABLE_UPDATED',
      'DiningTable',
      t.id,
      { tableNumber: t.tableNumber, seats: t.seats, isActive: t.isActive },
    );
    return t;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return AdminTableViewSchema.parse({
    id: updated.id,
    tableNumber: updated.tableNumber,
    seats: updated.seats,
    zoneId: updated.zoneId,
    zoneName: updated.zone.name,
    posX: updated.posX,
    posY: updated.posY,
    status: updated.status,
    isActive: updated.isActive,
  });
}

export async function deleteDiningTable(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.diningTable.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Table not found');

  const [openSessions, activeRes] = await Promise.all([
    ctx.db.tableSession.count({ where: { tableId: id, status: 'OPEN' } }),
    ctx.db.reservation.count({
      where: { tableId: id, status: { in: ['CONFIRMED', 'SEATED'] } },
    }),
  ]);
  if (openSessions > 0 || activeRes > 0) {
    throw new ConflictError(
      'Cannot delete a table with an open session or active reservation; deactivate it instead',
    );
  }

  await ctx.db.$transaction(async (tx) => {
    await tx.diningTable.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'DINING_TABLE_DELETED',
      'DiningTable',
      id,
      { tableNumber: existing.tableNumber },
    );
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
}

/* ---------- Opening Hours & Special Days ---------- */

export async function getAdminHours(ctx: RequestContext): Promise<AdminHoursResponse> {
  const [hours, specialDays] = await Promise.all([
    ctx.db.openingHours.findMany({ orderBy: { weekday: 'asc' } }),
    ctx.db.specialDay.findMany({ orderBy: { date: 'asc' } }),
  ]);

  return AdminHoursResponseSchema.parse({
    hours: hours.map((h) => ({
      weekday: h.weekday,
      openTime: h.openTime,
      closeTime: h.closeTime,
      isClosed: h.isClosed,
    })),
    specialDays: specialDays.map((s) => ({
      id: s.id,
      date: s.date.toISOString().slice(0, 10),
      label: s.label,
      openTime: s.openTime,
      closeTime: s.closeTime,
      isClosed: s.isClosed,
    })),
  });
}

export async function updateOpeningHours(
  ctx: RequestContext,
  input: UpdateOpeningHoursRequest,
): Promise<AdminHoursResponse> {
  const weekdays = new Set(input.hours.map((h) => h.weekday));
  if (weekdays.size !== 7) {
    throw new ValidationError('Must supply all 7 unique weekdays (0–6)');
  }

  await ctx.db.$transaction(async (tx) => {
    for (const h of input.hours) {
      await tx.openingHours.upsert({
        where: { weekday: h.weekday },
        update: {
          openTime: h.openTime,
          closeTime: h.closeTime,
          isClosed: h.isClosed,
        },
        create: {
          weekday: h.weekday,
          openTime: h.openTime,
          closeTime: h.closeTime,
          isClosed: h.isClosed,
        },
      });
    }
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'OPENING_HOURS_UPDATED',
      'OpeningHours',
      null,
      { daysUpdated: 7 },
    );
  });

  return getAdminHours(ctx);
}

export async function createSpecialDay(
  ctx: RequestContext,
  input: CreateSpecialDayRequest,
): Promise<void> {
  const dateObj = new Date(`${input.date}T00:00:00.000Z`);
  await ctx.db.$transaction(async (tx) => {
    const saved = await tx.specialDay.upsert({
      where: { date: dateObj },
      update: {
        label: input.label,
        openTime: input.openTime ?? null,
        closeTime: input.closeTime ?? null,
        isClosed: input.isClosed,
      },
      create: {
        date: dateObj,
        label: input.label,
        openTime: input.openTime ?? null,
        closeTime: input.closeTime ?? null,
        isClosed: input.isClosed,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'SPECIAL_DAY_SAVED',
      'SpecialDay',
      saved.id,
      { date: input.date, label: input.label, isClosed: input.isClosed },
    );
  });
}

export async function deleteSpecialDay(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.specialDay.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Special day override not found');

  await ctx.db.$transaction(async (tx) => {
    await tx.specialDay.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'SPECIAL_DAY_DELETED',
      'SpecialDay',
      id,
      { label: existing.label },
    );
  });
}

/* ---------- Promos & Offers CRUD ---------- */

export async function listAdminPromos(ctx: RequestContext): Promise<AdminPromosResponse> {
  const promos = await ctx.db.promo.findMany({ orderBy: { createdAt: 'desc' } });
  return AdminPromosResponseSchema.parse({
    promos: promos.map((p) =>
      AdminPromoViewSchema.parse({
        id: p.id,
        code: p.code,
        description: p.description,
        percentOff: p.percentOff,
        amountOffMinor: p.amountOffMinor,
        minOrderMinor: p.minOrderMinor,
        active: p.active,
      }),
    ),
  });
}

export async function createPromo(
  ctx: RequestContext,
  input: AdminPromoInput,
): Promise<AdminPromoView> {
  const code = input.code.trim().toUpperCase();
  if (!input.percentOff && !input.amountOffMinor) {
    throw new ValidationError('Provide either a percent discount or fixed amount discount');
  }
  const dup = await ctx.db.promo.findUnique({ where: { code } });
  if (dup) throw new ConflictError(`Promo code "${code}" already exists`);

  const created = await ctx.db.$transaction(async (tx) => {
    const promo = await tx.promo.create({
      data: {
        code,
        description: input.description ?? null,
        percentOff: input.percentOff ?? null,
        amountOffMinor: input.amountOffMinor ?? null,
        minOrderMinor: input.minOrderMinor ?? null,
        active: input.active,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'PROMO_CREATED',
      'Promo',
      promo.id,
      { code: promo.code, percentOff: promo.percentOff, amountOffMinor: promo.amountOffMinor },
    );
    return promo;
  });

  return AdminPromoViewSchema.parse({
    id: created.id,
    code: created.code,
    description: created.description,
    percentOff: created.percentOff,
    amountOffMinor: created.amountOffMinor,
    minOrderMinor: created.minOrderMinor,
    active: created.active,
  });
}

export async function updatePromo(
  ctx: RequestContext,
  id: string,
  input: AdminPromoInput,
): Promise<AdminPromoView> {
  const code = input.code.trim().toUpperCase();
  if (!input.percentOff && !input.amountOffMinor) {
    throw new ValidationError('Provide either a percent discount or fixed amount discount');
  }
  const [existing, dup] = await Promise.all([
    ctx.db.promo.findUnique({ where: { id } }),
    ctx.db.promo.findFirst({ where: { code, id: { not: id } } }),
  ]);
  if (!existing) throw new NotFoundError('Promo code not found');
  if (dup) throw new ConflictError(`Promo code "${code}" already exists`);

  const updated = await ctx.db.$transaction(async (tx) => {
    const promo = await tx.promo.update({
      where: { id },
      data: {
        code,
        description: input.description ?? null,
        percentOff: input.percentOff ?? null,
        amountOffMinor: input.amountOffMinor ?? null,
        minOrderMinor: input.minOrderMinor ?? null,
        active: input.active,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'PROMO_UPDATED',
      'Promo',
      promo.id,
      { code: promo.code, active: promo.active },
    );
    return promo;
  });

  return AdminPromoViewSchema.parse({
    id: updated.id,
    code: updated.code,
    description: updated.description,
    percentOff: updated.percentOff,
    amountOffMinor: updated.amountOffMinor,
    minOrderMinor: updated.minOrderMinor,
    active: updated.active,
  });
}

export async function deletePromo(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.promo.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Promo code not found');

  await ctx.db.$transaction(async (tx) => {
    await tx.promo.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'PROMO_DELETED',
      'Promo',
      id,
      { code: existing.code },
    );
  });
}

export async function listAdminOffers(ctx: RequestContext): Promise<AdminOffersResponse> {
  const offers = await ctx.db.offer.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] });
  return AdminOffersResponseSchema.parse({
    offers: offers.map((o) =>
      AdminOfferViewSchema.parse({
        id: o.id,
        slug: o.slug,
        type: o.type,
        title: o.title,
        description: o.description,
        meta: o.meta,
        promoCode: o.promoCode,
        eventDate: o.eventDate ? o.eventDate.toISOString().slice(0, 10) : null,
        eventTime: o.eventTime,
        active: o.active,
        sortOrder: o.sortOrder,
      }),
    ),
  });
}

export async function createOffer(
  ctx: RequestContext,
  input: AdminOfferInput,
): Promise<AdminOfferView> {
  const baseSlug = slugify(input.title);
  let candidate = baseSlug;
  let n = 1;
  while (await ctx.db.offer.findUnique({ where: { slug: candidate } })) {
    candidate = `${baseSlug}-${n++}`;
  }

  const created = await ctx.db.$transaction(async (tx) => {
    const offer = await tx.offer.create({
      data: {
        slug: candidate,
        type: input.type,
        title: input.title,
        description: input.description,
        meta: input.meta ?? null,
        promoCode: input.promoCode?.trim().toUpperCase() || null,
        eventDate: input.eventDate ? new Date(`${input.eventDate}T00:00:00.000Z`) : null,
        eventTime: input.eventTime ?? null,
        active: input.active,
        sortOrder: input.sortOrder,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'OFFER_CREATED',
      'Offer',
      offer.id,
      { slug: offer.slug, title: offer.title },
    );
    return offer;
  });

  return AdminOfferViewSchema.parse({
    id: created.id,
    slug: created.slug,
    type: created.type,
    title: created.title,
    description: created.description,
    meta: created.meta,
    promoCode: created.promoCode,
    eventDate: created.eventDate ? created.eventDate.toISOString().slice(0, 10) : null,
    eventTime: created.eventTime,
    active: created.active,
    sortOrder: created.sortOrder,
  });
}

export async function updateOffer(
  ctx: RequestContext,
  id: string,
  input: AdminOfferInput,
): Promise<AdminOfferView> {
  const existing = await ctx.db.offer.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Offer not found');

  const updated = await ctx.db.$transaction(async (tx) => {
    const offer = await tx.offer.update({
      where: { id },
      data: {
        type: input.type,
        title: input.title,
        description: input.description,
        meta: input.meta ?? null,
        promoCode: input.promoCode?.trim().toUpperCase() || null,
        eventDate: input.eventDate ? new Date(`${input.eventDate}T00:00:00.000Z`) : null,
        eventTime: input.eventTime ?? null,
        active: input.active,
        sortOrder: input.sortOrder,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'OFFER_UPDATED',
      'Offer',
      offer.id,
      { slug: offer.slug, active: offer.active },
    );
    return offer;
  });

  return AdminOfferViewSchema.parse({
    id: updated.id,
    slug: updated.slug,
    type: updated.type,
    title: updated.title,
    description: updated.description,
    meta: updated.meta,
    promoCode: updated.promoCode,
    eventDate: updated.eventDate ? updated.eventDate.toISOString().slice(0, 10) : null,
    eventTime: updated.eventTime,
    active: updated.active,
    sortOrder: updated.sortOrder,
  });
}

export async function deleteOffer(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.offer.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Offer not found');

  await ctx.db.$transaction(async (tx) => {
    await tx.offer.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'OFFER_DELETED',
      'Offer',
      id,
      { slug: existing.slug },
    );
  });
}

/* ---------- Staff CRUD ---------- */

export async function listAdminStaff(ctx: RequestContext): Promise<AdminStaffListResponse> {
  const staff = await ctx.db.staffUser.findMany({
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });
  return AdminStaffListResponseSchema.parse({
    staff: staff.map((s) =>
      AdminStaffViewSchema.parse({
        id: s.id,
        name: s.name,
        email: s.email,
        role: s.role,
        active: s.active,
        lastLoginAt: s.lastLoginAt ? s.lastLoginAt.toISOString() : null,
        createdAt: s.createdAt.toISOString(),
      }),
    ),
  });
}

export async function createStaffMember(
  ctx: RequestContext,
  input: CreateStaffRequest,
): Promise<AdminStaffView> {
  if (input.role === 'OWNER' && ctx.user?.role !== 'OWNER') {
    throw new ForbiddenError('Only an Owner can create another Owner account');
  }

  const email = input.email.trim().toLowerCase();
  const dup = await ctx.db.staffUser.findUnique({ where: { email } });
  if (dup) throw new ConflictError(`Staff email "${email}" already exists`);

  const [passwordHash, pinHash] = await Promise.all([
    hashSecret(input.password),
    hashSecret(input.pin),
  ]);

  const created = await ctx.db.$transaction(async (tx) => {
    const member = await tx.staffUser.create({
      data: {
        name: input.name,
        email,
        role: input.role,
        passwordHash,
        pinHash,
        active: input.active,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'STAFF_CREATED',
      'StaffUser',
      member.id,
      { email: member.email, role: member.role },
    );
    return member;
  });

  return AdminStaffViewSchema.parse({
    id: created.id,
    name: created.name,
    email: created.email,
    role: created.role,
    active: created.active,
    lastLoginAt: null,
    createdAt: created.createdAt.toISOString(),
  });
}

export async function updateStaffMember(
  ctx: RequestContext,
  id: string,
  input: UpdateStaffRequest,
): Promise<AdminStaffView> {
  const existing = await ctx.db.staffUser.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Staff member not found');

  if ((existing.role === 'OWNER' || input.role === 'OWNER') && ctx.user?.role !== 'OWNER') {
    throw new ForbiddenError('Only an Owner can modify Owner accounts or roles');
  }

  const demotingOwner = existing.role === 'OWNER' && input.role && input.role !== 'OWNER';
  const deactivatingOwner = existing.role === 'OWNER' && input.active === false;
  if (demotingOwner || deactivatingOwner) {
    const otherActiveOwners = await ctx.db.staffUser.count({
      where: { role: 'OWNER', active: true, id: { not: existing.id } },
    });
    if (otherActiveOwners === 0) {
      throw new ConflictError('Cannot deactivate or demote the last active Owner');
    }
  }

  const nextPasswordHash = input.password ? await hashSecret(input.password) : undefined;
  const nextPinHash = input.pin ? await hashSecret(input.pin) : undefined;
  const bumpVersion = Boolean(
    input.password || input.pin || input.role !== undefined || input.active !== undefined,
  );

  const updated = await ctx.db.$transaction(async (tx) => {
    const member = await tx.staffUser.update({
      where: { id },
      data: {
        ...(input.name ? { name: input.name } : {}),
        ...(input.role ? { role: input.role } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
        ...(nextPinHash ? { pinHash: nextPinHash } : {}),
        ...(bumpVersion ? { tokenVersion: { increment: 1 } } : {}),
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'STAFF_UPDATED',
      'StaffUser',
      member.id,
      {
        email: member.email,
        role: member.role,
        active: member.active,
        pinChanged: Boolean(input.pin),
        passwordChanged: Boolean(input.password),
      },
    );
    return member;
  });

  return AdminStaffViewSchema.parse({
    id: updated.id,
    name: updated.name,
    email: updated.email,
    role: updated.role,
    active: updated.active,
    lastLoginAt: updated.lastLoginAt ? updated.lastLoginAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
  });
}

/* ---------- Settings & Feature Flags ---------- */

export async function getAdminSettings(ctx: RequestContext): Promise<AdminSettingsResponse> {
  const [settings, flags] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
  ]);
  if (!settings || !flags) throw new NotFoundError('Tenant settings have not been seeded');

  return AdminSettingsResponseSchema.parse({
    name: settings.name,
    tagline: settings.tagline,
    addressLine1: settings.addressLine1,
    cityPostcode: settings.cityPostcode,
    country: settings.country,
    phone: settings.phone,
    email: settings.email,
    vatNumber: settings.vatNumber,
    currency: settings.currency,
    currencySymbol: settings.currencySymbol,
    vatRateBp: settings.vatRateBp,
    pricesIncludeVat: settings.pricesIncludeVat,
    bookingMinutes: settings.bookingMinutes,
    bookingSlotIntervalMin: settings.bookingSlotIntervalMin,
    bookingCutoffMin: settings.bookingCutoffMin,
    noShowGraceMin: settings.noShowGraceMin,
    autoAcceptOnlineOrders: settings.autoAcceptOnlineOrders,
    requireTableCleaning: settings.requireTableCleaning,
    kdsWarnMinutes: settings.kdsWarnMinutes,
    kdsLateMinutes: settings.kdsLateMinutes,
    displayFadeMinutes: settings.displayFadeMinutes,
    retentionDays: settings.retentionDays,
    timezone: settings.timezone,
    themeTokens: ThemeTokensSchema.parse(settings.themeTokens),
    featureFlags: FeatureFlagsSchema.parse({
      kds: flags.kds,
      hallScreen: flags.hallScreen,
      onlineOrdering: flags.onlineOrdering,
      reservations: flags.reservations,
      stripe: flags.stripe,
      threeHero: flags.threeHero,
    }),
  });
}

export async function updateAdminSettings(
  ctx: RequestContext,
  input: UpdateAdminSettingsRequest,
): Promise<AdminSettingsResponse> {
  await ctx.db.$transaction(async (tx) => {
    const { featureFlags, themeTokens, ...rest } = input;
    await tx.settings.update({
      where: { id: 'default' },
      data: {
        ...rest,
        ...(themeTokens ? { themeTokens: themeTokens as object } : {}),
      },
    });
    if (featureFlags) {
      await tx.featureFlags.update({
        where: { id: 'default' },
        data: featureFlags,
      });
    }
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'SETTINGS_UPDATED',
      'Settings',
      'default',
      { updatedFields: Object.keys(input) },
    );
  });

  return getAdminSettings(ctx);
}

/* ---------- UK GDPR Export & Erasure ---------- */

export async function exportCustomerDataByEmail(
  ctx: RequestContext,
  emailInput: string,
): Promise<Record<string, unknown>> {
  const email = emailInput.trim().toLowerCase();
  const customer = await ctx.db.customer.findUnique({
    where: { email },
    include: {
      reservations: { orderBy: { createdAt: 'desc' } },
      orders: { orderBy: { createdAt: 'desc' } },
      visitRecords: { orderBy: { visitedAt: 'desc' } },
    },
  });
  if (!customer) throw new NotFoundError('No customer record found for that email');

  await writeAudit(ctx.db, ctx, 'GDPR_DATA_EXPORTED', 'Customer', customer.id, { email });

  return {
    exportedAt: new Date().toISOString(),
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      marketingConsent: customer.marketingConsent,
      consentAt: customer.consentAt?.toISOString() ?? null,
    },
    reservations: customer.reservations.map((r) => ({
      ref: r.ref,
      date: r.date,
      time: r.time,
      partySize: r.partySize,
      status: r.status,
    })),
    orders: customer.orders.map((o) => ({
      orderNumber: o.orderNumber,
      type: o.type,
      status: o.status,
      totalMinor: o.totalMinor,
      receivedAt: o.receivedAt.toISOString(),
    })),
    visitRecords: customer.visitRecords.map((v) => ({
      tableNumber: v.tableNumber,
      totalMinor: v.totalMinor,
      visitedAt: v.visitedAt.toISOString(),
    })),
  };
}

export async function deleteCustomerDataByEmail(
  ctx: RequestContext,
  emailInput: string,
): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  const customer = await ctx.db.customer.findUnique({ where: { email } });
  if (!customer) throw new NotFoundError('No customer record found for that email');

  await ctx.db.$transaction(async (tx) => {
    await tx.reservation.updateMany({
      where: { OR: [{ customerId: customer.id }, { guestEmail: email }] },
      data: {
        customerId: null,
        guestName: 'Deleted Guest',
        guestPhone: '0000000000',
        guestEmail: `erased-${customer.id}@redacted.local`,
        notes: null,
      },
    });
    await tx.order.updateMany({
      where: { customerId: customer.id },
      data: {
        customerId: null,
        guestName: null,
        guestPhone: null,
        deliveryAddress: null,
      },
    });
    await tx.visitRecord.updateMany({
      where: { customerId: customer.id },
      data: {
        customerId: null,
        guestName: null,
      },
    });
    await tx.customer.delete({ where: { id: customer.id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'GDPR_DATA_DELETED',
      'Customer',
      customer.id,
      { email },
    );
  });
}
