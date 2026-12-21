import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const backendDir = resolve(import.meta.dirname, '..');

function runPrisma(args: string[]): void {
  const npxBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  execFileSync(npxBin, ['exec', 'prisma', ...args], {
    cwd: backendDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

runPrisma(['generate', '--schema=prisma/control/schema.prisma']);
runPrisma(['generate', '--schema=prisma/tenant/schema.prisma']);
