import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import { isAllowedRequestOrigin } from '../lib/origins.js';
import { requireAuth } from '../middleware/auth.js';
import { realtimeBus } from '../realtime/hub.js';
import { verifyDeviceToken } from '../services/display.service.js';

const StreamQuerySchema = z.object({
  channels: z.string().default('kitchen'),
  lastEventId: z.string().optional(),
});
const DisplayStreamQuerySchema = z.object({
  token: z.string().optional(),
  lastEventId: z.string().optional(),
});

const ALLOWED_CHANNELS = new Set(['kitchen', 'floor', 'display', 'pos', 'print']);

function openSseStream(
  request: FastifyRequest,
  reply: FastifyReply,
  activeChannels: string[],
  withCredentials: boolean,
): void {
  const env = loadEnv();
  const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim());
  const reqOrigin = request.headers.origin;
  const allowOrigin =
    reqOrigin && isAllowedRequestOrigin(reqOrigin, allowedOrigins, env.NODE_ENV)
      ? reqOrigin
      : allowedOrigins[0] ?? '';

  reply.hijack();

  const headers: Record<string, string> = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
    if (withCredentials) {
      headers['Access-Control-Allow-Credentials'] = 'true';
    }
    headers['Vary'] = 'Origin';
  }

  reply.raw.writeHead(200, headers);
  reply.raw.write(`event: connected\ndata: ${JSON.stringify({ channels: activeChannels })}\n\n`);

  const headerLastIdRaw = request.headers['last-event-id'];
  const headerLastId = Array.isArray(headerLastIdRaw) ? headerLastIdRaw[0] : headerLastIdRaw;
  const queryLastId = (request.query as { lastEventId?: string } | undefined)?.lastEventId;
  const lastEventId = headerLastId?.trim() || queryLastId?.trim();

  if (lastEventId) {
    const replayEvents = activeChannels
      .flatMap((ch) => realtimeBus.getEventsSince(request.ctx.tenant.id, ch, lastEventId))
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    for (const evt of replayEvents) {
      try {
        reply.raw.write(`id: ${evt.id}\nevent: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
      } catch {
        break;
      }
    }
  }

  const unsubscribers = activeChannels.map((channel) =>
    realtimeBus.subscribe(request.ctx.tenant.id, channel, (event) => {
      try {
        reply.raw.write(
          `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
        );
      } catch {
        // Socket may be closing
      }
    }),
  );

  const heartbeat = setInterval(() => {
    try {
      reply.raw.write(': ping\n\n');
    } catch {
      // Ignore
    }
  }, 20_000);

  request.raw.on('close', () => {
    clearInterval(heartbeat);
    for (const unsub of unsubscribers) unsub();
  });
}

export async function registerRealtimeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/realtime/stream', { preHandler: [requireAuth] }, async (request, reply) => {
    const { channels } = StreamQuerySchema.parse(request.query);
    const requestedChannels = channels
      .split(',')
      .map((c) => c.trim())
      .filter((c) => ALLOWED_CHANNELS.has(c));
    const activeChannels = requestedChannels.length > 0 ? requestedChannels : ['kitchen'];

    openSseStream(request, reply, activeChannels, true);
  });

  app.get('/api/v1/realtime/public/floor', async (request, reply) => {
    openSseStream(request, reply, ['public-floor'], false);
  });

  app.get('/api/v1/realtime/display', async (request, reply) => {
    const { token } = DisplayStreamQuerySchema.parse(request.query);
    const headerVal = request.headers['x-device-token'];
    const headerToken = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    await verifyDeviceToken(request.ctx, headerToken ?? token, 'HALL_DISPLAY');
    openSseStream(request, reply, ['display'], false);
  });

  app.get('/api/v1/realtime/print-bridge', async (request, reply) => {
    const { token } = DisplayStreamQuerySchema.parse(request.query);
    const headerVal = request.headers['x-device-token'];
    const headerToken = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    await verifyDeviceToken(request.ctx, headerToken ?? token, 'PRINT_BRIDGE');
    openSseStream(request, reply, ['print'], false);
  });
}
