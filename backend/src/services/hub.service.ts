import { createHash, randomInt } from 'node:crypto';
import {
  AdminFeedbackItemSchema,
  AdminFeedbackListResponseSchema,
  GuestHubConfigSchema,
  HubFeedbackResponseSchema,
  HubMemberPassSchema,
  PosLoyaltyLookupResponseSchema,
  PosLoyaltyMemberSchema,
  PosLoyaltyRedeemResponseSchema,
  PublicHubResponseSchema,
  type AdminFeedbackItem,
  type AdminFeedbackListResponse,
  type FeedbackStatus,
  type GuestHubConfig,
  type HubEnrollRequest,
  type HubFeedbackRequest,
  type HubFeedbackResponse,
  type HubMemberPass,
  type PosLoyaltyLookupResponse,
  type PosLoyaltyMember,
  type PosLoyaltyRedeemRequest,
  type PosLoyaltyRedeemResponse,
  type PosLoyaltyStampRequest,
  type PublicHubResponse,
} from '@shabankyo/shared';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../lib/errors.js';
import type { RequestContext } from '../tenant/context.js';
import { getPublicSettings } from './settings.service.js';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function parseGuestHubConfig(raw: unknown): GuestHubConfig {
  const parsed = GuestHubConfigSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : GuestHubConfigSchema.parse({});
}

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function getFirstName(fullName: string): string {
  const part = fullName.trim().split(/\s+/)[0];
  return part && part.length > 0 ? part : 'Guest';
}

function validateBirthdayPair(month?: number | null, day?: number | null): void {
  if (month == null && day == null) return;
  if (month == null || day == null) {
    throw new ValidationError('Provide both birthday month and day, or leave both blank');
  }
  const maxByMonth: Record<number, number> = {
    1: 31,
    2: 29,
    3: 31,
    4: 30,
    5: 31,
    6: 30,
    7: 31,
    8: 31,
    9: 30,
    10: 31,
    11: 30,
    12: 31,
  };
  const maxDay = maxByMonth[month] ?? 31;
  if (day > maxDay) {
    throw new ValidationError('Selected birthday date is not valid');
  }
}

function buildRandomCode(tenantSlug: string): string {
  const cleanPrefix =
    tenantSlug
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3) || 'HUB';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]!;
  }
  return `${cleanPrefix}-${suffix}`;
}

