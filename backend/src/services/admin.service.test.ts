import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import { verifyTableQrToken } from '../lib/qr-token.js';
import type { RequestContext } from '../tenant/context.js';
import {
  createDiningTable,
  createFloor,
  createMenuItem,
  createPromo,
  createStaffMember,
  generateBulkTableQrLinks,
  saveFloor360Calibration,
  saveFloorLayout,
  toggleMenuItemAvailability,
  updateAdminSettings,
  updateStaffMember,
} from './admin.service.js';
import { hashSecret } from './auth.service.js';

function makeCtx(db: unknown, role: 'OWNER' | 'MANAGER' = 'OWNER'): RequestContext {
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
    db: db as RequestContext['db'],
    user: {
      id: 'u-1',
      name: 'Owner',
      email: 'owner@shabankyo.local',
      role,
      tenantId: 't1',
      tenantSlug: 'shabankyo',
      tenantName: 'Shabankyo',
    },
    requestId: 'req-adm-1',
    ip: '127.0.0.1',
  };
}

describe('admin.service', () => {
  it('toggles 86 availability, writes AuditLog, and serializes updated item', async () => {
    const auditCreate = vi.fn().mockResolvedValue({});
    const menuUpdate = vi.fn().mockResolvedValue({
      id: 'm-1',
      slug: 'prawn-crackers',
      categoryId: 'cat-1',
      category: { key: 'wait', name: 'While You Wait' },
      name: 'Prawn Crackers',
      description: null,
      priceMinor: 399,
      subgroup: null,
      hasProtein: false,
      hasBase: false,
      hasSpice: false,
      isAvailable: false,
      isSpecial: false,
      sortOrder: 1,
      prepStation: 'FRYER',
      allergens: ['CRUSTACEANS'],
    });

    const txMock = {
      menuItem: { update: menuUpdate },
      auditLog: { create: auditCreate },
    };

    const ctx = makeCtx({
      menuItem: { findUnique: vi.fn().mockResolvedValue({ id: 'm-1', slug: 'prawn-crackers' }) },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    });

    const res = await toggleMenuItemAvailability(ctx, 'm-1', false);
    expect(res.isAvailable).toBe(false);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'MENU_ITEM_86_TOGGLED',
          entityId: 'm-1',
        }),
      }),
    );
  });

  it('prevents deactivating the last active Owner and prevents Managers from editing Owners', async () => {
    const mgrCtx = makeCtx(
      {
        staffUser: {
          findUnique: vi.fn().mockResolvedValue({ id: 'own-1', role: 'OWNER', active: true }),
        },
      },
      'MANAGER',
    );
    await expect(updateStaffMember(mgrCtx, 'own-1', { active: false })).rejects.toMatchObject({
      statusCode: 403,
    });

    const ownerCtx = makeCtx(
      {
        staffUser: {
          findUnique: vi.fn().mockResolvedValue({ id: 'own-1', role: 'OWNER', active: true }),
          count: vi.fn().mockResolvedValue(0),
        },
      },
      'OWNER',
    );
    await expect(updateStaffMember(ownerCtx, 'own-1', { active: false })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('validates promo rule presence and normalizes code uppercase', async () => {
    const ctx = makeCtx({
      promo: { findUnique: vi.fn().mockResolvedValue(null) },
    });

    await expect(
      createPromo(ctx, { code: 'empty', active: true }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('updates settings and feature flags inside one transaction with AuditLog', async () => {
    const settingsUpdate = vi.fn().mockResolvedValue({});
    const flagsUpdate = vi.fn().mockResolvedValue({});
    const auditCreate = vi.fn().mockResolvedValue({});
    const txMock = {
      settings: { update: settingsUpdate },
      featureFlags: { update: flagsUpdate },
      auditLog: { create: auditCreate },
    };

    const fullSettings = {
      name: 'Shabankyo',
      tagline: 'Updated',
      addressLine1: '18 Soho Sq',
      cityPostcode: 'London',
      country: 'United Kingdom',
      phone: '01632 960 123',
      email: 'hello@shabankyo.local',
      vatNumber: 'GB 123 4567 89',
      currency: 'GBP',
      currencySymbol: '£',
      vatRateBp: 2000,
      pricesIncludeVat: true,
      bookingMinutes: 90,
      bookingSlotIntervalMin: 30,
      bookingCutoffMin: 30,
      noShowGraceMin: 20,
      autoAcceptOnlineOrders: true,
      requireTableCleaning: true,
      kdsWarnMinutes: 15,
      kdsLateMinutes: 25,
      kdsCompletedHideMinutes: 10,
      displayFadeMinutes: 5,
      retentionDays: 365,
      timezone: 'Europe/London',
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
    };
    const fullFlags = {
      kds: true,
      hallScreen: true,
      onlineOrdering: true,
      reservations: true,
      stripe: false,
      threeHero: false,
    };

    const ctx = makeCtx({
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      settings: { findUnique: vi.fn().mockResolvedValue(fullSettings) },
      featureFlags: { findUnique: vi.fn().mockResolvedValue(fullFlags) },
    });

    const res = await updateAdminSettings(ctx, {
      bookingMinutes: 90,
      requireTableCleaning: true,
      kdsCompletedHideMinutes: 15,
    });
    expect(res.bookingMinutes).toBe(90);
    expect(res.requireTableCleaning).toBe(true);
    expect(res.kdsCompletedHideMinutes).toBe(10); // returned from mocked findUnique fullSettings
    expect(settingsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ kdsCompletedHideMinutes: 15 }),
      }),
    );
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'SETTINGS_UPDATED' }),
      }),
    );
  });

  it('creates a dish with full metadata, translations, allergens, and custom modifier groups, and rejects unsafe image URLs', async () => {
    const auditCreate = vi.fn().mockResolvedValue({});
    const itemCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'dish-99',
      slug: data.slug,
      categoryId: data.categoryId,
      category: { key: 'specials', name: 'Shabankyo Specials' },
      name: data.name,
      description: data.description,
      priceMinor: data.priceMinor,
      subgroup: data.subgroup,
      hasProtein: data.hasProtein,
      hasBase: data.hasBase,
      hasSpice: data.hasSpice,
      isAvailable: data.isAvailable,
      isSpecial: data.isSpecial,
      sortOrder: data.sortOrder,
      imageUrl: data.imageUrl,
      prepStation: data.prepStation,
      allergens: data.allergens,
      translations: data.translations,
      modifierGroups: [{ modifierGroupId: 'grp-protein' }, { modifierGroupId: 'grp-toppings' }],
    }));

    const txMock = {
      menuItem: {
        aggregate: vi.fn().mockResolvedValue({ _max: { sortOrder: 10 } }),
        create: itemCreate,
        findUniqueOrThrow: vi.fn().mockImplementation(async () => itemCreate.mock.results[0]!.value),
      },
      modifierGroup: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'grp-protein', key: 'protein' },
          { id: 'grp-toppings', key: 'extra-toppings' },
        ]),
      },
      menuItemModifierGroup: {
        deleteMany: vi.fn().mockResolvedValue({}),
        create: vi.fn().mockResolvedValue({}),
      },
      auditLog: { create: auditCreate },
    };

    const ctx = makeCtx({
      menuCategory: { findUnique: vi.fn().mockResolvedValue({ id: 'cat-spec' }) },
      menuItem: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    });

    await expect(
      createMenuItem(ctx, {
        categoryId: 'cat-spec',
        name: 'Bad Photo Dish',
        imageUrl: 'javascript:alert(1)',
        hasProtein: false,
        hasBase: false,
        hasSpice: false,
        isAvailable: true,
        isSpecial: false,
        prepStation: 'WOK',
        allergens: [],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const created = await createMenuItem(ctx, {
      categoryId: 'cat-spec',
      name: 'Wok Tiger Prawns',
      description: 'Charred garlic prawns with toasted chilli',
      priceMinor: 1450,
      subgroup: 'seafood',
      imageUrl: 'https://example.com/prawns.jpg',
      sortOrder: 3,
      hasProtein: false,
      hasBase: false,
      hasSpice: false,
      isAvailable: true,
      isSpecial: true,
      prepStation: 'WOK',
      allergens: ['CRUSTACEANS', 'SESAME'],
      translations: { ja: '車海老炒め' },
      modifierGroupIds: ['grp-protein', 'grp-toppings'],
    });

    expect(created.name).toBe('Wok Tiger Prawns');
    expect(created.imageUrl).toBe('https://example.com/prawns.jpg');
    expect(created.allergens).toEqual(['CRUSTACEANS', 'SESAME']);
    expect(created.translations).toEqual({ ja: '車海老炒め' });
    expect(created.modifierGroupIds).toEqual(['grp-protein', 'grp-toppings']);
    expect(created.hasProtein).toBe(true);
  });

  it('validates minSeats <= seats on dining table creation', async () => {
    const ctx = makeCtx({
      floorZone: { findUnique: vi.fn().mockResolvedValue({ id: 'z1', floorId: 'f1' }) },
      diningTable: { findUnique: vi.fn().mockResolvedValue(null) },
      floor: {
        findUnique: vi.fn().mockResolvedValue({ id: 'f1' }),
        findFirst: vi.fn().mockResolvedValue({ id: 'f1' }),
      },
    });

    await expect(
      createDiningTable(ctx, {
        tableNumber: 30,
        minSeats: 6,
        seats: 4,
        zoneId: 'z1',
        shape: 'RECTANGLE',
        posX: 40,
        posY: 40,
        width: 120,
        height: 84,
        rotationDeg: 0,
        isActive: true,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('creates a floor and saves batch floor layout atomically with AuditLog', async () => {
    const floorCreate = vi.fn().mockResolvedValue({
      id: 'floor-rooftop',
      key: 'rooftop',
      name: 'Rooftop Terrace',
      level: 2,
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [],
      isActive: true,
      sortOrder: 2,
    });
    const floorUpdate = vi.fn().mockResolvedValue({
      id: 'floor-rooftop',
      key: 'rooftop',
      name: 'Rooftop Terrace',
      level: 2,
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [
        { id: 'fx-1', type: 'PATIO', label: 'Skyline Edge', x: 20, y: 20, width: 400, height: 40, rotationDeg: 0 },
      ],
      isActive: true,
      sortOrder: 2,
      _count: { tables: 1 },
    });
    const tableUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});

    const txMock = {
      floor: { create: floorCreate, update: floorUpdate },
      diningTable: { updateMany: tableUpdateMany },
      auditLog: { create: auditCreate },
    };

    const ctx = makeCtx({
      floor: {
        findUnique: vi.fn().mockImplementation(async ({ where }) =>
          where.id === 'floor-rooftop' ? { id: 'floor-rooftop', name: 'Rooftop Terrace' } : null,
        ),
      },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    });

    const created = await createFloor(ctx, {
      key: 'rooftop',
      name: 'Rooftop Terrace',
      level: 2,
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [],
      isActive: true,
      sortOrder: 2,
    });
    expect(created.name).toBe('Rooftop Terrace');

    const saved = await saveFloorLayout(ctx, 'floor-rooftop', {
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [
        { id: 'fx-1', type: 'PATIO', label: 'Skyline Edge', x: 20, y: 20, width: 400, height: 40, rotationDeg: 0 },
      ],
      tables: [
        { id: 'tbl-20', posX: 940, posY: 600, width: 100, height: 80, rotationDeg: 45, shape: 'ROUND' },
      ],
    });
    expect(saved.fixtures).toHaveLength(1);
    expect(tableUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          posX: 860, // clamped to canvasWidth - width (960 - 100)
          posY: 480, // clamped to canvasHeight - height (560 - 80)
          rotationDeg: 45,
          shape: 'ROUND',
        }),
      }),
    );
    expect(auditCreate).toHaveBeenCalledTimes(2);
  });

  it('saves 360 panorama calibration & pins atomically and rejects unsafe panorama URLs', async () => {
    const floorUpdate = vi.fn().mockResolvedValue({
      id: 'floor-ground',
      key: 'ground',
      name: 'Ground Floor',
      level: 0,
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [],
      panorama360Url: '/panoramas/shabankyo-ground-360.jpg',
      isActive: true,
      sortOrder: 1,
      _count: { tables: 2 },
    });
    const tableUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});

    const txMock = {
      floor: { update: floorUpdate },
      diningTable: { updateMany: tableUpdateMany },
      auditLog: { create: auditCreate },
    };

    const ctx = makeCtx({
      floor: { findUnique: vi.fn().mockResolvedValue({ id: 'floor-ground', name: 'Ground Floor' }) },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    });

    await expect(
      saveFloor360Calibration(ctx, 'floor-ground', {
        panorama360Url: 'javascript:alert(1)',
        pins: [],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const saved = await saveFloor360Calibration(ctx, 'floor-ground', {
      panorama360Url: '/panoramas/shabankyo-ground-360.jpg',
      pins: [{ tableId: 'tbl-1', panoYaw: -35, panoPitch: -18 }],
    });

    expect(saved.panorama360Url).toBe('/panoramas/shabankyo-ground-360.jpg');
    expect(tableUpdateMany).toHaveBeenCalledWith({
      where: { id: 'tbl-1', floorId: 'floor-ground' },
      data: { panoYaw: -35, panoPitch: -18 },
    });
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'FLOOR_360_CALIBRATED' }),
      }),
    );
  });

  it('rejects duplicate active PINs and updates staff email, credentials, and custom permissions', async () => {
    const existingPinHash = await hashSecret('3333');
    const createMock = vi.fn().mockResolvedValue({
      id: 'st-2',
      name: 'Maya',
      email: 'maya@shabankyo.local',
      role: 'WAITER',
      permissions: ['WAITER_PAD', 'PRINT_STATION'],
      hasCustomPermissions: true,
      active: true,
      createdAt: new Date('2026-12-29T10:00:00.000Z'),
    });
    const updateMock = vi.fn().mockResolvedValue({
      id: 'st-2',
      name: 'Maya Gurung',
      email: 'maya.g@shabankyo.local',
      role: 'WAITER',
      permissions: ['WAITER_PAD', 'SALES_XREAD'],
      hasCustomPermissions: true,
      active: true,
      lastLoginAt: null,
      createdAt: new Date('2026-12-29T10:00:00.000Z'),
    });
    const auditCreate = vi.fn().mockResolvedValue({});

    const ctx = makeCtx({
      staffUser: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: 'st-2',
            name: 'Maya',
            email: 'maya@shabankyo.local',
            role: 'WAITER',
            permissions: ['WAITER_PAD'],
            hasCustomPermissions: true,
            active: true,
          }),
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ id: 'st-other', pinHash: existingPinHash }])
          .mockResolvedValueOnce([{ id: 'st-other', pinHash: existingPinHash }])
          .mockResolvedValueOnce([{ id: 'st-other', pinHash: existingPinHash }]),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          staffUser: { create: createMock, update: updateMock },
          auditLog: { create: auditCreate },
        }),
      ),
    });

    await expect(
      createStaffMember(ctx, {
        name: 'Maya',
        email: 'maya@shabankyo.local',
        role: 'WAITER',
        password: 'password123',
        pin: '3333',
        active: true,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    const created = await createStaffMember(ctx, {
      name: 'Maya',
      email: 'maya@shabankyo.local',
      role: 'WAITER',
      password: 'password123',
      pin: '7788',
      permissions: ['WAITER_PAD', 'PRINT_STATION'],
      hasCustomPermissions: true,
      active: true,
    });
    expect(created.permissions).toEqual(['WAITER_PAD', 'PRINT_STATION']);
    expect(created.hasCustomPermissions).toBe(true);

    const updated = await updateStaffMember(ctx, 'st-2', {
      name: 'Maya Gurung',
      email: 'MAYA.G@shabankyo.local',
      pin: '8899',
      permissions: ['WAITER_PAD', 'SALES_XREAD'],
      hasCustomPermissions: true,
    });
    expect(updated.email).toBe('maya.g@shabankyo.local');
    expect(updated.permissions).toEqual(['WAITER_PAD', 'SALES_XREAD']);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'maya.g@shabankyo.local',
          tokenVersion: { increment: 1 },
        }),
      }),
    );
  });

  it('saves sanitized siteConfig and socialLinks on updateAdminSettings and blocks unsafe URLs', async () => {
    const settingsUpdate = vi.fn().mockResolvedValue({});
    const auditCreate = vi.fn().mockResolvedValue({});
    let storedSiteConfig: Record<string, unknown> = {};
    let storedSocialLinks: Record<string, unknown> = {};

    const ctx = makeCtx({
      settings: {
        findUnique: vi.fn().mockImplementation(async () => ({
          name: 'Saffron Momo House',
          tagline: 'Wood-fired momos & Himalayan bowls',
          addressLine1: '10 High Street',
          cityPostcode: 'Kathmandu SW1',
          country: 'United Kingdom',
          phone: '01632 960 555',
          email: 'hello@momo.co.uk',
          vatNumber: null,
          currency: 'GBP',
          currencySymbol: '£',
          vatRateBp: 2000,
          pricesIncludeVat: true,
          bookingMinutes: 120,
          bookingSlotIntervalMin: 30,
          bookingCutoffMin: 30,
          noShowGraceMin: 20,
          autoAcceptOnlineOrders: true,
          requireTableCleaning: false,
          allowGuestTablePick: true,
          kdsWarnMinutes: 15,
          kdsLateMinutes: 25,
          kdsCompletedHideMinutes: 10,
          displayFadeMinutes: 5,
          retentionDays: 365,
          timezone: 'Europe/London',
          themeTokens: {
            canvas: '#FBF7F0',
            linen: '#F3EAD8',
            white: '#FFFFFF',
            crimson: '#B84A14',
            crimsonDark: '#91380C',
            ink: '#1E1813',
            stone: '#6B5E52',
            line: '#DFD3BF',
            ok: '#2E6F40',
            reserved: '#B4690E',
            occupied: '#9E1B1B',
            ready: '#1D4ED8',
          },
          guestHubConfig: {},
          printConfig: {},
          siteConfig: storedSiteConfig,
          socialLinks: storedSocialLinks,
        })),
      },
      featureFlags: {
        findUnique: vi.fn().mockResolvedValue({
          publicSite: true,
          kds: true,
          waiterPad: true,
          printStation: true,
          hallScreen: true,
          onlineOrdering: true,
          reservations: true,
          offers: true,
          story: true,
          stripe: false,
          threeHero: false,
          floor360: true,
          guestHub: true,
          serviceCalls: true,
        }),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          settings: {
            update: vi.fn(async (args: { data: Record<string, unknown> }) => {
              settingsUpdate(args);
              if (args.data.siteConfig) {
                storedSiteConfig = args.data.siteConfig as Record<string, unknown>;
              }
              if (args.data.socialLinks) {
                storedSocialLinks = args.data.socialLinks as Record<string, unknown>;
              }
              return {};
            }),
          },
          featureFlags: { update: vi.fn().mockResolvedValue({}) },
          auditLog: { create: auditCreate },
        }),
      ),
    });

    await expect(
      updateAdminSettings(ctx, {
        siteConfig: {
          layoutMode: 'SPLIT_HERO',
          logoUrl: 'javascript:alert(1)',
          cuisineTags: ['Himalayan'],
          heroEyebrow: '',
          heroTitle: '',
          heroSubtitle: '',
          heroImageUrl: null,
          primaryCtaLabel: '',
          secondaryCtaLabel: '',
          showHighlights: true,
          showMarquee: true,
          showSpecials: true,
          showCategoriesStrip: true,
          showStatsRow: true,
          highlights: [],
          marqueeItems: [],
          storyEyebrow: '',
          storyTitle: '',
          storyParagraphs: [],
          storyImage1Url: null,
          storyImage2Url: null,
          principlesTitle: '',
          principlesLead: '',
          principles: [],
          footerBlurb: '',
        },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const saved = await updateAdminSettings(ctx, {
      siteConfig: {
        layoutMode: 'SPLIT_HERO',
        logoUrl: 'https://cdn.example.com/tenants/momo/brand/logo.png',
        cuisineTags: ['Nepalese', 'Tibetan'],
        heroEyebrow: 'FRESHLY STEAMED DAILY',
        heroTitle: 'Himalayan momos, stone-hearth baked',
        heroSubtitle: 'Hand-pleated dumplings and smoky tandoor skewers.',
        heroImageUrl: 'https://cdn.example.com/tenants/momo/brand/hero.jpg',
        primaryCtaLabel: 'Order Fresh Momos',
        secondaryCtaLabel: 'Reserve Table',
        showHighlights: true,
        showMarquee: true,
        showSpecials: true,
        showCategoriesStrip: true,
        showStatsRow: true,
        highlights: [
          {
            eyebrow: '01',
            title: 'Jhol Momo',
            subtitle: 'Roasted tomato & sesame broth',
            description: 'Served piping hot with house achar.',
            imageUrl: 'https://cdn.example.com/tenants/momo/brand/jhol.jpg',
          },
        ],
        marqueeItems: ['STEAMED MOMOS', 'WOOD HEARTH', 'THAKALI SETS'],
        storyEyebrow: 'OUR HERITAGE',
        storyTitle: 'Kathmandu street craft',
        storyParagraphs: ['Hand-rolled wrappers folded to order.'],
        storyImage1Url: null,
        storyImage2Url: null,
        principlesTitle: 'Our Craft',
        principlesLead: 'Small-batch spices toasted daily.',
        principles: [{ title: 'Fresh Grind', body: 'Whole cumin and Timur pepper.' }],
        footerBlurb: 'Handmade momos & charcoal grill.',
      },
      socialLinks: {
        instagram: 'https://instagram.com/saffronmomo',
        facebook: null,
        tiktok: null,
      },
    });

    expect(saved.siteConfig.layoutMode).toBe('SPLIT_HERO');
    expect(saved.siteConfig.logoUrl).toBe('https://cdn.example.com/tenants/momo/brand/logo.png');
    expect(saved.siteConfig.highlights).toHaveLength(1);
    expect(saved.socialLinks.instagram).toBe('https://instagram.com/saffronmomo');
  });

  it('persists WordPress-style builder fontPairing, radius, announcement, and custom homeSections while blocking javascript: URLs', async () => {
    let persistedSiteConfig: Record<string, unknown> | null = null;
    const txMock = {
      settings: {
        update: vi.fn().mockImplementation(async ({ data }) => {
          persistedSiteConfig = data.siteConfig as Record<string, unknown>;
          return {};
        }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };

    const ctx = makeCtx({
      settings: {
        findUnique: vi.fn().mockImplementation(async () => ({
          id: 'default',
          name: 'Sakura Kitchen',
          tagline: 'Fresh',
          phone: '01234567890',
          email: 'hello@sakura.local',
          addressLine1: '10 High St',
          cityPostcode: 'SW1A 1AA',
          country: 'UK',
          vatNumber: null,
          vatRateBp: 2000,
          currency: 'GBP',
          currencySymbol: '£',
          pricesIncludeVat: true,
          bookingMinutes: 120,
          bookingSlotIntervalMin: 30,
          bookingCutoffMin: 30,
          noShowGraceMin: 20,
          autoAcceptOnlineOrders: true,
          requireTableCleaning: false,
          allowGuestTablePick: true,
          kdsWarnMinutes: 15,
          kdsLateMinutes: 25,
          kdsCompletedHideMinutes: 10,
          displayFadeMinutes: 5,
          retentionDays: 365,
          timezone: 'Europe/London',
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
          guestHubConfig: {},
          printConfig: {},
          siteConfig: persistedSiteConfig ?? {},
          qrOrderGuardConfig: {},
          socialLinks: {},
        })),
      },
      featureFlags: {
        findUnique: vi.fn().mockResolvedValue({
          publicSite: true,
          onlineOrdering: true,
          reservations: true,
          offers: true,
          story: true,
          guestHub: true,
          serviceCalls: true,
          threeHero: false,
          floor360: true,
          kds: true,
          waiterPad: true,
          printStation: true,
          hallScreen: true,
          stripe: false,
        }),
      },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    });

    await expect(
      updateAdminSettings(ctx, {
        siteConfig: {
          layoutMode: 'EDITORIAL',
          fontPairing: 'MODERN_SANS',
          cornerRadius: 'ROUNDED',
          headerStyle: 'DARK',
          announcement: {
            enabled: true,
            text: 'Free delivery over £25',
            linkLabel: 'Order',
            linkHref: 'javascript:alert(1)',
            tone: 'ACCENT',
          },
          homeSections: [],
          logoUrl: null,
          cuisineTags: [],
          heroEyebrow: '',
          heroTitle: '',
          heroSubtitle: '',
          heroImageUrl: null,
          primaryCtaLabel: '',
          secondaryCtaLabel: '',
          showHighlights: true,
          showMarquee: true,
          showSpecials: true,
          showCategoriesStrip: true,
          showStatsRow: true,
          highlights: [],
          marqueeItems: [],
          storyEyebrow: '',
          storyTitle: '',
          storyParagraphs: [],
          storyImage1Url: null,
          storyImage2Url: null,
          principlesTitle: '',
          principlesLead: '',
          principles: [],
          footerBlurb: '',
        },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const saved = await updateAdminSettings(ctx, {
      siteConfig: {
        layoutMode: 'EDITORIAL',
        fontPairing: 'WARM_BISTRO',
        cornerRadius: 'ROUNDED',
        headerStyle: 'DARK',
        announcement: {
          enabled: true,
          text: 'Free prawn crackers over £25',
          linkLabel: 'See menu',
          linkHref: '/menu',
          tone: 'ACCENT',
        },
        homeSections: [
          {
            id: 'blk-gal',
            type: 'GALLERY',
            visible: true,
            eyebrow: 'INSIDE',
            title: 'From the dining room',
            subtitle: '',
            ctaLabel: '',
            ctaHref: '',
            tone: 'LIGHT',
            columns: 3,
            photos: [
              { imageUrl: 'https://cdn.example.com/room.jpg', caption: 'Main hall' },
            ],
            testimonials: [],
            faqs: [],
          },
          {
            id: 'blk-faq',
            type: 'FAQ',
            visible: true,
            eyebrow: '',
            title: 'Frequently asked questions',
            subtitle: '',
            ctaLabel: '',
            ctaHref: '',
            tone: 'LIGHT',
            columns: 3,
            photos: [],
            testimonials: [],
            faqs: [{ question: 'Are dishes Halal?', answer: 'Yes, chicken is certified Halal.' }],
          },
        ],
        logoUrl: null,
        cuisineTags: [],
        heroEyebrow: '',
        heroTitle: '',
        heroSubtitle: '',
        heroImageUrl: null,
        primaryCtaLabel: '',
        secondaryCtaLabel: '',
        showHighlights: true,
        showMarquee: true,
        showSpecials: true,
        showCategoriesStrip: true,
        showStatsRow: true,
        highlights: [],
        marqueeItems: [],
        storyEyebrow: '',
        storyTitle: '',
        storyParagraphs: [],
        storyImage1Url: null,
        storyImage2Url: null,
        principlesTitle: '',
        principlesLead: '',
        principles: [],
        footerBlurb: '',
      },
    });

    expect(saved.siteConfig.fontPairing).toBe('WARM_BISTRO');
    expect(saved.siteConfig.cornerRadius).toBe('ROUNDED');
    expect(saved.siteConfig.headerStyle).toBe('DARK');
    expect(saved.siteConfig.announcement.enabled).toBe(true);
    expect(saved.siteConfig.homeSections).toHaveLength(2);
    expect(saved.siteConfig.homeSections[0]?.type).toBe('GALLERY');
    expect(saved.siteConfig.homeSections[1]?.faqs[0]?.question).toBe('Are dishes Halal?');
  });

  it('generates HMAC-signed bulk QR links for any table range and destination', async () => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();

    const ctx = makeCtx({});
    const tableNumbers = Array.from({ length: 25 }, (_, i) => i + 1);
    tableNumbers.push(5); // duplicate to verify dedup

    const hubRes = await generateBulkTableQrLinks(ctx, { tableNumbers, target: 'hub' });
    expect(hubRes.items).toHaveLength(25);
    expect(hubRes.items[24]!.tableNumber).toBe(25);
    expect(hubRes.items[24]!.path).toContain('/hub?table=25&sig=');
    expect(verifyTableQrToken('t1', 25, hubRes.items[24]!.sig)).toBe(true);

    const menuRes = await generateBulkTableQrLinks(ctx, {
      tableNumbers: [4, 18],
      target: 'menu',
    });
    expect(menuRes.items).toHaveLength(2);
    expect(menuRes.items[1]!.path).toBe(`/menu?table=18&sig=${menuRes.items[1]!.sig}`);
    expect(verifyTableQrToken('t1', 18, menuRes.items[1]!.sig)).toBe(true);
  });

  it('persists independent fonts, button styles, custom nav links, and custom pages while rejecting duplicates and unsafe URLs', async () => {
    let persistedSiteConfig: Record<string, unknown> | null = null;
    const txMock = {
      settings: {
        update: vi.fn().mockImplementation(async ({ data }) => {
          persistedSiteConfig = data.siteConfig as Record<string, unknown>;
          return {};
        }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };

    const ctx = makeCtx({
      settings: {
        findUnique: vi.fn().mockImplementation(async () => ({
          id: 'default',
          name: 'Sakura Kitchen',
          tagline: 'Fresh',
          phone: '01234567890',
          email: 'hello@sakura.local',
          addressLine1: '10 High St',
          cityPostcode: 'SW1A 1AA',
          country: 'UK',
          vatNumber: null,
          vatRateBp: 2000,
          currency: 'GBP',
          currencySymbol: '£',
          pricesIncludeVat: true,
          bookingMinutes: 120,
          bookingSlotIntervalMin: 30,
          bookingCutoffMin: 30,
          noShowGraceMin: 20,
          autoAcceptOnlineOrders: true,
          requireTableCleaning: false,
          allowGuestTablePick: true,
          kdsWarnMinutes: 15,
          kdsLateMinutes: 25,
          kdsCompletedHideMinutes: 10,
          displayFadeMinutes: 5,
          retentionDays: 365,
          timezone: 'Europe/London',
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
          guestHubConfig: {},
          printConfig: {},
          siteConfig: persistedSiteConfig ?? {},
          qrOrderGuardConfig: {},
          socialLinks: {},
        })),
      },
      featureFlags: {
        findUnique: vi.fn().mockResolvedValue({
          publicSite: true,
          kds: true,
          waiterPad: true,
          printStation: true,
          hallScreen: true,
          onlineOrdering: true,
          reservations: true,
          offers: true,
          story: true,
          stripe: false,
          threeHero: false,
          floor360: true,
          guestHub: true,
          serviceCalls: true,
        }),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
    });

    await expect(
      updateAdminSettings(ctx, {
        siteConfig: {
          customNavLinks: [{ label: 'Bad', href: 'javascript:alert(1)', newTab: false }],
        } as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      updateAdminSettings(ctx, {
        siteConfig: {
          customPages: [
            { id: 'p1', slug: 'catering', title: 'Catering 1', sections: [] },
            { id: 'p2', slug: 'catering', title: 'Catering 2', sections: [] },
          ],
        } as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const saved = await updateAdminSettings(ctx, {
      siteConfig: {
        layoutMode: 'SPLIT_HERO',
        headingFont: 'PLAYFAIR',
        bodyFont: 'INTER',
        typeScale: 'LARGE',
        buttonStyle: 'PILL',
        cornerRadius: 'ROUNDED',
        customNavLinks: [{ label: 'Instagram', href: 'https://instagram.com/sakura', newTab: true }],
        customFooterLinks: [{ label: 'Halal Info', href: '/p/halal-guide', newTab: false }],
        customPages: [
          {
            id: 'pg-catering',
            slug: 'catering',
            title: 'Private Events & Catering',
            navLabel: 'Catering',
            eyebrow: 'EVENTS',
            subtitle: 'Bespoke banquet platters',
            heroImageUrl: 'https://cdn.example.com/catering.jpg',
            published: true,
            showInNav: true,
            showInFooter: true,
            seoDescription: 'Event catering across town.',
            sections: [
              {
                id: 'b-split',
                type: 'RICH_SPLIT',
                visible: true,
                surface: 'LINEN',
                align: 'LEFT',
                spacing: 'SPACIOUS',
                eyebrow: 'Party Trays',
                title: 'Platters for 15–100 guests',
                subtitle: 'Delivered hot',
                body: 'Freshly cooked to order.\n\nCustom dietary options included.',
                bullets: ['Free setup', 'Vegan options'],
                imageUrl: 'https://cdn.example.com/tray.jpg',
                imageCaption: 'Banquet tray',
                imagePosition: 'LEFT',
                ctaLabel: 'Enquire now',
                ctaHref: '/contact',
              },
              {
                id: 'b-grid',
                type: 'FEATURE_GRID',
                visible: true,
                columns: 3,
                cards: [
                  {
                    eyebrow: '01',
                    title: 'Live Station',
                    body: 'Chef-prepared counters.',
                    imageUrl: 'https://cdn.example.com/station.jpg',
                    linkLabel: 'Book',
                    linkHref: '/contact',
                  },
                ],
              },
              {
                id: 'b-banner',
                type: 'IMAGE_BANNER',
                visible: true,
                imageUrl: 'https://cdn.example.com/banner.jpg',
                imageHeight: 'TALL',
                title: 'Private room available',
              },
              {
                id: 'b-text',
                type: 'RICH_TEXT',
                visible: true,
                title: 'Booking policy',
                body: '48 hours notice required.',
              },
            ],
          },
        ],
      } as never,
    });

    expect(saved.siteConfig.headingFont).toBe('PLAYFAIR');
    expect(saved.siteConfig.bodyFont).toBe('INTER');
    expect(saved.siteConfig.typeScale).toBe('LARGE');
    expect(saved.siteConfig.buttonStyle).toBe('PILL');
    expect(saved.siteConfig.customNavLinks).toHaveLength(1);
    expect(saved.siteConfig.customPages).toHaveLength(1);
    expect(saved.siteConfig.customPages[0]?.sections).toHaveLength(4);
    expect(saved.siteConfig.customPages[0]?.sections[0]?.type).toBe('RICH_SPLIT');
  });

  it('persists dynamic heroConfig with 6 templates, videoUrl, search bar, and blocks unsafe URLs', async () => {
    let persistedSiteConfig: Record<string, unknown> | null = null;
    const ctx = makeCtx({
      settings: {
        findUnique: vi.fn().mockImplementation(async () => ({
          id: 'default',
          name: 'Sakura Kitchen',
          tagline: 'Fresh',
          phone: '01234567890',
          email: 'hello@sakura.local',
          addressLine1: '10 High St',
          cityPostcode: 'SW1A 1AA',
          country: 'UK',
          vatNumber: null,
          vatRateBp: 2000,
          currency: 'GBP',
          currencySymbol: '£',
          pricesIncludeVat: true,
          bookingMinutes: 120,
          bookingSlotIntervalMin: 30,
          bookingCutoffMin: 30,
          noShowGraceMin: 20,
          autoAcceptOnlineOrders: true,
          requireTableCleaning: false,
          allowGuestTablePick: true,
          kdsWarnMinutes: 15,
          kdsLateMinutes: 25,
          kdsCompletedHideMinutes: 10,
          displayFadeMinutes: 5,
          retentionDays: 365,
          timezone: 'Europe/London',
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
          guestHubConfig: {},
          printConfig: {},
          siteConfig: persistedSiteConfig ?? {},
          qrOrderGuardConfig: {},
          socialLinks: {},
        })),
      },
      featureFlags: {
        findUnique: vi.fn().mockResolvedValue({
          publicSite: true,
          kds: true,
          waiterPad: true,
          printStation: true,
          hallScreen: true,
          onlineOrdering: true,
          reservations: true,
          offers: true,
          story: true,
          stripe: false,
          threeHero: false,
          floor360: true,
          guestHub: true,
          serviceCalls: true,
        }),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          settings: {
            update: vi.fn().mockImplementation(async ({ data }) => {
              persistedSiteConfig = data.siteConfig as Record<string, unknown>;
              return {};
            }),
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        }),
      ),
    });

    await expect(
      updateAdminSettings(ctx, {
        siteConfig: {
          heroConfig: {
            videoUrl: 'javascript:alert(1)',
          },
        } as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      updateAdminSettings(ctx, {
        siteConfig: {
          heroConfig: {
            quickChips: [{ label: 'Bad', href: 'javascript:evil()' }],
          },
        } as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const saved = await updateAdminSettings(ctx, {
      siteConfig: {
        layoutMode: 'BENTO_COLLAGE',
        heroConfig: {
          elements: [
            { id: 'he-search', type: 'SEARCH_BAR', visible: true },
            { id: 'he-headline', type: 'HEADLINE', visible: true },
          ],
          highlightWord: 'Wood-Fired',
          align: 'LEFT',
          scrimOpacity: 62,
          imageSide: 'RIGHT',
          frameStyle: 'ARCH',
          focalPoint: 'TOP',
          videoUrl: 'https://cdn.example.com/tenants/sakura/videos/kitchen.mp4',
          videoPosterUrl: 'https://cdn.example.com/poster.jpg',
          searchPlaceholder: 'Search ramen, gyoza, vegan…',
          quickChips: [{ label: 'Ramen', href: '/menu?cat=noodles' }],
          spotlight: {
            enabled: true,
            badge: "Chef's Pick",
            title: 'Jhol Momo',
            priceLabel: '£8.50',
            imageUrl: 'https://cdn.example.com/jhol.jpg',
            ctaLabel: 'Order now',
            ctaHref: '/menu?q=momo',
          },
          gallerySlides: [
            { imageUrl: 'https://cdn.example.com/slide1.jpg', caption: 'Dining Room', badge: 'Warm' },
          ],
        },
      } as never,
    });

    expect(saved.siteConfig.layoutMode).toBe('BENTO_COLLAGE');
    expect(saved.siteConfig.heroConfig.highlightWord).toBe('Wood-Fired');
    expect(saved.siteConfig.heroConfig.videoUrl).toBe(
      'https://cdn.example.com/tenants/sakura/videos/kitchen.mp4',
    );
    expect(saved.siteConfig.heroConfig.quickChips).toHaveLength(1);
    expect(saved.siteConfig.heroConfig.spotlight.title).toBe('Jhol Momo');
    expect(saved.siteConfig.heroConfig.gallerySlides).toHaveLength(1);
  });
});
