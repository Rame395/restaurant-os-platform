import type { FastifyInstance } from 'fastify';
import { HealthResponseSchema } from '@shabankyo/shared';

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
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
