import {
  PublicMenuResponseSchema,
  resolveMenuItemPricing,
  type PublicMenuResponse,
} from '@shabankyo/shared';
import type { RequestContext } from '../tenant/context.js';

function getTodayInTimezone(timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export async function getPublicMenu(ctx: RequestContext): Promise<PublicMenuResponse> {
  const [settings, categories, tables] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.menuCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        items: {
          orderBy: { sortOrder: 'asc' },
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
        },
      },
    }),
    ctx.db.diningTable.findMany({
      where: { isActive: true },
      orderBy: { tableNumber: 'asc' },
      include: { zone: true },
    }),
  ]);

  const timezone = settings?.timezone ?? 'Europe/London';
  const todayStr = getTodayInTimezone(timezone);
  const bookingWindowMin = settings?.bookingMinutes ?? 120;

  // Compute live tonight (19:00) table availability using active reservations & table status
  const todaysReservations = await ctx.db.reservation.findMany({
    where: {
      date: todayStr,
      status: { in: ['CONFIRMED', 'SEATED'] },
    },
    select: { tableId: true, time: true },
  });

  const toMinutes = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  };
  const targetMin = toMinutes('19:00');
  const reservedAt1900 = new Set(
    todaysReservations
      .filter((r) => Math.abs(toMinutes(r.time) - targetMin) < bookingWindowMin)
      .map((r) => r.tableId),
  );

  const availableTablesTonight = tables.filter(
    (t) => t.status === 'AVAILABLE' && !reservedAt1900.has(t.id),
  ).length;

  const formattedCategories = categories.map((cat) => ({
    id: cat.id,
    key: cat.key,
    name: cat.name,
    noteKey: cat.noteKey,
    sortOrder: cat.sortOrder,
    translations: (cat.translations ?? {}) as Record<string, string>,
    items: cat.items.map((item) => {
      const pricing = resolveMenuItemPricing(item);
      return {
        id: item.id,
        slug: item.slug,
        categoryKey: cat.key,
        name: item.name,
        description: item.description,
        priceMinor: pricing.effectivePriceMinor,
        originalPriceMinor: pricing.originalPriceMinor,
        offerBadge: pricing.offerBadge,
        subgroup: item.subgroup,
      isAvailable: item.isAvailable,
      isSpecial: item.isSpecial,
      stockRemaining: item.stockRemaining ?? null,
      imageUrl: item.imageUrl,
      prepStation: item.prepStation,
      allergens: item.allergens,
      translations: (item.translations ?? {}) as Record<string, string>,
      modifierGroups: item.modifierGroups.map((link) => ({
        id: link.modifierGroup.id,
        key: link.modifierGroup.key,
        name: link.modifierGroup.name,
        required: link.modifierGroup.required,
        multiSelect: link.modifierGroup.multiSelect,
        sortOrder: link.modifierGroup.sortOrder,
        translations: (link.modifierGroup.translations ?? {}) as Record<string, string>,
        options: link.modifierGroup.options.map((opt) => ({
          id: opt.id,
          key: opt.key,
          label: opt.label,
          priceMinor: opt.priceMinor,
          isDefault: opt.isDefault,
          sortOrder: opt.sortOrder,
          translations: (opt.translations ?? {}) as Record<string, string>,
        })),
      })),
    };
    }),
  }));

  const dishCount = formattedCategories.reduce((sum, c) => sum + c.items.length, 0);

  return PublicMenuResponseSchema.parse({
    categories: formattedCategories,
    stats: {
      dishCount,
      tableCount: tables.length,
      availableTablesTonight,
    },
    tables: tables.map((t) => ({
      id: t.id,
      tableNumber: t.tableNumber,
      seats: t.seats,
      zoneKey: t.zone.key,
      zoneName: t.zone.name,
    })),
  });
}