export async function generateUniqueMemberCode(
  db: Pick<RequestContext['db'], 'customer'>,
  tenantSlug: string,
): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = buildRandomCode(tenantSlug);
    const exists = await db.customer.findUnique({
      where: { memberCode: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  throw new ConflictError('Could not allocate unique loyalty member code');
}

function toMemberPass(
  customer: {
    name: string;
    memberCode: string;
    stamps: number;
    lifetimeStamps: number;
    rewardsEarned: number;
    rewardsRedeemed: number;
  },
  config: GuestHubConfig,
): HubMemberPass {
  return HubMemberPassSchema.parse({
    memberCode: customer.memberCode,
    firstName: getFirstName(customer.name),
    stamps: customer.stamps,
    lifetimeStamps: customer.lifetimeStamps,
    stampsTarget: config.stampsTarget,
    rewardTitle: config.rewardTitle,
    rewardDiscountMinor: config.rewardDiscountMinor,
    rewardReady: customer.stamps >= config.stampsTarget,
    rewardsEarned: customer.rewardsEarned,
    rewardsRedeemed: customer.rewardsRedeemed,
  });
}

function toPosMember(
  customer: {
    id: string;
    name: string;
    email: string;
    memberCode: string;
    stamps: number;
    lifetimeStamps: number;
    rewardsEarned: number;
    rewardsRedeemed: number;
  },
  config: GuestHubConfig,
): PosLoyaltyMember {
  return PosLoyaltyMemberSchema.parse({
    id: customer.id,
    name: customer.name,
    emailMasked: maskEmail(customer.email),
    memberCode: customer.memberCode,
    stamps: customer.stamps,
    lifetimeStamps: customer.lifetimeStamps,
    stampsTarget: config.stampsTarget,
    rewardTitle: config.rewardTitle,
    rewardDiscountMinor: config.rewardDiscountMinor,
    rewardReady: customer.stamps >= config.stampsTarget,
    rewardsEarned: customer.rewardsEarned,
    rewardsRedeemed: customer.rewardsRedeemed,
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function deterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ]
    .join('-')
    .toUpperCase();
}

export async function getPublicHubData(ctx: RequestContext): Promise<PublicHubResponse> {
  const [publicSettings, rawSettings, flags, activeOffersCount] = await Promise.all([
    getPublicSettings(ctx),
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
    ctx.db.offer.count({ where: { active: true } }),
  ]);

  if (!rawSettings || !flags) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }

  const config = parseGuestHubConfig(rawSettings.guestHubConfig);

  return PublicHubResponseSchema.parse({
    enabled: flags.guestHub ?? true,
    settings: publicSettings,
    config,
    wifiConfigured: Boolean(config.wifiSsid.trim()),
    activeOffersCount,
  });
}

export async function enrollOrGetMember(
  ctx: RequestContext,
  input: HubEnrollRequest,
): Promise<HubMemberPass> {
  validateBirthdayPair(input.birthdayMonth, input.birthdayDay);

  const [rawSettings, flags] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
  ]);
  if (!rawSettings || !flags) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }
  if (!(flags.guestHub ?? true)) {
    throw new ForbiddenError('Guest Hub is currently disabled');
  }

  const config = parseGuestHubConfig(rawSettings.guestHubConfig);
  if (!config.loyaltyEnabled) {
    throw new ForbiddenError('Loyalty stamp card is currently disabled');
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const cleanName = input.name.trim();

  const customer = await ctx.db.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      const memberCode =
        existing.memberCode ?? (await generateUniqueMemberCode(tx, ctx.tenant.slug));
      const updated = await tx.customer.update({
        where: { id: existing.id },
        data: {
          name: cleanName,
          memberCode,
          ...(input.birthdayMonth !== undefined ? { birthdayMonth: input.birthdayMonth } : {}),
          ...(input.birthdayDay !== undefined ? { birthdayDay: input.birthdayDay } : {}),
          ...(input.marketingConsent
            ? {
                marketingConsent: true,
                consentAt: existing.consentAt ?? new Date(),
              }
            : {}),
        },
      });
      if (!existing.memberCode) {
        await tx.loyaltyEvent.create({
          data: {
            customerId: updated.id,
            type: 'ENROLL',
            stampsDelta: 0,
            note: 'Joined Guest Hub loyalty card',
          },
        });
      }
      return updated;
    }

    const memberCode = await generateUniqueMemberCode(tx, ctx.tenant.slug);
    const created = await tx.customer.create({
      data: {
        name: cleanName,
        email: normalizedEmail,
        birthdayMonth: input.birthdayMonth ?? null,
        birthdayDay: input.birthdayDay ?? null,
        marketingConsent: input.marketingConsent,
        consentAt: input.marketingConsent ? new Date() : null,
        memberCode,
        stamps: 0,
        lifetimeStamps: 0,
        rewardsEarned: 0,
        rewardsRedeemed: 0,
      },
    });
    await tx.loyaltyEvent.create({
      data: {
        customerId: created.id,
        type: 'ENROLL',
        stampsDelta: 0,
        note: 'Enrolled via Guest Hub',
      },
    });
    return created;
  });

  return toMemberPass(
    {
      name: customer.name,
      memberCode: customer.memberCode!,
      stamps: customer.stamps,
      lifetimeStamps: customer.lifetimeStamps,
      rewardsEarned: customer.rewardsEarned,
      rewardsRedeemed: customer.rewardsRedeemed,
    },
    config,
  );
}

export async function getMemberPassByCode(
  ctx: RequestContext,
  rawCode: string,
): Promise<HubMemberPass> {
  const code = rawCode.trim().toUpperCase();
  if (!code) throw new NotFoundError('Member pass not found');

  const [rawSettings, flags, customer] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
    ctx.db.customer.findUnique({ where: { memberCode: code } }),
  ]);

  if (!rawSettings || !flags) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }
  if (!(flags.guestHub ?? true)) {
    throw new ForbiddenError('Guest Hub is currently disabled');
  }
  if (!customer || !customer.memberCode) {
    throw new NotFoundError('Member pass not found');
  }

  const config = parseGuestHubConfig(rawSettings.guestHubConfig);
  return toMemberPass(
    {
      name: customer.name,
      memberCode: customer.memberCode,
      stamps: customer.stamps,
      lifetimeStamps: customer.lifetimeStamps,
      rewardsEarned: customer.rewardsEarned,
      rewardsRedeemed: customer.rewardsRedeemed,
    },
    config,
  );
}

