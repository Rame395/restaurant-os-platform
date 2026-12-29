import { hash, verify } from '@node-rs/argon2';
import { SignJWT, jwtVerify } from 'jose';
import {
  resolveEffectivePermissions,
  type AuthUser,
  type StaffMemberPublic,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { UnauthorizedError } from '../lib/errors.js';
import {
  assertNotLockedOut,
  clearLoginFailures,
  recordLoginFailure,
} from '../lib/login-lockout.js';
import type { RequestContext } from '../tenant/context.js';

export const SESSION_COOKIE_NAME = 'sbk_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

interface SessionJwtPayload {
  sub: string;
  tenantId: string;
  role: AuthUser['role'];
  tv: number;
}

function getJwtKey(): Uint8Array {
  const env = loadEnv();
  return new TextEncoder().encode(env.JWT_SECRET);
}

export async function hashSecret(secret: string): Promise<string> {
  return hash(secret, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifySecret(digest: string, plaintext: string): Promise<boolean> {
  try {
    return await verify(digest, plaintext);
  } catch {
    return false;
  }
}

async function signSessionToken(payload: SessionJwtPayload): Promise<string> {
  return new SignJWT({
    tenantId: payload.tenantId,
    role: payload.role,
    tv: payload.tv,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getJwtKey());
}

function toAuthUser(
  staff: {
    id: string;
    name: string;
    email: string;
    role: AuthUser['role'];
    permissions?: string[];
    hasCustomPermissions?: boolean;
  },
  ctx: RequestContext,
): AuthUser {
  return {
    id: staff.id,
    name: staff.name,
    email: staff.email,
    role: staff.role,
    permissions: resolveEffectivePermissions(
      staff.role,
      staff.permissions,
      staff.hasCustomPermissions ?? false,
    ),
    tenantId: ctx.tenant.id,
    tenantSlug: ctx.tenant.slug,
    tenantName: ctx.tenant.name,
  };
}

export async function listActiveStaffForPin(ctx: RequestContext): Promise<StaffMemberPublic[]> {
  const staff = await ctx.db.staffUser.findMany({
    where: { active: true },
    select: { id: true, name: true, role: true },
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });
  return staff;
}

export async function loginWithEmail(
  ctx: RequestContext,
  input: { email: string; password: string },
): Promise<{ user: AuthUser; token: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const lockKeys = [
    `${ctx.tenant.id}:email:${normalizedEmail}`,
    `${ctx.tenant.id}:ip:${ctx.ip ?? 'unknown'}`,
  ];

  try {
    assertNotLockedOut(lockKeys);
  } catch (err) {
    await ctx.db.auditLog.create({
      data: {
        actorEmail: normalizedEmail,
        action: 'STAFF_LOGIN_LOCKED',
        entityType: 'StaffUser',
        ip: ctx.ip,
        details: { method: 'email' },
      },
    });
    throw err;
  }

  const staff = await ctx.db.staffUser.findUnique({
    where: { email: normalizedEmail },
  });

  if (!staff || !staff.active || !(await verifySecret(staff.passwordHash, input.password))) {
    const failure = recordLoginFailure(lockKeys);
    await ctx.db.auditLog.create({
      data: {
        actorId: staff?.id ?? null,
        actorEmail: normalizedEmail,
        action: failure.lockedUntilMs ? 'STAFF_LOGIN_LOCKED' : 'STAFF_LOGIN_FAILED',
        entityType: 'StaffUser',
        entityId: staff?.id ?? null,
        ip: ctx.ip,
        details: { method: 'email', failures: failure.failures },
      },
    });
    throw new UnauthorizedError('Invalid email or password');
  }

  clearLoginFailures(lockKeys);

  await ctx.db.$transaction([
    ctx.db.staffUser.update({
      where: { id: staff.id },
      data: { lastLoginAt: new Date() },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: staff.id,
        actorEmail: staff.email,
        action: 'STAFF_LOGIN',
        entityType: 'StaffUser',
        entityId: staff.id,
        ip: ctx.ip,
        details: { method: 'email', role: staff.role },
      },
    }),
  ]);

  const token = await signSessionToken({
    sub: staff.id,
    tenantId: ctx.tenant.id,
    role: staff.role,
    tv: staff.tokenVersion,
  });

  return { user: toAuthUser(staff, ctx), token };
}

export async function loginWithPin(
  ctx: RequestContext,
  input: { staffId?: string; pin: string },
): Promise<{ user: AuthUser; token: string }> {
  const lockKeys = [
    `${ctx.tenant.id}:pin:${input.staffId ?? 'any'}:${ctx.ip ?? 'unknown'}`,
    ...(input.staffId ? [`${ctx.tenant.id}:staff:${input.staffId}`] : []),
  ];

  try {
    assertNotLockedOut(lockKeys);
  } catch (err) {
    await ctx.db.auditLog.create({
      data: {
        actorId: input.staffId ?? null,
        action: 'STAFF_LOGIN_LOCKED',
        entityType: 'StaffUser',
        entityId: input.staffId ?? null,
        ip: ctx.ip,
        details: { method: 'pin' },
      },
    });
    throw err;
  }

  let matchedStaff = null;

  if (input.staffId) {
    const candidate = await ctx.db.staffUser.findUnique({
      where: { id: input.staffId },
    });
    if (candidate && candidate.active && (await verifySecret(candidate.pinHash, input.pin))) {
      matchedStaff = candidate;
    }
  } else {
    const activeStaff = await ctx.db.staffUser.findMany({
      where: { active: true },
    });
    for (const candidate of activeStaff) {
      if (await verifySecret(candidate.pinHash, input.pin)) {
        matchedStaff = candidate;
        break;
      }
    }
  }

  if (!matchedStaff) {
    const failure = recordLoginFailure(lockKeys);
    await ctx.db.auditLog.create({
      data: {
        actorId: input.staffId ?? null,
        action: failure.lockedUntilMs ? 'STAFF_LOGIN_LOCKED' : 'STAFF_LOGIN_FAILED',
        entityType: 'StaffUser',
        entityId: input.staffId ?? null,
        ip: ctx.ip,
        details: { method: 'pin', failures: failure.failures },
      },
    });
    throw new UnauthorizedError('Invalid staff PIN');
  }

  clearLoginFailures(lockKeys);

  await ctx.db.$transaction([
    ctx.db.staffUser.update({
      where: { id: matchedStaff.id },
      data: { lastLoginAt: new Date() },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: matchedStaff.id,
        actorEmail: matchedStaff.email,
        action: 'STAFF_LOGIN',
        entityType: 'StaffUser',
        entityId: matchedStaff.id,
        ip: ctx.ip,
        details: { method: 'pin', role: matchedStaff.role },
      },
    }),
  ]);

  const token = await signSessionToken({
    sub: matchedStaff.id,
    tenantId: ctx.tenant.id,
    role: matchedStaff.role,
    tv: matchedStaff.tokenVersion,
  });

  return { user: toAuthUser(matchedStaff, ctx), token };
}

export async function verifySessionToken(
  ctx: RequestContext,
  token: string,
): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey(), {
      algorithms: ['HS256'],
    });

    if (
      typeof payload.sub !== 'string' ||
      payload.tenantId !== ctx.tenant.id ||
      typeof payload.tv !== 'number'
    ) {
      return null;
    }

    const staff = await ctx.db.staffUser.findUnique({
      where: { id: payload.sub },
    });

    if (!staff || !staff.active || staff.tokenVersion !== payload.tv) {
      return null;
    }

    return toAuthUser(staff, ctx);
  } catch {
    return null;
  }
}

export async function recordLogout(ctx: RequestContext): Promise<void> {
  if (!ctx.user) return;
  await ctx.db.auditLog.create({
    data: {
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: 'STAFF_LOGOUT',
      entityType: 'StaffUser',
      entityId: ctx.user.id,
      ip: ctx.ip,
      details: {},
    },
  });
}
