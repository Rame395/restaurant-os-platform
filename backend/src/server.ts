import { loadEnv } from './config/env.js';
import { buildApp } from './app.js';
import { closeControlDb } from './tenant/control-db.js';
import { closeAllTenantDbs } from './tenant/db-factory.js';

async function start(): Promise<void> {
  const env = loadEnv();
  const app = await buildApp();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down backend server...');
    await app.close();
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
