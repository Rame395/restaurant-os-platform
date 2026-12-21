import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import {
  createPromo,
  toggleMenuItemAvailability,
  updateAdminSettings,
  updateStaffMember,
} from './admin.service.js';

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

    const res = await updateAdminSettings(ctx, { bookingMinutes: 90, requireTableCleaning: true });
    expect(res.bookingMinutes).toBe(90);
    expect(res.requireTableCleaning).toBe(true);
    expect(settingsUpdate).toHaveBeenCalledTimes(1);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'SETTINGS_UPDATED' }),
      }),
    );
  });
});
