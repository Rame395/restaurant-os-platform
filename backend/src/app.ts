import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { loadEnv } from './config/env.js';
import { AppError } from './lib/errors.js';
import { recordHttpMetric } from './lib/metrics.js';
import { isAllowedRequestOrigin } from './lib/origins.js';
import { captureException } from './lib/telemetry.js';
import { assertSameOriginCsrf } from './middleware/csrf.js';
import { registerAdminRoutes } from './routes/admin.routes.js';
import { registerAuthRoutes } from './routes/auth.routes.js';
import { registerContactRoutes } from './routes/contact.routes.js';
import { registerDisplayRoutes } from './routes/display.routes.js';
import { registerFloorRoutes } from './routes/floor.routes.js';
import { registerHealthRoutes } from './routes/health.routes.js';
import { registerHubRoutes } from './routes/hub.routes.js';
import { registerMediaRoutes } from './routes/media.routes.js';
import { registerMenuRoutes } from './routes/menu.routes.js';
import { registerMetricsRoutes } from './routes/metrics.routes.js';
import { registerOffersRoutes } from './routes/offers.routes.js';
import { registerOrderRoutes } from './routes/order.routes.js';
import { registerPaymentRoutes } from './routes/payment.routes.js';
import { registerPlatformRoutes } from './routes/platform.routes.js';
import { registerPosRoutes } from './routes/pos.routes.js';
import { registerPrintRoutes } from './routes/print.routes.js';
import { registerRealtimeRoutes } from './routes/realtime.routes.js';
import { registerReservationRoutes } from './routes/reservation.routes.js';
import { registerServiceCallRoutes } from './routes/service-call.routes.js';
import { registerSettingsRoutes } from './routes/settings.routes.js';
import { getTenantDb } from './tenant/db-factory.js';
import { resolveTenantForRequest } from './tenant/resolver.js';
import { registerStripeWebhookRoutes } from './webhooks/stripe.js';

export async function buildApp(): Promise<FastifyInstance> {
  const env = loadEnv();

  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
    },
    trustProxy: true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: (origin, callback) => {
      callback(null, isAllowedRequestOrigin(origin, allowedOrigins, env.NODE_ENV));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-API-Key',
      'X-Tenant-Host',
      'X-Tenant-Slug',
      'X-Device-Token',
      'X-Idempotency-Key',
    ],
  });

  await app.register(cookie);

  await app.register(multipart, {
    limits: {
      fileSize: 16 * 1024 * 1024,
      files: 1,
    },
  });

  await app.register(rateLimit, {
    max: 1200,
    timeWindow: '1 minute',
  });

  app.addHook('onRequest', async (request) => {
    if (!request.url.startsWith('/api/')) return;
    assertSameOriginCsrf(request, allowedOrigins);
    if (
      request.url.startsWith('/api/v1/metrics') ||
      request.url.startsWith('/api/v1/platform/') ||
      request.url.startsWith('/api/v1/media/')
    ) {
      return;
    }
    const tenant = await resolveTenantForRequest(request);
    const db = getTenantDb(tenant);
    request.ctx = {
      tenant,
      db,
      user: null,
      apiKey: null,
      requestId: request.id,
      ip: request.ip,
    };
  });

  app.addHook('onResponse', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    const routePattern = request.routeOptions?.url ?? request.url;
    recordHttpMetric(request.method, routePattern, reply.statusCode, reply.elapsedTime);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        issues: error.issues,
      });
    }

    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      });
    }

    if ((error as { statusCode?: number }).statusCode === 429) {
      return reply.status(429).send({
        error: 'RATE_LIMIT_EXCEEDED',
        message:
          error instanceof Error ? error.message : 'Too many requests, please try again shortly.',
      });
    }

    request.log.error(error);
    captureException(error, {
      requestId: request.id,
      tenantSlug: request.ctx?.tenant?.slug,
      path: request.url,
      method: request.method,
    });
    return reply.status(500).send({
      error: 'INTERNAL_SERVER_ERROR',
      message: env.NODE_ENV === 'production' ? 'Internal server error' : String(error),
    });
  });

  await registerHealthRoutes(app);
  await registerHubRoutes(app);
  await registerMediaRoutes(app);
  await registerSettingsRoutes(app);
  await registerAuthRoutes(app);
  await registerMenuRoutes(app);
  await registerOffersRoutes(app);
  await registerOrderRoutes(app);
  await registerContactRoutes(app);
  await registerReservationRoutes(app);
  await registerServiceCallRoutes(app);
  await registerFloorRoutes(app);
  await registerPosRoutes(app);
  await registerPrintRoutes(app);
  await registerPaymentRoutes(app);
  await registerStripeWebhookRoutes(app);
  await registerDisplayRoutes(app);
  await registerAdminRoutes(app);
  await registerRealtimeRoutes(app);
  await registerMetricsRoutes(app);
  await registerPlatformRoutes(app);

  return app;
}
