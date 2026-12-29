import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  FeatureFlagsSchema,
  PLATFORM_PLAN_PRESETS,
  type FeatureFlags,
} from '@shabankyo/shared';
import { SignJWT, jwtVerify } from 'jose';
import { Client } from 'pg';
import type { PrismaClient as ControlPrismaClient } from '../generated/control-client/index.js';
import { PrismaClient as TenantPrismaClient } from '../generated/tenant-client/index.js';
import { seedTenantDatabase } from '../../prisma/tenant/seed.js';
import { loadEnv } from '../config/env.js';
import { encryptSecret } from '../lib/crypto.js';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../lib/errors.js';
import { getHttpMetricsSummary } from '../lib/metrics.js';
import { realtimeBus } from '../realtime/hub.js';
import { getControlDb } from '../tenant/control-db.js';
import {
  evictTenantDb,
  getTenantDb,
  getTenantPoolStats,
  type ResolvedTenant,
} from '../tenant/db-factory.js';
import {
  assertUniqueActivePin,
  hashSecret,
  requestStaffPasswordReset,
  verifySecret,
} from './auth.service.js';

const execFileAsync = promisify(execFile);

export const PLATFORM_COOKIE_NAME = 'shabankyo_platform';
export const PLATFORM_JWT_AUD = 'platform-admin';
export const PLATFORM_SESSION_TTL_SEC = 60 * 60 * 8;

export type PlatformPlan = 'STARTER' | 'PRO' | 'ENTERPRISE';
export type PlatformTenantStatus = 'ACTIVE' | 'SUSPENDED';

export const PLAN_FEATURE_PRESETS: Record<PlatformPlan, FeatureFlags> = PLATFORM_PLAN_PRESETS;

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

function normalizeFeatureFlags(
  raw: Record<string, unknown> | null | undefined,
  plan: PlatformPlan,
): FeatureFlags {
  const preset = PLATFORM_PLAN_PRESETS[plan];
  if (!raw) return preset;
  return FeatureFlagsSchema.parse({
    publicSite: raw.publicSite ?? preset.publicSite,
    kds: raw.kds ?? preset.kds,
    waiterPad: raw.waiterPad ?? preset.waiterPad,
    printStation: raw.printStation ?? preset.printStation,
    hallScreen: raw.hallScreen ?? preset.hallScreen,
    onlineOrdering: raw.onlineOrdering ?? preset.onlineOrdering,
    reservations: raw.reservations ?? preset.reservations,
    offers: raw.offers ?? preset.offers,
    story: raw.story ?? preset.story,
    stripe: raw.stripe ?? preset.stripe,
    threeHero: raw.threeHero ?? preset.threeHero,
    floor360: raw.floor360 ?? preset.floor360,
    guestHub: raw.guestHub ?? preset.guestHub,
    serviceCalls: raw.serviceCalls ?? preset.serviceCalls,
  });
}

export async function listPlatformTenants(
  controlDb: ControlPrismaClient = getControlDb(),
  getDb: typeof getTenantDb = getTenantDb,
) {
  const tenants = await controlDb.tenant.findMany({
    orderBy: { createdAt: 'desc' },
    include: { domains: true },
  });

  const rows = await Promise.all(
    tenants.map(async (t) => {
      const plan = t.plan as PlatformPlan;
      let flags: FeatureFlags = PLATFORM_PLAN_PRESETS[plan];
      if (t.status === 'ACTIVE') {
        try {
          const db = getDb(t as unknown as ResolvedTenant);
          const row = await db.featureFlags.findUnique({ where: { id: 'default' } });
          if (row) {
            flags = normalizeFeatureFlags(row as unknown as Record<string, unknown>, plan);
          }
        } catch {
          // Best-effort read; fall back to plan preset
        }
      }
      return {
        ...serializeTenantRow(t),
        featureFlags: flags,
      };
    }),
  );

  return {
    tenants: rows,
    planFeaturePresets: PLAN_FEATURE_PRESETS,
    metrics: {
      pool: getTenantPoolStats(),
      realtime: realtimeBus.getHubStats(),
      http: getHttpMetricsSummary(),
    },
  };
}

