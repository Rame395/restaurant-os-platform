import 'dotenv/config';
import { PrismaClient as TenantPrismaClient } from '../src/generated/tenant-client/index.js';
import { loadEnv } from '../src/config/env.js';
import { decryptSecret } from '../src/lib/crypto.js';
import { assertUniqueActivePin, hashSecret } from '../src/services/auth.service.js';
import { closeControlDb, getControlDb } from '../src/tenant/control-db.js';

interface CliArgs {
  tenantSlug: string;
  email: string;
  password?: string;
  pin?: string;
  activate: boolean;
  platform: boolean;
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

  const env = loadEnv();
  const tenantSlug = (getFlag('--tenant') ?? env.DEFAULT_TENANT_SLUG).trim().toLowerCase();
  const email = getFlag('--email')?.trim().toLowerCase();
  const password = getFlag('--password');
  const pin = getFlag('--pin')?.trim();
  const activate = argv.includes('--activate');
  const platform = argv.includes('--platform');

  if (!email || !email.includes('@')) {
    throw new Error(
      'Usage: pnpm staff:reset-password -- [--tenant SLUG] --email EMAIL [--password PASS] [--pin PIN] [--activate] [--platform]',
    );
  }

  if (platform) {
    if (!password) {
      throw new Error('--password is required when using --platform.');
    }
    if (pin) {
      throw new Error('--pin does not apply to platform admins.');
    }
  } else if (!password && !pin) {
    throw new Error('Provide --password, --pin, or both.');
  }

  if (password && password.length < 8) {
    throw new Error('--password must be at least 8 characters.');
  }

  if (pin && !/^\d{4,8}$/.test(pin)) {
    throw new Error('--pin must be 4 to 8 numeric digits.');
  }

  return { tenantSlug, email, password, pin, activate, platform };
}

async function main() {
  const env = loadEnv();
  const args = parseArgs(process.argv.slice(2));
  const controlDb = getControlDb();

  try {
    if (args.platform) {
      const admin = await controlDb.platformAdmin.findUnique({
        where: { email: args.email },
      });
      if (!admin) {
        throw new Error(`No PlatformAdmin account found for "${args.email}".`);
      }

      const passwordHash = await hashSecret(args.password!);
      await controlDb.platformAdmin.update({
        where: { id: admin.id },
        data: {
          passwordHash,
          ...(args.activate ? { active: true } : {}),
        },
      });

      console.info(`Updated PlatformAdmin credentials for ${args.email}.`);
      return;
    }

    const tenant = await controlDb.tenant.findUnique({
      where: { slug: args.tenantSlug },
    });

    const dbUrl = tenant
      ? decryptSecret(tenant.databaseUrlEncrypted, env.TENANT_ENCRYPTION_KEY)
      : args.tenantSlug === env.DEFAULT_TENANT_SLUG
        ? env.DEFAULT_TENANT_DATABASE_URL
        : null;

    if (!dbUrl) {
      throw new Error(`Tenant "${args.tenantSlug}" was not found in control database.`);
    }

    const tenantDb = new TenantPrismaClient({
      datasources: { db: { url: dbUrl } },
    });

    try {
      const staff = await tenantDb.staffUser.findUnique({
        where: { email: args.email },
      });
      if (!staff) {
        throw new Error(
          `No StaffUser found with email "${args.email}" on tenant "${args.tenantSlug}".`,
        );
      }

      if (args.pin) {
        await assertUniqueActivePin(
          tenantDb as unknown as Parameters<typeof assertUniqueActivePin>[0],
          args.pin,
          staff.id,
        );
      }

      const [nextPasswordHash, nextPinHash] = await Promise.all([
        args.password ? hashSecret(args.password) : Promise.resolve(undefined),
        args.pin ? hashSecret(args.pin) : Promise.resolve(undefined),
      ]);

      await tenantDb.$transaction([
        tenantDb.staffUser.update({
          where: { id: staff.id },
          data: {
            ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
            ...(nextPinHash ? { pinHash: nextPinHash } : {}),
            ...(args.activate ? { active: true } : {}),
            tokenVersion: { increment: 1 },
          },
        }),
        tenantDb.auditLog.create({
          data: {
            actorId: staff.id,
            actorEmail: staff.email,
            action: 'CLI_STAFF_CREDENTIAL_RESET',
            entityType: 'StaffUser',
            entityId: staff.id,
            details: {
              tenantSlug: args.tenantSlug,
              updatedPassword: Boolean(nextPasswordHash),
              updatedPin: Boolean(nextPinHash),
              reactivated: args.activate,
            },
          },
        }),
      ]);

      console.info(
        `Updated credentials for ${staff.email} (${staff.role}) on tenant "${args.tenantSlug}" (previous sessions invalidated).`,
      );
    } finally {
      await tenantDb.$disconnect();
    }
  } finally {
    await closeControlDb();
  }
}

main().catch((err) => {
  console.error(
    'staff:reset-password failed:',
    err instanceof Error ? err.message : err,
  );
  process.exit(1);
});
