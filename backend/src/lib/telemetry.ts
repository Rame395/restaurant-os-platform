import { loadEnv } from '../config/env.js';

export interface TelemetryContext {
  requestId?: string;
  tenantSlug?: string;
  path?: string;
  method?: string;
}

/**
 * Structured error capture hook wired into Fastify error handling.
 * Ships lightweight Sentry store events asynchronously when SENTRY_DSN is set.
 */
export function captureException(error: unknown, context: TelemetryContext = {}): void {
  const err = error instanceof Error ? error : new Error(String(error));
  const payload = {
    level: 'error',
    event: 'unhandled_exception',
    message: err.message,
    stack: err.stack,
    ...context,
    timestamp: new Date().toISOString(),
  };

  console.error(JSON.stringify(payload));

  let dsn: string | undefined;
  try {
    dsn = loadEnv().SENTRY_DSN;
  } catch {
    dsn = process.env.SENTRY_DSN;
  }
  if (!dsn) return;

  try {
    const parsed = new URL(dsn);
    const projectId = parsed.pathname.replace(/^\//, '');
    const publicKey = parsed.username;
    if (!projectId || !publicKey) return;

    const endpoint = `${parsed.protocol}//${parsed.host}/api/${projectId}/store/`;
    void fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=shabankyo-backend/1.0`,
      },
      body: JSON.stringify({
        platform: 'node',
        level: 'error',
        logger: 'shabankyo.backend',
        message: err.message,
        extra: context,
        timestamp: Math.floor(Date.now() / 1000),
      }),
    }).catch(() => {
      // Never let telemetry failures propagate
    });
  } catch {
    // Ignore malformed DSN
  }
}