function serializeTenantRow(t: {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  plan: string;
  status: string;
  createdAt: Date;
  domains: Array<{ id: string; hostname: string; isPrimary: boolean }>;
}) {
  return {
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
  };
}

export function normalizePlatformHostname(raw: string): string {
  const stripped = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]!
    .split(':')[0]!
    .trim();
  if (
    !stripped ||
    stripped.length < 3 ||
    stripped.length > 253 ||
    !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(stripped) ||
    stripped.includes('..')
  ) {
    throw new ValidationError(
      'Hostname must be a valid domain (e.g. sakura.localhost or order.sakura.co.uk)',
    );
  }
  return stripped;
}

function resolveBackendRoot(): string {
  const candidates = [
    resolve(import.meta.dirname, '../..'),
    resolve(import.meta.dirname, '../../..'),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (existsSync(resolve(dir, 'prisma/tenant/schema.prisma'))) {
      return dir;
    }
  }
  throw new Error('Could not locate prisma/tenant/schema.prisma in backend directory');
}

export interface CreatePlatformTenantInput {
  name: string;
  slug: string;
  domain?: string;
  plan: PlatformPlan;
  featureFlags?: Partial<FeatureFlags>;
  minimal?: boolean;
  ownerName?: string;
  ownerEmail?: string;
  ownerPassword?: string;
  ownerPin?: string;
}

export async function createPlatformTenant(
  input: CreatePlatformTenantInput,
  deps?: {
    controlDb?: ControlPrismaClient;
    provisionDatabase?: (opts: {
      tenantName: string;
      slug: string;
      plan: PlatformPlan;
      featureFlags?: Partial<FeatureFlags>;
      minimal: boolean;
      ownerCredentials?: { name: string; email: string; password: string; pin: string };
    }) => Promise<string>;
  },
) {
  const env = loadEnv();
  const controlDb = deps?.controlDb ?? getControlDb();
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();

  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) {
    throw new ValidationError('Slug must be 2–41 lowercase letters, numbers, or hyphens.');
  }

  const normalizedDomain = input.domain?.trim()
    ? normalizePlatformHostname(input.domain)
    : undefined;

  let ownerCredentials:
    | { name: string; email: string; password: string; pin: string }
    | undefined;
  const hasAnyOwnerField = Boolean(
    input.ownerEmail?.trim() || input.ownerPassword?.trim() || input.ownerPin?.trim(),
  );

  if (hasAnyOwnerField) {
    if (!input.ownerEmail?.trim() || !input.ownerPassword || !input.ownerPin?.trim()) {
      throw new ValidationError(
        'Provide owner email, password (min 10 chars), and PIN (4–8 digits), or leave all blank in dev.',
      );
    }
    if (input.ownerPassword.length < 10) {
      throw new ValidationError('Owner password must be at least 10 characters.');
    }
    if (!/^\d{4,8}$/.test(input.ownerPin.trim())) {
      throw new ValidationError('Owner PIN must be 4 to 8 numeric digits.');
    }
    ownerCredentials = {
      name: input.ownerName?.trim() || `${name} Owner`,
      email: input.ownerEmail.trim().toLowerCase(),
      password: input.ownerPassword,
      pin: input.ownerPin.trim(),
    };
  } else if (env.NODE_ENV === 'production') {
    throw new ValidationError(
      'In production, initial Owner credentials (email, password, PIN) are required.',
    );
  }

  const existingSlug = await controlDb.tenant.findUnique({ where: { slug } });
  if (existingSlug) {
    throw new ConflictError(`A restaurant with slug "${slug}" already exists.`);
  }

  if (normalizedDomain) {
    const existingDomain = await controlDb.tenantDomain.findUnique({
      where: { hostname: normalizedDomain },
    });
    if (existingDomain) {
      throw new ConflictError(`Domain "${normalizedDomain}" is already assigned.`);
    }
  }

  const tenantUrl = deps?.provisionDatabase
    ? await deps.provisionDatabase({
        tenantName: name,
        slug,
        plan: input.plan,
        featureFlags: input.featureFlags,
        minimal: Boolean(input.minimal),
        ownerCredentials,
      })
    : await provisionDedicatedTenantPostgres({
        tenantName: name,
        slug,
        plan: input.plan,
        featureFlags: input.featureFlags,
        minimal: Boolean(input.minimal),
        ownerCredentials,
      });

  const encryptedUrl = encryptSecret(tenantUrl, env.TENANT_ENCRYPTION_KEY);
  const created = await controlDb.tenant.create({
    data: {
      name,
      slug,
      domain: normalizedDomain ?? null,
      databaseUrlEncrypted: encryptedUrl,
      plan: input.plan,
      status: 'ACTIVE',
      ...(normalizedDomain
        ? {
            domains: {
              create: {
                hostname: normalizedDomain,
                isPrimary: true,
                verifiedAt: new Date(),
              },
            },
          }
        : {}),
    },
    include: { domains: true },
  });

  return serializeTenantRow(created);
}

