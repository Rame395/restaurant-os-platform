import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CancelOrderRequestSchema,
  CreateHeldTicketRequestSchema,
  RejectPendingOrderRequestSchema,
  TransitionOrderRequestSchema,
  UpdateOrderLineStatusRequestSchema,
  UpsertPosOrderRequestSchema,
} from '@shabankyo/shared';
import { executeIdempotent } from '../lib/idempotency.js';
import { requireAccess } from '../middleware/auth.js';
import {
  cancelOrVoidOrder,
  transitionOrderStatus,
  updateOrderLineStatus,
} from '../services/order-state.js';
import {
  approvePendingOrder,
  createHeldTicket,
  createPosOrder,
  deleteHeldTicket,
  listHeldTickets,
  listKitchenAndPosOrders,
  rejectPendingOrder,
  updatePosOrder,
} from '../services/pos.service.js';

const IdParamSchema = z.object({ id: z.string().min(1) });
const LineParamSchema = z.object({ id: z.string().min(1), lineId: z.string().min(1) });

export async function registerPosRoutes(app: FastifyInstance): Promise<void> {
  const ordersReadGuard = requireAccess({
    permissions: ['POS_TILL', 'WAITER_PAD', 'KITCHEN_KDS', 'PRINT_STATION', 'FLOOR_BOOKINGS', 'SALES_XREAD'],
    scopes: ['pos:read'],
    allowAnyStaff: true,
  });
  const posReadGuard = requireAccess({
    permissions: ['POS_TILL', 'WAITER_PAD'],
    scopes: ['pos:read'],
  });
  const posGuard = requireAccess({
    permissions: ['POS_TILL', 'WAITER_PAD'],
    scopes: ['pos:write'],
  });
  const approveGuard = requireAccess({
    permissions: ['POS_TILL', 'WAITER_PAD', 'PRINT_STATION'],
    scopes: ['pos:write'],
  });
  const kdsOrPosGuard = requireAccess({
    permissions: ['KITCHEN_KDS', 'POS_TILL', 'WAITER_PAD'],
    scopes: ['orders:transition'],
  });

  app.get('/api/v1/orders', { preHandler: [ordersReadGuard] }, async (request) => {
    return listKitchenAndPosOrders(request.ctx);
  });

  app.post('/api/v1/pos/orders', { preHandler: [posGuard] }, async (request, reply) => {
    const body = UpsertPosOrderRequestSchema.parse(request.body);
    const idemHeader = request.headers['x-idempotency-key'];
    const idemKey = typeof idemHeader === 'string' ? idemHeader : undefined;
    return executeIdempotent(request.ctx, idemKey, 'POST:/api/v1/pos/orders', reply, 201, () =>
      createPosOrder(request.ctx, body),
    );
  });

  app.put('/api/v1/pos/orders/:id', { preHandler: [posGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = UpsertPosOrderRequestSchema.parse(request.body);
    return updatePosOrder(request.ctx, id, body);
  });

  app.post('/api/v1/pos/orders/:id/approve', { preHandler: [approveGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    return approvePendingOrder(request.ctx, id);
  });

  app.post('/api/v1/pos/orders/:id/reject', { preHandler: [approveGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = RejectPendingOrderRequestSchema.parse(request.body ?? {});
    return rejectPendingOrder(request.ctx, id, body.reason);
  });

  app.post(
    '/api/v1/orders/:id/transition',
    { preHandler: [kdsOrPosGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = TransitionOrderRequestSchema.parse(request.body);
      return transitionOrderStatus(request.ctx, id, body);
    },
  );

  app.post('/api/v1/orders/:id/cancel', { preHandler: [kdsOrPosGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = CancelOrderRequestSchema.parse(request.body);
    return cancelOrVoidOrder(request.ctx, id, body);
  });

  app.patch(
    '/api/v1/orders/:id/lines/:lineId/status',
    { preHandler: [kdsOrPosGuard] },
    async (request) => {
      const { id, lineId } = LineParamSchema.parse(request.params);
      const { status } = UpdateOrderLineStatusRequestSchema.parse(request.body);
      return updateOrderLineStatus(request.ctx, id, lineId, status);
    },
  );

  app.get('/api/v1/pos/held', { preHandler: [posReadGuard] }, async (request) => {
    return listHeldTickets(request.ctx);
  });

  app.post('/api/v1/pos/held', { preHandler: [posGuard] }, async (request, reply) => {
    const body = CreateHeldTicketRequestSchema.parse(request.body);
    const created = await createHeldTicket(request.ctx, body);
    return reply.status(201).send(created);
  });

  app.delete('/api/v1/pos/held/:id', { preHandler: [posGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await deleteHeldTicket(request.ctx, id);
    return { ok: true };
  });
}
