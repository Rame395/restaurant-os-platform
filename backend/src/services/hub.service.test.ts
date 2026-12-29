import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import {
  awardLoyaltyStamp,
  buildWifiMobileConfigXml,
  enrollOrGetMember,
  getMemberPassByCode,
  maskEmail,
  redeemLoyaltyReward,
  submitGuestFeedback,
} from './hub.service.js';

function makeBaseCtx(overrides: Record<string, unknown> = {}): RequestContext {
  const defaultSettings = {
    id: 'default',
    name: 'Shabankyo & Grill',
    tagline: 'A taste of Japan, Thailand & China',
    addressLine1: '12 High St',
    cityPostcode: 'London W1',
    country: 'United Kingdom',
    phone: '01632 960 123',
    email: 'hello@shabankyo.co.uk',
    vatNumber: null,
    currency: 'GBP',
    currencySymbol: '£',
    vatRateBp: 2000,
    pricesIncludeVat: true,
    bookingMinutes: 120,
    timezone: 'Europe/London',
    supportedLocales: ['en'],
    themeTokens: {
      canvas: '#F9F6F0',
      linen: '#F1ECE1',
      white: '#FFFFFF',
      crimson: '#9E1B1B',
      crimsonDark: '#7F1515',
      ink: '#1A1918',
      stone: '#66615A',
      line: '#DDD6C9',
      ok: '#2E6F40',
      reserved: '#B4690E',
      occupied: '#9E1B1B',
      ready: '#1D4ED8',
    },
    socialLinks: {},
    guestHubConfig: {
      wifiSsid: 'Shabankyo_Guest & Lounge <5G>',
      wifiPassword: 'sushipass&"2026',
      wifiSecurity: 'WPA',
      loyaltyEnabled: true,
      stampsTarget: 8,
      rewardTitle: 'Free Starter or Soft Drink',
      rewardDiscountMinor: 500,
      heroImageUrl: null,
      googleReviewUrl: 'https://g.page/r/shabankyo/review',
      enableSudoku: true,
      enableSuggestionBox: true,
    },
  };

  const db = {
    settings: { findUnique: vi.fn().mockResolvedValue(defaultSettings) },
    featureFlags: { findUnique: vi.fn().mockResolvedValue({ id: 'default', guestHub: true }) },
    openingHours: { findMany: vi.fn().mockResolvedValue([]) },
    offer: { count: vi.fn().mockResolvedValue(2) },
    ...overrides,
  };

  return {
    tenant: {
      id: 't1',
      name: 'Shabankyo',
      slug: 'shabankyo',
      domain: null,
      plan: 'PRO',
      status: 'ACTIVE',
      databaseUrlEncrypted: 'unused',
    },
    db: db as unknown as RequestContext['db'],
    user: { id: 'staff-1', email: 'staff@shabankyo.co.uk', name: 'Staff', role: 'CASHIER' },
    requestId: 'req-hub-1',
    ip: '127.0.0.1',
  };
}

