import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import { UnauthorizedError } from '../lib/errors.js';
import {
  listPlatformTenants,
  loginPlatformAdmin,
  PLATFORM_COOKIE_NAME,
  PLATFORM_SESSION_TTL_SEC,
  updatePlatformTenant,
  verifyPlatformSession,
} from '../services/platform.service.js';

const PlatformLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6),
});

const PlatformUpdateTenantSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  plan: z.enum(['STARTER', 'PRO', 'ENTERPRISE']).optional(),
});

const IdParamSchema = z.object({ id: z.string().min(1) });

function setPlatformCookie(reply: FastifyReply, token: string): void {
  const env = loadEnv();
  const isProd = env.NODE_ENV === 'production';
  reply.setCookie(PLATFORM_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: env.COOKIE_SAMESITE,
    secure: isProd || env.COOKIE_SAMESITE === 'none',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    maxAge: PLATFORM_SESSION_TTL_SEC,
  });
}

async function requirePlatformAdmin(request: FastifyRequest): Promise<void> {
  const token = request.cookies?.[PLATFORM_COOKIE_NAME];
  if (!token) throw new UnauthorizedError('Platform admin sign-in required');
  await verifyPlatformSession(token);
}

export async function registerPlatformRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/v1/platform/auth/login',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = PlatformLoginSchema.parse(request.body);
      const { admin, token } = await loginPlatformAdmin(body.email, body.password);
      setPlatformCookie(reply, token);
      return { admin };
    },
  );

  app.post('/api/v1/platform/auth/logout', async (_request, reply) => {
    const env = loadEnv();
    reply.clearCookie(PLATFORM_COOKIE_NAME, {
      path: '/',
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    return { ok: true };
  });

  app.get('/api/v1/platform/auth/me', async (request) => {
    const token = request.cookies?.[PLATFORM_COOKIE_NAME];
    if (!token) throw new UnauthorizedError('Platform admin sign-in required');
    const admin = await verifyPlatformSession(token);
    return { admin };
  });

  app.get(
    '/api/v1/platform/tenants',
    { preHandler: [requirePlatformAdmin] },
    async () => {
      return listPlatformTenants();
    },
  );

  app.patch(
    '/api/v1/platform/tenants/:id',
    { preHandler: [requirePlatformAdmin] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = PlatformUpdateTenantSchema.parse(request.body);
      return updatePlatformTenant(id, body);
    },
  );
}
