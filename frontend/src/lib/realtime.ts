import { getPublicApiUrl } from './env';

function appendTenantHost(url: string): string {
  if (typeof window === 'undefined' || !window.location.host) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}tenantHost=${encodeURIComponent(window.location.host)}`;
}

export interface RealtimeMessage {
  id: string;
  tenantId: string;
  channel: string;
  type: string;
  payload: unknown;
  timestamp: string;
}

export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

const STAFF_EVENT_TYPES = [
  'ORDER_CREATED',
  'ORDER_PENDING_APPROVAL',
  'ORDER_UPDATED',
  'ORDER_STATUS_CHANGED',
  'ORDER_CANCELLED',
  'ORDER_LINE_UPDATED',
  'ORDER_PAID',
  'MENU_UPDATED',
  'FLOOR_UPDATED',
  'RESERVATION_CREATED',
  'RESERVATION_UPDATED',
  'RESERVATION_CANCELLED',
  'RESERVATION_NO_SHOW',
  'TABLE_SEATED',
  'TABLE_CLEARED',
  'TABLE_AUTO_FREED',
  'TABLE_MOVED',
  'SERVICE_CALL_CREATED',
  'SERVICE_CALL_UPDATED',
  'PRINT_JOB_CREATED',
  'PRINT_JOB_UPDATED',
] as const;

interface StaffSubscriber {
  channels: Set<string>;
  onEvent: (event: RealtimeMessage) => void;
  onStatus?: (status: StreamStatus) => void;
}

const staffSubscribers = new Set<StaffSubscriber>();
let sharedSource: EventSource | null = null;
let sharedChannelKey = '';
let sharedStatus: StreamStatus = 'connecting';
let sharedAttempt = 0;
let sharedRetryTimer: ReturnType<typeof setTimeout> | null = null;
let sharedSyncTimer: ReturnType<typeof setTimeout> | null = null;

function notifyStaffStatus(nextStatus: StreamStatus): void {
  sharedStatus = nextStatus;
  for (const sub of staffSubscribers) {
    sub.onStatus?.(nextStatus);
  }
}

function closeSharedStaffStream(): void {
  if (sharedRetryTimer) {
    clearTimeout(sharedRetryTimer);
    sharedRetryTimer = null;
  }
  sharedSource?.close();
  sharedSource = null;
  sharedChannelKey = '';
  sharedAttempt = 0;
}

function openSharedStaffStream(channelKey: string): void {
  if (sharedRetryTimer) {
    clearTimeout(sharedRetryTimer);
    sharedRetryTimer = null;
  }
  sharedSource?.close();
  sharedSource = null;
  sharedChannelKey = channelKey;

  if (!channelKey || staffSubscribers.size === 0) return;

  notifyStaffStatus(sharedAttempt === 0 ? 'connecting' : 'reconnecting');

  const url = appendTenantHost(
    `${getPublicApiUrl()}/api/v1/realtime/stream?channels=${encodeURIComponent(channelKey)}`,
  );
  const src = new EventSource(url, { withCredentials: true });
  sharedSource = src;

  src.addEventListener('connected', () => {
    if (sharedSource !== src) return;
    sharedAttempt = 0;
    notifyStaffStatus('live');
  });

  for (const type of STAFF_EVENT_TYPES) {
    src.addEventListener(type, (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as RealtimeMessage;
        for (const sub of staffSubscribers) {
          if (!parsed.channel || sub.channels.has(parsed.channel)) {
            sub.onEvent(parsed);
          }
        }
      } catch {
        // Ignore malformed event
      }
    });
  }

  src.onerror = () => {
    if (sharedSource !== src) return;
    src.close();
    sharedSource = null;
    if (staffSubscribers.size === 0) {
      sharedChannelKey = '';
      return;
    }
    sharedAttempt += 1;
    notifyStaffStatus('reconnecting');
    const delayMs = Math.min(15_000, 1000 * Math.pow(2, Math.min(sharedAttempt - 1, 4)));
    sharedRetryTimer = setTimeout(() => {
      sharedRetryTimer = null;
      const nextKey = computeDesiredChannelKey();
      if (nextKey) openSharedStaffStream(nextKey);
    }, delayMs);
  };
}

function computeDesiredChannelKey(): string {
  const merged = new Set<string>();
  for (const sub of staffSubscribers) {
    for (const ch of sub.channels) {
      if (ch.trim()) merged.add(ch.trim());
    }
  }
  return Array.from(merged).sort().join(',');
}

function scheduleSharedSync(): void {
  if (sharedSyncTimer) {
    clearTimeout(sharedSyncTimer);
  }
  sharedSyncTimer = setTimeout(() => {
    sharedSyncTimer = null;
    const nextKey = computeDesiredChannelKey();
    if (!nextKey || staffSubscribers.size === 0) {
      closeSharedStaffStream();
      return;
    }
    if (nextKey !== sharedChannelKey || (!sharedSource && !sharedRetryTimer)) {
      sharedAttempt = 0;
      openSharedStaffStream(nextKey);
    }
  }, 30);
}

/**
 * Connects to staff SSE updates, multiplexing all component subscriptions inside
 * the same browser tab onto a single HTTP EventSource so Chrome's per-origin
 * HTTP/1.1 connection limit is never exhausted.
 */
export function connectRealtimeStream(
  channels: string[],
  handlers: {
    onEvent: (event: RealtimeMessage) => void;
    onStatus?: (status: StreamStatus) => void;
  },
): () => void {
  const subscriber: StaffSubscriber = {
    channels: new Set(channels),
    onEvent: handlers.onEvent,
    onStatus: handlers.onStatus,
  };
  staffSubscribers.add(subscriber);

  if (sharedSource && sharedStatus === 'live') {
    handlers.onStatus?.('live');
  } else {
    handlers.onStatus?.(sharedStatus);
  }

  scheduleSharedSync();

  return () => {
    staffSubscribers.delete(subscriber);
    scheduleSharedSync();
  };
}

export function connectPublicFloorStream(handlers: {
  onEvent: (event: RealtimeMessage) => void;
  onStatus?: (status: StreamStatus) => void;
}): () => void {
  let closed = false;
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (closed) return;
    handlers.onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');

    const url = appendTenantHost(`${getPublicApiUrl()}/api/v1/realtime/public/floor`);
    source = new EventSource(url);

    source.addEventListener('connected', () => {
      attempt = 0;
      handlers.onStatus?.('live');
    });

    source.addEventListener('FLOOR_UPDATED', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as RealtimeMessage;
        handlers.onEvent(parsed);
      } catch {
        // Ignore malformed event
      }
    });

    source.onerror = () => {
      source?.close();
      source = null;
      if (closed) return;
      attempt += 1;
      handlers.onStatus?.('reconnecting');
      const delayMs = Math.min(15_000, 1000 * Math.pow(2, Math.min(attempt - 1, 4)));
      retryTimer = setTimeout(connect, delayMs);
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    source?.close();
  };
}

export function connectDisplayStream(
  token: string,
  handlers: {
    onEvent: (event: RealtimeMessage) => void;
    onStatus?: (status: StreamStatus) => void;
  },
): () => void {
  let closed = false;
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const eventTypes = [
    'ORDER_CREATED',
    'ORDER_UPDATED',
    'ORDER_STATUS_CHANGED',
    'ORDER_LINE_UPDATED',
    'ORDER_CANCELLED',
    'ORDER_PAID',
  ];

  const scheduleReconnect = () => {
    if (closed || retryTimer) return;
    attempt += 1;
    handlers.onStatus?.('reconnecting');
    const baseMs = Math.min(30_000, 1000 * Math.pow(2, Math.min(attempt - 1, 5)));
    const jitterMs = Math.floor(Math.random() * 250);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, baseMs + jitterMs);
  };

  const connect = () => {
    if (closed) return;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    source?.close();
    source = null;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      scheduleReconnect();
      return;
    }

    handlers.onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');

    const url = appendTenantHost(
      `${getPublicApiUrl()}/api/v1/realtime/display?token=${encodeURIComponent(token)}`,
    );
    source = new EventSource(url);

    source.addEventListener('connected', () => {
      attempt = 0;
      handlers.onStatus?.('live');
    });

    for (const type of eventTypes) {
      source.addEventListener(type, (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as RealtimeMessage;
          handlers.onEvent(parsed);
        } catch {
          // Ignore malformed event
        }
      });
    }

    source.onerror = () => {
      source?.close();
      source = null;
      scheduleReconnect();
    };
  };

  const onOffline = () => {
    source?.close();
    source = null;
    scheduleReconnect();
  };

  const onOnline = () => {
    attempt = 0;
    connect();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
  }

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    }
    source?.close();
  };
}
