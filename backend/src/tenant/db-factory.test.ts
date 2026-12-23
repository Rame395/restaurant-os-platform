import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import { encryptSecret } from '../lib/crypto.js';
import {
  closeAllTenantDbs,
  evictIdleTenantDbs,
  getTenantDb,
  getTenantPoolStats,
  type ResolvedTenant,
} from './db-factory.js';

const KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function makeTenant(id: string): ResolvedTenant {
  return {
    id,
    name: `Tenant ${id}`,
    slug: `tenant-${id}`,
    domain: null,
    plan: 'PRO',
    status: 'ACTIVE',
    databaseUrlEncrypted: encryptSecret(`postgresql://u:p@localhost:5432/db_${id}`, KEY),
  };
}

describe('db-factory LRU tenant pool', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY = KEY;
    resetEnvCacheForTest();
  });

  afterEach(async () => {
    await closeAllTenantDbs();
  });

  it('evicts least recently used tenant client at capacity and disconnects idle clients', async () => {
    const disconnects: string[] = [];
    const createClient = (url: string) =>
      ({
        url,
        $disconnect: vi.fn(async () => {
          disconnects.push(url);
        }),
      }) as unknown as ReturnType<typeof getTenantDb>;

    const t1 = makeTenant('1');
    const t2 = makeTenant('2');
    const t3 = makeTenant('3');

    getTenantDb(t1, { createClient, maxClients: 2, nowMs: 1000 });
    getTenantDb(t2, { createClient, maxClients: 2, nowMs: 2000 });
    // Touch t1 again so t2 becomes least recently used
    getTenantDb(t1, { createClient, maxClients: 2, nowMs: 3000 });

    // Adding t3 with maxClients=2 should evict t2
    getTenantDb(t3, { createClient, maxClients: 2, nowMs: 4000 });

    expect(getTenantPoolStats().tenantIds).toEqual(['1', '3']);
    expect(disconnects).toContain('postgresql://u:p@localhost:5432/db_2');

    // Idle eviction at nowMs=93_500 with 90_000ms TTL removes t1 (lastUsed=3000) and keeps t3 (lastUsed=4000)
    const evicted = await evictIdleTenantDbs(93_500, 90_000);
    expect(evicted).toBe(1);
    expect(getTenantPoolStats().tenantIds).toEqual(['3']);
  });
});
