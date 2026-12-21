import {
  OffersListResponseSchema,
  ValidatePromoResponseSchema,
  type OffersListResponse,
  type ValidatePromoRequest,
  type ValidatePromoResponse,
} from '@shabankyo/shared';
import type { RequestContext } from '../tenant/context.js';

function nextUpcomingWeekday(dow: number, weeksOffset = 0): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  const diff = (dow - d.getUTCDay() + 7) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + diff + weeksOffset * 7);
  return d.toISOString().slice(0, 10);
}

const RECURRING_EVENT_DATES: Record<string, [number, number]> = {
  tasting: [4, 1], // Thursday next week
  live: [5, 0], // Upcoming Friday
  winter: [3, 2], // Wednesday in two weeks
};

export async function listPublicOffers(ctx: RequestContext): Promise<OffersListResponse> {
  const offers = await ctx.db.offer.findMany({
    where: { active: true },
    orderBy: { sortOrder: 'asc' },
  });

  return OffersListResponseSchema.parse({
    offers: offers.map((o) => {
      let eventDate: string | null = o.eventDate ? o.eventDate.toISOString().slice(0, 10) : null;
      if (!eventDate && o.type === 'EVENT') {
        const rec = RECURRING_EVENT_DATES[o.slug];
        eventDate = rec ? nextUpcomingWeekday(rec[0], rec[1]) : nextUpcomingWeekday(5, 0);
      }

      const prefill =
        o.bookingPrefill && typeof o.bookingPrefill === 'object'
          ? (o.bookingPrefill as { party?: number; notes?: string })
          : null;

      return {
        id: o.id,
        slug: o.slug,
        type: o.type,
        title: o.title,
        description: o.description,
        meta: o.meta,
        promoCode: o.promoCode,
        eventDate,
        eventTime: o.eventTime,
        bookingPrefill: prefill,
      };
    }),
  });
}

export async function validatePromo(
  ctx: RequestContext,
  input: ValidatePromoRequest,
): Promise<ValidatePromoResponse> {
  const code = input.code.trim().toUpperCase();
  const promo = await ctx.db.promo.findUnique({ where: { code } });

  if (!promo || !promo.active) {
    return ValidatePromoResponseSchema.parse({
      valid: false,
      code,
      percentOff: 0,
      amountOffMinor: 0,
      description: null,
      reason: 'Code not recognised',
    });
  }

  const now = new Date();
  if ((promo.startsAt && promo.startsAt > now) || (promo.endsAt && promo.endsAt < now)) {
    return ValidatePromoResponseSchema.parse({
      valid: false,
      code,
      percentOff: 0,
      amountOffMinor: 0,
      description: promo.description,
      reason: 'Promo code has expired or is not yet active',
    });
  }

  if (
    promo.minOrderMinor != null &&
    input.subtotalMinor != null &&
    input.subtotalMinor < promo.minOrderMinor
  ) {
    return ValidatePromoResponseSchema.parse({
      valid: false,
      code,
      percentOff: 0,
      amountOffMinor: 0,
      description: promo.description,
      reason: 'Minimum order amount not reached for this promo',
    });
  }

  return ValidatePromoResponseSchema.parse({
    valid: true,
    code: promo.code,
    percentOff: promo.percentOff ?? 0,
    amountOffMinor: promo.amountOffMinor ?? 0,
    description: promo.description,
  });
}
