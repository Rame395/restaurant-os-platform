import {
  AdminCombinableGroupViewSchema,
  AdminFloorViewSchema,
  AdminHoursResponseSchema,
  AdminMenuCategoryViewSchema,
  AdminMenuItemViewSchema,
  AdminMenuResponseSchema,
  AdminModifierGroupViewSchema,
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
  BulkQrLinksResponseSchema,
  FeatureFlagsSchema,
  FloorFixtureSchema,
  GuestHubConfigSchema,
  PanoramaSpotSchema,
  PrintConfigSchema,
  QrOrderGuardConfigSchema,
  resolveEffectivePermissions,
  resolveMenuItemPricing,
  SiteConfigSchema,
  SocialLinksSchema,
  TableQrLinkResponseSchema,
  ThemeTokensSchema,
  type AdminCombinableGroupInput,
  type AdminCombinableGroupView,
  type AdminFloorInput,
  type AdminFloorLayoutSave,
  type AdminFloorUpdate,
  type AdminFloorView,
  type AdminHoursResponse,
  type AdminCategoryDiscountInput,
  type AdminCategoryDiscountResponse,
  type AdminMenuCategoryInput,
  type AdminMenuCategoryUpdate,
  type AdminMenuCategoryView,
  type AdminMenuItemInput,
  type AdminMenuItemView,
  type AdminMenuResponse,
  type AdminModifierGroupInput,
  type AdminModifierGroupView,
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
  type BulkQrLinksRequest,
  type BulkQrLinksResponse,
  type CreateSpecialDayRequest,
  type CreateStaffRequest,
  type FloorFixture,
  type HomeSectionBlock,
  type PanoramaSpot,
  type SaveFloor360Calibration,
  type TableQrLinkResponse,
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
import { assertUniqueActivePin, hashSecret } from './auth.service.js';
import { signTableQrToken } from '../lib/qr-token.js';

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

function sanitizeMediaImageUrl(
  raw: string | null | undefined,
  maxLen = 350_000,
  label = 'Image URL',
): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLen) {
    throw new ValidationError(`${label} exceeds maximum allowed length`);
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  throw new ValidationError(
    `${label} must be an https://, http://, local / path, or base64 image data URL`,
  );
}

function sanitizeDishImageUrl(raw: string | null | undefined): string | null {
  return sanitizeMediaImageUrl(raw, 350_000, 'Dish image');
}

function normalizeTranslations(input: Record<string, string> | undefined): Record<string, string> {
  if (!input) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) {
    const key = k.trim();
    const val = v.trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function serializeAdminMenuItem(item: {
  id: string;
  slug: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceMinor: number | null;
  offerPriceMinor?: number | null;
  offerPercentOff?: number | null;
  offerLabel?: string | null;
  offerStartsAt?: Date | null;
  offerEndsAt?: Date | null;
  subgroup: string | null;
  hasProtein: boolean;
  hasBase: boolean;
  hasSpice: boolean;
  isAvailable: boolean;
  isSpecial: boolean;
  stockRemaining?: number | null;
  sortOrder: number;
  imageUrl?: string | null;
  prepStation: AdminMenuItemView['prepStation'];
  allergens: AdminMenuItemView['allergens'];
  translations?: unknown;
  category: { key: string; name: string };
  modifierGroups?: Array<{ modifierGroupId: string }>;
}): AdminMenuItemView {
  const translations =
    item.translations && typeof item.translations === 'object' && !Array.isArray(item.translations)
      ? (item.translations as Record<string, string>)
      : {};
  const pricing = resolveMenuItemPricing(item);
  return AdminMenuItemViewSchema.parse({
    id: item.id,
    slug: item.slug,
    categoryId: item.categoryId,
    categoryKey: item.category.key,
    categoryName: item.category.name,
    name: item.name,
    description: item.description,
    priceMinor: item.priceMinor,
    offerPriceMinor: item.offerPriceMinor ?? null,
    offerPercentOff: item.offerPercentOff ?? null,
    offerLabel: item.offerLabel ?? null,
    offerStartsAt: item.offerStartsAt ? item.offerStartsAt.toISOString() : null,
    offerEndsAt: item.offerEndsAt ? item.offerEndsAt.toISOString() : null,
    effectivePriceMinor: pricing.effectivePriceMinor,
    hasActiveOffer: pricing.hasActiveOffer,
    offerBadge: pricing.offerBadge,
    subgroup: item.subgroup,
    hasProtein: item.hasProtein,
    hasBase: item.hasBase,
    hasSpice: item.hasSpice,
    isAvailable: item.isAvailable,
    isSpecial: item.isSpecial,
    stockRemaining: item.stockRemaining ?? null,
    sortOrder: item.sortOrder,
    imageUrl: item.imageUrl ?? null,
    prepStation: item.prepStation,
    allergens: item.allergens,
    translations,
    modifierGroupIds: (item.modifierGroups ?? []).map((m) => m.modifierGroupId),
  });
}

function normalizeMenuOfferInput(input: AdminMenuItemInput) {
  const rawPrice = input.priceMinor ?? null;
  const offerPriceMinor = input.offerPriceMinor ?? null;
  const offerPercentOff = offerPriceMinor == null ? (input.offerPercentOff ?? null) : null;

  if (offerPriceMinor != null) {
    if (rawPrice == null || rawPrice <= 0) {
      throw new ValidationError('Set a regular dish price before adding an offer price');
    }
    if (offerPriceMinor >= rawPrice) {
      throw new ValidationError('Offer price must be lower than the regular price');
    }
  }

  const offerLabel = input.offerLabel?.trim() || null;
  const offerStartsAt = input.offerStartsAt ? new Date(input.offerStartsAt) : null;
  const offerEndsAt = input.offerEndsAt ? new Date(input.offerEndsAt) : null;

  if (offerStartsAt && offerEndsAt && offerEndsAt.getTime() <= offerStartsAt.getTime()) {
    throw new ValidationError('Offer end time must be after start time');
  }

  return {
    offerPriceMinor,
    offerPercentOff,
    offerLabel,
    offerStartsAt,
    offerEndsAt,
  };
}

async function resolveAndSyncModifierLinks(
  tx: RequestContext['db'],
  menuItemId: string | null,
  input: {
    hasProtein: boolean;
    hasBase: boolean;
    hasSpice: boolean;
    modifierGroupIds?: string[];
  },
): Promise<{ hasProtein: boolean; hasBase: boolean; hasSpice: boolean }> {
  if (input.modifierGroupIds !== undefined) {
    const uniqueIds = Array.from(new Set(input.modifierGroupIds));
    const groups =
      uniqueIds.length > 0
        ? await tx.modifierGroup.findMany({
            where: { id: { in: uniqueIds } },
            select: { id: true, key: true },
          })
        : [];
    const byId = new Map(groups.map((g) => [g.id, g]));
    const ordered = uniqueIds
      .map((id) => byId.get(id))
      .filter((g): g is { id: string; key: string } => Boolean(g));

    if (menuItemId) {
      await tx.menuItemModifierGroup.deleteMany({ where: { menuItemId } });
      for (let i = 0; i < ordered.length; i++) {
        await tx.menuItemModifierGroup.create({
          data: {
            menuItemId,
            modifierGroupId: ordered[i]!.id,
            sortOrder: i + 1,
          },
        });
      }
    }

    const keys = new Set(ordered.map((g) => g.key));
    return {
      hasProtein: keys.has('protein'),
      hasBase: keys.has('base'),
      hasSpice: keys.has('spice'),
    };
  }

  if (menuItemId) {
    const desiredKeys: Array<{ key: string; sortOrder: number }> = [];
    if (input.hasProtein) desiredKeys.push({ key: 'protein', sortOrder: 1 });
    if (input.hasBase) desiredKeys.push({ key: 'base', sortOrder: 2 });
    if (input.hasSpice) desiredKeys.push({ key: 'spice', sortOrder: 3 });

    await tx.menuItemModifierGroup.deleteMany({ where: { menuItemId } });
    if (desiredKeys.length > 0) {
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
  }

  return {
    hasProtein: input.hasProtein,
    hasBase: input.hasBase,
    hasSpice: input.hasSpice,
  };
}

export async function listAdminMenu(ctx: RequestContext): Promise<AdminMenuResponse> {
  const [categories, items, modifierGroups] = await Promise.all([
    ctx.db.menuCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
    ctx.db.menuItem.findMany({
      orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        category: { select: { key: true, name: true } },
        modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { modifierGroupId: true } },
      },
    }),
    ctx.db.modifierGroup.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { options: { orderBy: { sortOrder: 'asc' } } },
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
        translations:
          c.translations && typeof c.translations === 'object' && !Array.isArray(c.translations)
            ? (c.translations as Record<string, string>)
            : {},
      }),
    ),
    items: items.map(serializeAdminMenuItem),
    modifierGroups: modifierGroups.map((g) =>
      AdminModifierGroupViewSchema.parse({
        id: g.id,
        key: g.key,
        name: g.name,
        required: g.required,
        multiSelect: g.multiSelect,
        sortOrder: g.sortOrder,
        options: g.options.map((o) => ({
          id: o.id,
          key: o.key,
          label: o.label,
          priceMinor: o.priceMinor,
          isDefault: o.isDefault,
          sortOrder: o.sortOrder,
        })),
      }),
    ),
  });
}

