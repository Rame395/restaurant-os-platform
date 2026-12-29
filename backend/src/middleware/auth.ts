import type { FastifyRequest } from 'fastify';
import {
  resolveEffectivePermissions,
  type StaffPermission,
  type StaffRole,
} from '@shabankyo/shared';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../services/auth.service.js';

export async function authenticateOptional(request: FastifyRequest): Promise<void> {
  if (!request.ctx) return;
  const token = request.cookies?.[SESSION_COOKIE_NAME];
  if (!token) {
    request.ctx.user = null;
    return;
  }
  request.ctx.user = await verifySessionToken(request.ctx, token);
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  await authenticateOptional(request);
  if (!request.ctx?.user) {
    throw new UnauthorizedError('Staff authentication required');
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

export function requirePermission(...anyOf: StaffPermission[]) {
  return async (request: FastifyRequest): Promise<void> => {
    await requireAuth(request);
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
