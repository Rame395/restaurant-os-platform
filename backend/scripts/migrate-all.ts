import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { loadEnv } from '../src/config/env.js';

const env = loadEnv();
const backendDir = resolve(import.meta.dirname, '..');

function runPrisma(args: string[]): void {
  const bin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  execFileSync(bin, ['exec', 'prisma', ...args], {
    cwd: backendDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      CONTROL_DATABASE_URL: env.CONTROL_DATABASE_URL,
      DEFAULT_TENANT_DATABASE_URL: env.DEFAULT_TENANT_DATABASE_URL,
    },
  });
}

console.log('Applying control database migrations...');
runPrisma(['migrate', 'deploy', '--schema=prisma/control/schema.prisma']);

console.log('Applying default tenant database migrations...');
runPrisma(['migrate', 'deploy', '--schema=prisma/tenant/schema.prisma']);

console.log('All migrations applied successfully.');