export async function buildWifiMobileConfigXml(
  ctx: RequestContext,
): Promise<{ filename: string; xml: string }> {
  const [rawSettings, flags] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
  ]);
  if (!rawSettings || !flags) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }
  if (!(flags.guestHub ?? true)) {
    throw new ForbiddenError('Guest Hub is currently disabled');
  }

  const config = parseGuestHubConfig(rawSettings.guestHubConfig);
  const ssid = config.wifiSsid.trim();
  if (!ssid) {
    throw new NotFoundError('Guest Wi-Fi has not been configured');
  }

  const encryptionType =
    config.wifiSecurity === 'nopass'
      ? 'None'
      : config.wifiSecurity === 'WEP'
        ? 'WEP'
        : 'WPA2';
  const safeSlug = ctx.tenant.slug.replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'guest';
  const profileUuid = deterministicUuid(`${ctx.tenant.slug}:wifi-profile`);
  const payloadUuid = deterministicUuid(`${ctx.tenant.slug}:wifi-payload:${ssid}`);

  const passwordEntry =
    config.wifiSecurity === 'nopass' || !config.wifiPassword
      ? ''
      : `\n      <key>Password</key>\n      <string>${escapeXml(config.wifiPassword)}</string>`;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>AutoJoin</key>
      <true/>
      <key>CaptiveBypass</key>
      <false/>
      <key>DisableAssociationMACRandomization</key>
      <false/>
      <key>EncryptionType</key>
      <string>${encryptionType}</string>
      <key>HIDDEN_NETWORK</key>
      <false/>
      <key>IsHotspot</key>
      <false/>
      <key>PayloadDescription</key>
      <string>Connects your device to ${escapeXml(rawSettings.name)} Guest Wi-Fi</string>
      <key>PayloadDisplayName</key>
      <string>${escapeXml(ssid)}</string>
      <key>PayloadIdentifier</key>
      <string>com.restaurantos.${escapeXml(safeSlug)}.wifi</string>
      <key>PayloadType</key>
      <string>com.apple.wifi.managed</string>
      <key>PayloadUUID</key>
      <string>${payloadUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>ProxyType</key>
      <string>None</string>
      <key>SSID_STR</key>
      <string>${escapeXml(ssid)}</string>${passwordEntry}
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Guest Wi-Fi configuration for ${escapeXml(rawSettings.name)}</string>
  <key>PayloadDisplayName</key>
  <string>${escapeXml(rawSettings.name)} Guest Wi-Fi</string>
  <key>PayloadIdentifier</key>
  <string>com.restaurantos.${escapeXml(safeSlug)}.profile</string>
  <key>PayloadOrganization</key>
  <string>${escapeXml(rawSettings.name)}</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${profileUuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;

  return {
    filename: `${safeSlug}-wifi.mobileconfig`,
    xml,
  };
}

export async function submitGuestFeedback(
  ctx: RequestContext,
  input: HubFeedbackRequest,
): Promise<HubFeedbackResponse> {
  const [rawSettings, flags] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
  ]);
  if (!rawSettings || !flags) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }
  if (!(flags.guestHub ?? true)) {
    throw new ForbiddenError('Guest Hub is currently disabled');
  }

  const config = parseGuestHubConfig(rawSettings.guestHubConfig);
  if (!config.enableSuggestionBox) {
    throw new ForbiddenError('Suggestion Box is currently disabled');
  }

  const created = await ctx.db.guestFeedback.create({
    data: {
      rating: input.rating ?? null,
      category: input.category,
      message: input.message.trim(),
      guestName: input.guestName?.trim() || null,
      guestEmail: input.guestEmail?.trim().toLowerCase() || null,
      tableNumber: input.tableNumber ?? null,
      status: 'NEW',
    },
  });

  const googleReviewUrl = config.googleReviewUrl?.trim() || null;
  const showGoogleReview = Boolean(
    googleReviewUrl && input.rating != null && input.rating >= 4,
  );

  return HubFeedbackResponseSchema.parse({
    id: created.id,
    showGoogleReview,
    googleReviewUrl: showGoogleReview ? googleReviewUrl : null,
  });
}

