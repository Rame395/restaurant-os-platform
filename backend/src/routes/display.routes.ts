import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateDeviceTokenRequestSchema } from '@shabankyo/shared';
import { requirePermission } from '../middleware/auth.js';
import {
  createDeviceToken,
  getHallDisplayBoard,
  listDeviceTokens,
  revokeDeviceToken,
  verifyDeviceToken,
} from '../services/display.service.js';

const BoardQuerySchema = z.object({
  token: z.string().optional(),
});
const IdParamSchema = z.object({ id: z.string().min(1) });

export async function registerDisplayRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requirePermission('ADMIN_SETTINGS');

  app.get('/api/v1/display/board', async (request) => {
    const query = BoardQuerySchema.parse(request.query);
    const headerVal = request.headers['x-device-token'];
    const headerToken = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    const rawToken = headerToken ?? query.token;

    await verifyDeviceToken(request.ctx, rawToken, 'HALL_DISPLAY');
    return getHallDisplayBoard(request.ctx);
  });

  app.get('/api/v1/display/tokens', { preHandler: [adminGuard] }, async (request) => {
    return listDeviceTokens(request.ctx);
  });

  app.post('/api/v1/display/tokens', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = CreateDeviceTokenRequestSchema.parse(request.body);
    const created = await createDeviceToken(request.ctx, body);
    return reply.status(201).send(created);
  });

  app.delete('/api/v1/display/tokens/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await revokeDeviceToken(request.ctx, id);
    return { ok: true };
  });
}
