import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CloseCashShiftRequestSchema,
  OpenCashShiftRequestSchema,
  RefundPaymentRequestSchema,
  SettlePaymentRequestSchema,
} from '@shabankyo/shared';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  closeCashShift,
  getCashShiftStatus,
  getDailySalesSummary,
  getOrderReceipt,
  openCashShift,
  refundPayment,
  settleOrderPayment,
} from '../services/payment.service.js';

const IdParamSchema = z.object({ id: z.string().min(1) });
const SalesQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function registerPaymentRoutes(app: FastifyInstance): Promise<void> {
  const cashierGuard = requireRole('OWNER', 'MANAGER', 'WAITER', 'CASHIER');
  const managerGuard = requireRole('OWNER', 'MANAGER');

  app.post('/api/v1/orders/:id/pay', { preHandler: [cashierGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = SettlePaymentRequestSchema.parse(request.body);
    return settleOrderPayment(request.ctx, id, body);
  });

  app.post('/api/v1/orders/:id/refund', { preHandler: [cashierGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = RefundPaymentRequestSchema.parse(request.body);
    return refundPayment(request.ctx, id, body);
  });

  app.get('/api/v1/orders/:id/receipt', { preHandler: [requireAuth] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    return getOrderReceipt(request.ctx, id);
  });

  app.get('/api/v1/sales/daily', { preHandler: [cashierGuard] }, async (request) => {
    const { date } = SalesQuerySchema.parse(request.query);
    return getDailySalesSummary(request.ctx, date);
  });

  app.get('/api/v1/shifts/current', { preHandler: [cashierGuard] }, async (request) => {
    return getCashShiftStatus(request.ctx);
  });

  app.post('/api/v1/shifts/open', { preHandler: [cashierGuard] }, async (request, reply) => {
    const body = OpenCashShiftRequestSchema.parse(request.body);
    const res = await openCashShift(request.ctx, body);
    return reply.status(201).send(res);
  });

  app.post('/api/v1/shifts/close', { preHandler: [managerGuard] }, async (request) => {
    const body = CloseCashShiftRequestSchema.parse(request.body);
    return closeCashShift(request.ctx, body);
  });
}