/* ---------- POS Staff Loyalty Lookup, Stamp & Redeem ---------- */

export async function lookupLoyaltyMembers(
  ctx: RequestContext,
  rawQuery: string,
): Promise<PosLoyaltyLookupResponse> {
  const q = rawQuery.trim();
  const rawSettings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const config = parseGuestHubConfig(rawSettings?.guestHubConfig);

  if (!q) {
    return PosLoyaltyLookupResponseSchema.parse({ members: [] });
  }

  const upper = q.toUpperCase();
  const rows = await ctx.db.customer.findMany({
    where: {
      OR: [
        { memberCode: { equals: upper } },
        { memberCode: { contains: upper, mode: 'insensitive' } },
        { email: { contains: q.toLowerCase(), mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
      ],
    },
    take: 10,
    orderBy: [{ updatedAt: 'desc' }],
  });

  rows.sort((a, b) => {
    const aExact = a.memberCode?.toUpperCase() === upper ? 0 : 1;
    const bExact = b.memberCode?.toUpperCase() === upper ? 0 : 1;
    return aExact - bExact;
  });

  const members: PosLoyaltyMember[] = [];
  for (const row of rows) {
    let memberCode = row.memberCode;
    if (!memberCode) {
      memberCode = await generateUniqueMemberCode(ctx.db, ctx.tenant.slug);
      await ctx.db.customer.update({
        where: { id: row.id },
        data: { memberCode },
      });
    }
    members.push(
      toPosMember(
        {
          id: row.id,
          name: row.name,
          email: row.email,
          memberCode,
          stamps: row.stamps,
          lifetimeStamps: row.lifetimeStamps,
          rewardsEarned: row.rewardsEarned,
          rewardsRedeemed: row.rewardsRedeemed,
        },
        config,
      ),
    );
  }

  return PosLoyaltyLookupResponseSchema.parse({ members });
}

export async function awardLoyaltyStamp(
  ctx: RequestContext,
  input: PosLoyaltyStampRequest,
): Promise<PosLoyaltyMember> {
  const rawSettings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const config = parseGuestHubConfig(rawSettings?.guestHubConfig);

  const updated = await ctx.db.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!existing) throw new NotFoundError('Loyalty member not found');

    const memberCode =
      existing.memberCode ?? (await generateUniqueMemberCode(tx, ctx.tenant.slug));
    const prevBuckets = Math.floor(existing.stamps / config.stampsTarget);
    const nextStamps = existing.stamps + input.count;
    const nextBuckets = Math.floor(nextStamps / config.stampsTarget);
    const newlyEarned = Math.max(0, nextBuckets - prevBuckets);

    const customer = await tx.customer.update({
      where: { id: existing.id },
      data: {
        memberCode,
        stamps: { increment: input.count },
        lifetimeStamps: { increment: input.count },
        ...(newlyEarned > 0 ? { rewardsEarned: { increment: newlyEarned } } : {}),
      },
    });

    await tx.loyaltyEvent.create({
      data: {
        customerId: customer.id,
        type: 'EARN_STAMP',
        stampsDelta: input.count,
        orderId: input.orderId ?? null,
        staffId: ctx.user?.id ?? null,
        note: input.note ?? null,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'LOYALTY_STAMP_AWARDED',
        entityType: 'Customer',
        entityId: customer.id,
        ip: ctx.ip,
        details: {
          memberCode,
          count: input.count,
          newStamps: customer.stamps,
          orderId: input.orderId ?? null,
        },
      },
    });

    return customer;
  });

  return toPosMember(
    {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      memberCode: updated.memberCode!,
      stamps: updated.stamps,
      lifetimeStamps: updated.lifetimeStamps,
      rewardsEarned: updated.rewardsEarned,
      rewardsRedeemed: updated.rewardsRedeemed,
    },
    config,
  );
}

