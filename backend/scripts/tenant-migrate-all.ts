import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { loadEnv } from '../src/config/env.js';
import { decryptSecret } from '../src/lib/crypto.js';
import { closeControlDb, getControlDb } from '../src/tenant/control-db.js';

const backendDir = resolve(import.meta.dirname, '..');
const bin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

function runPrismaMigrate(schemaPath: string, extraEnv: Record<string, string>): void {
  execFileSync(bin, ['exec', 'prisma', 'migrate', 'deploy', `--schema=${schemaPath}`], {
    cwd: backendDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      ...extraEnv,
    },
  });
}

async function main(): Promise<void> {
  const env = loadEnv();

  console.log('1/2 Migrating control plane database...');
  runPrismaMigrate('prisma/control/schema.prisma', {
    CONTROL_DATABASE_URL: env.CONTROL_DATABASE_URL,
  });

  const controlDb = getControlDb();
  const tenants = await controlDb.tenant.findMany({
    where: { status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
  });

  if (tenants.length === 0) {
    console.log('No ACTIVE rows in control DB; migrating DEFAULT_TENANT_DATABASE_URL...');
    runPrismaMigrate('prisma/tenant/schema.prisma', {
      DEFAULT_TENANT_DATABASE_URL: env.DEFAULT_TENANT_DATABASE_URL,
    });
    await closeControlDb();
    return;
  }

  console.log(`2/2 Migrating ${tenants.length} active tenant database(s)...`);
  const failures: Array<{ slug: string; error: string }> = [];

  for (const tenant of tenants) {
    console.log(`\n-> Tenant "${tenant.slug}" (${tenant.name})`);
    try {
      const tenantUrl = decryptSecret(tenant.databaseUrlEncrypted, env.TENANT_ENCRYPTION_KEY);
      runPrismaMigrate('prisma/tenant/schema.prisma', {
        DEFAULT_TENANT_DATABASE_URL: tenantUrl,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`   FAILED for tenant "${tenant.slug}": ${msg}`);
      failures.push({ slug: tenant.slug, error: msg });
    }
  }

  await closeControlDb();

  if (failures.length > 0) {
    console.error(`\nMigration finished with ${failures.length} failure(s).`);
    process.exit(1);
  }

  console.log(`\nAll ${tenants.length} tenant database(s) migrated successfully.`);
}

main().catch(async (error) => {
  console.error('tenant:migrate:all failed:', error);
  await closeControlDb();
  process.exit(1);
});
