import { getPublicApiUrl } from './env';

export interface RealtimeMessage {
  id: string;
  tenantId: string;
  channel: string;
  type: string;
  payload: unknown;
  timestamp: string;
}

export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

export function connectRealtimeStream(
  channels: string[],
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
    'ORDER_CANCELLED',
    'ORDER_LINE_UPDATED',
    'ORDER_PAID',
    'RESERVATION_CREATED',
    'RESERVATION_UPDATED',
    'RESERVATION_CANCELLED',
    'RESERVATION_NO_SHOW',
    'TABLE_SEATED',
    'TABLE_CLEARED',
    'TABLE_AUTO_FREED',
    'TABLE_MOVED',
  ];

  const connect = () => {
    if (closed) return;
    handlers.onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');

    const url = `${getPublicApiUrl()}/api/v1/realtime/stream?channels=${encodeURIComponent(channels.join(','))}`;
    source = new EventSource(url, { withCredentials: true });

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

    const url = `${getPublicApiUrl()}/api/v1/realtime/public/floor`;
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