export async function redeemLoyaltyReward(
  ctx: RequestContext,
  input: PosLoyaltyRedeemRequest,
): Promise<PosLoyaltyRedeemResponse> {
  const rawSettings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const config = parseGuestHubConfig(rawSettings?.guestHubConfig);

  const updated = await ctx.db.$transaction(async (tx) => {
    const res = await tx.customer.updateMany({
      where: {
        id: input.customerId,
        stamps: { gte: config.stampsTarget },
      },
      data: {
        stamps: { decrement: config.stampsTarget },
        rewardsRedeemed: { increment: 1 },
      },
    });

    if (res.count === 0) {
      const exists = await tx.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true, stamps: true },
      });
      if (!exists) throw new NotFoundError('Loyalty member not found');
      throw new ConflictError(
        `Guest has ${exists.stamps}/${config.stampsTarget} stamps and needs ${config.stampsTarget} to redeem`,
      );
    }

    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new NotFoundError('Loyalty member not found');

    const memberCode =
      customer.memberCode ?? (await generateUniqueMemberCode(tx, ctx.tenant.slug));
    if (!customer.memberCode) {
      await tx.customer.update({
        where: { id: customer.id },
        data: { memberCode },
      });
    }

    await tx.loyaltyEvent.create({
      data: {
        customerId: customer.id,
        type: 'REDEEM_REWARD',
        stampsDelta: -config.stampsTarget,
        orderId: input.orderId ?? null,
        staffId: ctx.user?.id ?? null,
        note: input.note ?? config.rewardTitle,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'LOYALTY_REWARD_REDEEMED',
        entityType: 'Customer',
        entityId: customer.id,
        ip: ctx.ip,
        details: {
          memberCode,
          stampsSpent: config.stampsTarget,
          rewardTitle: config.rewardTitle,
          rewardDiscountMinor: config.rewardDiscountMinor,
          orderId: input.orderId ?? null,
        },
      },
    });

    return { ...customer, memberCode };
  });

  return PosLoyaltyRedeemResponseSchema.parse({
    member: toPosMember(
      {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        memberCode: updated.memberCode,
        stamps: updated.stamps,
        lifetimeStamps: updated.lifetimeStamps,
        rewardsEarned: updated.rewardsEarned,
        rewardsRedeemed: updated.rewardsRedeemed,
      },
      config,
    ),
    rewardTitle: config.rewardTitle,
    rewardDiscountMinor: config.rewardDiscountMinor,
  });
}

/* ---------- Admin Feedback Inbox ---------- */

export async function listAdminFeedback(
  ctx: RequestContext,
  statusFilter?: FeedbackStatus,
): Promise<AdminFeedbackListResponse> {
  const [rows, unreadCount] = await Promise.all([
    ctx.db.guestFeedback.findMany({
      where: statusFilter ? { status: statusFilter } : undefined,
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
    }),
    ctx.db.guestFeedback.count({ where: { status: 'NEW' } }),
  ]);

  const items: AdminFeedbackItem[] = rows.map((r) =>
    AdminFeedbackItemSchema.parse({
      id: r.id,
      rating: r.rating,
      category: r.category,
      message: r.message,
      guestName: r.guestName,
      guestEmail: r.guestEmail,
      tableNumber: r.tableNumber,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    }),
  );

  return AdminFeedbackListResponseSchema.parse({ items, unreadCount });
}

export async function updateAdminFeedbackStatus(
  ctx: RequestContext,
  id: string,
  status: FeedbackStatus,
): Promise<AdminFeedbackItem> {
  const existing = await ctx.db.guestFeedback.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Feedback entry not found');

  const updated = await ctx.db.$transaction(async (tx) => {
    const row = await tx.guestFeedback.update({
      where: { id },
      data: { status },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'FEEDBACK_STATUS_UPDATED',
        entityType: 'GuestFeedback',
        entityId: row.id,
        ip: ctx.ip,
        details: { from: existing.status, to: status },
      },
    });
    return row;
  });

  return AdminFeedbackItemSchema.parse({
    id: updated.id,
    rating: updated.rating,
    category: updated.category,
    message: updated.message,
    guestName: updated.guestName,
    guestEmail: updated.guestEmail,
    tableNumber: updated.tableNumber,
    status: updated.status,
    createdAt: updated.createdAt.toISOString(),
  });
}
