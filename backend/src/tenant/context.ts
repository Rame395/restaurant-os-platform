import type { ApiKeyScope, AuthUser } from '@shabankyo/shared';
import type { PrismaClient as TenantPrismaClient } from '../generated/tenant-client/index.js';
import type { ResolvedTenant } from './db-factory.js';

export interface VerifiedApiKeyPrincipal {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  expiresAt: string | null;
}

export interface RequestContext {
  tenant: ResolvedTenant;
  db: TenantPrismaClient;
  user: AuthUser | null;
  apiKey?: VerifiedApiKeyPrincipal | null;
  requestId: string;
  ip: string;
}
