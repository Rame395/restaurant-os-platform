import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  PrintJobStatusSchema,
  PrintJobTypeSchema,
  UpdatePrintJobStatusRequestSchema,
} from '@shabankyo/shared';
import { requireRole } from '../middleware/auth.js';
import {
  createTestKotJob,
  getPrintJobEscPos,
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

export async function registerPrintRoutes(app: FastifyInstance): Promise<void> {
  const staffGuard = requireRole('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN');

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
}
