import { SignJWT, jwtVerify } from 'jose';
import type { PrismaClient as ControlPrismaClient } from '../generated/control-client/index.js';
import { loadEnv } from '../config/env.js';
import { NotFoundError, UnauthorizedError } from '../lib/errors.js';
import { getHttpMetricsSummary } from '../lib/metrics.js';
import { realtimeBus } from '../realtime/hub.js';
import { getControlDb } from '../tenant/control-db.js';
import {
  evictTenantDb,
  getTenantDb,
  getTenantPoolStats,
  type ResolvedTenant,
} from '../tenant/db-factory.js';
import { verifySecret } from './auth.service.js';

export const PLATFORM_COOKIE_NAME = 'shabankyo_platform';
export const PLATFORM_JWT_AUD = 'platform-admin';
export const PLATFORM_SESSION_TTL_SEC = 60 * 60 * 8;

export type PlatformPlan = 'STARTER' | 'PRO' | 'ENTERPRISE';
export type PlatformTenantStatus = 'ACTIVE' | 'SUSPENDED';

export const PLAN_FEATURE_PRESETS: Record<
  PlatformPlan,
  {
    kds: boolean;
    hallScreen: boolean;
    onlineOrdering: boolean;
    reservations: boolean;
    stripe: boolean;
    threeHero: boolean;
    floor360: boolean;
    guestHub: boolean;
  }
> = {
  STARTER: {
    kds: true,
    hallScreen: false,
    onlineOrdering: false,
    reservations: true,
    stripe: false,
    threeHero: false,
    floor360: false,
    guestHub: false,
  },
  PRO: {
    kds: true,
    hallScreen: true,
    onlineOrdering: true,
    reservations: true,
    stripe: false,
    threeHero: true,
    floor360: true,
    guestHub: true,
  },
  ENTERPRISE: {
    kds: true,
    hallScreen: true,
    onlineOrdering: true,
    reservations: true,
    stripe: true,
    threeHero: true,
    floor360: true,
    guestHub: true,
  },
};

export interface PlatformAdminUser {
  id: string;
  email: string;
  name: string;
}

function getJwtKey(): Uint8Array {
  return new TextEncoder().encode(loadEnv().JWT_SECRET);
}

export async function loginPlatformAdmin(
  email: string,
  password: string,
  controlDb: ControlPrismaClient = getControlDb(),
): Promise<{ admin: PlatformAdminUser; token: string }> {
  const admin = await controlDb.platformAdmin.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!admin || !admin.active) {
    throw new UnauthorizedError('Invalid platform admin credentials');
  }
  const ok = await verifySecret(admin.passwordHash, password);
  if (!ok) {
    throw new UnauthorizedError('Invalid platform admin credentials');
  }

  await controlDb.platformAdmin.update({
    where: { id: admin.id },
    data: { lastLoginAt: new Date() },
  });

  const token = await new SignJWT({ email: admin.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(admin.id)
    .setAudience(PLATFORM_JWT_AUD)
    .setIssuedAt()
    .setExpirationTime(`${PLATFORM_SESSION_TTL_SEC}s`)
    .sign(getJwtKey());

  return {
    admin: { id: admin.id, email: admin.email, name: admin.name },
    token,
  };
}

export async function verifyPlatformSession(
  token: string,
  controlDb: ControlPrismaClient = getControlDb(),
): Promise<PlatformAdminUser> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey(), {
      audience: PLATFORM_JWT_AUD,
    });
    if (!payload.sub) {
      throw new UnauthorizedError('Invalid platform session token');
    }
    const admin = await controlDb.platformAdmin.findUnique({
      where: { id: payload.sub },
    });
    if (!admin || !admin.active) {
      throw new UnauthorizedError('Platform admin account is disabled');
    }
    return { id: admin.id, email: admin.email, name: admin.name };
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    throw new UnauthorizedError('Platform session expired or invalid');
  }
}

export async function listPlatformTenants(controlDb: ControlPrismaClient = getControlDb()) {
  const tenants = await controlDb.tenant.findMany({
    orderBy: { createdAt: 'desc' },
    include: { domains: true },
  });

  return {
    tenants: tenants.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      domain: t.domain,
      plan: t.plan as PlatformPlan,
      status: t.status as PlatformTenantStatus | 'PROVISIONING',
      createdAt: t.createdAt.toISOString(),
      domains: t.domains.map((d) => ({
        id: d.id,
        hostname: d.hostname,
        isPrimary: d.isPrimary,
      })),
    })),
    metrics: {
      pool: getTenantPoolStats(),
      realtime: realtimeBus.getHubStats(),
      http: getHttpMetricsSummary(),
    },
  };
}

export async function updatePlatformTenant(
  tenantId: string,
  input: { status?: PlatformTenantStatus; plan?: PlatformPlan },
  deps?: {
    controlDb?: ControlPrismaClient;
    evictDb?: (id: string) => Promise<void>;
    getDb?: typeof getTenantDb;
  },
) {
  const controlDb = deps?.controlDb ?? getControlDb();
  const existing = await controlDb.tenant.findUnique({ where: { id: tenantId } });
  if (!existing) throw new NotFoundError('Tenant not found');

  const updated = await controlDb.tenant.update({
    where: { id: tenantId },
    data: {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.plan !== undefined ? { plan: input.plan } : {}),
    },
    include: { domains: true },
  });

  if (input.status === 'SUSPENDED') {
    await (deps?.evictDb ?? evictTenantDb)(tenantId);
  }

  if (input.plan && updated.status === 'ACTIVE') {
    const preset = PLAN_FEATURE_PRESETS[input.plan];
    try {
      const db = (deps?.getDb ?? getTenantDb)(updated as unknown as ResolvedTenant);
      await db.featureFlags.upsert({
        where: { id: 'default' },
        update: preset,
        create: { id: 'default', ...preset },
      });
    } catch (err) {
      console.warn(`Could not sync FeatureFlags for tenant ${updated.slug}:`, err);
    }
  }

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    domain: updated.domain,
    plan: updated.plan as PlatformPlan,
    status: updated.status,
    createdAt: updated.createdAt.toISOString(),
    domains: updated.domains.map((d) => ({
      id: d.id,
      hostname: d.hostname,
      isPrimary: d.isPrimary,
    })),
  };
}
