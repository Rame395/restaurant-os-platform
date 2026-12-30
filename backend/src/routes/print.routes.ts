import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  PrintJobStatusSchema,
  PrintJobTypeSchema,
  UpdatePrintJobStatusRequestSchema,
} from '@shabankyo/shared';
import { requireAccess } from '../middleware/auth.js';
import { verifyDeviceToken } from '../services/display.service.js';
import {
  createTestKotJob,
  getPrintJobEscPos,
  listPendingJobsForBridge,
  listPrintQueue,
  reprintOrderKot,
  updatePrintJobStatus,
} from '../services/print.service.js';

const IdParamSchema = z.object({ id: z.string().min(1) });
const OrderIdParamSchema = z.object({ orderId: z.string().min(1) });
const QueueQuerySchema = z.object({
  status: PrintJobStatusSchema.optional(),
  jobType: PrintJobTypeSchema.optional(),
});
const BridgeQuerySchema = z.object({
  token: z.string().optional(),
  jobType: PrintJobTypeSchema.optional(),
});

function extractBridgeToken(
  headers: Record<string, string | string[] | undefined>,
  queryToken?: string,
): string | undefined {
  const headerVal = headers['x-device-token'];
  const headerToken = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  return headerToken ?? queryToken;
}

export async function registerPrintRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireAccess({
    permissions: ['PRINT_STATION', 'POS_TILL', 'WAITER_PAD', 'KITCHEN_KDS'],
    scopes: ['print:read'],
  });

  app.get('/api/v1/print/jobs', { preHandler: [staffGuard] }, async (request) => {
    const filters = QueueQuerySchema.parse(request.query);
    return listPrintQueue(request.ctx, filters);
  });

  app.patch('/api/v1/print/jobs/:id', { preHandler: [staffGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = UpdatePrintJobStatusRequestSchema.parse(request.body);
    return updatePrintJobStatus(request.ctx, id, body);
  });

  app.post(
    '/api/v1/print/orders/:orderId/reprint',
    { preHandler: [staffGuard] },
    async (request, reply) => {
      const { orderId } = OrderIdParamSchema.parse(request.params);
      const jobs = await reprintOrderKot(request.ctx, orderId);
      return reply.status(201).send({ jobs });
    },
  );

  app.post('/api/v1/print/test', { preHandler: [staffGuard] }, async (request, reply) => {
    const job = await createTestKotJob(request.ctx);
    return reply.status(201).send(job);
  });

  app.get('/api/v1/print/jobs/:id/escpos', { preHandler: [staffGuard] }, async (request, reply) => {
    const { id } = IdParamSchema.parse(request.params);
    const { job, buffer } = await getPrintJobEscPos(request.ctx, id);
    reply.header('Content-Type', 'application/octet-stream');
    reply.header(
      'Content-Disposition',
      `attachment; filename="${job.ticketNumber.toLowerCase()}.bin"`,
    );
    return buffer;
  });

  app.get('/api/v1/print/jobs/:id/rawbt', { preHandler: [staffGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const { rawBt } = await getPrintJobEscPos(request.ctx, id);
    return rawBt;
  });

  /* ---------- Unattended Local Print Bridge Endpoints (PRINT_BRIDGE DeviceToken) ---------- */

  app.get('/api/v1/print-bridge/pending', async (request) => {
    const { token, jobType } = BridgeQuerySchema.parse(request.query);
    await verifyDeviceToken(
      request.ctx,
      extractBridgeToken(request.headers, token),
      'PRINT_BRIDGE',
    );
    return listPendingJobsForBridge(request.ctx, jobType);
  });

  app.patch('/api/v1/print-bridge/jobs/:id', async (request) => {
    const { token } = BridgeQuerySchema.parse(request.query);
    await verifyDeviceToken(
      request.ctx,
      extractBridgeToken(request.headers, token),
      'PRINT_BRIDGE',
    );
    const { id } = IdParamSchema.parse(request.params);
    const body = UpdatePrintJobStatusRequestSchema.parse(request.body);
    return updatePrintJobStatus(request.ctx, id, body);
  });
}
