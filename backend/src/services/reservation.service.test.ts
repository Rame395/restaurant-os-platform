import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import type { RequestContext } from '../tenant/context.js';
import {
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
        floorZone: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'z1', key: 'main', name: 'Main floor', sortOrder: 1, translations: {} },
          ]),
        },
        diningTable: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'tbl-5', tableNumber: 5, seats: 4, zoneId: 'z1', posX: 0, posY: 0, status: 'AVAILABLE' },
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
});
