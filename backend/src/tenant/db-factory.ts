import { PrismaClient as TenantPrismaClient } from '../generated/tenant-client/index.js';
import { loadEnv } from '../config/env.js';
import { decryptSecret } from '../lib/crypto.js';

export interface ResolvedTenant {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  plan: string;
  status: string;
  databaseUrlEncrypted: string;
}

const tenantClients = new Map<string, TenantPrismaClient>();

/**
 * Returns a cached PrismaClient dedicated to the given tenant's PostgreSQL database.
 */
export function getTenantDb(tenant: ResolvedTenant): TenantPrismaClient {
  const existing = tenantClients.get(tenant.id);
  if (existing) return existing;

  const env = loadEnv();
  const connectionUrl = decryptSecret(tenant.databaseUrlEncrypted, env.TENANT_ENCRYPTION_KEY);

  const client = new TenantPrismaClient({
    datasources: {
      db: { url: connectionUrl },
    },
  });

  tenantClients.set(tenant.id, client);
  return client;
}

export async function closeAllTenantDbs(): Promise<void> {
  const disconnects = Array.from(tenantClients.values()).map((client) => client.$disconnect());
  await Promise.allSettled(disconnects);
  tenantClients.clear();
}