export async function createMenuItem(
  ctx: RequestContext,
  input: AdminMenuItemInput,
): Promise<AdminMenuItemView> {
  const imageUrl = sanitizeDishImageUrl(input.imageUrl);
  const translations = normalizeTranslations(input.translations);
  const offerData = normalizeMenuOfferInput(input);

  const category = await ctx.db.menuCategory.findUnique({ where: { id: input.categoryId } });
  if (!category) throw new NotFoundError('Menu category not found');

  const baseSlug = slugify(input.name);
  let candidate = baseSlug;
  let suffix = 1;
  while (await ctx.db.menuItem.findUnique({ where: { slug: candidate } })) {
    candidate = `${baseSlug}-${suffix++}`;
  }

  const created = await ctx.db.$transaction(async (tx) => {
    const resolvedFlags = await resolveAndSyncModifierLinks(
      tx as unknown as RequestContext['db'],
      null,
      input,
    );
    const maxSort = await tx.menuItem.aggregate({
      where: { categoryId: input.categoryId },
      _max: { sortOrder: true },
    });
    const item = await tx.menuItem.create({
      data: {
        slug: candidate,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description || null,
        priceMinor: input.priceMinor ?? null,
        offerPriceMinor: offerData.offerPriceMinor,
        offerPercentOff: offerData.offerPercentOff,
        offerLabel: offerData.offerLabel,
        offerStartsAt: offerData.offerStartsAt,
        offerEndsAt: offerData.offerEndsAt,
        subgroup: input.subgroup || null,
        imageUrl,
        translations,
        hasProtein: resolvedFlags.hasProtein,
        hasBase: resolvedFlags.hasBase,
        hasSpice: resolvedFlags.hasSpice,
        isAvailable: input.isAvailable,
        isSpecial: input.isSpecial,
        stockRemaining: input.stockRemaining ?? null,
        prepStation: input.prepStation,
        allergens: input.allergens,
        sortOrder: input.sortOrder ?? (maxSort._max.sortOrder ?? 0) + 1,
      },
      include: {
        category: { select: { key: true, name: true } },
        modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { modifierGroupId: true } },
      },
    });

    await resolveAndSyncModifierLinks(tx as unknown as RequestContext['db'], item.id, input);

    const refreshed =
      input.modifierGroupIds !== undefined
        ? await tx.menuItem.findUniqueOrThrow({
            where: { id: item.id },
            include: {
              category: { select: { key: true, name: true } },
              modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { modifierGroupId: true } },
            },
          })
        : item;

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_ITEM_CREATED',
      'MenuItem',
      item.id,
      { slug: item.slug, name: item.name, priceMinor: item.priceMinor },
    );

    return refreshed;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { slug: created.slug });
  return serializeAdminMenuItem(created);
}

