import { describe, expect, it, vi } from 'vitest';
import type { PrintConfig, PrintJobLineSnapshot } from '@shabankyo/shared';
import type { RequestContext } from '../tenant/context.js';
import {
  computeKotLineDelta,
  enqueueKotJobsForOrder,
  listPendingJobsForBridge,
  reprintOrderKot,
  splitLinesByTicketType,
  updatePrintJobStatus,
} from './print.service.js';
import { verifyDeviceToken } from './display.service.js';

const DEFAULT_PRINT_CONFIG: PrintConfig = {
  autoPrintKotOnOrder: true,
  autoPrintOnlineOrders: true,
  splitKotAndBot: true,
  barStations: ['COLD'],
  paperWidthMm: '80',
  kotCopies: 1,
  showPricesOnKot: false,
  kitchenHeaderNote: '',
};

function makeCtx(overrides: Record<string, unknown> = {}): RequestContext {
  const db = {
    settings: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'default',
        name: 'Shabankyo',
        currencySymbol: '£',
        timezone: 'Europe/London',
        printConfig: DEFAULT_PRINT_CONFIG,
      }),
    },
    kotSequence: {
      upsert: vi
        .fn()
        .mockResolvedValueOnce({ id: 'KOT:2026-12-29', lastNumber: 1 })
        .mockResolvedValueOnce({ id: 'BOT:2026-12-29', lastNumber: 1 }),
    },
    printJob: {
      create: vi.fn().mockImplementation(async ({ data }) => ({
        id: `pj-${data.jobType}`,
        ...data,
        printedAt: null,
        errorMessage: null,
        createdAt: new Date('2026-12-29T12:00:00.000Z'),
      })),
    },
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
    user: { id: 'staff-1', email: 'waiter@shabankyo.local', name: 'Sita', role: 'WAITER' },
    requestId: 'req-print-1',
    ip: '127.0.0.1',
  };
}

