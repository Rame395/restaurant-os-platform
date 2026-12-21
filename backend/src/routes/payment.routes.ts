import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SettlePaymentRequestSchema } from '@shabankyo/shared';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getDailySalesSummary,
  getOrderReceipt,
  settleOrderPayment,
} from '../services/payment.service.js';

const IdParamSchema = z.object({ id: z.string().min(1) });
const SalesQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function registerPaymentRoutes(app: FastifyInstance): Promise<void> {
  const cashierGuard = requireRole('OWNER', 'MANAGER', 'WAITER', 'CASHIER');

  app.post('/api/v1/orders/:id/pay', { preHandler: [cashierGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = SettlePaymentRequestSchema.parse(request.body);
    return settleOrderPayment(request.ctx, id, body);
  });

  app.get('/api/v1/orders/:id/receipt', { preHandler: [requireAuth] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    return getOrderReceipt(request.ctx, id);
  });

  app.get('/api/v1/sales/daily', { preHandler: [cashierGuard] }, async (request) => {
    const { date } = SalesQuerySchema.parse(request.query);
    return getDailySalesSummary(request.ctx, date);
  });
}
