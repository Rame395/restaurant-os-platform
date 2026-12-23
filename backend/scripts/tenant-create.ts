import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { loadEnv } from '../src/config/env.js';
import { encryptSecret } from '../src/lib/crypto.js';
import { PrismaClient as TenantPrismaClient } from '../src/generated/tenant-client/index.js';
import { closeControlDb, getControlDb } from '../src/tenant/control-db.js';
import { seedTenantDatabase } from '../prisma/tenant/seed.js';

interface CliArgs {
  name: string;
  slug: string;
  domain?: string;
  minimal: boolean;
  force: boolean;
  noDemoStaff: boolean;
  ownerName?: string;
  ownerEmail?: string;
  ownerPassword?: string;
  ownerPin?: string;
}

function parseArgs(argv: string[]): CliArgs {
  const getFlag = (flag: string): string | undefined => {
    const idx = argv.indexOf(flag);
    if (idx !== -1 && argv[idx + 1] && !argv[idx + 1]!.startsWith('--')) {
      return argv[idx + 1];
    }
    const eq = argv.find((a) => a.startsWith(`${flag}=`));
    return eq ? eq.slice(flag.length + 1) : undefined;
  };

  const name = getFlag('--name');
  const slug = getFlag('--slug')?.toLowerCase();
  const domain = getFlag('--domain')?.toLowerCase();
  const minimal = argv.includes('--minimal');
  const force = argv.includes('--force');
  const noDemoStaff = argv.includes('--no-demo-staff');
  const ownerName = getFlag('--owner-name');
  const ownerEmail = getFlag('--owner-email');
  const ownerPassword = getFlag('--owner-password');
  const ownerPin = getFlag('--owner-pin');

  if (!name || !slug) {
    throw new Error(
      'Usage: pnpm tenant:create -- --name "Restaurant Name" --slug restaurant-slug [--domain host] [--minimal] [--no-demo-staff] [--owner-email EMAIL --owner-password PASS --owner-pin PIN] [--force]',
    );
  }
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) {
    throw new Error('Slug must be 2-41 lowercase alphanumeric characters or hyphens.');
  }

  return {
    name,
    slug,
    domain,
    minimal,
    force,
    noDemoStaff,
    ownerName,
    ownerEmail,
    ownerPassword,
    ownerPin,
  };
}

function buildTenantDbUrl(baseUrl: string, dbName: string): { adminUrl: string; tenantUrl: string } {
  const adminParsed = new URL(baseUrl);
  adminParsed.pathname = '/postgres';

  const tenantParsed = new URL(baseUrl);
  tenantParsed.pathname = `/${dbName}`;

  return {
    adminUrl: adminParsed.toString(),
    tenantUrl: tenantParsed.toString(),
  };
}

async function ensureDatabaseExists(adminUrl: string, dbName: string): Promise<void> {
  if (!/^[a-z][a-z0-9_]*$/.test(dbName)) {
    throw new Error(`Unsafe PostgreSQL database name "${dbName}"`);
  }

  const pg = new Client({ connectionString: adminUrl });
  await pg.connect();
  try {
    const res = await pg.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (res.rowCount === 0) {
      await pg.query(`CREATE DATABASE ${dbName}`);
      console.log(`Created PostgreSQL database "${dbName}".`);
    } else {
      console.log(`PostgreSQL database "${dbName}" already exists.`);
    }
  } finally {
    await pg.end();
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const env = loadEnv();

  const requireExplicitOwner = env.NODE_ENV === 'production' || args.noDemoStaff;
  let ownerCredentials:
    | { name: string; email: string; password: string; pin: string }
    | undefined;

  if (args.ownerEmail || args.ownerPassword || args.ownerPin) {
    if (!args.ownerEmail || !args.ownerPassword || !args.ownerPin) {
      throw new Error(
        'When supplying owner credentials, --owner-email, --owner-password, and --owner-pin are all required.',
      );
    }
    if (args.ownerPassword.length < 10) {
      throw new Error('--owner-password must be at least 10 characters.');
    }
    if (!/^\d{4,8}$/.test(args.ownerPin)) {
      throw new Error('--owner-pin must be 4 to 8 numeric digits.');
    }
    ownerCredentials = {
      name: args.ownerName || `${args.name} Owner`,
      email: args.ownerEmail,
      password: args.ownerPassword,
      pin: args.ownerPin,
    };
  } else if (requireExplicitOwner) {
    throw new Error(
      'Refusing to seed demo staff PINs in production/--no-demo-staff mode. Pass --owner-email, --owner-password, and --owner-pin.',
    );
  }

  const controlDb = getControlDb();

  const existingTenant = await controlDb.tenant.findUnique({ where: { slug: args.slug } });
  if (existingTenant) {
    throw new Error(`Tenant with slug "${args.slug}" already exists in control database.`);
  }

  const dbName = `restaurant_${args.slug.replace(/-/g, '_')}`;
  const { adminUrl, tenantUrl } = buildTenantDbUrl(env.DEFAULT_TENANT_DATABASE_URL, dbName);

  await ensureDatabaseExists(adminUrl, dbName);

  const backendDir = resolve(import.meta.dirname, '..');
  const bin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  console.log(`Running tenant migrations for "${dbName}"...`);
  execFileSync(bin, ['exec', 'prisma', 'migrate', 'deploy', '--schema=prisma/tenant/schema.prisma'], {
    cwd: backendDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      DEFAULT_TENANT_DATABASE_URL: tenantUrl,
    },
  });

  const tenantDb = new TenantPrismaClient({
    datasources: { db: { url: tenantUrl } },
  });

  try {
    console.log(`Seeding tenant "${args.name}" (${args.slug})...`);
    await seedTenantDatabase(tenantDb, {
      name: args.name,
      minimal: args.minimal,
      force: args.force,
      databaseUrl: tenantUrl,
      skipDemoStaff: requireExplicitOwner,
      ownerCredentials,
    });
  } finally {
    await tenantDb.$disconnect();
  }

  const encryptedUrl = encryptSecret(tenantUrl, env.TENANT_ENCRYPTION_KEY);
  const created = await controlDb.tenant.create({
    data: {
      name: args.name,
      slug: args.slug,
      domain: args.domain ?? null,
      databaseUrlEncrypted: encryptedUrl,
      plan: 'PRO',
      status: 'ACTIVE',
      ...(args.domain
        ? {
            domains: {
              create: {
                hostname: args.domain,
                isPrimary: true,
                verifiedAt: new Date(),
              },
            },
          }
        : {}),
    },
  });

  console.log(`Provisioned tenant "${created.name}" (slug: ${created.slug}, id: ${created.id}).`);
  await closeControlDb();
}

main().catch(async (error) => {
  console.error('tenant:create failed:', error);
  await closeControlDb();
  process.exit(1);
});
