import {
  PrintBridgePendingResponseSchema,
  PrintConfigSchema,
  PrintJobLineSnapshotSchema,
  PrintJobViewSchema,
  PrintQueueResponseSchema,
  PrintRawBtResponseSchema,
  type OrderSource,
  type OrderType,
  type PrepStation,
  type PrintBridgePendingResponse,
  type PrintConfig,
  type PrintJobLineSnapshot,
  type PrintJobStatus,
  type PrintJobType,
  type PrintJobView,
  type PrintQueueResponse,
  type PrintRawBtResponse,
  type PrintTicketKind,
  type UpdatePrintJobStatusRequest,
} from '@shabankyo/shared';
import { buildEscPosKotBuffer } from '../lib/escpos.js';
import { NotFoundError } from '../lib/errors.js';
import { getNowInTimezone, zonedDateTimeToUtc } from '../lib/timezone.js';
import { realtimeBus } from '../realtime/hub.js';
import type { RequestContext } from '../tenant/context.js';

export function parsePrintConfig(raw: unknown): PrintConfig {
  const parsed = PrintConfigSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : PrintConfigSchema.parse({});
}

function lineDeltaKey(line: {
  menuItemId?: string | null;
  name: string;
  modifiers: string[];
  kitchenNote: string | null;
  prepStation: PrepStation;
}): string {
  const mods = [...line.modifiers].map((m) => m.trim()).sort();
  return JSON.stringify([
    line.menuItemId ?? line.name.trim().toLowerCase(),
    line.name.trim().toLowerCase(),
    mods,
    (line.kitchenNote ?? '').trim().toLowerCase(),
    line.prepStation,
  ]);
}

/**
 * Computes added and voided line quantities between a previous order snapshot and an edited one
 * so add-on KOTs only ask the kitchen to cook newly added dishes.
 */
export function computeKotLineDelta(
  prevLines: PrintJobLineSnapshot[],
  nextLines: PrintJobLineSnapshot[],
): {
  added: PrintJobLineSnapshot[];
  voided: PrintJobLineSnapshot[];
} {
  const prevMap = new Map<string, { qty: number; sample: PrintJobLineSnapshot }>();
  for (const line of prevLines) {
    const key = lineDeltaKey(line);
    const existing = prevMap.get(key);
    if (existing) {
      existing.qty += line.qty;
    } else {
      prevMap.set(key, { qty: line.qty, sample: line });
    }
  }

  const nextMap = new Map<string, { qty: number; sample: PrintJobLineSnapshot }>();
  for (const line of nextLines) {
    const key = lineDeltaKey(line);
    const existing = nextMap.get(key);
    if (existing) {
      existing.qty += line.qty;
    } else {
      nextMap.set(key, { qty: line.qty, sample: line });
    }
  }

  const added: PrintJobLineSnapshot[] = [];
  const voided: PrintJobLineSnapshot[] = [];

  for (const [key, nextEntry] of nextMap.entries()) {
    const prevQty = prevMap.get(key)?.qty ?? 0;
    if (nextEntry.qty > prevQty) {
      added.push(
        PrintJobLineSnapshotSchema.parse({
          ...nextEntry.sample,
          qty: nextEntry.qty - prevQty,
          deltaType: 'ADD',
        }),
      );
    }
  }

  for (const [key, prevEntry] of prevMap.entries()) {
    const nextQty = nextMap.get(key)?.qty ?? 0;
    if (prevEntry.qty > nextQty) {
      voided.push(
        PrintJobLineSnapshotSchema.parse({
          ...prevEntry.sample,
          qty: prevEntry.qty - nextQty,
          deltaType: 'VOID',
        }),
      );
    }
  }

  return { added, voided };
}

export function splitLinesByTicketType(
  lines: PrintJobLineSnapshot[],
  config: PrintConfig,
): {
  kot: PrintJobLineSnapshot[];
  bot: PrintJobLineSnapshot[];
} {
  if (!config.splitKotAndBot) {
    return { kot: lines, bot: [] };
  }
  const barSet = new Set(config.barStations);
  const kot: PrintJobLineSnapshot[] = [];
  const bot: PrintJobLineSnapshot[] = [];
  for (const line of lines) {
    if (barSet.has(line.prepStation)) {
      bot.push(line);
    } else {
      kot.push(line);
    }
  }
  return { kot, bot };
}

