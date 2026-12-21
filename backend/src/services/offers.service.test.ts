import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import { validatePromo } from './offers.service.js';

function makeCtx(promoRecord: unknown): RequestContext {
  return {
    tenant: {
      id: 't1',
      name: 'Shabankyo',
      slug: 'shabankyo',
      domain: null,
      plan: 'PRO',
      status: 'ACTIVE',
      databaseUrlEncrypted: 'unused',
    },
    db: {
      promo: {
        findUnique: vi.fn().mockResolvedValue(promoRecord),
      },
    } as unknown as RequestContext['db'],
    user: null,
    requestId: 'req-1',
    ip: '127.0.0.1',
  };
}

describe('offers.service validatePromo', () => {
  it('validates active promo codes case-insensitively', async () => {
    const ctx = makeCtx({
      code: 'SHABANKYO10',
      description: '10% off',
      percentOff: 10,
      amountOffMinor: null,
      minOrderMinor: null,
      active: true,
      startsAt: null,
      endsAt: null,
    });

    const res = await validatePromo(ctx, { code: ' shabankyo10 ', subtotalMinor: 2000 });
    expect(res.valid).toBe(true);
    expect(res.percentOff).toBe(10);
  });

  it('rejects unknown or expired promos', async () => {
    const unknownRes = await validatePromo(makeCtx(null), { code: 'NOPE' });
    expect(unknownRes.valid).toBe(false);

    const expiredRes = await validatePromo(
      makeCtx({
        code: 'OLD',
        description: 'Expired',
        percentOff: 10,
        amountOffMinor: null,
        minOrderMinor: null,
        active: true,
        startsAt: null,
        endsAt: new Date(Date.now() - 86400_000),
      }),
      { code: 'OLD' },
    );
    expect(expiredRes.valid).toBe(false);
  });
});
