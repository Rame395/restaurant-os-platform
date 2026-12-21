import type { FastifyInstance } from 'fastify';
import { ValidatePromoRequestSchema } from '@shabankyo/shared';
import { listPublicOffers, validatePromo } from '../services/offers.service.js';

export async function registerOffersRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/offers', async (request) => {
    return listPublicOffers(request.ctx);
  });

  app.post(
    '/api/v1/promos/validate',
    {
      config: {
        rateLimit: {
          max: 40,
          timeWindow: '1 minute',
        },
      },
    },
    async (request) => {
      const body = ValidatePromoRequestSchema.parse(request.body);
      return validatePromo(request.ctx, body);
    },
  );
}