function serializePrintJob(row: {
  id: string;
  jobType: PrintJobType;
  ticketKind: PrintTicketKind;
  ticketNumber: string;
  orderId: string | null;
  orderNumber: number;
  tableNumber: number | null;
  orderType: OrderType;
  orderSource: OrderSource;
  waiterName: string | null;
  guestName: string | null;
  status: PrintJobStatus;
  copies: number;
  paperWidthMm: number;
  linesSnapshot: unknown;
  headerNote: string | null;
  errorMessage: string | null;
  printedAt: Date | null;
  createdAt: Date;
}): PrintJobView {
  const rawLines = Array.isArray(row.linesSnapshot) ? row.linesSnapshot : [];
  return PrintJobViewSchema.parse({
    id: row.id,
    jobType: row.jobType,
    ticketKind: row.ticketKind,
    ticketNumber: row.ticketNumber,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    tableNumber: row.tableNumber,
    orderType: row.orderType,
    orderSource: row.orderSource,
    waiterName: row.waiterName,
    guestName: row.guestName,
    status: row.status,
    copies: row.copies,
    paperWidthMm: row.paperWidthMm,
    lines: rawLines.map((l) => PrintJobLineSnapshotSchema.parse(l)),
    headerNote: row.headerNote,
    errorMessage: row.errorMessage,
    printedAt: row.printedAt ? row.printedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  });
}

async function allocateDailyTicketNumber(
  db: RequestContext['db'],
  jobType: PrintJobType,
  timezone: string,
): Promise<string> {
  const dateStr = getNowInTimezone(timezone).date;
  const seqId = `${jobType}:${dateStr}`;
  const seq = await db.kotSequence.upsert({
    where: { id: seqId },
    update: { lastNumber: { increment: 1 } },
    create: { id: seqId, lastNumber: 1 },
  });
  return `${jobType}-${String(seq.lastNumber).padStart(3, '0')}`;
}

export interface EnqueueOrderMeta {
  orderId: string;
  orderNumber: number;
  tableNumber: number | null;
  orderType: OrderType;
  orderSource: OrderSource;
  waiterName: string | null;
  guestName: string | null;
}

export async function enqueueKotJobsForOrder(
  ctx: RequestContext,
  orderMeta: EnqueueOrderMeta,
  lines: PrintJobLineSnapshot[],
  ticketKind: PrintTicketKind,
  explicitConfig?: PrintConfig,
): Promise<PrintJobView[]> {
  if (
    lines.length === 0 ||
    !ctx.db?.printJob ||
    !ctx.db?.kotSequence
  ) {
    return [];
  }

  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const config = explicitConfig ?? parsePrintConfig(settings?.printConfig);
  const timezone = settings?.timezone ?? 'Europe/London';
  const paperWidthMm = config.paperWidthMm === '58' ? 58 : 80;

  const { kot, bot } = splitLinesByTicketType(lines, config);
  const buckets: Array<{ jobType: PrintJobType; items: PrintJobLineSnapshot[] }> = [];
  if (kot.length > 0) buckets.push({ jobType: 'KOT', items: kot });
  if (bot.length > 0) buckets.push({ jobType: 'BOT', items: bot });

  const createdJobs: PrintJobView[] = [];
  for (const bucket of buckets) {
    const ticketNumber = await allocateDailyTicketNumber(ctx.db, bucket.jobType, timezone);
    const created = await ctx.db.printJob.create({
      data: {
        jobType: bucket.jobType,
        ticketKind,
        ticketNumber,
        orderId: orderMeta.orderId,
        orderNumber: orderMeta.orderNumber,
        tableNumber: orderMeta.tableNumber,
        orderType: orderMeta.orderType,
        orderSource: orderMeta.orderSource,
        waiterName: orderMeta.waiterName,
        guestName: orderMeta.guestName,
        status: 'PENDING',
        copies: config.kotCopies,
        paperWidthMm,
        linesSnapshot: bucket.items as unknown as object,
        headerNote: config.kitchenHeaderNote?.trim() || null,
      },
    });
    const view = serializePrintJob(created);
    createdJobs.push(view);
    realtimeBus.publish(ctx.tenant.id, 'print', 'PRINT_JOB_CREATED', view);
  }

  return createdJobs;
}

