import cron, { type ScheduledTask } from 'node-cron';
import { withTenantAdvisoryLock } from '../lib/advisory-lock.js';
import { processNoShowsForTenant } from '../services/reservation.service.js';
import { getControlDb } from '../tenant/control-db.js';
import { getTenantDb } from '../tenant/db-factory.js';

export function startNoShowCronJob(): ScheduledTask {
  // Runs every 5 minutes to release overdue unseated reservations
  return cron.schedule('*/5 * * * *', async () => {
    try {
      const controlDb = getControlDb();
      const activeTenants = await controlDb.tenant.findMany({
        where: { status: 'ACTIVE' },
      });

      for (const tenant of activeTenants) {
        try {
          const db = getTenantDb(tenant);
          const count = await withTenantAdvisoryLock(db, `cron:no-show:${tenant.id}`, async () => {
            const noShowCount = await processNoShowsForTenant({
              tenant,
              db,
              user: null,
              requestId: 'cron-no-show',
              ip: '127.0.0.1',
            });
            const now = new Date();
            if (db.tableHold?.deleteMany) {
              await db.tableHold.deleteMany({ where: { expiresAt: { lt: now } } });
            }
            if (db.idempotencyRecord?.deleteMany) {
              await db.idempotencyRecord.deleteMany({ where: { expiresAt: { lt: now } } });
            }
            if (db.waitlistEntry?.updateMany) {
              await db.waitlistEntry.updateMany({
                where: { status: 'OFFERED', offerExpiresAt: { lt: now } },
                data: { status: 'EXPIRED' },
              });
            }
            return noShowCount;
          });
          if (count && count > 0) {
            console.info(
              JSON.stringify({
                event: 'no_show_auto_released',
                tenant: tenant.slug,
                count,
              }),
            );
          }
        } catch (err) {
          console.error(`No-show cron error for tenant "${tenant.slug}":`, err);
        }
      }
    } catch (err) {
      console.error('No-show cron failed to query control DB:', err);
    }
  });
}
