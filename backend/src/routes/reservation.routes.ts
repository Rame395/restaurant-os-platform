import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateReservationRequestSchema,
  CreateTableHoldRequestSchema,
  JoinWaitlistRequestSchema,
  UpdateReservationRequestSchema,
} from '@shabankyo/shared';
import {
  cancelReservationByManageToken,
  createOrRefreshTableHold,
  createReservation,
  getPublicAvailability,
  getReservationByManageToken,
  releaseTableHold,
  updateReservationByManageToken,
} from '../services/reservation.service.js';
import {
  claimWaitlistOffer,
  getWaitlistClaim,
  joinWaitlist,
} from '../services/waitlist.service.js';

const AvailabilityQuerySchema = z.object({
  date: z.string().optional(),
  time: z.string().optional(),
  holdToken: z.string().optional(),
});

const TokenParamsSchema = z.object({
  token: z.string().min(8).max(128),
});

export async function registerReservationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/reservations/availability', async (request) => {
    const query = AvailabilityQuerySchema.parse(request.query);
    return getPublicAvailability(request.ctx, query);
  });

  app.post(
    '/api/v1/reservations/holds',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request) => {
      const body = CreateTableHoldRequestSchema.parse(request.body);
      return createOrRefreshTableHold(request.ctx, body);
    },
  );

  app.delete('/api/v1/reservations/holds/:token', async (request) => {
    const { token } = TokenParamsSchema.parse(request.params);
    await releaseTableHold(request.ctx, token);
    return { ok: true };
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

  app.post(
    '/api/v1/waitlist',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = JoinWaitlistRequestSchema.parse(request.body);
      const created = await joinWaitlist(request.ctx, body);
      return reply.status(201).send(created);
    },
  );

  app.get('/api/v1/waitlist/claim/:token', async (request) => {
    const { token } = TokenParamsSchema.parse(request.params);
    return getWaitlistClaim(request.ctx, token);
  });

  app.post('/api/v1/waitlist/claim/:token', async (request, reply) => {
    const { token } = TokenParamsSchema.parse(request.params);
    const pass = await claimWaitlistOffer(request.ctx, token);
    return reply.status(201).send(pass);
  });
}
