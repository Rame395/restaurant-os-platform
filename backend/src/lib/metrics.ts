interface RouteBucket {
  requests: number;
  errors5xx: number;
  totalDurationMs: number;
}

const startedAtMs = Date.now();
let totalRequests = 0;
let totalErrors5xx = 0;
const routeBuckets = new Map<string, RouteBucket>();

export function recordHttpMetric(
  method: string,
  route: string,
  statusCode: number,
  durationMs: number,
): void {
  totalRequests += 1;
  if (statusCode >= 500) totalErrors5xx += 1;

  const cleanRoute = route.split('?')[0] || '/';
  const key = `${method.toUpperCase()} ${cleanRoute}`;
  const prev = routeBuckets.get(key) ?? { requests: 0, errors5xx: 0, totalDurationMs: 0 };
  prev.requests += 1;
  if (statusCode >= 500) prev.errors5xx += 1;
  prev.totalDurationMs += Math.max(0, durationMs);
  if (routeBuckets.size > 200 && !routeBuckets.has(key)) {
    const firstKey = routeBuckets.keys().next().value;
    if (firstKey) routeBuckets.delete(firstKey);
  }
  routeBuckets.set(key, prev);
}

export function getHttpMetricsSummary(): {
  uptimeSec: number;
  totalRequests: number;
  totalErrors5xx: number;
} {
  return {
    uptimeSec: Math.round((Date.now() - startedAtMs) / 1000),
    totalRequests,
    totalErrors5xx,
  };
}

export function renderPrometheusMetrics(extra: {
  tenantPoolSize: number;
  sseSubscribers: number;
  sseBufferedEvents: number;
  redisConnected: boolean;
}): string {
  const mem = process.memoryUsage();
  const lines: string[] = [
    '# HELP shabankyo_process_uptime_seconds Backend process uptime in seconds',
    '# TYPE shabankyo_process_uptime_seconds gauge',
    `shabankyo_process_uptime_seconds ${((Date.now() - startedAtMs) / 1000).toFixed(2)}`,
    '# HELP shabankyo_process_resident_memory_bytes Resident set size memory in bytes',
    '# TYPE shabankyo_process_resident_memory_bytes gauge',
    `shabankyo_process_resident_memory_bytes ${mem.rss}`,
    '# HELP shabankyo_http_requests_total Total HTTP requests handled',
    '# TYPE shabankyo_http_requests_total counter',
    `shabankyo_http_requests_total ${totalRequests}`,
    '# HELP shabankyo_http_errors_5xx_total Total HTTP 5xx responses',
    '# TYPE shabankyo_http_errors_5xx_total counter',
    `shabankyo_http_errors_5xx_total ${totalErrors5xx}`,
    '# HELP shabankyo_tenant_db_pool_size Active cached tenant Prisma clients',
    '# TYPE shabankyo_tenant_db_pool_size gauge',
    `shabankyo_tenant_db_pool_size ${extra.tenantPoolSize}`,
    '# HELP shabankyo_realtime_subscribers Active SSE topic listeners',
    '# TYPE shabankyo_realtime_subscribers gauge',
    `shabankyo_realtime_subscribers ${extra.sseSubscribers}`,
    '# HELP shabankyo_realtime_buffered_events Events currently retained in SSE replay buffer',
    '# TYPE shabankyo_realtime_buffered_events gauge',
    `shabankyo_realtime_buffered_events ${extra.sseBufferedEvents}`,
    '# HELP shabankyo_realtime_redis_connected Whether Redis pub/sub bridge is connected (1/0)',
    '# TYPE shabankyo_realtime_redis_connected gauge',
    `shabankyo_realtime_redis_connected ${extra.redisConnected ? 1 : 0}`,
  ];

  for (const [key, bucket] of routeBuckets.entries()) {
    const [method, path] = key.split(' ', 2);
    const escPath = (path ?? '/').replace(/"/g, '\\"');
    lines.push(
      `shabankyo_http_route_requests_total{method="${method}",route="${escPath}"} ${bucket.requests}`,
    );
  }

  return `${lines.join('\n')}\n`;
}

export function resetMetricsForTest(): void {
  totalRequests = 0;
  totalErrors5xx = 0;
  routeBuckets.clear();
}
