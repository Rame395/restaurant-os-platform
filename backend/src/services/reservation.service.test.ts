import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import type { RequestContext } from '../tenant/context.js';
import {
  createOrRefreshTableHold,
  createReservation,
  getPublicAvailability,
  processNoShowsForTenant,
} from './reservation.service.js';

function baseSettings() {
  return {
    name: 'Shabankyo',
    addressLine1: '[Street address]',
    cityPostcode: '[Town / City]',
    phone: '01632 960 123',
    timezone: 'Europe/London',
    bookingMinutes: 120,
    bookingSlotIntervalMin: 30,
    bookingCutoffMin: 30,
    noShowGraceMin: 20,
  };
}

describe('reservation.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });

  it('strips guest phone and email from public availability', async () => {
    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
        specialDay: { findUnique: vi.fn().mockResolvedValue(null) },
        openingHours: {
          findUnique: vi.fn().mockResolvedValue({
            weekday: 1,
            openTime: '12:00',
            closeTime: '22:00',
            isClosed: false,
          }),
        },
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ floor360: true }) },
        floor: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'f1',
              key: 'ground',
              name: 'Ground Floor',
              level: 0,
              canvasWidth: 960,
              canvasHeight: 560,
              fixtures: [],
              panorama360Url: '/panoramas/shabankyo-ground-360.jpg',
              sortOrder: 1,
            },
          ]),
        },
        floorZone: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'z1', key: 'main', name: 'Main floor', floorId: 'f1', sortOrder: 1, translations: {} },
          ]),
        },
        diningTable: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'tbl-5',
              tableNumber: 5,
              seats: 4,
              floorId: 'f1',
              zoneId: 'z1',
              posX: 420,
              posY: 180,
              panoYaw: 14,
              panoPitch: -26,
              viewPhotoUrl: 'https://example.com/t5.jpg',
              status: 'AVAILABLE',
            },
          ]),
        },
        tableSession: { findMany: vi.fn().mockResolvedValue([]) },
        reservation: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'r1',
              tableId: 'tbl-5',
              time: '19:00',
              slotStartAt: new Date('2030-05-01T18:00:00Z'),
              slotEndAt: new Date('2030-05-01T20:00:00Z'),
              partySize: 4,
              guestName: 'Priya Shah',
              guestPhone: '07700900999',
              guestEmail: 'priya@secret.com',
              table: { tableNumber: 5 },
            },
          ]),
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const avail = await getPublicAvailability(ctx, { date: '2030-05-01', time: '19:00' });
    expect(avail.upcomingBookings).toHaveLength(1);
    expect(avail.upcomingBookings[0]?.guestInitial).toBe('Priya S.');
    expect(avail.floor360Enabled).toBe(true);
    expect(avail.floors[0]?.panorama360Url).toBe('/panoramas/shabankyo-ground-360.jpg');
    expect(avail.zones[0]?.tables[0]?.panoYaw).toBe(14);
    expect(avail.zones[0]?.tables[0]?.panoPitch).toBe(-26);
    expect(avail.zones[0]?.tables[0]?.viewPhotoUrl).toBe('https://example.com/t5.jpg');
    expect(JSON.stringify(avail)).not.toContain('07700900999');
    expect(JSON.stringify(avail)).not.toContain('priya@secret.com');
  });

  it('rejects party sizes larger than table seats', async () => {
    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ reservations: true }) },
        settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
        specialDay: { findUnique: vi.fn().mockResolvedValue(null) },
        openingHours: {
          findUnique: vi.fn().mockResolvedValue({
            weekday: 1,
            openTime: '12:00',
            closeTime: '22:00',
            isClosed: false,
          }),
        },
        diningTable: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'tbl-1',
            tableNumber: 1,
            seats: 2,
            isActive: true,
          }),
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(
      createReservation(ctx, {
        tableNumber: 1,
        date: '2030-05-01',
        time: '19:00',
        partySize: 4,
        guestName: 'Tom Hughes',
        guestPhone: '07700900111',
        guestEmail: 'tom@example.com',
      }),
    ).rejects.toThrow(/seats fewer/);
  });

  it('maps PostgreSQL 23P01 exclusion violation to 409 ConflictError', async () => {
    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ reservations: true }) },
        settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
        specialDay: { findUnique: vi.fn().mockResolvedValue(null) },
        openingHours: {
          findUnique: vi.fn().mockResolvedValue({
            weekday: 1,
            openTime: '12:00',
            closeTime: '22:00',
            isClosed: false,
          }),
        },
        diningTable: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'tbl-5',
            tableNumber: 5,
            seats: 4,
            isActive: true,
          }),
        },
        reservation: {
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi
            .fn()
            .mockRejectedValue(
              new Error('ERROR: conflicting key value violates exclusion constraint "reservation_no_overlap_excl" (23P01)'),
            ),
        },
        customer: {
          upsert: vi.fn().mockResolvedValue({ id: 'cust-1' }),
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(
      createReservation(ctx, {
        tableNumber: 5,
        date: '2030-05-01',
        time: '19:00',
        partySize: 4,
        guestName: 'Mei Lin',
        guestPhone: '07700900222',
        guestEmail: 'mei@example.com',
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('auto-marks overdue CONFIRMED reservations as NO_SHOW and writes audit log', async () => {
    const updateMock = vi.fn().mockResolvedValue({});
    const auditMock = vi.fn().mockResolvedValue({});
    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        settings: { findUnique: vi.fn().mockResolvedValue({ noShowGraceMin: 20 }) },
        reservation: {
          findMany: vi.fn().mockResolvedValue([{ id: 'res-late', ref: 'SBK-LATE', tableId: 't5' }]),
        },
        $transaction: vi.fn(async (cb: (tx: unknown) => Promise<void>) =>
          cb({
            reservation: { update: updateMock },
            auditLog: { create: auditMock },
          }),
        ),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'cron',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const count = await processNoShowsForTenant(ctx, new Date('2026-12-21T19:25:00Z'));
    expect(count).toBe(1);
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'res-late' },
      data: { status: 'NO_SHOW' },
    });
    expect(auditMock).toHaveBeenCalledTimes(1);
  });

  it('rejects party sizes below minSeats on a specific table', async () => {
    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ reservations: true }) },
        settings: { findUnique: vi.fn().mockResolvedValue({ ...baseSettings(), allowGuestTablePick: true }) },
        specialDay: { findUnique: vi.fn().mockResolvedValue(null) },
        openingHours: {
          findUnique: vi.fn().mockResolvedValue({
            weekday: 1,
            openTime: '12:00',
            closeTime: '22:00',
            isClosed: false,
          }),
        },
        diningTable: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'tbl-9',
            tableNumber: 9,
            minSeats: 3,
            seats: 6,
            isActive: true,
          }),
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(
      createReservation(ctx, {
        tableNumber: 9,
        date: '2030-05-01',
        time: '19:00',
        partySize: 2,
        guestName: 'Amina Patel',
        guestPhone: '07700900333',
        guestEmail: 'amina@example.com',
      }),
    ).rejects.toThrow(/requires at least 3/);
  });

  it('auto-assigns tightest-fitting available table on preferred floor when tableNumber is omitted', async () => {
    const resCreate = vi.fn().mockResolvedValue({
      id: 'res-auto-1',
      ref: 'SBK-AUTO',
      date: '2030-05-01',
      time: '19:00',
      partySize: 3,
      guestName: 'Leo Wu',
      guestEmail: 'leo@example.com',
      notes: null,
      status: 'CONFIRMED',
      manageToken: 'tok-auto-1',
    });

    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ reservations: true }) },
        settings: { findUnique: vi.fn().mockResolvedValue({ ...baseSettings(), allowGuestTablePick: false }) },
        specialDay: { findUnique: vi.fn().mockResolvedValue(null) },
        openingHours: {
          findUnique: vi.fn().mockResolvedValue({
            weekday: 1,
            openTime: '12:00',
            closeTime: '22:00',
            isClosed: false,
          }),
        },
        diningTable: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'tbl-21', tableNumber: 21, minSeats: 1, seats: 4, isActive: true },
            { id: 'tbl-22', tableNumber: 22, minSeats: 2, seats: 6, isActive: true },
          ]),
        },
        reservation: {
          findMany: vi.fn().mockResolvedValue([]),
          create: resCreate,
        },
        tableSession: { findMany: vi.fn().mockResolvedValue([]) },
        customer: { upsert: vi.fn().mockResolvedValue({ id: 'cust-1' }) },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const pass = await createReservation(ctx, {
      preferredFloorId: 'floor-rooftop',
      date: '2030-05-01',
      time: '19:00',
      partySize: 3,
      guestName: 'Leo Wu',
      guestPhone: '07700900444',
      guestEmail: 'leo@example.com',
    });

    expect(pass.tableNumber).toBe(21);
    expect(resCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tableId: 'tbl-21' }),
      }),
    );
  });

  it('creates a 5-minute soft-hold and rejects another guest holding the same slot', async () => {
    const upsertHold = vi.fn().mockResolvedValue({
      holdToken: 'hold-tok-1',
      tableIds: ['tbl-5'],
      expiresAt: new Date(Date.now() + 5 * 60_000),
    });
    const baseDb = {
      settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
      specialDay: { findUnique: vi.fn().mockResolvedValue(null) },
      openingHours: {
        findUnique: vi.fn().mockResolvedValue({
          weekday: 1,
          openTime: '12:00',
          closeTime: '22:00',
          isClosed: false,
        }),
      },
      diningTable: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'tbl-5',
          tableNumber: 5,
          minSeats: 1,
          seats: 4,
          isActive: true,
        }),
      },
      reservation: { findFirst: vi.fn().mockResolvedValue(null) },
      tableSession: { findFirst: vi.fn().mockResolvedValue(null) },
      tableHold: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'existing-hold' }),
        upsert: upsertHold,
      },
    };
    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: baseDb as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-hold',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const held = await createOrRefreshTableHold(ctx, {
      tableNumber: 5,
      date: '2030-05-01',
      time: '19:00',
      partySize: 4,
    });
    expect(held.tableNumbers).toEqual([5]);
    expect(upsertHold).toHaveBeenCalled();

    await expect(
      createOrRefreshTableHold(ctx, {
        tableNumber: 5,
        date: '2030-05-01',
        time: '19:00',
        partySize: 4,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('books a combinable table group with combinedTableIds persisted', async () => {
    const resCreate = vi.fn().mockResolvedValue({
      id: 'res-combo-1',
      ref: 'SBK-COMB',
      date: '2030-05-01',
      time: '19:00',
      partySize: 7,
      guestName: 'Sora Kim',
      notes: null,
      status: 'CONFIRMED',
      manageToken: 'tok-combo-1',
    });

    const ctx = {
      tenant: {
        id: 't1',
        name: 'Shabankyo',
        slug: 'shabankyo',
        domain: null,
        plan: 'PRO',
        status: 'ACTIVE',
        databaseUrlEncrypted: 'unused',
      },
      db: {
        featureFlags: { findUnique: vi.fn().mockResolvedValue({ reservations: true }) },
        settings: { findUnique: vi.fn().mockResolvedValue({ ...baseSettings(), allowGuestTablePick: true }) },
        specialDay: { findUnique: vi.fn().mockResolvedValue(null) },
        openingHours: {
          findUnique: vi.fn().mockResolvedValue({
            weekday: 1,
            openTime: '12:00',
            closeTime: '22:00',
            isClosed: false,
          }),
        },
        combinableTableGroup: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'comb_t5_t6',
            name: 'Tables 5 + 6',
            tableIds: ['tbl-5', 'tbl-6'],
            minSeats: 5,
            maxSeats: 8,
            isActive: true,
          }),
        },
        diningTable: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'tbl-5', tableNumber: 5, seats: 4, isActive: true },
            { id: 'tbl-6', tableNumber: 6, seats: 4, isActive: true },
          ]),
        },
        reservation: { findFirst: vi.fn().mockResolvedValue(null), create: resCreate },
        tableHold: { findFirst: vi.fn().mockResolvedValue(null) },
        customer: { upsert: vi.fn().mockResolvedValue({ id: 'cust-1' }) },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-combo',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const pass = await createReservation(ctx, {
      combinationId: 'comb_t5_t6',
      date: '2030-05-01',
      time: '19:00',
      partySize: 7,
      guestName: 'Sora Kim',
      guestPhone: '07700900555',
      guestEmail: 'sora@example.com',
    });

    expect(pass.tableNumber).toBe(5);
    expect(pass.seats).toBe(8);
    expect(resCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tableId: 'tbl-5',
          combinedTableIds: ['tbl-6'],
        }),
      }),
    );
  });
});