export async function listPrintQueue(
  ctx: RequestContext,
  filters?: { status?: PrintJobStatus; jobType?: PrintJobType },
): Promise<PrintQueueResponse> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const tz = settings?.timezone ?? 'Europe/London';
  const todayStr = getNowInTimezone(tz).date;
  const startOfTodayUtc = zonedDateTimeToUtc(todayStr, '00:00', tz);
  const config = parsePrintConfig(settings?.printConfig);

  const [jobs, pendingCount, failedCount] = await Promise.all([
    ctx.db.printJob.findMany({
      where: {
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.jobType ? { jobType: filters.jobType } : {}),
        OR: [
          { createdAt: { gte: startOfTodayUtc } },
          { status: { in: ['PENDING', 'FAILED'] } },
        ],
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 120,
    }),
    ctx.db.printJob.count({ where: { status: 'PENDING' } }),
    ctx.db.printJob.count({ where: { status: 'FAILED' } }),
  ]);

  return PrintQueueResponseSchema.parse({
    jobs: jobs.map(serializePrintJob),
    pendingCount,
    failedCount,
    printConfig: config,
    restaurantName: settings?.name ?? ctx.tenant.name,
    currencySymbol: settings?.currencySymbol ?? '£',
    timezone: tz,
  });
}

export async function updatePrintJobStatus(
  ctx: RequestContext,
  jobId: string,
  input: UpdatePrintJobStatusRequest,
): Promise<PrintJobView> {
  const existing = await ctx.db.printJob.findUnique({ where: { id: jobId } });
  if (!existing) throw new NotFoundError('Print job not found');

  const updated = await ctx.db.printJob.update({
    where: { id: jobId },
    data: {
      status: input.status,
      errorMessage: input.status === 'FAILED' ? (input.errorMessage ?? 'Printer error') : null,
      ...(input.status === 'PRINTED'
        ? { printedAt: new Date(), printedById: ctx.user?.id ?? null }
        : {}),
    },
  });

  const view = serializePrintJob(updated);
  realtimeBus.publish(ctx.tenant.id, 'print', 'PRINT_JOB_UPDATED', view);
  return view;
}

export async function reprintOrderKot(
  ctx: RequestContext,
  orderId: string,
): Promise<PrintJobView[]> {
  const order = await ctx.db.order.findUnique({
    where: { id: orderId },
    include: {
      table: { select: { tableNumber: true } },
      lines: {
        where: { status: { not: 'CANCELLED' } },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  if (!order) throw new NotFoundError('Order not found');

  const lines: PrintJobLineSnapshot[] = order.lines.map((l) =>
    PrintJobLineSnapshotSchema.parse({
      menuItemId: l.menuItemId,
      qty: l.qty,
      name: l.itemNameSnapshot,
      modifiers: Array.isArray(l.selectedModifiers) ? (l.selectedModifiers as string[]) : [],
      allergens: l.allergensSnapshot,
      kitchenNote: l.kitchenNote,
      prepStation: l.prepStation,
      unitPriceMinor: l.unitPriceMinor,
      deltaType: 'ADD',
    }),
  );

  const jobs = await enqueueKotJobsForOrder(
    ctx,
    {
      orderId: order.id,
      orderNumber: order.orderNumber,
      tableNumber: order.table?.tableNumber ?? null,
      orderType: order.type,
      orderSource: order.source,
      waiterName: ctx.user?.name ?? null,
      guestName: order.guestName,
    },
    lines,
    'REPRINT',
  );

  if (jobs.length > 0 && ctx.db.auditLog) {
    await ctx.db.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'KOT_REPRINTED',
        entityType: 'Order',
        entityId: order.id,
        ip: ctx.ip,
        details: {
          orderNumber: order.orderNumber,
          ticketNumbers: jobs.map((j) => j.ticketNumber),
        },
      },
    });
  }

  return jobs;
}

export async function createTestKotJob(ctx: RequestContext): Promise<PrintJobView> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const config = parsePrintConfig(settings?.printConfig);
  const timezone = settings?.timezone ?? 'Europe/London';
  const paperWidthMm = config.paperWidthMm === '58' ? 58 : 80;
  const ticketNumber = await allocateDailyTicketNumber(ctx.db, 'KOT', timezone);

  const sampleLines: PrintJobLineSnapshot[] = [
    PrintJobLineSnapshotSchema.parse({
      qty: 2,
      name: 'Chicken Steam Momo (Test)',
      modifiers: ['Extra Spicy Sauce'],
      allergens: ['GLUTEN'],
      kitchenNote: 'Serve piping hot',
      prepStation: 'WOK',
      deltaType: 'ADD',
    }),
    PrintJobLineSnapshotSchema.parse({
      qty: 1,
      name: 'Pad Thai (Test)',
      modifiers: ['Tofu'],
      allergens: ['PEANUTS'],
      kitchenNote: 'NO PEANUTS - ALLERGY CHECK',
      prepStation: 'WOK',
      deltaType: 'ADD',
    }),
  ];

  const created = await ctx.db.printJob.create({
    data: {
      jobType: 'KOT',
      ticketKind: 'NEW',
      ticketNumber,
      orderId: null,
      orderNumber: 0,
      tableNumber: 99,
      orderType: 'DINE_IN',
      orderSource: 'TILL',
      waiterName: ctx.user?.name ?? 'Counter Test',
      guestName: 'Printer Test',
      status: 'PENDING',
      copies: 1,
      paperWidthMm,
      linesSnapshot: sampleLines as unknown as object,
      headerNote: config.kitchenHeaderNote?.trim() || 'TEST THERMAL PRINT SLIP',
    },
  });

  const view = serializePrintJob(created);
  realtimeBus.publish(ctx.tenant.id, 'print', 'PRINT_JOB_CREATED', view);
  return view;
}

