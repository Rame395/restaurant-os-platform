import 'dotenv/config';
import { PrismaClient as ControlPrismaClient } from '../src/generated/control-client/index.js';
import { PrismaClient as TenantPrismaClient } from '../src/generated/tenant-client/index.js';
import { loadEnv } from '../src/config/env.js';
import { encryptSecret } from '../src/lib/crypto.js';
import { hashSecret } from '../src/services/auth.service.js';

const WEAK_PASSWORDS = new Set([
  'platform-admin-dev',
  'owner-dev-pass',
  'password123',
  'changeme1234',
]);
const WEAK_PINS = new Set(['0000', '1111', '1234', '2222', '3333', '4444']);

function requireStrongEnv(name: string, validator?: (v: string) => string | null): string {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  const err = validator?.(val);
  if (err) {
    throw new Error(`Invalid ${name}: ${err}`);
  }
  return val;
}

async function main() {
  const env = loadEnv();

  const platformEmail = requireStrongEnv('PLATFORM_ADMIN_EMAIL', (v) =>
    v.includes('@') ? null : 'Must be a valid email address',
  ).toLowerCase();
  const platformName = process.env.PLATFORM_ADMIN_NAME?.trim() || 'Platform Administrator';
  const platformPassword = requireStrongEnv('PLATFORM_ADMIN_PASSWORD', (v) => {
    if (v.length < 12) return 'Must be at least 12 characters';
    if (WEAK_PASSWORDS.has(v)) return 'Cannot use a known development password';
    return null;
  });

  const ownerEmail = requireStrongEnv('OWNER_EMAIL', (v) =>
    v.includes('@') ? null : 'Must be a valid email address',
  ).toLowerCase();
  const ownerName = process.env.OWNER_NAME?.trim() || 'Restaurant Owner';
  const ownerPassword = requireStrongEnv('OWNER_PASSWORD', (v) => {
    if (v.length < 12) return 'Must be at least 12 characters';
    if (WEAK_PASSWORDS.has(v)) return 'Cannot use a known development password';
    return null;
  });
  const ownerPin = requireStrongEnv('OWNER_PIN', (v) => {
    if (!/^\d{4,8}$/.test(v)) return 'Must be 4 to 8 numeric digits';
    if (WEAK_PINS.has(v)) return 'Cannot use a predictable default PIN';
    return null;
  });

  const tenantName = process.env.DEFAULT_TENANT_NAME?.trim() || 'Shabankyo';
  const tenantDomain = process.env.DEFAULT_TENANT_DOMAIN?.trim().toLowerCase() || null;

  const controlDb = new ControlPrismaClient();
  const tenantDb = new TenantPrismaClient({
    datasources: { db: { url: env.DEFAULT_TENANT_DATABASE_URL } },
  });

  try {
    const encryptedUrl = encryptSecret(env.DEFAULT_TENANT_DATABASE_URL, env.TENANT_ENCRYPTION_KEY);

    const tenant = await controlDb.tenant.upsert({
      where: { slug: env.DEFAULT_TENANT_SLUG },
      update: {
        name: tenantName,
        domain: tenantDomain,
        databaseUrlEncrypted: encryptedUrl,
        status: 'ACTIVE',
      },
      create: {
        name: tenantName,
        slug: env.DEFAULT_TENANT_SLUG,
        domain: tenantDomain,
        databaseUrlEncrypted: encryptedUrl,
        plan: 'PRO',
        status: 'ACTIVE',
      },
    });

    if (tenantDomain) {
      await controlDb.tenantDomain.upsert({
        where: { hostname: tenantDomain },
        update: { tenantId: tenant.id, isPrimary: true },
        create: { hostname: tenantDomain, tenantId: tenant.id, isPrimary: true },
      });
    }

    const platformHash = await hashSecret(platformPassword);
    await controlDb.platformAdmin.upsert({
      where: { email: platformEmail },
      update: { name: platformName, passwordHash: platformHash, active: true },
      create: {
        email: platformEmail,
        name: platformName,
        passwordHash: platformHash,
        active: true,
      },
    });

    const [ownerPassHash, ownerPinHash] = await Promise.all([
      hashSecret(ownerPassword),
      hashSecret(ownerPin),
    ]);

    await tenantDb.staffUser.upsert({
      where: { email: ownerEmail },
      update: {
        name: ownerName,
        role: 'OWNER',
        passwordHash: ownerPassHash,
        pinHash: ownerPinHash,
        active: true,
        tokenVersion: { increment: 1 },
      },
      create: {
        email: ownerEmail,
        name: ownerName,
        role: 'OWNER',
        passwordHash: ownerPassHash,
        pinHash: ownerPinHash,
        active: true,
      },
    });

    console.info(
      `Production bootstrap complete:\n` +
        `  - Tenant registered: ${tenant.slug} (${tenant.name})\n` +
        `  - Platform admin upserted: ${platformEmail}\n` +
        `  - Tenant owner upserted: ${ownerEmail}`,
    );
  } finally {
    await Promise.allSettled([controlDb.$disconnect(), tenantDb.$disconnect()]);
  }
}

main().catch((err) => {
  console.error('Production bootstrap failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