async function provisionDedicatedTenantPostgres(opts: {
  tenantName: string;
  slug: string;
  plan: PlatformPlan;
  featureFlags?: Partial<FeatureFlags>;
  minimal: boolean;
  ownerCredentials?: { name: string; email: string; password: string; pin: string };
}): Promise<string> {
  const env = loadEnv();
  const dbName = `restaurant_${opts.slug.replace(/-/g, '_')}`;
  if (!/^[a-z][a-z0-9_]*$/.test(dbName)) {
    throw new ValidationError(`Unsafe PostgreSQL database name "${dbName}"`);
  }

  const adminParsed = new URL(env.DEFAULT_TENANT_DATABASE_URL);
  adminParsed.pathname = '/postgres';
  const tenantParsed = new URL(env.DEFAULT_TENANT_DATABASE_URL);
  tenantParsed.pathname = `/${dbName}`;
  const tenantUrl = tenantParsed.toString();

  const pg = new Client({ connectionString: adminParsed.toString() });
  await pg.connect();
  try {
    const res = await pg.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (res.rowCount === 0) {
      await pg.query(`CREATE DATABASE ${dbName}`);
    }
  } finally {
    await pg.end();
  }

  const backendDir = resolveBackendRoot();
  const bin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  await execFileAsync(
    bin,
    ['exec', 'prisma', 'migrate', 'deploy', '--schema=prisma/tenant/schema.prisma'],
    {
      cwd: backendDir,
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        DEFAULT_TENANT_DATABASE_URL: tenantUrl,
      },
    },
  );

  const tenantDb = new TenantPrismaClient({
    datasources: { db: { url: tenantUrl } },
  });
  try {
    await seedTenantDatabase(tenantDb, {
      name: opts.tenantName,
      minimal: opts.minimal,
      force: true,
      databaseUrl: tenantUrl,
      skipDemoStaff: env.NODE_ENV === 'production' || Boolean(opts.ownerCredentials),
      ownerCredentials: opts.ownerCredentials,
    });
    const mergedFlags: FeatureFlags = {
      ...PLAN_FEATURE_PRESETS[opts.plan],
      ...(opts.featureFlags ?? {}),
    };
    await tenantDb.featureFlags.upsert({
      where: { id: 'default' },
      update: mergedFlags,
      create: { id: 'default', ...mergedFlags },
    });
  } finally {
    await tenantDb.$disconnect();
  }

  return tenantUrl;
}

export async function addPlatformTenantDomain(
  tenantId: string,
  rawHostname: string,
  isPrimary = false,
  controlDb: ControlPrismaClient = getControlDb(),
) {
  const hostname = normalizePlatformHostname(rawHostname);
  const existingTenant = await controlDb.tenant.findUnique({
    where: { id: tenantId },
    include: { domains: true },
  });
  if (!existingTenant) throw new NotFoundError('Tenant not found');

  const duplicate = await controlDb.tenantDomain.findUnique({ where: { hostname } });
  if (duplicate) {
    throw new ConflictError(`Hostname "${hostname}" is already mapped.`);
  }

  const makePrimary = isPrimary || existingTenant.domains.length === 0;
  await controlDb.$transaction(async (tx) => {
    if (makePrimary) {
      await tx.tenantDomain.updateMany({
        where: { tenantId },
        data: { isPrimary: false },
      });
      await tx.tenant.update({
        where: { id: tenantId },
        data: { domain: hostname },
      });
    }
    await tx.tenantDomain.create({
      data: {
        tenantId,
        hostname,
        isPrimary: makePrimary,
        verifiedAt: new Date(),
      },
    });
  });

  const refreshed = await controlDb.tenant.findUnique({
    where: { id: tenantId },
    include: { domains: true },
  });
  if (!refreshed) throw new NotFoundError('Tenant not found');
  return serializeTenantRow(refreshed);
}

