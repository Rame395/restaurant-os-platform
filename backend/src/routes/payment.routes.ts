import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CloseCashShiftRequestSchema,
  OpenCashShiftRequestSchema,
  RefundPaymentRequestSchema,
  SettlePaymentRequestSchema,
} from '@shabankyo/shared';
import { buildEscPosReceiptBuffer } from '../lib/escpos.js';
import { executeIdempotent } from '../lib/idempotency.js';
import { requireAccess } from '../middleware/auth.js';
import {
  closeCashShift,
  exportDailySalesCsv,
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

const EscPosQuerySchema = z.object({
  openDrawer: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

export async function registerPaymentRoutes(app: FastifyInstance): Promise<void> {
  const cashierGuard = requireAccess({
    permissions: ['POS_TILL', 'SALES_XREAD'],
    scopes: ['payments:write'],
  });
  const receiptReadGuard = requireAccess({
    permissions: ['POS_TILL', 'WAITER_PAD', 'SALES_XREAD'],
    scopes: ['pos:read', 'payments:write'],
    allowAnyStaff: true,
  });
  const salesGuard = requireAccess({
    permissions: ['SALES_XREAD', 'POS_TILL'],
    scopes: ['reports:read'],
  });
  const managerGuard = requireAccess({
    permissions: ['SALES_XREAD', 'ADMIN_STAFF', 'ADMIN_SETTINGS'],
    scopes: ['payments:write'],
  });

  app.post('/api/v1/orders/:id/pay', { preHandler: [cashierGuard] }, async (request, reply) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = SettlePaymentRequestSchema.parse(request.body);
    const idemHeader = request.headers['x-idempotency-key'];
    const idemKey =
      (typeof idemHeader === 'string' && idemHeader) || body.idempotencyKey || undefined;
    return executeIdempotent(request.ctx, idemKey, `POST:/api/v1/orders/${id}/pay`, reply, 200, () =>
      settleOrderPayment(request.ctx, id, body),
    );
  });

  app.post('/api/v1/orders/:id/refund', { preHandler: [cashierGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = RefundPaymentRequestSchema.parse(request.body);
    return refundPayment(request.ctx, id, body);
  });

  app.get('/api/v1/orders/:id/receipt', { preHandler: [receiptReadGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    return getOrderReceipt(request.ctx, id);
  });

  app.get('/api/v1/orders/:id/escpos', { preHandler: [cashierGuard] }, async (request, reply) => {
    const { id } = IdParamSchema.parse(request.params);
    const { openDrawer } = EscPosQuerySchema.parse(request.query);
    const receipt = await getOrderReceipt(request.ctx, id);
    const buffer = buildEscPosReceiptBuffer(receipt, { openCashDrawer: openDrawer });
    reply.header('Content-Type', 'application/octet-stream');
    reply.header(
      'Content-Disposition',
      `attachment; filename="receipt-${receipt.order.orderNumber}.bin"`,
    );
    return buffer;
  });

  app.get('/api/v1/sales/daily', { preHandler: [salesGuard] }, async (request) => {
    const { date } = SalesQuerySchema.parse(request.query);
    return getDailySalesSummary(request.ctx, date);
  });

  app.get('/api/v1/sales/daily/csv', { preHandler: [salesGuard] }, async (request, reply) => {
    const { date } = SalesQuerySchema.parse(request.query);
    const { filename, csv } = await exportDailySalesCsv(request.ctx, date);
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    return csv;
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
