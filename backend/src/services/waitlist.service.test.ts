import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import type { RequestContext } from '../tenant/context.js';
import {
  claimWaitlistOffer,
  joinWaitlist,
  offerWaitlistForFreedTable,
} from './waitlist.service.js';

function baseTenant() {
  return {
    id: 't1',
    name: 'Shabankyo',
    slug: 'shabankyo',
    domain: null,
    plan: 'PRO',
    status: 'ACTIVE',
    databaseUrlEncrypted: 'unused',
  };
}

function baseSettings() {
  return {
    name: 'Shabankyo',
    phone: '01632 960 123',
    timezone: 'Europe/London',
    bookingMinutes: 120,
  };
}

describe('waitlist.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });

  it('creates a WAITING entry and omits guest contact in public response', async () => {
    const createMock = vi.fn().mockResolvedValue({
      id: 'wl-1',
      date: '2030-06-15',
      time: '19:00',
      partySize: 4,
      preferredFloorId: null,
      preferredZoneId: null,
      guestName: 'Hana Takahashi',
      guestPhone: '07700900111',
      guestEmail: 'hana@example.com',
      notes: 'Window preferred',
      status: 'WAITING',
      offeredTableId: null,
      offerExpiresAt: null,
      createdAt: new Date('2030-06-01T12:00:00Z'),
    });

    const ctx = {
      tenant: baseTenant(),
      db: {
        settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
        waitlistEntry: { create: createMock },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const view = await joinWaitlist(ctx, {
      date: '2030-06-15',
      time: '19:00',
      partySize: 4,
      guestName: 'Hana Takahashi',
      guestPhone: '07700900111',
      guestEmail: 'hana@example.com',
      notes: 'Window preferred',
    });

    expect(view.status).toBe('WAITING');
    expect(view.guestPhone).toBeUndefined();
    expect(view.guestEmail).toBeUndefined();
  });

  it('auto-offers freed table to first matching waitlist candidate', async () => {
    const updateMock = vi.fn().mockResolvedValue({
      id: 'wl-2',
      date: '2030-06-15',
      time: '19:30',
      partySize: 4,
      preferredFloorId: 'f1',
      preferredZoneId: null,
      guestName: 'Kenji Sato',
      guestPhone: '07700900222',
      guestEmail: 'kenji@example.com',
      notes: null,
      status: 'OFFERED',
      offeredTableId: 'tbl-5',
      offerExpiresAt: new Date(Date.now() + 600_000),
      claimToken: 'claim-tok-1234',
      createdAt: new Date('2030-06-01T12:00:00Z'),
    });

    const ctx = {
      tenant: baseTenant(),
      db: {
        settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
        diningTable: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'tbl-5',
            tableNumber: 5,
            minSeats: 1,
            seats: 4,
            floorId: 'f1',
            zoneId: 'z1',
            isActive: true,
          }),
        },
        waitlistEntry: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'wl-other-floor',
              date: '2030-06-15',
              time: '19:00',
              partySize: 4,
              preferredFloorId: 'f2',
              preferredZoneId: null,
            },
            {
              id: 'wl-2',
              date: '2030-06-15',
              time: '19:30',
              partySize: 4,
              preferredFloorId: 'f1',
              preferredZoneId: null,
            },
          ]),
          update: updateMock,
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-2',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const offered = await offerWaitlistForFreedTable(ctx, 'tbl-5', '2030-06-15', '19:00');
    expect(offered?.id).toBe('wl-2');
    expect(offered?.offeredTableNumber).toBe(5);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'wl-2' },
        data: expect.objectContaining({ status: 'OFFERED', offeredTableId: 'tbl-5' }),
      }),
    );
  });

  it('rejects claiming an expired waitlist offer and marks it EXPIRED', async () => {
    const updateMock = vi.fn().mockResolvedValue({});
    const ctx = {
      tenant: baseTenant(),
      db: {
        settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
        waitlistEntry: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'wl-exp',
            status: 'OFFERED',
            offeredTableId: 'tbl-5',
            offerExpiresAt: new Date(Date.now() - 60_000),
          }),
          update: updateMock,
        },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-3',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    await expect(claimWaitlistOffer(ctx, 'expired-token')).rejects.toThrow(/expired/);
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'wl-exp' },
      data: { status: 'EXPIRED' },
    });
  });

  it('claims a valid waitlist offer into a confirmed reservation', async () => {
    const resCreate = vi.fn().mockResolvedValue({
      id: 'res-wl',
      ref: 'SBK-WAIT',
      date: '2030-06-15',
      time: '19:30',
      partySize: 4,
      guestName: 'Kenji Sato',
      notes: null,
      status: 'CONFIRMED',
      manageToken: 'mng-wait-1',
    });
    const wlUpdate = vi.fn().mockResolvedValue({});

    const ctx = {
      tenant: baseTenant(),
      db: {
        settings: { findUnique: vi.fn().mockResolvedValue(baseSettings()) },
        waitlistEntry: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'wl-2',
            date: '2030-06-15',
            time: '19:30',
            partySize: 4,
            guestName: 'Kenji Sato',
            guestPhone: '07700900222',
            guestEmail: 'kenji@example.com',
            notes: null,
            status: 'OFFERED',
            offeredTableId: 'tbl-5',
            offerExpiresAt: new Date(Date.now() + 300_000),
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
        reservation: { findFirst: vi.fn().mockResolvedValue(null) },
        customer: { upsert: vi.fn().mockResolvedValue({ id: 'cust-1' }) },
        $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({
            reservation: { create: resCreate },
            waitlistEntry: { update: wlUpdate },
          }),
        ),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-4',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const pass = await claimWaitlistOffer(ctx, 'claim-tok-1234');
    expect(pass.ref).toBe('SBK-WAIT');
    expect(pass.tableNumber).toBe(5);
    expect(wlUpdate).toHaveBeenCalledWith({
      where: { id: 'wl-2' },
      data: { status: 'CLAIMED' },
    });
  });
});
