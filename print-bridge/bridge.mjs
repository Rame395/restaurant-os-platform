import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import net from 'node:net';
import { resolve } from 'node:path';

function loadLocalEnv() {
  const envPath = resolve(process.cwd(), '.env');
  let raw = '';
  try {
    raw = readFileSync(envPath, 'utf8');
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

const API_BASE_URL = (process.env.API_BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const DEVICE_TOKEN = (process.env.DEVICE_TOKEN || '').trim();
const TENANT_HOST = (process.env.TENANT_HOST || '').trim();
const PRINTER_DEFAULT_URI = (process.env.PRINTER_DEFAULT_URI || 'dry-run').trim();
const PRINTER_KOT_URI = (process.env.PRINTER_KOT_URI || '').trim();
const PRINTER_BOT_URI = (process.env.PRINTER_BOT_URI || '').trim();
const POLL_INTERVAL_MS = Math.max(3000, Number(process.env.POLL_INTERVAL_MS) || 15000);

if (!DEVICE_TOKEN) {
  console.error('[print-bridge] Missing DEVICE_TOKEN. Issue a PRINT_BRIDGE token in /admin first.');
  process.exit(1);
}

const inFlight = new Set();

function authHeaders(extra = {}) {
  return {
    'X-Device-Token': DEVICE_TOKEN,
    ...(TENANT_HOST ? { 'X-Tenant-Host': TENANT_HOST } : {}),
    ...extra,
  };
}

function resolvePrinterUri(jobType) {
  if (jobType === 'BOT' && PRINTER_BOT_URI) return PRINTER_BOT_URI;
  if (jobType === 'KOT' && PRINTER_KOT_URI) return PRINTER_KOT_URI;
  return PRINTER_DEFAULT_URI;
}

function sendTcpRaw(host, port, buffer, timeoutMs = 6000) {
  return new Promise((resolvePromise, reject) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolvePromise();
    };

    socket.setTimeout(timeoutMs, () => {
      finish(new Error(`TCP printer timeout connecting to ${host}:${port}`));
    });
    socket.on('error', (err) => finish(err));
    socket.on('connect', () => {
      socket.write(buffer, (writeErr) => {
        if (writeErr) finish(writeErr);
        else socket.end(() => finish());
      });
    });
  });
}

async function dispatchToPrinter(uri, buffer, job) {
  if (!uri || uri === 'dry-run') {
    const asciiPreview = buffer
      .toString('ascii')
      .replace(/[\x00-\x09\x0b-\x1f]/g, '')
      .trim();
    console.log(
      `\n[dry-run] Would print ${job.copies}x ${job.ticketNumber} (${job.jobType} · ${job.ticketKind}):\n${asciiPreview}\n`,
    );
    return;
  }

  const copies = Math.max(1, Number(job.copies) || 1);
  if (uri.startsWith('tcp://')) {
    const parsed = new URL(uri);
    const host = parsed.hostname;
    const port = Number(parsed.port) || 9100;
    for (let c = 0; c < copies; c++) {
      await sendTcpRaw(host, port, buffer);
    }
    return;
  }

  if (uri.startsWith('file://')) {
    const targetPath = uri.slice('file://'.length);
    for (let c = 0; c < copies; c++) {
      await writeFile(targetPath, buffer);
    }
    return;
  }

  throw new Error(`Unsupported printer URI "${uri}". Use dry-run, tcp://host:9100, or file://path`);
}

async function reportJobStatus(jobId, status, errorMessage = null) {
  const res = await fetch(`${API_BASE_URL}/api/v1/print-bridge/jobs/${jobId}`, {
    method: 'PATCH',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      status,
      ...(errorMessage ? { errorMessage: errorMessage.slice(0, 235) } : {}),
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.warn(`[print-bridge] Failed to report status ${status} for ${jobId}: ${res.status} ${text}`);
  }
}

async function flushPendingQueue() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/print-bridge/pending`, {
      headers: authHeaders(),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.warn(`[print-bridge] Queue poll HTTP ${res.status}: ${text}`);
      return;
    }
    const data = await res.json();
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    for (const job of jobs) {
      if (inFlight.has(job.id)) continue;
      inFlight.add(job.id);
      try {
        const uri = resolvePrinterUri(job.jobType);
        const buf = Buffer.from(job.escposBase64, 'base64');
        await dispatchToPrinter(uri, buf, job);
        await reportJobStatus(job.id, 'PRINTED');
        console.log(
          `[print-bridge] Printed ${job.ticketNumber} (${job.jobType}) via ${uri}`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[print-bridge] Printer error on ${job.ticketNumber}: ${msg}`);
        await reportJobStatus(job.id, 'FAILED', msg);
      } finally {
        inFlight.delete(job.id);
      }
    }
  } catch (err) {
    console.warn(`[print-bridge] Poll error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function runSseLoop() {
  let backoffMs = 1000;
  while (true) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/realtime/print-bridge`, {
        headers: authHeaders({ Accept: 'text/event-stream' }),
      });
      if (!res.ok || !res.body) {
        throw new Error(`SSE connect failed (${res.status})`);
      }
      console.log(`[print-bridge] Connected live SSE stream (${API_BASE_URL})`);
      backoffMs = 1000;
      await flushPendingQueue();

      const decoder = new TextDecoder();
      let buffer = '';
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const rawBlock = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (rawBlock.includes('PRINT_JOB_CREATED') || rawBlock.includes('event: connected')) {
            void flushPendingQueue();
          }
        }
      }
    } catch (err) {
      console.warn(
        `[print-bridge] SSE disconnected (${err instanceof Error ? err.message : String(err)}). Reconnecting in ${backoffMs / 1000}s…`,
      );
    }
    await new Promise((r) => setTimeout(r, backoffMs));
    backoffMs = Math.min(30_000, backoffMs * 2);
  }
}

console.log(`[print-bridge] Starting relay (default printer: ${PRINTER_DEFAULT_URI})`);
void flushPendingQueue();
setInterval(() => void flushPendingQueue(), POLL_INTERVAL_MS);
void runSseLoop();