describe('print.service', () => {
  it('computes add-on and void line deltas cleanly on edited orders', () => {
    const prev: PrintJobLineSnapshot[] = [
      {
        menuItemId: 'm1',
        qty: 2,
        name: 'Chicken Momo',
        modifiers: ['Steamed'],
        allergens: ['GLUTEN'],
        kitchenNote: null,
        prepStation: 'WOK',
        deltaType: 'ADD',
      },
      {
        menuItemId: 'm2',
        qty: 2,
        name: 'Coke',
        modifiers: [],
        allergens: [],
        kitchenNote: null,
        prepStation: 'COLD',
        deltaType: 'ADD',
      },
    ];

    const next: PrintJobLineSnapshot[] = [
      {
        menuItemId: 'm1',
        qty: 3, // +1 add-on
        name: 'Chicken Momo',
        modifiers: ['Steamed'],
        allergens: ['GLUTEN'],
        kitchenNote: null,
        prepStation: 'WOK',
        deltaType: 'ADD',
      },
      {
        menuItemId: 'm2',
        qty: 1, // -1 void
        name: 'Coke',
        modifiers: [],
        allergens: [],
        kitchenNote: null,
        prepStation: 'COLD',
        deltaType: 'ADD',
      },
      {
        menuItemId: 'm3',
        qty: 1, // new line
        name: 'Pad Thai',
        modifiers: ['Prawn'],
        allergens: ['CRUSTACEANS'],
        kitchenNote: 'No peanuts',
        prepStation: 'WOK',
        deltaType: 'ADD',
      },
    ];

    const { added, voided } = computeKotLineDelta(prev, next);
    expect(added).toHaveLength(2);
    expect(added.find((l) => l.name === 'Chicken Momo')?.qty).toBe(1);
    expect(added.find((l) => l.name === 'Pad Thai')?.qty).toBe(1);
    expect(voided).toHaveLength(1);
    expect(voided[0]?.name).toBe('Coke');
    expect(voided[0]?.qty).toBe(1);
    expect(voided[0]?.deltaType).toBe('VOID');
  });

  it('splits KOT and BOT by barStations when enabled and keeps single KOT when disabled', () => {
    const lines: PrintJobLineSnapshot[] = [
      {
        menuItemId: 'm1',
        qty: 1,
        name: 'Veg Chowmein',
        modifiers: [],
        allergens: [],
        kitchenNote: null,
        prepStation: 'WOK',
        deltaType: 'ADD',
      },
      {
        menuItemId: 'm2',
        qty: 2,
        name: 'Mango Lassi',
        modifiers: [],
        allergens: ['MILK'],
        kitchenNote: null,
        prepStation: 'COLD',
        deltaType: 'ADD',
      },
    ];

    const split = splitLinesByTicketType(lines, DEFAULT_PRINT_CONFIG);
    expect(split.kot.map((l) => l.name)).toEqual(['Veg Chowmein']);
    expect(split.bot.map((l) => l.name)).toEqual(['Mango Lassi']);

    const single = splitLinesByTicketType(lines, { ...DEFAULT_PRINT_CONFIG, splitKotAndBot: false });
    expect(single.kot).toHaveLength(2);
    expect(single.bot).toHaveLength(0);
  });

  it('enqueues separate KOT and BOT PrintJobs with daily ticket numbers', async () => {
    const ctx = makeCtx();
    const jobs = await enqueueKotJobsForOrder(
      ctx,
      {
        orderId: 'ord-1',
        orderNumber: 1055,
        tableNumber: 4,
        orderType: 'DINE_IN',
        orderSource: 'TILL',
        waiterName: 'Sita',
        guestName: null,
      },
      [
        {
          menuItemId: 'm1',
          qty: 1,
          name: 'Veg Chowmein',
          modifiers: [],
          allergens: [],
          kitchenNote: null,
          prepStation: 'WOK',
          deltaType: 'ADD',
        },
        {
          menuItemId: 'm2',
          qty: 2,
          name: 'Mango Lassi',
          modifiers: [],
          allergens: ['MILK'],
          kitchenNote: null,
          prepStation: 'COLD',
          deltaType: 'ADD',
        },
      ],
      'NEW',
    );

    expect(jobs).toHaveLength(2);
    expect(jobs[0]?.jobType).toBe('KOT');
    expect(jobs[0]?.ticketNumber).toBe('KOT-001');
    expect(jobs[1]?.jobType).toBe('BOT');
    expect(jobs[1]?.ticketNumber).toBe('BOT-001');
  });

  it('marks job PRINTED and reprints orders as REPRINT with AuditLog', async () => {
    const auditCreate = vi.fn().mockResolvedValue({});
    const jobRow = {
      id: 'pj-1',
      jobType: 'KOT',
      ticketKind: 'NEW',
      ticketNumber: 'KOT-001',
      orderId: 'ord-1',
      orderNumber: 1055,
      tableNumber: 4,
      orderType: 'DINE_IN',
      orderSource: 'TILL',
      waiterName: 'Sita',
      guestName: null,
      status: 'PRINTED',
      copies: 1,
      paperWidthMm: 80,
      linesSnapshot: [],
      headerNote: null,
      errorMessage: null,
      printedAt: new Date('2026-12-29T12:01:00.000Z'),
      createdAt: new Date('2026-12-29T12:00:00.000Z'),
    };
    const ctx = makeCtx({
      printJob: {
        findUnique: vi.fn().mockResolvedValue(jobRow),
        update: vi.fn().mockResolvedValue(jobRow),
        create: vi.fn().mockImplementation(async ({ data }) => ({
          ...jobRow,
          ...data,
          id: 'pj-reprint',
        })),
      },
      order: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ord-1',
          orderNumber: 1055,
          type: 'DINE_IN',
          source: 'TILL',
          guestName: 'Aarav',
          table: { tableNumber: 4 },
          lines: [
            {
              menuItemId: 'm1',
              itemNameSnapshot: 'Buff Momo',
              unitPriceMinor: 600,
              qty: 2,
              selectedModifiers: ['Jhol'],
              allergensSnapshot: [],
              kitchenNote: null,
              prepStation: 'WOK',
              status: 'RECEIVED',
            },
          ],
        }),
      },
      auditLog: { create: auditCreate },
    });

    const updated = await updatePrintJobStatus(ctx, 'pj-1', { status: 'PRINTED' });
    expect(updated.status).toBe('PRINTED');

    const reprinted = await reprintOrderKot(ctx, 'ord-1');
    expect(reprinted).toHaveLength(1);
    expect(reprinted[0]?.ticketKind).toBe('REPRINT');
    expect(auditCreate).toHaveBeenCalledTimes(1);
  });

  it('lists FIFO pending jobs with ESC/POS base64 and verifies PRINT_BRIDGE tokens independently of hallScreen', async () => {
    const jobRow = {
      id: 'pj-bridge-1',
      jobType: 'KOT',
      ticketKind: 'NEW',
      ticketNumber: 'KOT-007',
      orderId: 'ord-7',
      orderNumber: 1099,
      tableNumber: 3,
      orderType: 'DINE_IN',
      orderSource: 'TILL',
      waiterName: 'Hari',
      guestName: null,
      status: 'PENDING',
      copies: 1,
      paperWidthMm: 80,
      linesSnapshot: [
        {
          qty: 1,
          name: 'Sekuwa Platter',
          modifiers: ['Medium Spicy'],
          allergens: [],
          kitchenNote: null,
          prepStation: 'GRILL',
          deltaType: 'ADD',
        },
      ],
      headerNote: null,
      errorMessage: null,
      printedAt: null,
      createdAt: new Date('2026-12-29T12:10:00.000Z'),
    };
    const ctx = makeCtx({
      featureFlags: { findUnique: vi.fn().mockResolvedValue({ hallScreen: false }) },
      deviceToken: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'dt-1',
          name: 'Counter Bridge',
          purpose: 'PRINT_BRIDGE',
          active: true,
          lastSeenAt: new Date(),
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      printJob: {
        findMany: vi.fn().mockResolvedValue([jobRow]),
      },
    });

    const verified = await verifyDeviceToken(ctx, 'sbk_disp_bridge_token', 'PRINT_BRIDGE');
    expect(verified.purpose).toBe('PRINT_BRIDGE');

    const pending = await listPendingJobsForBridge(ctx);
    expect(pending.jobs).toHaveLength(1);
    expect(pending.jobs[0]?.ticketNumber).toBe('KOT-007');
    const decoded = Buffer.from(pending.jobs[0]!.escposBase64, 'base64').toString('ascii');
    expect(decoded).toContain('1x Sekuwa Platter');
  });
});