export async function removePlatformTenantDomain(
  tenantId: string,
  domainId: string,
  controlDb: ControlPrismaClient = getControlDb(),
) {
  const domain = await controlDb.tenantDomain.findUnique({ where: { id: domainId } });
  if (!domain || domain.tenantId !== tenantId) {
    throw new NotFoundError('Domain mapping not found for this tenant');
  }

  await controlDb.$transaction(async (tx) => {
    await tx.tenantDomain.delete({ where: { id: domainId } });
    if (domain.isPrimary) {
      const next = await tx.tenantDomain.findFirst({
        where: { tenantId },
        orderBy: { createdAt: 'asc' },
      });
      await tx.tenant.update({
        where: { id: tenantId },
        data: { domain: next ? next.hostname : null },
      });
      if (next) {
        await tx.tenantDomain.update({
          where: { id: next.id },
          data: { isPrimary: true },
        });
      }
    }
  });

  const refreshed = await controlDb.tenant.findUnique({
    where: { id: tenantId },
    include: { domains: true },
  });
  if (!refreshed) throw new NotFoundError('Tenant not found');
  return serializeTenantRow(refreshed);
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

export async function listPlatformTenantOwners(
  tenantId: string,
  deps?: {
    controlDb?: ControlPrismaClient;
    getDb?: typeof getTenantDb;
  },
) {
  const controlDb = deps?.controlDb ?? getControlDb();
  const tenant = await controlDb.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new NotFoundError('Tenant not found');

  const db = (deps?.getDb ?? getTenantDb)(tenant as unknown as ResolvedTenant);
  const owners = await db.staffUser.findMany({
    where: { role: 'OWNER' },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      lastLoginAt: true,
    },
  });

  return {
    tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
    owners: owners.map((o) => ({
      id: o.id,
      name: o.name,
      email: o.email,
      active: o.active,
      lastLoginAt: o.lastLoginAt ? o.lastLoginAt.toISOString() : null,
    })),
  };
}

