import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateReservationRequestSchema,
  UpdateReservationRequestSchema,
} from '@shabankyo/shared';
import {
  cancelReservationByManageToken,
  createReservation,
  getPublicAvailability,
  getReservationByManageToken,
  updateReservationByManageToken,
} from '../services/reservation.service.js';

const AvailabilityQuerySchema = z.object({
  date: z.string().optional(),
  time: z.string().optional(),
});

const TokenParamsSchema = z.object({
  token: z.string().min(16).max(128),
});

export async function registerReservationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/reservations/availability', async (request) => {
    const query = AvailabilityQuerySchema.parse(request.query);
    return getPublicAvailability(request.ctx, query);
  });

  app.post(
    '/api/v1/reservations',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = CreateReservationRequestSchema.parse(request.body);
      const created = await createReservation(request.ctx, body);
      return reply.status(201).send(created);
    },
  );

  app.get('/api/v1/reservations/manage/:token', async (request) => {
    const { token } = TokenParamsSchema.parse(request.params);
    return getReservationByManageToken(request.ctx, token);
  });

  app.patch('/api/v1/reservations/manage/:token', async (request) => {
    const { token } = TokenParamsSchema.parse(request.params);
    const body = UpdateReservationRequestSchema.parse(request.body);
    return updateReservationByManageToken(request.ctx, token, body);
  });

  app.post('/api/v1/reservations/manage/:token/cancel', async (request) => {
    const { token } = TokenParamsSchema.parse(request.params);
    return cancelReservationByManageToken(request.ctx, token);
  });
}
