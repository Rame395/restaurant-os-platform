import { PrismaClient as ControlPrismaClient } from '../generated/control-client/index.js';
import { loadEnv } from '../config/env.js';

let controlClient: ControlPrismaClient | null = null;

/**
 * Control-plane Prisma client factory.
 * Restricted strictly to tenant resolution, control-plane management, and CLI scripts.
 */
export function getControlDb(): ControlPrismaClient {
  if (!controlClient) {
    const env = loadEnv();
    controlClient = new ControlPrismaClient({
      datasources: {
        db: { url: env.CONTROL_DATABASE_URL },
      },
    });
  }
  return controlClient;
}

export async function closeControlDb(): Promise<void> {
  if (controlClient) {
    await controlClient.$disconnect();
    controlClient = null;
  }
}
