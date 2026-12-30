import { createHash, randomBytes } from 'node:crypto';
import {
  ApiKeyListResponseSchema,
  ApiKeyScopeSchema,
  ApiKeyViewSchema,
  CreateApiKeyResponseSchema,
  type ApiKeyListResponse,
  type ApiKeyScope,
  type ApiKeyView,
  type CreateApiKeyRequest,
  type CreateApiKeyResponse,
} from '@shabankyo/shared';
import { NotFoundError, UnauthorizedError } from '../lib/errors.js';
import type { RequestContext, VerifiedApiKeyPrincipal } from '../tenant/context.js';

export const API_KEY_PREFIX = 'sbk_live_';

export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}

export function generateRawApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const shortId = randomBytes(4).toString('hex');
  const secret = randomBytes(24).toString('hex');
  const rawKey = `${API_KEY_PREFIX}${shortId}_${secret}`;
  const keyPrefix = rawKey.slice(0, 17); // e.g. sbk_live_a1b2c3d4
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

function parseScopes(raw: string[]): ApiKeyScope[] {
  const valid: ApiKeyScope[] = [];
  for (const s of raw) {
    const parsed = ApiKeyScopeSchema.safeParse(s);
    if (parsed.success && !valid.includes(parsed.data)) {
      valid.push(parsed.data);
    }
  }
  return valid;
}

function serializeApiKeyRow(row: {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  active: boolean;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  lastUsedIp: string | null;
  createdByName: string | null;
  createdAt: Date;
}): ApiKeyView {
  return ApiKeyViewSchema.parse({
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    scopes: parseScopes(row.scopes),
    active: row.active,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    lastUsedIp: row.lastUsedIp,
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
  });
}

export async function listApiKeys(ctx: RequestContext): Promise<ApiKeyListResponse> {
  const rows = await ctx.db.apiKey.findMany({
    orderBy: { createdAt: 'desc' },
  });
  return ApiKeyListResponseSchema.parse({
    keys: rows.map(serializeApiKeyRow),
  });
}

export async function createApiKey(
  ctx: RequestContext,
  input: CreateApiKeyRequest,
): Promise<CreateApiKeyResponse> {
  const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
  const expiresAt =
    input.expiresInDays != null
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

  const created = await ctx.db.$transaction(async (tx) => {
    const row = await tx.apiKey.create({
      data: {
        name: input.name,
        keyPrefix,
        keyHash,
        scopes: input.scopes,
        active: true,
        expiresAt,
        createdById: ctx.user?.id ?? null,
        createdByName: ctx.user?.name ?? null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'API_KEY_CREATED',
        entityType: 'ApiKey',
        entityId: row.id,
        ip: ctx.ip,
        details: {
          name: row.name,
          keyPrefix: row.keyPrefix,
          scopes: input.scopes,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        },
      },
    });
    return row;
  });

  return CreateApiKeyResponseSchema.parse({
    apiKey: serializeApiKeyRow(created),
    rawKey,
  });
}

export async function rotateApiKey(
  ctx: RequestContext,
  keyId: string,
): Promise<CreateApiKeyResponse> {
  const existing = await ctx.db.apiKey.findUnique({ where: { id: keyId } });
  if (!existing) throw new NotFoundError('API key not found');

  const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
  const now = new Date();
  const nextExpiresAt =
    existing.expiresAt && existing.expiresAt.getTime() > now.getTime()
      ? existing.expiresAt
      : null;

  const created = await ctx.db.$transaction(async (tx) => {
    await tx.apiKey.update({
      where: { id: keyId },
      data: { active: false },
    });
    const row = await tx.apiKey.create({
      data: {
        name: existing.name,
        keyPrefix,
        keyHash,
        scopes: existing.scopes,
        active: true,
        expiresAt: nextExpiresAt,
        createdById: ctx.user?.id ?? null,
        createdByName: ctx.user?.name ?? null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'API_KEY_ROTATED',
        entityType: 'ApiKey',
        entityId: row.id,
        ip: ctx.ip,
        details: {
          rotatedFromId: existing.id,
          name: row.name,
          newKeyPrefix: row.keyPrefix,
        },
      },
    });
    return row;
  });

  return CreateApiKeyResponseSchema.parse({
    apiKey: serializeApiKeyRow(created),
    rawKey,
  });
}

export async function revokeApiKey(ctx: RequestContext, keyId: string): Promise<void> {
  const existing = await ctx.db.apiKey.findUnique({ where: { id: keyId } });
  if (!existing) throw new NotFoundError('API key not found');

  await ctx.db.$transaction([
    ctx.db.apiKey.update({
      where: { id: keyId },
      data: { active: false },
    }),
    ctx.db.auditLog.create({
      data: {
        actorId: ctx.user?.id ?? null,
        actorEmail: ctx.user?.email ?? null,
        action: 'API_KEY_REVOKED',
        entityType: 'ApiKey',
        entityId: keyId,
        ip: ctx.ip,
        details: { name: existing.name, keyPrefix: existing.keyPrefix },
      },
    }),
  ]);
}

export async function verifyApiKey(
  ctx: RequestContext,
  rawKey: string | undefined,
  now = new Date(),
): Promise<VerifiedApiKeyPrincipal> {
  const trimmed = rawKey?.trim() ?? '';
  if (!trimmed.startsWith(API_KEY_PREFIX) || trimmed.length < 24) {
    throw new UnauthorizedError('Invalid, expired, or revoked API key');
  }

  const keyHash = hashApiKey(trimmed);
  const record = await ctx.db.apiKey.findUnique({
    where: { keyHash },
  });

  if (
    !record ||
    !record.active ||
    (record.expiresAt && record.expiresAt.getTime() <= now.getTime())
  ) {
    throw new UnauthorizedError('Invalid, expired, or revoked API key');
  }

  if (!record.lastUsedAt || now.getTime() - record.lastUsedAt.getTime() > 60_000) {
    await ctx.db.apiKey
      .update({
        where: { id: record.id },
        data: { lastUsedAt: now, lastUsedIp: ctx.ip || null },
      })
      .catch(() => {
        // Non-blocking usage telemetry update
      });
  }

  return {
    id: record.id,
    name: record.name,
    keyPrefix: record.keyPrefix,
    scopes: parseScopes(record.scopes),
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
  };
}
