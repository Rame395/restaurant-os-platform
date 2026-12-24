import type { PrismaClient as ControlPrismaClient } from '../../src/generated/control-client/index.js';
import { loadEnv } from '../../src/config/env.js';
import { encryptSecret } from '../../src/lib/crypto.js';
import { assertSafeToSeed } from '../../src/lib/safety.js';
import { hashSecret } from '../../src/services/auth.service.js';

export async function seedControlDatabase(
  controlDb: ControlPrismaClient,
  force = false,
): Promise<void> {
  const env = loadEnv();
  assertSafeToSeed(env.CONTROL_DATABASE_URL, force);

  const encryptedUrl = encryptSecret(env.DEFAULT_TENANT_DATABASE_URL, env.TENANT_ENCRYPTION_KEY);

  await controlDb.tenant.upsert({
    where: { slug: env.DEFAULT_TENANT_SLUG },
    update: {
      databaseUrlEncrypted: encryptedUrl,
      status: 'ACTIVE',
    },
    create: {
      name: 'Shabankyo',
      slug: env.DEFAULT_TENANT_SLUG,
      databaseUrlEncrypted: encryptedUrl,
      plan: 'PRO',
      status: 'ACTIVE',
    },
  });

  const adminPasswordHash = await hashSecret('platform-admin-dev');
  await controlDb.platformAdmin.upsert({
    where: { email: 'platform@shabankyo.local' },
    update: {
      name: 'Platform Super-Admin',
      active: true,
    },
    create: {
      email: 'platform@shabankyo.local',
      name: 'Platform Super-Admin',
      passwordHash: adminPasswordHash,
      active: true,
    },
  });
}
