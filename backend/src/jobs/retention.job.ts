import cron, { type ScheduledTask } from 'node-cron';
import { withTenantAdvisoryLock } from '../lib/advisory-lock.js';
import type { RequestContext } from '../tenant/context.js';
import { getControlDb } from '../tenant/control-db.js';
import { getTenantDb } from '../tenant/db-factory.js';

/**
 * Deletes expired contact enquiries, old terminal reservations, and expired
 * idempotency records according to `Settings.retentionDays` (UK GDPR storage limitation).
 */
export async function purgeExpiredRecordsForTenant(
  ctx: RequestContext,
  now = new Date(),
): Promise<{
  enquiriesDeleted: number;
  reservationsDeleted: number;
  idempotencyDeleted: number;
  resetTokensDeleted: number;
}> {
  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const retentionDays = settings?.retentionDays ?? 365;
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);

  const txOps: Array<PromiseLike<{ count: number }>> = [
    ctx.db.contactEnquiry.deleteMany({
      where: { createdAt: { lt: cutoff } },
    }),
    ctx.db.reservation.deleteMany({
      where: {
        slotStartAt: { lt: cutoff },
        status: { in: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] },
      },
    }),
  ];

  const hasIdem = Boolean(ctx.db.idempotencyRecord?.deleteMany);
  if (hasIdem) {
    txOps.push(
      ctx.db.idempotencyRecord.deleteMany({
        where: { expiresAt: { lt: now } },
      }),
    );
  }

  const hasResetTokens = Boolean(ctx.db.staffPasswordResetToken?.deleteMany);
  if (hasResetTokens) {
    txOps.push(
      ctx.db.staffPasswordResetToken.deleteMany({
        where: { expiresAt: { lt: now } },
      }),
    );
  }

  const results = await ctx.db.$transaction(txOps as never);
  let idx = 0;
  const enqRes = (results[idx++] as { count: number } | undefined) ?? { count: 0 };
  const resRes = (results[idx++] as { count: number } | undefined) ?? { count: 0 };
  const idemRes = hasIdem
    ? ((results[idx++] as { count: number } | undefined) ?? { count: 0 })
    : { count: 0 };
  const resetRes = hasResetTokens
    ? ((results[idx++] as { count: number } | undefined) ?? { count: 0 })
    : { count: 0 };

  if (enqRes.count > 0 || resRes.count > 0 || idemRes.count > 0 || resetRes.count > 0) {
    await ctx.db.auditLog.create({
      data: {
        action: 'RETENTION_CLEANUP_RUN',
        entityType: 'Settings',
        entityId: 'default',
        details: {
          retentionDays,
          enquiriesDeleted: enqRes.count,
          reservationsDeleted: resRes.count,
          idempotencyDeleted: idemRes.count,
          resetTokensDeleted: resetRes.count,
        },
      },
    });
  }

  return {
    enquiriesDeleted: enqRes.count,
    reservationsDeleted: resRes.count,
    idempotencyDeleted: idemRes.count,
    resetTokensDeleted: resetRes.count,
  };
}

export function startRetentionCronJob(): ScheduledTask {
  // Runs daily at 03:15 UTC
  return cron.schedule('15 3 * * *', async () => {
    try {
      const controlDb = getControlDb();
      const activeTenants = await controlDb.tenant.findMany({
        where: { status: 'ACTIVE' },
      });

      for (const tenant of activeTenants) {
        try {
          const db = getTenantDb(tenant);
          await withTenantAdvisoryLock(db, `cron:retention:${tenant.id}`, () =>
            purgeExpiredRecordsForTenant({
              tenant,
              db,
              user: null,
              requestId: 'cron-retention',
              ip: '127.0.0.1',
            }),
          );
        } catch (err) {
          console.error(`Retention cron error for tenant "${tenant.slug}":`, err);
        }
      }
    } catch (err) {
      console.error('Retention cron failed to query control DB:', err);
    }
  });
}
