import type { FastifyInstance } from 'fastify';
import { loadEnv } from '../config/env.js';
import { UnauthorizedError } from '../lib/errors.js';
import { renderPrometheusMetrics } from '../lib/metrics.js';
import { realtimeBus } from '../realtime/hub.js';
import { getTenantPoolStats } from '../tenant/db-factory.js';

export async function registerMetricsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/metrics', async (request, reply) => {
    const env = loadEnv();
    if (env.NODE_ENV === 'production' && !env.METRICS_TOKEN) {
      throw new UnauthorizedError('METRICS_TOKEN must be configured in production');
    }
    if (env.METRICS_TOKEN) {
      const auth = request.headers.authorization;
      if (auth !== `Bearer ${env.METRICS_TOKEN}`) {
        throw new UnauthorizedError('Invalid or missing metrics bearer token');
      }
    }

    const pool = getTenantPoolStats();
    const hub = realtimeBus.getHubStats();
    const payload = renderPrometheusMetrics({
      tenantPoolSize: pool.size,
      sseSubscribers: hub.activeSubscribers,
      sseBufferedEvents: hub.totalBufferedEvents,
      redisConnected: hub.redisConnected,
    });

    reply.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return payload;
  });
}
