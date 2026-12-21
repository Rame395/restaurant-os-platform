import type { AuthUser } from '@shabankyo/shared';
import type { PrismaClient as TenantPrismaClient } from '../generated/tenant-client/index.js';
import type { ResolvedTenant } from './db-factory.js';

export interface RequestContext {
  tenant: ResolvedTenant;
  db: TenantPrismaClient;
  user: AuthUser | null;
  requestId: string;
  ip: string;
}
