import type { FastifyInstance } from 'fastify';
import { CreateContactEnquiryRequestSchema } from '@shabankyo/shared';
import { createContactEnquiry } from '../services/contact.service.js';

export async function registerContactRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/v1/contact',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = CreateContactEnquiryRequestSchema.parse(request.body);
      const result = await createContactEnquiry(request.ctx, body);
      return reply.status(201).send(result);
    },
  );
}
