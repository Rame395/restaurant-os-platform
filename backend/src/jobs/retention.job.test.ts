import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import { purgeExpiredRecordsForTenant } from './retention.job.js';

describe('retention.job', () => {
  it('deletes expired enquiries, terminal reservations, and expired idempotency records', async () => {
    const deleteEnq = vi.fn().mockResolvedValue({ count: 3 });
    const deleteRes = vi.fn().mockResolvedValue({ count: 2 });
    const deleteIdem = vi.fn().mockResolvedValue({ count: 5 });
    const deleteReset = vi.fn().mockResolvedValue({ count: 4 });
    const auditCreate = vi.fn().mockResolvedValue({});

    const ctx = {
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
        settings: { findUnique: vi.fn().mockResolvedValue({ retentionDays: 180 }) },
        contactEnquiry: { deleteMany: deleteEnq },
        reservation: { deleteMany: deleteRes },
        idempotencyRecord: { deleteMany: deleteIdem },
        staffPasswordResetToken: { deleteMany: deleteReset },
        auditLog: { create: auditCreate },
        $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-ret',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const now = new Date('2026-12-22T03:15:00.000Z');
    const result = await purgeExpiredRecordsForTenant(ctx, now);

    expect(result).toEqual({
      enquiriesDeleted: 3,
      reservationsDeleted: 2,
      idempotencyDeleted: 5,
      resetTokensDeleted: 4,
    });
    expect(deleteIdem).toHaveBeenCalledWith({ where: { expiresAt: { lt: now } } });
    expect(deleteReset).toHaveBeenCalledWith({ where: { expiresAt: { lt: now } } });
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'RETENTION_CLEANUP_RUN',
        }),
      }),
    );
  });
});
