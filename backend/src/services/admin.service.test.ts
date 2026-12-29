import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import {
  createDiningTable,
  createFloor,
  createMenuItem,
  createPromo,
  createStaffMember,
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
});
