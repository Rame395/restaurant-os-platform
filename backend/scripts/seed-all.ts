import { loadEnv } from '../src/config/env.js';
import { PrismaClient as TenantPrismaClient } from '../src/generated/tenant-client/index.js';
import { closeControlDb, getControlDb } from '../src/tenant/control-db.js';
import { seedControlDatabase } from '../prisma/control/seed.js';
import { seedTenantDatabase } from '../prisma/tenant/seed.js';

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const env = loadEnv();
  const controlDb = getControlDb();

  console.log('Seeding control database...');
  await seedControlDatabase(controlDb, force);

  console.log(`Seeding tenant "${env.DEFAULT_TENANT_SLUG}" database...`);
  const tenantDb = new TenantPrismaClient({
    datasources: {
      db: { url: env.DEFAULT_TENANT_DATABASE_URL },
    },
  });

  try {
    await seedTenantDatabase(tenantDb, {
      name: 'Shabankyo',
      force,
      databaseUrl: env.DEFAULT_TENANT_DATABASE_URL,
    });
  } finally {
    await tenantDb.$disconnect();
    await closeControlDb();
  }

  console.log('Seed completed successfully.');
}

main().catch((error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
