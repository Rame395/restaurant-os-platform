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
          const count = await withTenantAdvisoryLock(db, `cron:no-show:${tenant.id}`, () =>
            processNoShowsForTenant({
              tenant,
              db,
              user: null,
              requestId: 'cron-no-show',
              ip: '127.0.0.1',
            }),
          );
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
