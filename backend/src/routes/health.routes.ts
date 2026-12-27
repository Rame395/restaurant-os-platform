import type { FastifyInstance } from 'fastify';
import { HealthResponseSchema } from '@shabankyo/shared';
import { getControlDb } from '../tenant/control-db.js';

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  // Tenant-free liveness probe for load balancers & container orchestrators
  app.get('/healthz', async () => {
    return {
      status: 'ok',
      service: 'shabankyo-api',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  });

  // Tenant-free readiness probe verifying control-plane database connectivity
  app.get('/readyz', async (_request, reply) => {
    try {
      await getControlDb().$queryRaw`SELECT 1`;
      return {
        status: 'ready',
        controlDb: 'connected',
        timestamp: new Date().toISOString(),
      };
    } catch {
      return reply.status(503).send({
        status: 'not_ready',
        controlDb: 'disconnected',
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.get('/api/v1/health', async (request) => {
    await request.ctx.db.$queryRaw`SELECT 1`;

    return HealthResponseSchema.parse({
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'shabankyo-api',
      tenant: {
        slug: request.ctx.tenant.slug,
        name: request.ctx.tenant.name,
        plan: request.ctx.tenant.plan,
      },
      db: 'connected',
    });
  });
}
