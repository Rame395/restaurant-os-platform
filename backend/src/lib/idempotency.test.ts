import { describe, expect, it, vi } from 'vitest';
import type { FastifyReply } from 'fastify';
import type { RequestContext } from '../tenant/context.js';
import { executeIdempotent } from './idempotency.js';

function fakeReply() {
  const headers = new Map<string, string>();
  let code = 200;
  return {
    reply: {
      status(c: number) {
        code = c;
        return this;
      },
      header(k: string, v: string) {
        headers.set(k, v);
        return this;
      },
    } as unknown as FastifyReply,
    getStatus: () => code,
    getHeader: (k: string) => headers.get(k),
  };
}

describe('executeIdempotent', () => {
  it('executes handler once, stores record, and replays cached response on duplicate key', async () => {
    const store = new Map<
      string,
      {
        key: string;
        method: string;
        path: string;
        statusCode: number;
        responseBody: unknown;
        expiresAt: Date;
      }
    >();

    const ctx = {
      tenant: { id: 'tenant-1' },
      db: {
        idempotencyRecord: {
          findUnique: vi.fn(async ({ where }: { where: { key: string } }) => store.get(where.key) ?? null),
          upsert: vi.fn(
            async ({
              where,
              create,
            }: {
              where: { key: string };
              create: {
                key: string;
                method: string;
                path: string;
                statusCode: number;
                responseBody: unknown;
                expiresAt: Date;
              };
            }) => {
              store.set(where.key, create);
              return create;
            },
          ),
        },
      },
    } as unknown as RequestContext;

    const handler = vi.fn(async () => ({ id: 'ord-99', orderNumber: 1099 }));

    const r1 = fakeReply();
    const res1 = await executeIdempotent(ctx, 'key-abc', 'POST:/api/v1/pos/orders', r1.reply, 201, handler);
    expect(res1).toEqual({ id: 'ord-99', orderNumber: 1099 });
    expect(r1.getStatus()).toBe(201);
    expect(r1.getHeader('X-Idempotency-Replayed')).toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(1);

    const r2 = fakeReply();
    const res2 = await executeIdempotent(ctx, 'key-abc', 'POST:/api/v1/pos/orders', r2.reply, 201, handler);
    expect(res2).toEqual({ id: 'ord-99', orderNumber: 1099 });
    expect(r2.getStatus()).toBe(201);
    expect(r2.getHeader('X-Idempotency-Replayed')).toBe('true');
    // Handler is NOT called again!
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
