import { loadEnv } from './config/env.js';
import { buildApp } from './app.js';
import { startNoShowCronJob } from './jobs/no-show.job.js';
import { startRetentionCronJob } from './jobs/retention.job.js';
import { realtimeBus } from './realtime/hub.js';
import { closeControlDb } from './tenant/control-db.js';
import { closeAllTenantDbs } from './tenant/db-factory.js';

async function start(): Promise<void> {
  const env = loadEnv();
  if (env.REDIS_URL) {
    await realtimeBus.enableRedisBridge(env.REDIS_URL);
  }
  const app = await buildApp();
  const noShowTask = startNoShowCronJob();
  const retentionTask = startRetentionCronJob();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down backend server...');
    noShowTask.stop();
    retentionTask.stop();
    await app.close();
    await realtimeBus.close();
    await closeAllTenantDbs();
    await closeControlDb();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: env.PORT, host: env.HOST });
}

start().catch((error) => {
  console.error('Failed to start Shabankyo backend:', error);
  process.exit(1);
});