export async function resetPlatformTenantOwner(
  tenantId: string,
  input: {
    staffId?: string;
    mode: 'SEND_LINK' | 'SET_DIRECT';
    newPassword?: string;
    newPin?: string;
    requestOrigin?: string;
    actorEmail: string;
  },
  deps?: {
    controlDb?: ControlPrismaClient;
    getDb?: typeof getTenantDb;
  },
): Promise<{
  ok: true;
  mode: 'SEND_LINK' | 'SET_DIRECT';
  ownerEmail: string;
  updatedPassword?: boolean;
  updatedPin?: boolean;
  devResetUrl?: string;
}> {
  const controlDb = deps?.controlDb ?? getControlDb();
  const tenant = await controlDb.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new NotFoundError('Tenant not found');

  const db = (deps?.getDb ?? getTenantDb)(tenant as unknown as ResolvedTenant);
  let owner = input.staffId
    ? await db.staffUser.findUnique({ where: { id: input.staffId } })
    : await db.staffUser.findFirst({
        where: { role: 'OWNER', active: true },
        orderBy: { createdAt: 'asc' },
      });

  if (!owner && !input.staffId) {
    owner = await db.staffUser.findFirst({
      where: { role: 'OWNER' },
      orderBy: { createdAt: 'asc' },
    });
  }

  if (!owner || owner.role !== 'OWNER') {
    throw new NotFoundError('No restaurant owner account found for this tenant');
  }

  if (input.mode === 'SEND_LINK') {
    if (!owner.active) {
      await db.staffUser.update({
        where: { id: owner.id },
        data: { active: true },
      });
    }
    const res = await requestStaffPasswordReset(
      {
        tenant: tenant as unknown as ResolvedTenant,
        db,
        user: null,
        requestId: 'platform-owner-reset',
        ip: 'platform-admin',
      },
      { email: owner.email },
      input.requestOrigin,
    );
    await db.auditLog.create({
      data: {
        actorEmail: input.actorEmail,
        action: 'PLATFORM_OWNER_RESET_LINK_SENT',
        entityType: 'StaffUser',
        entityId: owner.id,
        details: { byPlatformAdmin: input.actorEmail, ownerEmail: owner.email },
      },
    });
    return {
      ok: true,
      mode: 'SEND_LINK',
      ownerEmail: owner.email,
      ...(res.devResetUrl ? { devResetUrl: res.devResetUrl } : {}),
    };
  }

  if (!input.newPassword && !input.newPin) {
    throw new ValidationError('Provide a new password, a new PIN, or both');
  }

  if (input.newPin) {
    await assertUniqueActivePin(db, input.newPin, owner.id);
  }

  const [nextPasswordHash, nextPinHash] = await Promise.all([
    input.newPassword ? hashSecret(input.newPassword) : Promise.resolve(undefined),
    input.newPin ? hashSecret(input.newPin) : Promise.resolve(undefined),
  ]);

  await db.$transaction([
    db.staffUser.update({
      where: { id: owner.id },
      data: {
        active: true,
        ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
        ...(nextPinHash ? { pinHash: nextPinHash } : {}),
        tokenVersion: { increment: 1 },
      },
    }),
    db.auditLog.create({
      data: {
        actorEmail: input.actorEmail,
        action: 'PLATFORM_OWNER_CREDENTIAL_RESET',
        entityType: 'StaffUser',
        entityId: owner.id,
        details: {
          byPlatformAdmin: input.actorEmail,
          ownerEmail: owner.email,
          updatedPassword: Boolean(nextPasswordHash),
          updatedPin: Boolean(nextPinHash),
        },
      },
    }),
  ]);

  return {
    ok: true,
    mode: 'SET_DIRECT',
    ownerEmail: owner.email,
    updatedPassword: Boolean(nextPasswordHash),
    updatedPin: Boolean(nextPinHash),
  };
}

export async function getPlatformTenantModules(
  tenantId: string,
  deps?: {
    controlDb?: ControlPrismaClient;
    getDb?: typeof getTenantDb;
  },
) {
  const controlDb = deps?.controlDb ?? getControlDb();
  const tenant = await controlDb.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new NotFoundError('Tenant not found');

  const plan = tenant.plan as PlatformPlan;
  const db = (deps?.getDb ?? getTenantDb)(tenant as unknown as ResolvedTenant);
  const row = await db.featureFlags.findUnique({ where: { id: 'default' } });

  return {
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      plan,
    },
    featureFlags: normalizeFeatureFlags(row as unknown as Record<string, unknown>, plan),
  };
}

export async function updatePlatformTenantModules(
  tenantId: string,
  patch: Partial<FeatureFlags>,
  actorEmail: string,
  deps?: {
    controlDb?: ControlPrismaClient;
    getDb?: typeof getTenantDb;
  },
) {
  const controlDb = deps?.controlDb ?? getControlDb();
  const tenant = await controlDb.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new NotFoundError('Tenant not found');

  const plan = tenant.plan as PlatformPlan;
  const db = (deps?.getDb ?? getTenantDb)(tenant as unknown as ResolvedTenant);
  const existing = await db.featureFlags.findUnique({ where: { id: 'default' } });
  const base = normalizeFeatureFlags(existing as unknown as Record<string, unknown>, plan);
  const nextFlags: FeatureFlags = FeatureFlagsSchema.parse({ ...base, ...patch });

  await db.$transaction([
    db.featureFlags.upsert({
      where: { id: 'default' },
      update: nextFlags,
      create: { id: 'default', ...nextFlags },
    }),
    db.auditLog.create({
      data: {
        actorEmail,
        action: 'PLATFORM_MODULES_UPDATED',
        entityType: 'FeatureFlags',
        entityId: 'default',
        details: {
          byPlatformAdmin: actorEmail,
          featureFlags: nextFlags,
        },
      },
    }),
  ]);

  return {
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      plan,
    },
    featureFlags: nextFlags,
  };
}
