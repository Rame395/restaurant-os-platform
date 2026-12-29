/**
 * Local Plug-and-Play ESC/POS Thermal Print Bridge.
 *
 * Polls `/api/v1/print-bridge/pending` with a `PRINT_BRIDGE` device token and writes
 * raw ESC/POS bytes FIFO to a LAN TCP thermal printer (`tcp://192.168.1.200:9100`),
 * a local OS printer device path (`file:///dev/usb/lp0` or `\\.\LPT1`), or `dry-run`.
 *
 * Example:
 *   PRINT_BRIDGE_TOKEN=sbk_disp_... PRINTER_TARGET=tcp://192.168.1.200:9100 pnpm print:bridge
 */
import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import net from 'node:net';
import { PrintBridgePendingResponseSchema } from '@shabankyo/shared';
import { parsePrinterTarget, type ParsedPrinterTarget } from '../src/lib/print-bridge-target.js';

const API_URL = (process.env.PRINT_BRIDGE_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');
const TOKEN = process.env.PRINT_BRIDGE_TOKEN || '';
const TENANT_HOST = process.env.PRINT_BRIDGE_TENANT_HOST || '';
const TARGET = parsePrinterTarget(process.env.PRINTER_TARGET || 'dry-run');
const JOB_TYPE = process.env.PRINT_BRIDGE_JOB_TYPE || '';
const POLL_MS = Math.max(800, Number(process.env.PRINT_BRIDGE_POLL_MS || '2000'));

if (!TOKEN) {
  console.error(
    'PRINT_BRIDGE_TOKEN is required. Generate a PRINT_BRIDGE token in /admin -> Settings & Displays -> Device Tokens.',
  );
  process.exit(1);
}

function headersWithAuth(): Record<string, string> {
  return {
    'X-Device-Token': TOKEN,
    ...(TENANT_HOST ? { 'X-Tenant-Host': TENANT_HOST } : {}),
  };
}

async function sendToTcpPrinter(host: string, port: number, payload: Buffer): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection({ host, port }, () => {
      socket.write(payload, (err) => {
        if (err) {
          socket.destroy();
          reject(err);
        } else {
          socket.end(() => resolve());
        }
      });
    });
    socket.setTimeout(6000);
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error(`Timed out connecting to printer ${host}:${port}`));
    });
    socket.on('error', (err) => reject(err));
  });
}

async function dispatchBuffer(target: ParsedPrinterTarget, buffer: Buffer, ticketNumber: string): Promise<void> {
  if (target.kind === 'dry-run') {
    console.log(`[dry-run] Would send ${buffer.length} ESC/POS bytes for ${ticketNumber}`);
    return;
  }
  if (target.kind === 'tcp') {
    await sendToTcpPrinter(target.host, target.port, buffer);
    return;
  }
  await writeFile(target.path, buffer);
}

async function markBridgeJob(
  id: string,
  status: 'PRINTED' | 'FAILED',
  errorMessage?: string,
): Promise<void> {
  const res = await fetch(`${API_URL}/api/v1/print-bridge/jobs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...headersWithAuth(),
    },
    body: JSON.stringify({
      status,
      ...(errorMessage ? { errorMessage: errorMessage.slice(0, 200) } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed updating job ${id}: HTTP ${res.status}`);
  }
}

let polling = false;

async function pollOnce(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const qs = JOB_TYPE ? `?jobType=${encodeURIComponent(JOB_TYPE)}` : '';
    const res = await fetch(`${API_URL}/api/v1/print-bridge/pending${qs}`, {
      headers: headersWithAuth(),
    });
    if (!res.ok) {
      console.error(`[print-bridge] Poll error HTTP ${res.status}`);
      return;
    }
    const parsed = PrintBridgePendingResponseSchema.parse(await res.json());
    for (const job of parsed.jobs) {
      try {
        const buffer = Buffer.from(job.escposBase64, 'base64');
        await dispatchBuffer(TARGET, buffer, job.ticketNumber);
        await markBridgeJob(job.id, 'PRINTED');
        console.log(`[print-bridge] Printed ${job.ticketNumber} (Order #${job.orderNumber})`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Printer write failed';
        console.error(`[print-bridge] Failed ${job.ticketNumber}: ${msg}`);
        await markBridgeJob(job.id, 'FAILED', msg).catch(() => null);
      }
    }
  } catch (err) {
    console.error(
      `[print-bridge] Connection error: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    polling = false;
  }
}

console.log(
  `Shabankyo Print Bridge started | API=${API_URL} | Target=${JSON.stringify(TARGET)} | Poll=${POLL_MS}ms`,
);
void pollOnce();
setInterval(() => void pollOnce(), POLL_MS);
