import type { FastifyRequest } from 'fastify';
import {
  resolveEffectivePermissions,
  type ApiKeyScope,
  type StaffPermission,
  type StaffRole,
} from '@shabankyo/shared';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { API_KEY_PREFIX, verifyApiKey } from '../services/api-key.service.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../services/auth.service.js';

export function extractApiKeyHeader(request: FastifyRequest): string | null {
  const xApiKey = request.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.trim()) {
    return xApiKey.trim();
  }
  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1] && match[1].trim().startsWith(API_KEY_PREFIX)) {
      return match[1].trim();
    }
  }
  return null;
}

export async function authenticateOptional(request: FastifyRequest): Promise<void> {
  if (!request.ctx) return;

  const rawApiKey = extractApiKeyHeader(request);
  if (rawApiKey) {
    request.ctx.apiKey = await verifyApiKey(request.ctx, rawApiKey);
    request.ctx.user = null;
    return;
  }

  request.ctx.apiKey = null;
  const token = request.cookies?.[SESSION_COOKIE_NAME];
  if (!token) {
    request.ctx.user = null;
    return;
  }
  request.ctx.user = await verifySessionToken(request.ctx, token);
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  await authenticateOptional(request);
  if (!request.ctx?.user && !request.ctx?.apiKey) {
    throw new UnauthorizedError('Staff or API key authentication required');
  }
}

export function requireRole(...allowedRoles: StaffRole[]) {
  return async (request: FastifyRequest): Promise<void> => {
    await requireAuth(request);
    if (!request.ctx.user || !allowedRoles.includes(request.ctx.user.role)) {
      throw new ForbiddenError('You do not have permission to perform this action');
    }
  };
}

/**
 * Guards human-only admin and operational routes — API keys are strictly excluded.
 */
export function requirePermission(...anyOf: StaffPermission[]) {
  return async (request: FastifyRequest): Promise<void> => {
    await requireAuth(request);
    if (request.ctx.apiKey && !request.ctx.user) {
      throw new ForbiddenError('This endpoint requires a staff user session, not an API key');
    }
    const user = request.ctx.user;
    if (!user) {
      throw new UnauthorizedError('Staff authentication required');
    }
    if (user.role === 'OWNER') return;
    const effective = Array.isArray(user.permissions)
      ? user.permissions
      : resolveEffectivePermissions(user.role);
    if (!anyOf.some((perm) => effective.includes(perm))) {
      throw new ForbiddenError('You do not have permission to access this module');
    }
  };
}

/**
 * Guards endpoints accessible to either authorized staff sessions OR scoped Till API keys.
 */
export function requireAccess(opts: {
  permissions: StaffPermission[];
  scopes: ApiKeyScope[];
  allowAnyStaff?: boolean;
}) {
  return async (request: FastifyRequest): Promise<void> => {
    await requireAuth(request);
    const apiKey = request.ctx.apiKey;
    if (apiKey) {
      if (!opts.scopes.some((scope) => apiKey.scopes.includes(scope))) {
        throw new ForbiddenError('API key does not have required scope for this operation');
      }
      return;
    }

    const user = request.ctx.user;
    if (!user) {
      throw new UnauthorizedError('Staff authentication required');
    }
    if (opts.allowAnyStaff || user.role === 'OWNER') return;
    const effective = Array.isArray(user.permissions)
      ? user.permissions
      : resolveEffectivePermissions(user.role);
    if (!opts.permissions.some((perm) => effective.includes(perm))) {
      throw new ForbiddenError('You do not have permission to access this module');
    }
  };
}
