import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const BACKEND_PORT = '4010';
const FRONTEND_PORT = '3010';
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const FRONTEND_URL = `http://127.0.0.1:${FRONTEND_PORT}`;

function readEnvValue(name) {
  if (process.env[name]) return process.env[name];
  const envFile = path.join(ROOT_DIR, 'backend', '.env');
  if (!fs.existsSync(envFile)) return '';
  const content = fs.readFileSync(envFile, 'utf8');
  const m = content.match(new RegExp(`^${name}="?([^"\\r\\n]+)"?`, 'm'));
  return m ? m[1] : '';
}

function readDbTargetFromEnv() {
  const dbUrl = readEnvValue('CONTROL_DATABASE_URL');
  try {
    const u = new URL(dbUrl || 'postgresql://localhost:5433/restaurant_control');
    return {
      host: u.hostname || '127.0.0.1',
      port: Number(u.port || 5433),
    };
  } catch {
    return { host: '127.0.0.1', port: 5433 };
  }
}

async function resetTransientE2eState() {
  const tenantUrl = readEnvValue('DEFAULT_TENANT_DATABASE_URL');
  if (!tenantUrl) return;
  const parsed = new URL(tenantUrl);
  if (!['localhost', '127.0.0.1'].includes(parsed.hostname)) return;

  const clientPath = pathToFileURL(
    path.join(ROOT_DIR, 'backend', 'src', 'generated', 'tenant-client', 'index.js'),
  ).href;
  const { PrismaClient } = await import(clientPath);
  const db = new PrismaClient({ datasources: { db: { url: tenantUrl } } });
  const now = new Date();
  try {
    await db.tableHold.deleteMany({});
    await db.order.updateMany({
      where: { status: { in: ['RECEIVED', 'PREPARING', 'READY', 'SERVED'] } },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    await db.tableSession.updateMany({
      where: { status: 'OPEN' },
      data: { status: 'CLOSED', closedAt: now },
    });
    await db.reservation.updateMany({
      where: { status: { in: ['CONFIRMED', 'SEATED'] } },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    await db.diningTable.updateMany({ data: { status: 'AVAILABLE' } });
    await db.serviceCall.updateMany({
      where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      data: { status: 'RESOLVED', resolvedAt: now },
    });
    await db.featureFlags.upsert({
      where: { id: 'default' },
      update: {
        publicSite: true,
        kds: true,
        waiterPad: true,
        printStation: true,
        hallScreen: true,
        onlineOrdering: true,
        reservations: true,
        offers: true,
        story: true,
        floor360: true,
        guestHub: true,
        serviceCalls: true,
      },
      create: {
        id: 'default',
        publicSite: true,
        kds: true,
        waiterPad: true,
        printStation: true,
        hallScreen: true,
        onlineOrdering: true,
        reservations: true,
        offers: true,
        story: true,
        stripe: false,
        threeHero: false,
        floor360: true,
        guestHub: true,
        serviceCalls: true,
      },
    });
  } finally {
    await db.$disconnect();
  }
}

function checkTcpOpen(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host, port });
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.once('timeout', () => {
      sock.destroy();
      resolve(false);
    });
    sock.once('error', () => {
      sock.destroy();
      resolve(false);
    });
  });
}

async function waitForHttp(url, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function terminateTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore already exited
    }
  }
}

async function main() {
  const db = readDbTargetFromEnv();
  const dbUp = await checkTcpOpen(db.host, db.port);
  if (!dbUp) {
    console.error(
      `\nERROR: PostgreSQL is not reachable at ${db.host}:${db.port}.\nStart Docker Desktop and run:\n  docker compose up -d --wait\n  pnpm tenant:migrate:all\n  pnpm db:seed\n`,
    );
    process.exit(1);
  }

  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  let backendProc = null;
  let frontendProc = null;

  try {
    console.log('Resetting transient E2E orders, holds, sessions, and table states...');
    await resetTransientE2eState();
    console.log(`Starting isolated backend on ${BACKEND_URL}...`);
    backendProc = spawn(
      pnpmCmd,
      ['--filter', '@shabankyo/backend', 'exec', 'tsx', 'src/server.ts'],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          HOST: '127.0.0.1',
          PORT: BACKEND_PORT,
          CORS_ORIGIN: `${FRONTEND_URL},http://localhost:${FRONTEND_PORT}`,
        },
        stdio: 'inherit',
        shell: process.platform === 'win32',
      },
    );
    await waitForHttp(`${BACKEND_URL}/api/v1/health`, 45_000);

    console.log(`Starting isolated frontend on ${FRONTEND_URL}...`);
    frontendProc = spawn(
      pnpmCmd,
      ['--filter', '@shabankyo/frontend', 'exec', 'next', 'dev', '--hostname', '127.0.0.1', '--port', FRONTEND_PORT],
      {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          NEXT_DIST_DIR: '.next-e2e',
          NEXT_PUBLIC_API_URL: BACKEND_URL,
          INTERNAL_API_URL: BACKEND_URL,
        },
        stdio: 'inherit',
        shell: process.platform === 'win32',
      },
    );
    await waitForHttp(FRONTEND_URL, 90_000);

    console.log('Running Playwright E2E suite...');
    const exitCode = await new Promise((resolve) => {
      const pw = spawn(pnpmCmd, ['exec', 'playwright', 'test'], {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          E2E_BASE_URL: FRONTEND_URL,
          E2E_API_URL: BACKEND_URL,
        },
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });
      pw.on('exit', (code) => resolve(code ?? 1));
    });

    process.exitCode = exitCode;
  } finally {
    terminateTree(frontendProc);
    terminateTree(backendProc);
  }
}

void main();