export async function getPrintJobEscPos(
  ctx: RequestContext,
  jobId: string,
): Promise<{
  job: PrintJobView;
  buffer: Buffer;
  rawBt: PrintRawBtResponse;
}> {
  const [row, settings] = await Promise.all([
    ctx.db.printJob.findUnique({ where: { id: jobId } }),
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
  ]);
  if (!row) throw new NotFoundError('Print job not found');

  const config = parsePrintConfig(settings?.printConfig);
  const job = serializePrintJob(row);
  const buffer = buildEscPosKotBuffer(job, {
    restaurantName: settings?.name ?? ctx.tenant.name,
    currencySymbol: settings?.currencySymbol ?? '£',
    showPrices: config.showPricesOnKot,
    timezone: settings?.timezone ?? 'Europe/London',
  });
  const base64 = buffer.toString('base64');

  return {
    job,
    buffer,
    rawBt: PrintRawBtResponseSchema.parse({
      jobId: job.id,
      ticketNumber: job.ticketNumber,
      base64,
      rawBtUri: `rawbt:base64,${base64}`,
    }),
  };
}

/**
 * Returns oldest-first (FIFO) pending KOT/BOT jobs with pre-built ESC/POS base64
 * for unattended local Print Bridge agents authenticated by a PRINT_BRIDGE DeviceToken.
 */
export async function listPendingJobsForBridge(
  ctx: RequestContext,
  jobType?: PrintJobType,
): Promise<PrintBridgePendingResponse> {
  const [settings, rows] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.printJob.findMany({
      where: {
        status: 'PENDING',
        ...(jobType ? { jobType } : {}),
      },
      orderBy: [{ createdAt: 'asc' }],
      take: 50,
    }),
  ]);

  const config = parsePrintConfig(settings?.printConfig);
  const restaurantName = settings?.name ?? ctx.tenant.name;
  const currencySymbol = settings?.currencySymbol ?? '£';
  const timezone = settings?.timezone ?? 'Europe/London';

  const jobs = rows.map((row) => {
    const view = serializePrintJob(row);
    const buffer = buildEscPosKotBuffer(view, {
      restaurantName,
      currencySymbol,
      showPrices: config.showPricesOnKot,
      timezone,
    });
    return {
      ...view,
      escposBase64: buffer.toString('base64'),
    };
  });

  return PrintBridgePendingResponseSchema.parse({
    jobs,
    serverTime: new Date().toISOString(),
  });
}
