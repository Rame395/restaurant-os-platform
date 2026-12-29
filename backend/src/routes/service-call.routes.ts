import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ActiveServiceCallsResponseSchema,
  CreateServiceCallRequestSchema,
  CreateServiceCallResponseSchema,
  ServiceCallViewSchema,
} from '@shabankyo/shared';
import { requirePermission } from '../middleware/auth.js';
import {
  acknowledgeServiceCall,
  createServiceCall,
  getPublicServiceCallStatus,
  listActiveServiceCalls,
  resolveServiceCall,
} from '../services/service-call.service.js';

const IdParamSchema = z.object({ id: z.string().min(1) });
const CallStatusResponseSchema = z.object({ call: ServiceCallViewSchema });

export async function registerServiceCallRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/v1/service-calls',
    {
      config: {
        rateLimit: {
          max: 12,
          timeWindow: '5 minutes',
        },
      },
    },
    async (request, reply) => {
      const body = CreateServiceCallRequestSchema.parse(request.body);
      const result = await createServiceCall(request.ctx, body);
      const status = result.deduplicated ? 200 : 201;
      return reply.status(status).send(CreateServiceCallResponseSchema.parse(result));
    },
  );

  app.get(
    '/api/v1/service-calls/:id/status',
    {
      config: {
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const result = await getPublicServiceCallStatus(request.ctx, id);
      return CallStatusResponseSchema.parse(result);
    },
  );

  app.get(
    '/api/v1/service-calls/active',
    { preHandler: [requirePermission('POS_TILL', 'WAITER_PAD', 'FLOOR_BOOKINGS')] },
    async (request) => {
      const result = await listActiveServiceCalls(request.ctx);
      return ActiveServiceCallsResponseSchema.parse(result);
    },
  );

  app.post(
    '/api/v1/service-calls/:id/ack',
    { preHandler: [requirePermission('POS_TILL', 'WAITER_PAD', 'FLOOR_BOOKINGS')] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const result = await acknowledgeServiceCall(request.ctx, id);
      return CallStatusResponseSchema.parse(result);
    },
  );

  app.post(
    '/api/v1/service-calls/:id/resolve',
    { preHandler: [requirePermission('POS_TILL', 'WAITER_PAD', 'FLOOR_BOOKINGS')] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const result = await resolveServiceCall(request.ctx, id);
      return CallStatusResponseSchema.parse(result);
    },
  );
}
