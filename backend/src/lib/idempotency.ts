import type { FastifyReply } from 'fastify';
import { ConflictError } from './errors.js';
import type { RequestContext } from '../tenant/context.js';

const DEFAULT_TTL_MS = 24 * 60 * 60_000;

function parseRouteKey(routeKey: string): { method: string; path: string } {
  const idx = routeKey.indexOf(':');
  if (idx === -1) return { method: 'POST', path: routeKey };
  return {
    method: routeKey.slice(0, idx),
    path: routeKey.slice(idx + 1),
  };
}

export async function executeIdempotent<T>(
  ctx: RequestContext,
  idempotencyKey: string | undefined,
  routeKey: string,
  reply: FastifyReply,
  defaultStatusCode: number,
  fn: () => Promise<T>,
): Promise<T> {
  const trimmedKey = idempotencyKey?.trim();
  if (!trimmedKey || !ctx.db.idempotencyRecord?.findUnique) {
    const result = await fn();
    reply.status(defaultStatusCode);
    return result;
  }

  const { method, path } = parseRouteKey(routeKey);
  const scopedKey = `${ctx.tenant.id}:${routeKey}:${trimmedKey}`;
  const now = new Date();
  const existing = await ctx.db.idempotencyRecord.findUnique({
    where: { key: scopedKey },
  });

  if (existing && existing.expiresAt > now) {
    if (existing.method !== method || existing.path !== path) {
      throw new ConflictError('Idempotency key was already used for a different route');
    }
    reply.header('X-Idempotency-Replayed', 'true');
    reply.status(existing.statusCode);
    return existing.responseBody as T;
  }

  const result = await fn();
  const expiresAt = new Date(now.getTime() + DEFAULT_TTL_MS);

  await ctx.db.idempotencyRecord.upsert({
    where: { key: scopedKey },
    update: {
      method,
      path,
      statusCode: defaultStatusCode,
      responseBody: result as object,
      expiresAt,
    },
    create: {
      key: scopedKey,
      method,
      path,
      statusCode: defaultStatusCode,
      responseBody: result as object,
      expiresAt,
    },
  });

  reply.status(defaultStatusCode);
  return result;
}
