import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateOnlineOrderRequestSchema } from '@shabankyo/shared';
import { createOnlineOrder, trackOrderByToken } from '../services/order.service.js';

const TrackParamsSchema = z.object({
  token: z.string().min(16).max(128),
});

export async function registerOrderRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/v1/orders/online',
    {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = CreateOnlineOrderRequestSchema.parse(request.body);
      const order = await createOnlineOrder(request.ctx, body);
      return reply.status(201).send(order);
    },
  );

  app.get('/api/v1/orders/track/:token', async (request) => {
    const params = TrackParamsSchema.parse(request.params);
    return trackOrderByToken(request.ctx, params.token);
  });
}
