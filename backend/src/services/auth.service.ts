import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { SignJWT, jwtVerify } from 'jose';
import {
  resolveEffectivePermissions,
  type AuthUser,
  type StaffMemberPublic,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { sendEmail } from '../lib/email.js';
import { ConflictError, UnauthorizedError, ValidationError } from '../lib/errors.js';
import {
  assertNotLockedOut,
  clearLoginFailures,
  recordLoginFailure,
} from '../lib/login-lockout.js';
import { isAllowedRequestOrigin } from '../lib/origins.js';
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

export async function assertUniqueActivePin(
  db: RequestContext['db'],
  pin: string,
  excludeStaffId?: string,
): Promise<void> {
  if (!db.staffUser?.findMany) return;
  const activeStaff = await db.staffUser.findMany({
    where: {
      active: true,
      ...(excludeStaffId ? { id: { not: excludeStaffId } } : {}),
    },
    select: { id: true, pinHash: true },
  });
  for (const s of activeStaff) {
    if (s.pinHash && (await verifySecret(s.pinHash, pin))) {
      throw new ConflictError(
        'Another active staff member already uses this PIN. Choose a unique PIN.',
      );
    }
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

const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;
const GENERIC_RESET_MESSAGE =
  'If an active staff account matches that email, a reset link has been sent.';

function hashResetToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function resolveFrontendOrigin(ctx: RequestContext, requestOrigin?: string): string {
  const env = loadEnv();
  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (requestOrigin) {
    try {
      const parsed = new URL(requestOrigin);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        isAllowedRequestOrigin(parsed.origin, allowedOrigins, env.NODE_ENV)
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall through to tenant domain / CORS origin
    }
  }

  if (ctx.tenant.domain) {
    return `https://${ctx.tenant.domain}`;
  }

  return (allowedOrigins[0] ?? 'http://localhost:3000').replace(/\/$/, '');
}

export async function requestStaffPasswordReset(
  ctx: RequestContext,
  input: { email: string },
  requestOrigin?: string,
): Promise<{ ok: true; message: string; devResetUrl?: string }> {
  const env = loadEnv();
  const normalizedEmail = input.email.trim().toLowerCase();

  const staff = await ctx.db.staffUser.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, name: true, email: true, role: true, active: true },
  });

  if (!staff || !staff.active) {
    return { ok: true, message: GENERIC_RESET_MESSAGE };
  }

  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

  await ctx.db.$transaction([
    ctx.db.staffPasswordResetToken.deleteMany({
      where: { staffId: staff.id, usedAt: null },
    }),
    ctx.db.staffPasswordResetToken.create({
      data: {
        staffId: staff.id,
        tokenHash,
        expiresAt,
      },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: staff.id,
        actorEmail: staff.email,
        action: 'STAFF_RESET_REQUESTED',
        entityType: 'StaffUser',
        entityId: staff.id,
        ip: ctx.ip,
        details: { role: staff.role },
      },
    }),
  ]);

  const origin = resolveFrontendOrigin(ctx, requestOrigin);
  const resetUrl = `${origin}/staff/reset-password?token=${encodeURIComponent(rawToken)}`;

  const emailRes = await sendEmail({
    to: staff.email,
    subject: `[${ctx.tenant.name}] Reset your Staff Portal password or PIN`,
    text:
      `Hello ${staff.name},\n\n` +
      `We received a request to reset your ${ctx.tenant.name} Staff Portal credentials.\n\n` +
      `Open this link within 15 minutes to set a new password and/or PIN:\n${resetUrl}\n\n` +
      `If you did not request this, you can safely ignore this email.`,
  });

  return {
    ok: true,
    message: GENERIC_RESET_MESSAGE,
    ...(env.NODE_ENV !== 'production' && emailRes.provider === 'log'
      ? { devResetUrl: resetUrl }
      : {}),
  };
}

export async function completeStaffPasswordReset(
  ctx: RequestContext,
  input: { token: string; newPassword?: string; newPin?: string },
): Promise<{
  ok: true;
  email: string;
  updatedPassword: boolean;
  updatedPin: boolean;
}> {
  const tokenHash = hashResetToken(input.token.trim());
  const record = await ctx.db.staffPasswordResetToken.findUnique({
    where: { tokenHash },
    include: { staff: true },
  });

  if (
    !record ||
    record.usedAt !== null ||
    record.expiresAt.getTime() < Date.now() ||
    !record.staff.active
  ) {
    throw new ValidationError('Reset link is invalid or has expired. Please request a new one.');
  }

  if (input.newPin) {
    await assertUniqueActivePin(ctx.db, input.newPin, record.staffId);
  }

  const [nextPasswordHash, nextPinHash] = await Promise.all([
    input.newPassword ? hashSecret(input.newPassword) : Promise.resolve(undefined),
    input.newPin ? hashSecret(input.newPin) : Promise.resolve(undefined),
  ]);

  const now = new Date();
  await ctx.db.$transaction([
    ctx.db.staffPasswordResetToken.update({
      where: { id: record.id },
      data: { usedAt: now },
    }),
    ctx.db.staffUser.update({
      where: { id: record.staffId },
      data: {
        ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
        ...(nextPinHash ? { pinHash: nextPinHash } : {}),
        tokenVersion: { increment: 1 },
      },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: record.staff.id,
        actorEmail: record.staff.email,
        action: 'STAFF_PASSWORD_RESET',
        entityType: 'StaffUser',
        entityId: record.staff.id,
        ip: ctx.ip,
        details: {
          updatedPassword: Boolean(nextPasswordHash),
          updatedPin: Boolean(nextPinHash),
        },
      },
    }),
  ]);

  clearLoginFailures([
    `${ctx.tenant.id}:email:${record.staff.email}`,
    `${ctx.tenant.id}:staff:${record.staff.id}`,
    ...(ctx.ip ? [`${ctx.tenant.id}:ip:${ctx.ip}`] : []),
  ]);

  return {
    ok: true,
    email: record.staff.email,
    updatedPassword: Boolean(nextPasswordHash),
    updatedPin: Boolean(nextPinHash),
  };
}