describe('hub.service', () => {
  it('masks email addresses safely for POS display', () => {
    expect(maskEmail('alice@example.com')).toBe('al***@example.com');
    expect(maskEmail('a@b.uk')).toBe('a***@b.uk');
  });

  it('enrolls new guest with GDPR consent + birthday and returns pass without PII', async () => {
    const createCustomer = vi.fn().mockResolvedValue({
      id: 'cust-1',
      name: 'Alice Walker',
      email: 'alice@example.com',
      memberCode: 'SHA-AB12',
      stamps: 0,
      lifetimeStamps: 0,
      rewardsEarned: 0,
      rewardsRedeemed: 0,
    });
    const createEvent = vi.fn().mockResolvedValue({ id: 'ev-1' });
    const tx = {
      customer: {
        findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null),
        create: createCustomer,
      },
      loyaltyEvent: { create: createEvent },
    };
    const ctx = makeBaseCtx({
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    });

    const pass = await enrollOrGetMember(ctx, {
      name: 'Alice Walker',
      email: ' ALICE@example.com ',
      birthdayMonth: 6,
      birthdayDay: 14,
      marketingConsent: true,
    });

    expect(pass.firstName).toBe('Alice');
    expect(pass.memberCode).toMatch(/^SHA-/);
    expect(pass.stamps).toBe(0);
    expect(pass.rewardReady).toBe(false);
    expect((pass as Record<string, unknown>).email).toBeUndefined();
    expect(createCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'alice@example.com',
          marketingConsent: true,
          birthdayMonth: 6,
          birthdayDay: 14,
        }),
      }),
    );
    expect(createEvent).toHaveBeenCalledTimes(1);
  });

  it('rejects impossible calendar birthdays (e.g. Feb 30)', async () => {
    const ctx = makeBaseCtx();
    await expect(
      enrollOrGetMember(ctx, {
        name: 'Bob',
        email: 'bob@example.com',
        birthdayMonth: 2,
        birthdayDay: 30,
        marketingConsent: false,
      }),
    ).rejects.toThrow(/birthday/i);
  });

  it('returns public member pass by code without PII', async () => {
    const ctx = makeBaseCtx({
      customer: {
        findUnique: vi.fn().mockResolvedValue({
          name: 'Priya Sharma',
          email: 'priya@secret.co.uk',
          memberCode: 'SHA-8K4M',
          stamps: 8,
          lifetimeStamps: 16,
          rewardsEarned: 2,
          rewardsRedeemed: 1,
        }),
      },
    });

    const pass = await getMemberPassByCode(ctx, ' sha-8k4m ');
    expect(pass.memberCode).toBe('SHA-8K4M');
    expect(pass.firstName).toBe('Priya');
    expect(pass.rewardReady).toBe(true);
    expect((pass as Record<string, unknown>).email).toBeUndefined();
  });

  it('awards stamp, records LoyaltyEvent + AuditLog, and increments rewardsEarned at threshold', async () => {
    const updateCustomer = vi.fn().mockResolvedValue({
      id: 'cust-1',
      name: 'Sam',
      email: 'sam@example.com',
      memberCode: 'SHA-2222',
      stamps: 8,
      lifetimeStamps: 8,
      rewardsEarned: 1,
      rewardsRedeemed: 0,
    });
    const createEvent = vi.fn().mockResolvedValue({});
    const createAudit = vi.fn().mockResolvedValue({});
    const tx = {
      customer: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'cust-1',
          memberCode: 'SHA-2222',
          stamps: 7,
        }),
        update: updateCustomer,
      },
      loyaltyEvent: { create: createEvent },
      auditLog: { create: createAudit },
    };
    const ctx = makeBaseCtx({
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    });

    const member = await awardLoyaltyStamp(ctx, { customerId: 'cust-1', count: 1 });
    expect(member.stamps).toBe(8);
    expect(member.rewardReady).toBe(true);
    expect(updateCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stamps: { increment: 1 },
          rewardsEarned: { increment: 1 },
        }),
      }),
    );
    expect(createEvent).toHaveBeenCalledTimes(1);
    expect(createAudit).toHaveBeenCalledTimes(1);
  });

  it('atomically redeems reward and rejects when stamps are insufficient', async () => {
    const insufficientTx = {
      customer: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue({ id: 'cust-1', stamps: 5 }),
      },
    };
    const ctxFail = makeBaseCtx({
      $transaction: vi.fn(async (fn: (t: typeof insufficientTx) => Promise<unknown>) =>
        fn(insufficientTx),
      ),
    });

    await expect(redeemLoyaltyReward(ctxFail, { customerId: 'cust-1' })).rejects.toThrow(/5\/8/);

    const okTx = {
      customer: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({
          id: 'cust-1',
          name: 'Sam',
          email: 'sam@example.com',
          memberCode: 'SHA-2222',
          stamps: 0,
          lifetimeStamps: 8,
          rewardsEarned: 1,
          rewardsRedeemed: 1,
        }),
      },
      loyaltyEvent: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const ctxOk = makeBaseCtx({
      $transaction: vi.fn(async (fn: (t: typeof okTx) => Promise<unknown>) => fn(okTx)),
    });

    const res = await redeemLoyaltyReward(ctxOk, { customerId: 'cust-1' });
    expect(res.rewardDiscountMinor).toBe(500);
    expect(res.member.stamps).toBe(0);
    expect(res.member.rewardsRedeemed).toBe(1);
  });

  it('generates valid XML-escaped Apple .mobileconfig Wi-Fi profile', async () => {
    const ctx = makeBaseCtx();
    const { filename, xml } = await buildWifiMobileConfigXml(ctx);
    expect(filename).toBe('shabankyo-wifi.mobileconfig');
    expect(xml).toContain('com.apple.wifi.managed');
    expect(xml).toContain('Shabankyo_Guest &amp; Lounge &lt;5G&gt;');
    expect(xml).toContain('sushipass&amp;&quot;2026');
    expect(xml).toContain('<string>WPA2</string>');
  });

  it('only prompts Google Review on high feedback ratings', async () => {
    const createMock = vi.fn().mockResolvedValue({ id: 'fb-1' });
    const ctx = makeBaseCtx({ guestFeedback: { create: createMock } });

    const low = await submitGuestFeedback(ctx, {
      rating: 2,
      category: 'SERVICE',
      message: 'Slow drinks tonight.',
    });
    expect(low.showGoogleReview).toBe(false);
    expect(low.googleReviewUrl).toBeNull();

    const high = await submitGuestFeedback(ctx, {
      rating: 5,
      category: 'FOOD',
      message: 'Amazing ramen!',
      tableNumber: 4,
    });
    expect(high.showGoogleReview).toBe(true);
    expect(high.googleReviewUrl).toBe('https://g.page/r/shabankyo/review');
  });
});
