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

export interface TenantClientEntry {
  client: TenantPrismaClient;
  lastUsedAt: number;
}

export type TenantClientCreator = (connectionUrl: string) => TenantPrismaClient;

const tenantClients = new Map<string, TenantClientEntry>();
let sweepTimer: ReturnType<typeof setInterval> | null = null;

function ensureSweepTimer(idleTtlMs: number): void {
  if (sweepTimer) return;
  const intervalMs = Math.max(30_000, Math.min(idleTtlMs, 300_000));
  sweepTimer = setInterval(() => {
    void evictIdleTenantDbs();
  }, intervalMs);
  sweepTimer.unref();
}

function defaultClientCreator(connectionUrl: string): TenantPrismaClient {
  return new TenantPrismaClient({
    datasources: {
      db: { url: connectionUrl },
    },
  });
}

/**
 * Returns a cached PrismaClient dedicated to the given tenant's PostgreSQL database,
 * using an LRU + idle-TTL pool so connection count remains bounded under SaaS load.
 */
export function getTenantDb(
  tenant: ResolvedTenant,
  options?: {
    createClient?: TenantClientCreator;
    nowMs?: number;
    maxClients?: number;
    idleTtlMs?: number;
  },
): TenantPrismaClient {
  const env = loadEnv();
  const nowMs = options?.nowMs ?? Date.now();
  const maxClients = options?.maxClients ?? env.TENANT_DB_MAX_CLIENTS;
  const idleTtlMs = options?.idleTtlMs ?? env.TENANT_DB_IDLE_TTL_MS;

  ensureSweepTimer(idleTtlMs);

  const existing = tenantClients.get(tenant.id);
  if (existing) {
    // Refresh LRU order: delete and re-insert at the tail
    tenantClients.delete(tenant.id);
    existing.lastUsedAt = nowMs;
    tenantClients.set(tenant.id, existing);
    return existing.client;
  }

  // Evict least recently used entries if at capacity
  while (tenantClients.size >= maxClients) {
    const oldestKey = tenantClients.keys().next().value;
    if (!oldestKey) break;
    const evicted = tenantClients.get(oldestKey);
    tenantClients.delete(oldestKey);
    if (evicted) {
      void evicted.client.$disconnect().catch(() => {
        // Ignore disconnect error on eviction
      });
    }
  }

  const connectionUrl = decryptSecret(tenant.databaseUrlEncrypted, env.TENANT_ENCRYPTION_KEY);
  const client = (options?.createClient ?? defaultClientCreator)(connectionUrl);

  tenantClients.set(tenant.id, { client, lastUsedAt: nowMs });
  return client;
}

export async function evictIdleTenantDbs(nowMs = Date.now(), idleTtlMs?: number): Promise<number> {
  const ttl = idleTtlMs ?? loadEnv().TENANT_DB_IDLE_TTL_MS;
  const disconnects: Promise<unknown>[] = [];

  for (const [tenantId, entry] of tenantClients.entries()) {
    if (nowMs - entry.lastUsedAt >= ttl) {
      tenantClients.delete(tenantId);
      disconnects.push(entry.client.$disconnect().catch(() => undefined));
    }
  }

  await Promise.allSettled(disconnects);
  return disconnects.length;
}

export function getTenantPoolStats(): { size: number; tenantIds: string[] } {
  return {
    size: tenantClients.size,
    tenantIds: Array.from(tenantClients.keys()),
  };
}

export async function evictTenantDb(tenantId: string): Promise<void> {
  const entry = tenantClients.get(tenantId);
  if (!entry) return;
  tenantClients.delete(tenantId);
  await entry.client.$disconnect().catch(() => undefined);
}

export async function closeAllTenantDbs(): Promise<void> {
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
  const disconnects = Array.from(tenantClients.values()).map((entry) => entry.client.$disconnect());
  await Promise.allSettled(disconnects);
  tenantClients.clear();
}
