import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  AuthResponseSchema,
  AuthSessionResponseSchema,
  EmailLoginRequestSchema,
  ForgotPasswordRequestSchema,
  ForgotPasswordResponseSchema,
  PinLoginRequestSchema,
  ResetPasswordRequestSchema,
  ResetPasswordResponseSchema,
  StaffListResponseSchema,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { authenticateOptional, requireAuth } from '../middleware/auth.js';
import {
  completeStaffPasswordReset,
  listActiveStaffForPin,
  loginWithEmail,
  loginWithPin,
  recordLogout,
  requestStaffPasswordReset,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';

function setSessionCookie(reply: FastifyReply, token: string): void {
  const env = loadEnv();
  const isProd = env.NODE_ENV === 'production';
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: env.COOKIE_SAMESITE,
    secure: isProd || env.COOKIE_SAMESITE === 'none',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    maxAge: 60 * 60 * 12,
  });
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/auth/staff', async (request) => {
    const staff = await listActiveStaffForPin(request.ctx);
    return StaffListResponseSchema.parse({ staff });
  });

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = EmailLoginRequestSchema.parse(request.body);
      const { user, token } = await loginWithEmail(request.ctx, body);
      setSessionCookie(reply, token);
      return AuthResponseSchema.parse({ user });
    },
  );

  app.post(
    '/api/v1/auth/pin',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = PinLoginRequestSchema.parse(request.body);
      const { user, token } = await loginWithPin(request.ctx, body);
      setSessionCookie(reply, token);
      return AuthResponseSchema.parse({ user });
    },
  );

  app.post(
    '/api/v1/auth/logout',
    { preHandler: [authenticateOptional] },
    async (request, reply) => {
      await recordLogout(request.ctx);
      const env = loadEnv();
      reply.clearCookie(SESSION_COOKIE_NAME, {
        path: '/',
        ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
      });
      return { ok: true };
    },
  );

  app.get(
    '/api/v1/auth/session',
    { preHandler: [authenticateOptional] },
    async (request) => {
      return AuthSessionResponseSchema.parse({
        authenticated: Boolean(request.ctx.user),
        user: request.ctx.user ?? null,
      });
    },
  );

  app.get('/api/v1/auth/me', { preHandler: [requireAuth] }, async (request) => {
    return AuthResponseSchema.parse({ user: request.ctx.user });
  });

  app.post(
    '/api/v1/auth/forgot-password',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '5 minutes',
        },
      },
    },
    async (request) => {
      const body = ForgotPasswordRequestSchema.parse(request.body);
      const originHeader =
        typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
      const result = await requestStaffPasswordReset(request.ctx, body, originHeader);
      return ForgotPasswordResponseSchema.parse(result);
    },
  );

  app.post(
    '/api/v1/auth/reset-password',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '5 minutes',
        },
      },
    },
    async (request) => {
      const body = ResetPasswordRequestSchema.parse(request.body);
      const result = await completeStaffPasswordReset(request.ctx, body);
      return ResetPasswordResponseSchema.parse(result);
    },
  );
}