export async function updateMenuItem(
  ctx: RequestContext,
  id: string,
  input: AdminMenuItemInput,
): Promise<AdminMenuItemView> {
  const imageUrl = sanitizeDishImageUrl(input.imageUrl);
  const offerData = normalizeMenuOfferInput(input);
  const existing = await ctx.db.menuItem.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Menu item not found');

  const category = await ctx.db.menuCategory.findUnique({ where: { id: input.categoryId } });
  if (!category) throw new NotFoundError('Menu category not found');

  const updated = await ctx.db.$transaction(async (tx) => {
    const resolvedFlags = await resolveAndSyncModifierLinks(
      tx as unknown as RequestContext['db'],
      id,
      input,
    );
    const item = await tx.menuItem.update({
      where: { id },
      data: {
        categoryId: input.categoryId,
        name: input.name,
        description: input.description || null,
        priceMinor: input.priceMinor ?? null,
        offerPriceMinor: offerData.offerPriceMinor,
        offerPercentOff: offerData.offerPercentOff,
        offerLabel: offerData.offerLabel,
        offerStartsAt: offerData.offerStartsAt,
        offerEndsAt: offerData.offerEndsAt,
        subgroup: input.subgroup || null,
        ...(input.imageUrl !== undefined ? { imageUrl } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.translations !== undefined
          ? { translations: normalizeTranslations(input.translations) }
          : {}),
        hasProtein: resolvedFlags.hasProtein,
        hasBase: resolvedFlags.hasBase,
        hasSpice: resolvedFlags.hasSpice,
        isAvailable: input.isAvailable,
        isSpecial: input.isSpecial,
        ...(input.stockRemaining !== undefined ? { stockRemaining: input.stockRemaining } : {}),
        prepStation: input.prepStation,
        allergens: input.allergens,
      },
      include: {
        category: { select: { key: true, name: true } },
        modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { modifierGroupId: true } },
      },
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
      include: {
        category: { select: { key: true, name: true } },
        modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { modifierGroupId: true } },
      },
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

export async function createMenuCategory(
  ctx: RequestContext,
  input: AdminMenuCategoryInput,
): Promise<AdminMenuCategoryView> {
  const existing = await ctx.db.menuCategory.findUnique({ where: { key: input.key } });
  if (existing) throw new ConflictError(`Category key "${input.key}" already exists`);

  const created = await ctx.db.$transaction(async (tx) => {
    const maxSort = await tx.menuCategory.aggregate({ _max: { sortOrder: true } });
    const category = await tx.menuCategory.create({
      data: {
        key: input.key,
        name: input.name,
        sortOrder: input.sortOrder ?? (maxSort._max.sortOrder ?? 0) + 1,
        isActive: input.isActive,
        translations: {
          en: input.name,
          ...normalizeTranslations(input.translations),
        },
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_CATEGORY_CREATED',
      'MenuCategory',
      category.id,
      { key: category.key, name: category.name },
    );
    return category;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { categoryKey: created.key });
  return AdminMenuCategoryViewSchema.parse({
    id: created.id,
    key: created.key,
    name: created.name,
    sortOrder: created.sortOrder,
    isActive: created.isActive,
    translations:
      created.translations && typeof created.translations === 'object'
        ? (created.translations as Record<string, string>)
        : {},
  });
}

export async function updateMenuCategory(
  ctx: RequestContext,
  id: string,
  input: AdminMenuCategoryUpdate,
): Promise<AdminMenuCategoryView> {
  const existing = await ctx.db.menuCategory.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Menu category not found');

  const existingTranslations =
    existing.translations && typeof existing.translations === 'object'
      ? (existing.translations as Record<string, string>)
      : {};

  const updated = await ctx.db.$transaction(async (tx) => {
    const category = await tx.menuCategory.update({
      where: { id },
      data: {
        name: input.name,
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        translations: {
          ...existingTranslations,
          en: input.name,
        },
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_CATEGORY_UPDATED',
      'MenuCategory',
      id,
      { key: category.key, name: category.name, sortOrder: category.sortOrder },
    );
    return category;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { categoryKey: updated.key });
  return AdminMenuCategoryViewSchema.parse({
    id: updated.id,
    key: updated.key,
    name: updated.name,
    sortOrder: updated.sortOrder,
    isActive: updated.isActive,
    translations:
      updated.translations && typeof updated.translations === 'object'
        ? (updated.translations as Record<string, string>)
        : {},
  });
}

export async function deleteMenuCategory(
  ctx: RequestContext,
  id: string,
  reassignToCategoryId?: string,
): Promise<void> {
  const existing = await ctx.db.menuCategory.findUnique({
    where: { id },
    include: { _count: { select: { items: true } } },
  });
  if (!existing) throw new NotFoundError('Menu category not found');
  if (existing._count.items > 0) {
    if (!reassignToCategoryId) {
      throw new ConflictError(
        `Cannot delete "${existing.name}" because it still contains ${existing._count.items} dish${existing._count.items === 1 ? '' : 'es'}. Move or delete them first.`,
      );
    }
    if (reassignToCategoryId === id) {
      throw new ValidationError('Choose a different category to move dishes into');
    }
    const target = await ctx.db.menuCategory.findUnique({ where: { id: reassignToCategoryId } });
    if (!target) {
      throw new NotFoundError('Target category not found');
    }
  }

  await ctx.db.$transaction(async (tx) => {
    if (existing._count.items > 0 && reassignToCategoryId) {
      await tx.menuItem.updateMany({
        where: { categoryId: id },
        data: { categoryId: reassignToCategoryId },
      });
    }
    await tx.menuCategory.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_CATEGORY_DELETED',
      'MenuCategory',
      id,
      {
        key: existing.key,
        name: existing.name,
        movedItemCount: existing._count.items,
        reassignedToCategoryId: reassignToCategoryId ?? null,
      },
    );
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { categoryKey: existing.key });
}

export async function applyCategoryDiscount(
  ctx: RequestContext,
  categoryId: string,
  input: AdminCategoryDiscountInput,
): Promise<AdminCategoryDiscountResponse> {
  const existing = await ctx.db.menuCategory.findUnique({ where: { id: categoryId } });
  if (!existing) throw new NotFoundError('Menu category not found');

  if (input.mode === 'PERCENT') {
    if (input.offerPercentOff == null || input.offerPercentOff < 1 || input.offerPercentOff > 90) {
      throw new ValidationError('Discount percentage must be between 1% and 90%');
    }
    const startsAt = input.offerStartsAt ? new Date(input.offerStartsAt) : null;
    const endsAt = input.offerEndsAt ? new Date(input.offerEndsAt) : null;
    if (startsAt && endsAt && startsAt.getTime() >= endsAt.getTime()) {
      throw new ValidationError('Offer end time must be after start time');
    }
  }

  const updatedCount = await ctx.db.$transaction(async (tx) => {
    const res =
      input.mode === 'CLEAR'
        ? await tx.menuItem.updateMany({
            where: { categoryId },
            data: {
              offerPriceMinor: null,
              offerPercentOff: null,
              offerLabel: null,
              offerStartsAt: null,
              offerEndsAt: null,
            },
          })
        : await tx.menuItem.updateMany({
            where: { categoryId, priceMinor: { gt: 0 } },
            data: {
              offerPriceMinor: null,
              offerPercentOff: input.offerPercentOff!,
              offerLabel: input.offerLabel?.trim() || null,
              offerStartsAt: input.offerStartsAt ? new Date(input.offerStartsAt) : null,
              offerEndsAt: input.offerEndsAt ? new Date(input.offerEndsAt) : null,
            },
          });

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MENU_CATEGORY_DISCOUNT_UPDATED',
      'MenuCategory',
      categoryId,
      {
        categoryName: existing.name,
        mode: input.mode,
        offerPercentOff: input.offerPercentOff ?? null,
        updatedCount: res.count,
      },
    );
    return res.count;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { categoryKey: existing.key });
  return { updatedCount };
}

export async function createModifierGroup(
  ctx: RequestContext,
  input: AdminModifierGroupInput,
): Promise<AdminModifierGroupView> {
  const baseKey = slugify(input.name);
  let keyCandidate = baseKey;
  let suffix = 1;
  while (await ctx.db.modifierGroup.findUnique({ where: { key: keyCandidate } })) {
    keyCandidate = `${baseKey}-${suffix++}`;
  }

  const created = await ctx.db.$transaction(async (tx) => {
    const maxSort = await tx.modifierGroup.aggregate({ _max: { sortOrder: true } });
    const usedOptionKeys = new Set<string>();
    const optionRows = input.options.map((opt, idx) => {
      const optBase = slugify(opt.label);
      let optKey = optBase;
      let optIdx = 1;
      while (usedOptionKeys.has(optKey)) {
        optKey = `${optBase}-${optIdx++}`;
      }
      usedOptionKeys.add(optKey);
      return {
        key: optKey,
        label: opt.label,
        priceMinor: opt.priceMinor,
        isDefault: opt.isDefault,
        sortOrder: idx + 1,
        translations: { en: opt.label },
      };
    });

    const group = await tx.modifierGroup.create({
      data: {
        key: keyCandidate,
        name: input.name,
        required: input.required,
        multiSelect: input.multiSelect,
        sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
        translations: { en: input.name },
        options: {
          create: optionRows,
        },
      },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
      },
    });

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MODIFIER_GROUP_CREATED',
      'ModifierGroup',
      group.id,
      { key: group.key, name: group.name, optionCount: group.options.length },
    );

    return group;
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { modifierGroupKey: created.key });
  return AdminModifierGroupViewSchema.parse({
    id: created.id,
    key: created.key,
    name: created.name,
    required: created.required,
    multiSelect: created.multiSelect,
    sortOrder: created.sortOrder,
    options: created.options.map((o) => ({
      id: o.id,
      key: o.key,
      label: o.label,
      priceMinor: o.priceMinor,
      isDefault: o.isDefault,
      sortOrder: o.sortOrder,
    })),
  });
}

export async function deleteModifierGroup(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.modifierGroup.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Modifier group not found');

  await ctx.db.$transaction(async (tx) => {
    await tx.modifierGroup.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'MODIFIER_GROUP_DELETED',
      'ModifierGroup',
      id,
      { key: existing.key, name: existing.name },
    );
  });

  realtimeBus.publish(ctx.tenant.id, 'pos', 'MENU_UPDATED', { modifierGroupKey: existing.key });
}

/* ---------- Floors, Tables & Zones CRUD ---------- */

function parseFloorFixtures(raw: unknown): FloorFixture[] {
  if (!Array.isArray(raw)) return [];
  const parsed: FloorFixture[] = [];
  for (const item of raw) {
    const res = FloorFixtureSchema.safeParse(item);
    if (res.success) parsed.push(res.data);
  }
  return parsed;
}

function parsePanoramaSpots(raw: unknown): PanoramaSpot[] {
  if (!Array.isArray(raw)) return [];
  const parsed: PanoramaSpot[] = [];
  for (const item of raw) {
    const res = PanoramaSpotSchema.safeParse(item);
    if (res.success) parsed.push(res.data);
  }
  return parsed;
}

function serializeFloor(
  f: {
    id: string;
    key: string;
    name: string;
    level: number;
    canvasWidth: number;
    canvasHeight: number;
    fixtures: unknown;
    blueprintUrl?: string | null;
    panorama360Url?: string | null;
    panoramaSpots?: unknown;
    isActive: boolean;
    sortOrder: number;
    _count?: { tables: number };
  },
  explicitCount?: number,
): AdminFloorView {
  return AdminFloorViewSchema.parse({
    id: f.id,
    key: f.key,
    name: f.name,
    level: f.level,
    canvasWidth: f.canvasWidth,
    canvasHeight: f.canvasHeight,
    fixtures: parseFloorFixtures(f.fixtures),
    blueprintUrl: f.blueprintUrl ?? null,
    panorama360Url: f.panorama360Url ?? null,
    panoramaSpots: parsePanoramaSpots(f.panoramaSpots),
    isActive: f.isActive,
    sortOrder: f.sortOrder,
    tableCount: explicitCount ?? f._count?.tables ?? 0,
  });
}

function serializeAdminTable(t: {
  id: string;
  tableNumber: number;
  label: string | null;
  minSeats: number;
  seats: number;
  floorId: string | null;
  floor: { name: string } | null;
  zoneId: string;
  zone: { name: string };
  shape: AdminTableView['shape'];
  posX: number;
  posY: number;
  width: number;
  height: number;
  rotationDeg: number;
  panoYaw?: number | null;
  panoPitch?: number | null;
  panoSpotId?: string | null;
  viewPhotoUrl?: string | null;
  status: AdminTableView['status'];
  isActive: boolean;
}): AdminTableView {
  return AdminTableViewSchema.parse({
    id: t.id,
    tableNumber: t.tableNumber,
    label: t.label ?? null,
    minSeats: t.minSeats,
    seats: t.seats,
    floorId: t.floorId ?? null,
    floorName: t.floor?.name ?? '',
    zoneId: t.zoneId,
    zoneName: t.zone.name,
    shape: t.shape,
    posX: t.posX,
    posY: t.posY,
    width: t.width,
    height: t.height,
    rotationDeg: t.rotationDeg,
    panoYaw: t.panoYaw ?? null,
    panoPitch: t.panoPitch ?? null,
    panoSpotId: t.panoSpotId ?? null,
    viewPhotoUrl: t.viewPhotoUrl ?? null,
    status: t.status,
    isActive: t.isActive,
  });
}

export async function listAdminTables(ctx: RequestContext): Promise<AdminTablesResponse> {
  const [floors, zones, tables, combinations] = await Promise.all([
    ctx.db.floor.findMany({
      orderBy: [{ sortOrder: 'asc' }, { level: 'asc' }],
      include: { _count: { select: { tables: true } } },
    }),
    ctx.db.floorZone.findMany({ orderBy: { sortOrder: 'asc' } }),
    ctx.db.diningTable.findMany({
      orderBy: { tableNumber: 'asc' },
      include: {
        zone: { select: { name: true } },
        floor: { select: { name: true } },
      },
    }),
    ctx.db.combinableTableGroup?.findMany
      ? ctx.db.combinableTableGroup.findMany({
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  const tableNumberById = new Map(tables.map((t) => [t.id, t.tableNumber]));

  return AdminTablesResponseSchema.parse({
    floors: floors.map((f) => serializeFloor(f)),
    zones: zones.map((z) =>
      AdminZoneViewSchema.parse({
        id: z.id,
        key: z.key,
        name: z.name,
        floorId: z.floorId ?? null,
        sortOrder: z.sortOrder,
      }),
    ),
    tables: tables.map(serializeAdminTable),
    combinations: combinations.map((c) =>
      AdminCombinableGroupViewSchema.parse({
        id: c.id,
        name: c.name,
        floorId: c.floorId ?? null,
        tableIds: c.tableIds,
        tableNumbers: c.tableIds
          .map((id) => tableNumberById.get(id))
          .filter((n): n is number => typeof n === 'number'),
        minSeats: c.minSeats,
        maxSeats: c.maxSeats,
        isActive: c.isActive,
      }),
    ),
  });
}

export async function createFloor(
  ctx: RequestContext,
  input: AdminFloorInput,
): Promise<AdminFloorView> {
  const exists = await ctx.db.floor.findUnique({ where: { key: input.key } });
  if (exists) throw new ConflictError(`Floor key "${input.key}" already exists`);
  const blueprintUrl = sanitizeMediaImageUrl(input.blueprintUrl, 2_400_000, 'Blueprint URL');
  const panorama360Url = sanitizeMediaImageUrl(
    input.panorama360Url,
    2_400_000,
    '360° panorama URL',
  );
  const sanitizedSpots = (input.panoramaSpots ?? []).map((spot) => ({
    ...spot,
    panorama360Url:
      sanitizeMediaImageUrl(spot.panorama360Url, 2_400_000, `360° spot "${spot.name}" URL`) ??
      spot.panorama360Url,
  }));

  const created = await ctx.db.$transaction(async (tx) => {
    const floor = await tx.floor.create({
      data: {
        key: input.key,
        name: input.name,
        level: input.level,
        canvasWidth: input.canvasWidth,
        canvasHeight: input.canvasHeight,
        fixtures: input.fixtures as Prisma.InputJsonValue,
        blueprintUrl,
        panorama360Url,
        panoramaSpots: sanitizedSpots as unknown as Prisma.InputJsonValue,
        isActive: input.isActive,
        sortOrder: input.sortOrder,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'FLOOR_CREATED',
      'Floor',
      floor.id,
      { key: floor.key, name: floor.name, level: floor.level },
    );
    return floor;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return serializeFloor(created, 0);
}

export async function updateFloor(
  ctx: RequestContext,
  id: string,
  input: AdminFloorUpdate,
): Promise<AdminFloorView> {
  const existing = await ctx.db.floor.findUnique({
    where: { id },
    include: { _count: { select: { tables: true } } },
  });
  if (!existing) throw new NotFoundError('Floor not found');

  if (input.isActive === false) {
    const otherActive = await ctx.db.floor.count({
      where: { isActive: true, id: { not: id } },
    });
    if (otherActive === 0) {
      throw new ConflictError('Cannot deactivate the last active floor');
    }
  }

  const blueprintUrl =
    input.blueprintUrl !== undefined
      ? sanitizeMediaImageUrl(input.blueprintUrl, 2_400_000, 'Blueprint URL')
      : undefined;
  const panorama360Url =
    input.panorama360Url !== undefined
      ? sanitizeMediaImageUrl(input.panorama360Url, 2_400_000, '360° panorama URL')
      : undefined;
  const sanitizedSpots =
    input.panoramaSpots !== undefined
      ? input.panoramaSpots.map((spot) => ({
          ...spot,
          panorama360Url:
            sanitizeMediaImageUrl(
              spot.panorama360Url,
              2_400_000,
              `360° spot "${spot.name}" URL`,
            ) ?? spot.panorama360Url,
        }))
      : undefined;

  const updated = await ctx.db.$transaction(async (tx) => {
    const floor = await tx.floor.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.level !== undefined ? { level: input.level } : {}),
        ...(input.canvasWidth !== undefined ? { canvasWidth: input.canvasWidth } : {}),
        ...(input.canvasHeight !== undefined ? { canvasHeight: input.canvasHeight } : {}),
        ...(input.fixtures !== undefined ? { fixtures: input.fixtures as Prisma.InputJsonValue } : {}),
        ...(blueprintUrl !== undefined ? { blueprintUrl } : {}),
        ...(panorama360Url !== undefined ? { panorama360Url } : {}),
        ...(sanitizedSpots !== undefined
          ? { panoramaSpots: sanitizedSpots as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      },
      include: { _count: { select: { tables: true } } },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'FLOOR_UPDATED',
      'Floor',
      floor.id,
      { name: floor.name, level: floor.level, isActive: floor.isActive },
    );
    return floor;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return serializeFloor(updated);
}

export async function deleteFloor(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.floor.findUnique({
    where: { id },
    include: { _count: { select: { tables: true } } },
  });
  if (!existing) throw new NotFoundError('Floor not found');

  const otherFloors = await ctx.db.floor.count({ where: { id: { not: id } } });
  if (otherFloors === 0) {
    throw new ConflictError('Cannot delete the only floor on the venue');
  }
  if (existing._count.tables > 0) {
    throw new ConflictError(
      'Move or delete tables on this floor before deleting the floor',
    );
  }

  await ctx.db.$transaction(async (tx) => {
    await tx.floorZone.updateMany({ where: { floorId: id }, data: { floorId: null } });
    await tx.floor.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'FLOOR_DELETED',
      'Floor',
      id,
      { key: existing.key, name: existing.name },
    );
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
}

export async function saveFloorLayout(
  ctx: RequestContext,
  id: string,
  input: AdminFloorLayoutSave,
): Promise<AdminFloorView> {
  const existing = await ctx.db.floor.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Floor not found');
  const blueprintUrl =
    input.blueprintUrl !== undefined
      ? sanitizeMediaImageUrl(input.blueprintUrl, 2_400_000, 'Blueprint URL')
      : undefined;
  const panorama360Url =
    input.panorama360Url !== undefined
      ? sanitizeMediaImageUrl(input.panorama360Url, 2_400_000, '360° panorama URL')
      : undefined;

  const updated = await ctx.db.$transaction(async (tx) => {
    const floor = await tx.floor.update({
      where: { id },
      data: {
        canvasWidth: input.canvasWidth,
        canvasHeight: input.canvasHeight,
        fixtures: input.fixtures as Prisma.InputJsonValue,
        ...(blueprintUrl !== undefined ? { blueprintUrl } : {}),
        ...(panorama360Url !== undefined ? { panorama360Url } : {}),
      },
      include: { _count: { select: { tables: true } } },
    });

    for (const tbl of input.tables) {
      await tx.diningTable.updateMany({
        where: { id: tbl.id, floorId: id },
        data: {
          posX: Math.min(input.canvasWidth - tbl.width, Math.max(0, tbl.posX)),
          posY: Math.min(input.canvasHeight - tbl.height, Math.max(0, tbl.posY)),
          width: tbl.width,
          height: tbl.height,
          rotationDeg: tbl.rotationDeg,
          shape: tbl.shape,
        },
      });
    }

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'FLOOR_LAYOUT_SAVED',
      'Floor',
      floor.id,
      {
        name: floor.name,
        tablesUpdated: input.tables.length,
        fixturesCount: input.fixtures.length,
      },
    );
    return floor;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return serializeFloor(updated);
}

export async function saveFloor360Calibration(
  ctx: RequestContext,
  id: string,
  input: SaveFloor360Calibration,
): Promise<AdminFloorView> {
  const existing = await ctx.db.floor.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Floor not found');

  const panorama360Url =
    input.panorama360Url !== undefined
      ? sanitizeMediaImageUrl(input.panorama360Url, 2_400_000, '360° panorama URL')
      : undefined;
  const sanitizedSpots =
    input.panoramaSpots !== undefined
      ? input.panoramaSpots.map((spot) => ({
          ...spot,
          panorama360Url:
            sanitizeMediaImageUrl(
              spot.panorama360Url,
              2_400_000,
              `360° spot "${spot.name}" URL`,
            ) ?? spot.panorama360Url,
        }))
      : undefined;

  const updated = await ctx.db.$transaction(async (tx) => {
    const floor = await tx.floor.update({
      where: { id },
      data: {
        ...(panorama360Url !== undefined ? { panorama360Url } : {}),
        ...(sanitizedSpots !== undefined
          ? { panoramaSpots: sanitizedSpots as unknown as Prisma.InputJsonValue }
          : {}),
      },
      include: { _count: { select: { tables: true } } },
    });

    for (const pin of input.pins) {
      await tx.diningTable.updateMany({
        where: { id: pin.tableId, floorId: id },
        data: {
          panoYaw: pin.panoYaw,
          panoPitch: pin.panoPitch,
          ...(pin.panoSpotId !== undefined ? { panoSpotId: pin.panoSpotId } : {}),
        },
      });
    }

    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'FLOOR_360_CALIBRATED',
      'Floor',
      floor.id,
      {
        name: floor.name,
        hasPanorama: Boolean(floor.panorama360Url),
        pinsUpdated: input.pins.length,
      },
    );
    return floor;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return serializeFloor(updated);
}

export async function createFloorZone(
  ctx: RequestContext,
  input: AdminZoneInput,
): Promise<AdminZoneView> {
  const exists = await ctx.db.floorZone.findUnique({ where: { key: input.key } });
  if (exists) throw new ConflictError(`Zone key "${input.key}" already exists`);

  let resolvedFloorId = input.floorId ?? null;
  if (resolvedFloorId) {
    const floor = await ctx.db.floor.findUnique({ where: { id: resolvedFloorId } });
    if (!floor) throw new NotFoundError('Floor not found');
  } else {
    const firstFloor = await ctx.db.floor.findFirst({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { level: 'asc' }],
      select: { id: true },
    });
    resolvedFloorId = firstFloor?.id ?? null;
  }

  const created = await ctx.db.$transaction(async (tx) => {
    const zone = await tx.floorZone.create({
      data: {
        key: input.key,
        name: input.name,
        floorId: resolvedFloorId,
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
      { key: zone.key, name: zone.name, floorId: zone.floorId },
    );
    return zone;
  });

  return AdminZoneViewSchema.parse({
    id: created.id,
    key: created.key,
    name: created.name,
    floorId: created.floorId ?? null,
    sortOrder: created.sortOrder,
  });
}

export async function createDiningTable(
  ctx: RequestContext,
  input: AdminTableInput,
): Promise<AdminTableView> {
  if (input.minSeats > input.seats) {
    throw new ValidationError('Minimum party size cannot exceed maximum seats');
  }

  const [zone, dup, explicitFloor, firstFloor] = await Promise.all([
    ctx.db.floorZone.findUnique({ where: { id: input.zoneId } }),
    ctx.db.diningTable.findUnique({ where: { tableNumber: input.tableNumber } }),
    input.floorId ? ctx.db.floor.findUnique({ where: { id: input.floorId } }) : Promise.resolve(null),
    ctx.db.floor.findFirst({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { level: 'asc' }],
      select: { id: true },
    }),
  ]);
  if (!zone) throw new NotFoundError('Floor zone not found');
  if (input.floorId && !explicitFloor) throw new NotFoundError('Floor not found');
  if (dup) throw new ConflictError(`Table ${input.tableNumber} already exists`);

  const viewPhotoUrl = sanitizeMediaImageUrl(input.viewPhotoUrl, 350_000, 'Table view photo URL');
  const resolvedFloorId = input.floorId ?? zone.floorId ?? firstFloor?.id ?? null;

  const created = await ctx.db.$transaction(async (tx) => {
    const t = await tx.diningTable.create({
      data: {
        tableNumber: input.tableNumber,
        label: input.label?.trim() || null,
        minSeats: input.minSeats,
        seats: input.seats,
        floorId: resolvedFloorId,
        zoneId: input.zoneId,
        shape: input.shape,
        posX: input.posX,
        posY: input.posY,
        width: input.width,
        height: input.height,
        rotationDeg: input.rotationDeg,
        panoYaw: input.panoYaw ?? null,
        panoPitch: input.panoPitch ?? null,
        panoSpotId: input.panoSpotId ?? null,
        viewPhotoUrl,
        isActive: input.isActive,
      },
      include: { zone: { select: { name: true } }, floor: { select: { name: true } } },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'DINING_TABLE_CREATED',
      'DiningTable',
      t.id,
      { tableNumber: t.tableNumber, seats: t.seats, floorId: t.floorId },
    );
    return t;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return serializeAdminTable(created);
}

export async function updateDiningTable(
  ctx: RequestContext,
  id: string,
  input: AdminTableInput,
): Promise<AdminTableView> {
  if (input.minSeats > input.seats) {
    throw new ValidationError('Minimum party size cannot exceed maximum seats');
  }

  const [existing, zone, dup, explicitFloor] = await Promise.all([
    ctx.db.diningTable.findUnique({ where: { id } }),
    ctx.db.floorZone.findUnique({ where: { id: input.zoneId } }),
    ctx.db.diningTable.findFirst({ where: { tableNumber: input.tableNumber, id: { not: id } } }),
    input.floorId ? ctx.db.floor.findUnique({ where: { id: input.floorId } }) : Promise.resolve(null),
  ]);
  if (!existing) throw new NotFoundError('Table not found');
  if (!zone) throw new NotFoundError('Floor zone not found');
  if (input.floorId && !explicitFloor) throw new NotFoundError('Floor not found');
  if (dup) throw new ConflictError(`Table ${input.tableNumber} already exists`);

  const viewPhotoUrl =
    input.viewPhotoUrl !== undefined
      ? sanitizeMediaImageUrl(input.viewPhotoUrl, 350_000, 'Table view photo URL')
      : undefined;
  const resolvedFloorId =
    input.floorId !== undefined ? input.floorId : existing.floorId ?? zone.floorId ?? null;

  const updated = await ctx.db.$transaction(async (tx) => {
    const t = await tx.diningTable.update({
      where: { id },
      data: {
        tableNumber: input.tableNumber,
        label: input.label !== undefined ? input.label?.trim() || null : existing.label,
        minSeats: input.minSeats,
        seats: input.seats,
        floorId: resolvedFloorId,
        zoneId: input.zoneId,
        shape: input.shape,
        posX: input.posX,
        posY: input.posY,
        width: input.width,
        height: input.height,
        rotationDeg: input.rotationDeg,
        ...(input.panoYaw !== undefined ? { panoYaw: input.panoYaw } : {}),
        ...(input.panoPitch !== undefined ? { panoPitch: input.panoPitch } : {}),
        ...(input.panoSpotId !== undefined ? { panoSpotId: input.panoSpotId } : {}),
        ...(viewPhotoUrl !== undefined ? { viewPhotoUrl } : {}),
        isActive: input.isActive,
      },
      include: { zone: { select: { name: true } }, floor: { select: { name: true } } },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'DINING_TABLE_UPDATED',
      'DiningTable',
      t.id,
      { tableNumber: t.tableNumber, seats: t.seats, floorId: t.floorId, isActive: t.isActive },
    );
    return t;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return serializeAdminTable(updated);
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

export async function createCombinableGroup(
  ctx: RequestContext,
  input: AdminCombinableGroupInput,
): Promise<AdminCombinableGroupView> {
  if (input.minSeats > input.maxSeats) {
    throw new ValidationError('Minimum party size cannot exceed maximum combined seats');
  }
  const uniqueIds = Array.from(new Set(input.tableIds));
  if (uniqueIds.length < 2) {
    throw new ValidationError('Select at least 2 distinct tables to combine');
  }

  const tables = await ctx.db.diningTable.findMany({
    where: { id: { in: uniqueIds } },
    orderBy: { tableNumber: 'asc' },
  });
  if (tables.length !== uniqueIds.length) {
    throw new NotFoundError('One or more selected tables were not found');
  }
  const resolvedFloorId = input.floorId ?? tables[0]?.floorId ?? null;

  const created = await ctx.db.$transaction(async (tx) => {
    const group = await tx.combinableTableGroup.create({
      data: {
        name: input.name,
        floorId: resolvedFloorId,
        tableIds: tables.map((t) => t.id),
        minSeats: input.minSeats,
        maxSeats: input.maxSeats,
        isActive: input.isActive,
      },
    });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'COMBINABLE_GROUP_CREATED',
      'CombinableTableGroup',
      group.id,
      { name: group.name, tableNumbers: tables.map((t) => t.tableNumber) },
    );
    return group;
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});

  return AdminCombinableGroupViewSchema.parse({
    id: created.id,
    name: created.name,
    floorId: created.floorId ?? null,
    tableIds: created.tableIds,
    tableNumbers: tables.map((t) => t.tableNumber),
    minSeats: created.minSeats,
    maxSeats: created.maxSeats,
    isActive: created.isActive,
  });
}

export async function deleteCombinableGroup(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.combinableTableGroup.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Combinable table group not found');

  await ctx.db.$transaction(async (tx) => {
    await tx.combinableTableGroup.delete({ where: { id } });
    await writeAudit(
      tx as unknown as Parameters<typeof writeAudit>[0],
      ctx,
      'COMBINABLE_GROUP_DELETED',
      'CombinableTableGroup',
      id,
      { name: existing.name },
    );
  });

  realtimeBus.publish(ctx.tenant.id, 'floor', 'FLOOR_UPDATED', {});
  realtimeBus.publish(ctx.tenant.id, 'public-floor', 'FLOOR_UPDATED', {});
}

export async function getTableQrLink(
  ctx: RequestContext,
  tableId: string,
): Promise<TableQrLinkResponse> {
  const table = await ctx.db.diningTable.findUnique({ where: { id: tableId } });
  if (!table) throw new NotFoundError('Table not found');
  const sig = signTableQrToken(ctx.tenant.id, table.tableNumber);
  return TableQrLinkResponseSchema.parse({
    tableNumber: table.tableNumber,
    sig,
    path: `/menu?table=${table.tableNumber}&sig=${sig}`,
  });
}

export async function generateBulkTableQrLinks(
  ctx: RequestContext,
  input: BulkQrLinksRequest,
): Promise<BulkQrLinksResponse> {
  const uniqueNumbers = Array.from(new Set(input.tableNumbers));
  const items = uniqueNumbers.map((tableNumber) => {
    const sig = signTableQrToken(ctx.tenant.id, tableNumber);
    const path =
      input.target === 'menu'
        ? `/menu?table=${tableNumber}&sig=${sig}`
        : `/hub?table=${tableNumber}&sig=${sig}`;
    return { tableNumber, sig, path };
  });
  return BulkQrLinksResponseSchema.parse({ items });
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
        permissions: resolveEffectivePermissions(s.role, s.permissions, s.hasCustomPermissions),
        hasCustomPermissions: s.hasCustomPermissions ?? false,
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

  await assertUniqueActivePin(ctx.db, input.pin);

  const isOwner = input.role === 'OWNER';
  const hasCustom = !isOwner && Boolean(input.hasCustomPermissions || input.permissions);
  const storedPermissions = hasCustom
    ? Array.from(new Set(input.permissions ?? []))
    : [];

  const [passwordHash, pinHash] = await Promise.all([
    hashSecret(input.password),
    hashSecret(input.pin),
  ]);

  const created = await ctx.db.$transaction(async (tx) => {
    const member = await tx.staffUser.create({
      data: {
        name: input.name.trim(),
        email,
        role: input.role,
        permissions: storedPermissions,
        hasCustomPermissions: hasCustom,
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
      {
        email: member.email,
        role: member.role,
        hasCustomPermissions: member.hasCustomPermissions,
        permissionsCount: resolveEffectivePermissions(
          member.role,
          member.permissions,
          member.hasCustomPermissions,
        ).length,
      },
    );
    return member;
  });

  return AdminStaffViewSchema.parse({
    id: created.id,
    name: created.name,
    email: created.email,
    role: created.role,
    permissions: resolveEffectivePermissions(
      created.role,
      created.permissions,
      created.hasCustomPermissions,
    ),
    hasCustomPermissions: created.hasCustomPermissions,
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

  const nextRole = input.role ?? existing.role;
  const demotingOwner = existing.role === 'OWNER' && nextRole !== 'OWNER';
  const deactivatingOwner = existing.role === 'OWNER' && input.active === false;
  if (demotingOwner || deactivatingOwner) {
    const otherActiveOwners = await ctx.db.staffUser.count({
      where: { role: 'OWNER', active: true, id: { not: existing.id } },
    });
    if (otherActiveOwners === 0) {
      throw new ConflictError('Cannot deactivate or demote the last active Owner');
    }
  }

  let nextEmail: string | undefined;
  if (input.email) {
    const normalized = input.email.trim().toLowerCase();
    if (normalized !== existing.email) {
      const dup = await ctx.db.staffUser.findFirst({
        where: { email: normalized, id: { not: id } },
      });
      if (dup) throw new ConflictError(`Staff email "${normalized}" already exists`);
      nextEmail = normalized;
    }
  }

  if (input.pin) {
    await assertUniqueActivePin(ctx.db, input.pin, id);
  }

  let permUpdate:
    | { permissions?: string[]; hasCustomPermissions?: boolean }
    | undefined;
  if (nextRole === 'OWNER') {
    permUpdate = { permissions: [], hasCustomPermissions: false };
  } else if (input.hasCustomPermissions === false) {
    permUpdate = { permissions: [], hasCustomPermissions: false };
  } else if (input.permissions !== undefined || input.hasCustomPermissions === true) {
    permUpdate = {
      permissions: Array.from(new Set(input.permissions ?? [])),
      hasCustomPermissions: true,
    };
  }

  const nextPasswordHash = input.password ? await hashSecret(input.password) : undefined;
  const nextPinHash = input.pin ? await hashSecret(input.pin) : undefined;
  const bumpVersion = Boolean(
    nextEmail ||
      input.password ||
      input.pin ||
      input.role !== undefined ||
      input.active !== undefined ||
      permUpdate !== undefined,
  );

  const updated = await ctx.db.$transaction(async (tx) => {
    const member = await tx.staffUser.update({
      where: { id },
      data: {
        ...(input.name ? { name: input.name.trim() } : {}),
        ...(nextEmail ? { email: nextEmail } : {}),
        ...(input.role ? { role: input.role } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(permUpdate ?? {}),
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
        emailChanged: Boolean(nextEmail),
        pinChanged: Boolean(input.pin),
        passwordChanged: Boolean(input.password),
        permissionsUpdated: Boolean(permUpdate),
      },
    );
    return member;
  });

  return AdminStaffViewSchema.parse({
    id: updated.id,
    name: updated.name,
    email: updated.email,
    role: updated.role,
    permissions: resolveEffectivePermissions(
      updated.role,
      updated.permissions,
      updated.hasCustomPermissions,
    ),
    hasCustomPermissions: updated.hasCustomPermissions ?? false,
    active: updated.active,
    lastLoginAt: updated.lastLoginAt ? updated.lastLoginAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
  });
}

export async function revokeStaffSessions(ctx: RequestContext, id: string): Promise<void> {
  const existing = await ctx.db.staffUser.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Staff member not found');

  if (existing.role === 'OWNER' && ctx.user?.role !== 'OWNER') {
    throw new ForbiddenError('Only an Owner can revoke Owner sessions');
  }

  await ctx.db.$transaction([
    ctx.db.staffUser.update({
      where: { id },
      data: { tokenVersion: { increment: 1 } },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'STAFF_SESSIONS_REVOKED',
        entityType: 'StaffUser',
        entityId: id,
        ip: ctx.ip,
        details: { targetEmail: existing.email, targetRole: existing.role },
      },
    }),
  ]);
}

/* ---------- Settings & Feature Flags ---------- */

export async function getAdminSettings(ctx: RequestContext): Promise<AdminSettingsResponse> {
  const [settings, flags] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
  ]);
  if (!settings || !flags) throw new NotFoundError('Tenant settings have not been seeded');

  const rawSocial = (settings.socialLinks ?? {}) as Record<string, unknown>;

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
    allowGuestTablePick: settings.allowGuestTablePick ?? true,
    kdsWarnMinutes: settings.kdsWarnMinutes,
    kdsLateMinutes: settings.kdsLateMinutes,
    kdsCompletedHideMinutes: settings.kdsCompletedHideMinutes ?? 10,
    displayFadeMinutes: settings.displayFadeMinutes,
    retentionDays: settings.retentionDays,
    timezone: settings.timezone,
    themeTokens: ThemeTokensSchema.parse(settings.themeTokens),
    featureFlags: FeatureFlagsSchema.parse({
      publicSite: flags.publicSite ?? true,
      kds: flags.kds,
      waiterPad: flags.waiterPad ?? true,
      printStation: flags.printStation ?? true,
      hallScreen: flags.hallScreen,
      onlineOrdering: flags.onlineOrdering,
      reservations: flags.reservations,
      offers: flags.offers ?? true,
      story: flags.story ?? true,
      stripe: flags.stripe,
      threeHero: flags.threeHero,
      floor360: flags.floor360 ?? true,
      guestHub: flags.guestHub ?? true,
      serviceCalls: flags.serviceCalls ?? true,
    }),
    guestHubConfig: GuestHubConfigSchema.parse(settings.guestHubConfig ?? {}),
    printConfig: PrintConfigSchema.parse(settings.printConfig ?? {}),
    siteConfig: SiteConfigSchema.parse(
      (settings as { siteConfig?: unknown }).siteConfig ?? {},
    ),
    qrOrderGuardConfig: QrOrderGuardConfigSchema.parse(
      (settings as { qrOrderGuardConfig?: unknown }).qrOrderGuardConfig ?? {},
    ),
    socialLinks: SocialLinksSchema.parse({
      instagram: typeof rawSocial.instagram === 'string' ? rawSocial.instagram : null,
      facebook: typeof rawSocial.facebook === 'string' ? rawSocial.facebook : null,
      tiktok: typeof rawSocial.tiktok === 'string' ? rawSocial.tiktok : null,
    }),
  });
}

function sanitizeOptionalHttpUrl(raw: string | null | undefined, label: string): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trimmed;
  }
  throw new ValidationError(`${label} must start with https:// or http://`);
}

function sanitizeMediaVideoUrl(raw: string | null | undefined, label = 'Hero video URL'): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2000) {
    throw new ValidationError(`${label} exceeds maximum allowed length`);
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trimmed;
  }
  throw new ValidationError(`${label} must start with https://, http://, or /`);
}

function sanitizeSafeNavLink(raw: string | null | undefined, fallback = ''): string {
  if (raw == null) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  throw new ValidationError('Link must be a relative path (starting with /) or an http(s) URL');
}

function sanitizeSectionBlock(sec: HomeSectionBlock, contextLabel: string): HomeSectionBlock {
  return {
    ...sec,
    ctaHref: sanitizeSafeNavLink(sec.ctaHref, ''),
    secondaryCtaHref: sanitizeSafeNavLink(sec.secondaryCtaHref, ''),
    imageUrl: sanitizeMediaImageUrl(sec.imageUrl, 350_000, `${contextLabel} image`),
    photos: (sec.photos ?? [])
      .map((photo, idx) => ({
        ...photo,
        imageUrl:
          sanitizeMediaImageUrl(
            photo.imageUrl,
            350_000,
            `${contextLabel} photo #${idx + 1}`,
          ) ?? '',
      }))
      .filter((photo) => photo.imageUrl.length > 0),
    cards: (sec.cards ?? []).map((card, idx) => ({
      ...card,
      imageUrl: sanitizeMediaImageUrl(
        card.imageUrl,
        350_000,
        `${contextLabel} card #${idx + 1} image`,
      ),
      linkHref: sanitizeSafeNavLink(card.linkHref, ''),
    })),
  };
}

export async function updateAdminSettings(
  ctx: RequestContext,
  input: UpdateAdminSettingsRequest,
): Promise<AdminSettingsResponse> {
  await ctx.db.$transaction(async (tx) => {
    const {
      featureFlags,
      themeTokens,
      guestHubConfig,
      printConfig,
      siteConfig,
      qrOrderGuardConfig,
      socialLinks,
      ...rest
    } = input;
    const cleanGuestHubConfig = guestHubConfig
      ? {
          ...guestHubConfig,
          heroImageUrl: sanitizeMediaImageUrl(
            guestHubConfig.heroImageUrl,
            350_000,
            'Guest Hub hero image',
          ),
          googleReviewUrl: sanitizeOptionalHttpUrl(
            guestHubConfig.googleReviewUrl,
            'Google Review URL',
          ),
        }
      : undefined;
    const cleanPrintConfig = printConfig
      ? {
          ...printConfig,
          qrPayImageUrl: sanitizeMediaImageUrl(
            printConfig.qrPayImageUrl,
            350_000,
            'Merchant QR image',
          ),
        }
      : undefined;
    const cleanSiteConfig = siteConfig
      ? {
          ...siteConfig,
          logoUrl: sanitizeMediaImageUrl(siteConfig.logoUrl, 350_000, 'Brand logo image'),
          heroImageUrl: sanitizeMediaImageUrl(
            siteConfig.heroImageUrl,
            350_000,
            'Hero banner image',
          ),
          heroConfig: siteConfig.heroConfig
            ? {
                ...siteConfig.heroConfig,
                videoUrl: sanitizeMediaVideoUrl(
                  siteConfig.heroConfig.videoUrl,
                  'Hero video URL',
                ),
                videoPosterUrl: sanitizeMediaImageUrl(
                  siteConfig.heroConfig.videoPosterUrl,
                  350_000,
                  'Hero video poster',
                ),
                primaryCtaHref: sanitizeSafeNavLink(
                  siteConfig.heroConfig.primaryCtaHref,
                  '/menu',
                ),
                secondaryCtaHref: sanitizeSafeNavLink(
                  siteConfig.heroConfig.secondaryCtaHref,
                  '/reservations',
                ),
                quickChips: (siteConfig.heroConfig.quickChips ?? []).map((chip) => ({
                  ...chip,
                  href: sanitizeSafeNavLink(chip.href, '/menu'),
                })),
                spotlight: siteConfig.heroConfig.spotlight
                  ? {
                      ...siteConfig.heroConfig.spotlight,
                      imageUrl: sanitizeMediaImageUrl(
                        siteConfig.heroConfig.spotlight.imageUrl,
                        350_000,
                        'Hero spotlight image',
                      ),
                      ctaHref: sanitizeSafeNavLink(
                        siteConfig.heroConfig.spotlight.ctaHref,
                        '/menu',
                      ),
                    }
                  : undefined,
                gallerySlides: (siteConfig.heroConfig.gallerySlides ?? [])
                  .map((slide, idx) => ({
                    ...slide,
                    imageUrl:
                      sanitizeMediaImageUrl(
                        slide.imageUrl,
                        350_000,
                        `Hero gallery slide #${idx + 1}`,
                      ) ?? '',
                  }))
                  .filter((slide) => slide.imageUrl.length > 0),
              }
            : undefined,
          storyImage1Url: sanitizeMediaImageUrl(
            siteConfig.storyImage1Url,
            350_000,
            'Story photo 1',
          ),
          storyImage2Url: sanitizeMediaImageUrl(
            siteConfig.storyImage2Url,
            350_000,
            'Story photo 2',
          ),
          highlights: (siteConfig.highlights ?? []).map((h, idx) => ({
            ...h,
            imageUrl: sanitizeMediaImageUrl(
              h.imageUrl,
              350_000,
              `Highlight #${idx + 1} image`,
            ),
          })),
          announcement: siteConfig.announcement
            ? {
                ...siteConfig.announcement,
                linkHref: sanitizeSafeNavLink(siteConfig.announcement.linkHref, '/menu'),
              }
            : undefined,
          homeSections: (siteConfig.homeSections ?? []).map((sec, idx) =>
            sanitizeSectionBlock(sec, `Home section #${idx + 1}`),
          ),
          customNavLinks: (siteConfig.customNavLinks ?? []).map((link) => ({
            ...link,
            href: sanitizeSafeNavLink(link.href, '/'),
          })),
          customFooterLinks: (siteConfig.customFooterLinks ?? []).map((link) => ({
            ...link,
            href: sanitizeSafeNavLink(link.href, '/'),
          })),
          customPages: (() => {
            const seenSlugs = new Set<string>();
            return (siteConfig.customPages ?? []).map((page) => {
              if (seenSlugs.has(page.slug)) {
                throw new ValidationError(`Duplicate custom page URL slug: "${page.slug}"`);
              }
              seenSlugs.add(page.slug);
              return {
                ...page,
                heroImageUrl: sanitizeMediaImageUrl(
                  page.heroImageUrl,
                  350_000,
                  `Page "${page.title}" hero image`,
                ),
                sections: (page.sections ?? []).map((sec, sIdx) =>
                  sanitizeSectionBlock(sec, `Page "${page.title}" block #${sIdx + 1}`),
                ),
              };
            });
          })(),
        }
      : undefined;
    const cleanSocialLinks = socialLinks
      ? {
          instagram: sanitizeOptionalHttpUrl(socialLinks.instagram, 'Instagram URL'),
          facebook: sanitizeOptionalHttpUrl(socialLinks.facebook, 'Facebook URL'),
          tiktok: sanitizeOptionalHttpUrl(socialLinks.tiktok, 'TikTok URL'),
        }
      : undefined;
    await tx.settings.update({
      where: { id: 'default' },
      data: {
        ...rest,
        ...(themeTokens ? { themeTokens: themeTokens as object } : {}),
        ...(cleanGuestHubConfig ? { guestHubConfig: cleanGuestHubConfig as object } : {}),
        ...(cleanPrintConfig ? { printConfig: cleanPrintConfig as object } : {}),
        ...(cleanSiteConfig ? { siteConfig: cleanSiteConfig as object } : {}),
        ...(qrOrderGuardConfig ? { qrOrderGuardConfig: qrOrderGuardConfig as object } : {}),
        ...(cleanSocialLinks ? { socialLinks: cleanSocialLinks as object } : {}),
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
      loyaltyEvents: { orderBy: { createdAt: 'desc' } },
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
      birthdayMonth: customer.birthdayMonth,
      birthdayDay: customer.birthdayDay,
      memberCode: customer.memberCode,
      stamps: customer.stamps,
      lifetimeStamps: customer.lifetimeStamps,
      rewardsEarned: customer.rewardsEarned,
      rewardsRedeemed: customer.rewardsRedeemed,
    },
    loyaltyEvents: customer.loyaltyEvents.map((ev) => ({
      type: ev.type,
      stampsDelta: ev.stampsDelta,
      note: ev.note,
      createdAt: ev.createdAt.toISOString(),
    })),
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
    await tx.guestFeedback.updateMany({
      where: { guestEmail: email },
      data: {
        guestName: 'Deleted Guest',
        guestEmail: null,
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
