import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { FeatureFlagsSchema } from '@shabankyo/shared';
import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import { UnauthorizedError } from '../lib/errors.js';
import {
  addPlatformTenantDomain,
  createPlatformTenant,
  getPlatformTenantModules,
  listPlatformTenantOwners,
  listPlatformTenants,
  loginPlatformAdmin,
  PLATFORM_COOKIE_NAME,
  PLATFORM_SESSION_TTL_SEC,
  type PlatformAdminUser,
  removePlatformTenantDomain,
  resetPlatformTenantOwner,
  updatePlatformTenant,
  updatePlatformTenantModules,
  verifyPlatformSession,
} from '../services/platform.service.js';

const PlatformLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6),
});

const PlatformCreateTenantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(41),
  domain: z.string().trim().max(253).optional(),
  plan: z.enum(['STARTER', 'PRO', 'ENTERPRISE']).default('PRO'),
  featureFlags: FeatureFlagsSchema.partial().optional(),
  minimal: z.boolean().default(false),
  ownerName: z.string().trim().max(100).optional(),
  ownerEmail: z.string().trim().email().max(160).optional(),
  ownerPassword: z.string().max(120).optional(),
  ownerPin: z.string().trim().max(12).optional(),
});

const PlatformAddDomainSchema = z.object({
  hostname: z.string().trim().min(3).max(253),
  isPrimary: z.boolean().default(false),
});

const PlatformUpdateTenantSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  plan: z.enum(['STARTER', 'PRO', 'ENTERPRISE']).optional(),
});

const PlatformResetOwnerSchema = z
  .object({
    staffId: z.string().min(1).optional(),
    mode: z.enum(['SEND_LINK', 'SET_DIRECT']),
    newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128).optional(),
    newPin: z
      .string()
      .trim()
      .regex(/^\d{4,8}$/, 'PIN must be 4 to 8 numeric digits')
      .optional(),
  })
  .refine((d) => d.mode === 'SEND_LINK' || Boolean(d.newPassword || d.newPin), {
    message: 'Provide a new password, a new PIN, or both when setting credentials directly',
  });

const IdParamSchema = z.object({ id: z.string().min(1) });
const DomainParamSchema = z.object({ id: z.string().min(1), domainId: z.string().min(1) });

type PlatformAuthedRequest = FastifyRequest & { platformAdmin?: PlatformAdminUser };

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
  const admin = await verifyPlatformSession(token);
  (request as PlatformAuthedRequest).platformAdmin = admin;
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

  app.post(
    '/api/v1/platform/tenants',
    { preHandler: [requirePlatformAdmin] },
    async (request, reply) => {
      const body = PlatformCreateTenantSchema.parse(request.body);
      const created = await createPlatformTenant(body);
      return reply.status(201).send(created);
    },
  );

  app.post(
    '/api/v1/platform/tenants/:id/domains',
    { preHandler: [requirePlatformAdmin] },
    async (request, reply) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = PlatformAddDomainSchema.parse(request.body);
      const updated = await addPlatformTenantDomain(id, body.hostname, body.isPrimary);
      return reply.status(201).send(updated);
    },
  );

  app.delete(
    '/api/v1/platform/tenants/:id/domains/:domainId',
    { preHandler: [requirePlatformAdmin] },
    async (request) => {
      const { id, domainId } = DomainParamSchema.parse(request.params);
      return removePlatformTenantDomain(id, domainId);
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

  app.get(
    '/api/v1/platform/tenants/:id/owners',
    { preHandler: [requirePlatformAdmin] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      return listPlatformTenantOwners(id);
    },
  );

  app.post(
    '/api/v1/platform/tenants/:id/reset-owner',
    { preHandler: [requirePlatformAdmin] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = PlatformResetOwnerSchema.parse(request.body);
      const actorEmail =
        (request as PlatformAuthedRequest).platformAdmin?.email ?? 'platform-admin';
      const originHeader =
        typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
      return resetPlatformTenantOwner(id, {
        staffId: body.staffId,
        mode: body.mode,
        newPassword: body.newPassword,
        newPin: body.newPin,
        requestOrigin: originHeader,
        actorEmail,
      });
    },
  );

  app.get(
    '/api/v1/platform/tenants/:id/modules',
    { preHandler: [requirePlatformAdmin] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      return getPlatformTenantModules(id);
    },
  );

  app.put(
    '/api/v1/platform/tenants/:id/modules',
    { preHandler: [requirePlatformAdmin] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = FeatureFlagsSchema.partial().parse(request.body);
      const actorEmail =
        (request as PlatformAuthedRequest).platformAdmin?.email ?? 'platform-admin';
      return updatePlatformTenantModules(id, body, actorEmail);
    },
  );
}
