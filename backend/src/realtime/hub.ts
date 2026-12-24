import { EventEmitter } from 'node:events';

export interface RealtimeEvent<T = unknown> {
  id: string;
  tenantId: string;
  channel: string;
  type: string;
  payload: T;
  timestamp: string;
}

export interface RealtimeBus {
  publish<T>(tenantId: string, channel: string, type: string, payload: T): RealtimeEvent<T>;
  subscribe(
    tenantId: string,
    channel: string,
    listener: (event: RealtimeEvent) => void,
  ): () => void;
  getEventsSince(tenantId: string, channel: string, lastEventId: string): RealtimeEvent[];
}

const MAX_REPLAY_PER_TOPIC = 100;
const REPLAY_TTL_MS = 5 * 60_000;
const INSTANCE_ID = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

interface RedisClientLike {
  publish(channel: string, message: string): Promise<number>;
  subscribe(channel: string): Promise<unknown>;
  on(event: string, listener: (...args: unknown[]) => void): void;
  quit(): Promise<unknown>;
}

class HybridRealtimeBus implements RealtimeBus {
  private readonly emitter = new EventEmitter();
  private readonly replayBuffer = new Map<string, Array<{ event: RealtimeEvent; storedAtMs: number }>>();
  private seq = 0;

  private redisPub: RedisClientLike | null = null;
  private redisSub: RedisClientLike | null = null;

  constructor() {
    this.emitter.setMaxListeners(500);
  }

  private topic(tenantId: string, channel: string): string {
    return `${tenantId}:${channel}`;
  }

  private recordEvent(topicKey: string, event: RealtimeEvent): void {
    const now = Date.now();
    const existing = this.replayBuffer.get(topicKey) ?? [];
    const pruned = existing.filter((entry) => now - entry.storedAtMs <= REPLAY_TTL_MS);
    pruned.push({ event, storedAtMs: now });
    if (pruned.length > MAX_REPLAY_PER_TOPIC) {
      pruned.splice(0, pruned.length - MAX_REPLAY_PER_TOPIC);
    }
    this.replayBuffer.set(topicKey, pruned);
  }

  publish<T>(tenantId: string, channel: string, type: string, payload: T): RealtimeEvent<T> {
    this.seq += 1;
    const event: RealtimeEvent<T> = {
      id: `${Date.now()}-${this.seq}`,
      tenantId,
      channel,
      type,
      payload,
      timestamp: new Date().toISOString(),
    };

    const topicKey = this.topic(tenantId, channel);
    this.recordEvent(topicKey, event);
    this.emitter.emit(topicKey, event);

    if (this.redisPub) {
      void this.redisPub
        .publish('shabankyo:realtime', JSON.stringify({ origin: INSTANCE_ID, event }))
        .catch(() => {
          // Local delivery already succeeded; ignore transient Redis publish errors
        });
    }

    return event;
  }

  subscribe(
    tenantId: string,
    channel: string,
    listener: (event: RealtimeEvent) => void,
  ): () => void {
    const key = this.topic(tenantId, channel);
    this.emitter.on(key, listener);
    return () => {
      this.emitter.off(key, listener);
    };
  }

  getEventsSince(tenantId: string, channel: string, lastEventId: string): RealtimeEvent[] {
    const topicKey = this.topic(tenantId, channel);
    const entries = this.replayBuffer.get(topicKey);
    if (!entries || entries.length === 0) return [];

    const idx = entries.findIndex((e) => e.event.id === lastEventId);
    if (idx !== -1) {
      return entries.slice(idx + 1).map((e) => e.event);
    }

    // Fallback: parse epoch prefix from `${epochMs}-${seq}` so reconnects after >100 events still replay newer messages
    const sinceTs = Number(lastEventId.split('-')[0]);
    if (Number.isFinite(sinceTs) && sinceTs > 0) {
      return entries
        .filter((e) => Date.parse(e.event.timestamp) > sinceTs)
        .map((e) => e.event);
    }

    return [];
  }

  async enableRedisBridge(redisUrl: string): Promise<boolean> {
    if (this.redisPub || !redisUrl.trim()) return false;
    try {
      const moduleName = 'ioredis';
      const mod = (await import(/* @vite-ignore */ moduleName)) as {
        default?: new (url: string) => RedisClientLike;
        Redis?: new (url: string) => RedisClientLike;
      };
      const RedisCtor = mod.default ?? mod.Redis;
      if (!RedisCtor) return false;

      const pub = new RedisCtor(redisUrl);
      const sub = new RedisCtor(redisUrl);
      await sub.subscribe('shabankyo:realtime');
      sub.on('message', (_chan: unknown, rawMsg: unknown) => {
        if (typeof rawMsg !== 'string') return;
        try {
          const parsed = JSON.parse(rawMsg) as { origin?: string; event?: RealtimeEvent };
          if (!parsed.event || parsed.origin === INSTANCE_ID) return;
          const topicKey = this.topic(parsed.event.tenantId, parsed.event.channel);
          this.recordEvent(topicKey, parsed.event);
          this.emitter.emit(topicKey, parsed.event);
        } catch {
          // Ignore malformed Redis payload
        }
      });

      this.redisPub = pub;
      this.redisSub = sub;
      return true;
    } catch (err) {
      console.warn(
        'REDIS_URL configured but Redis bridge failed to initialize (falling back to in-memory bus):',
        err instanceof Error ? err.message : String(err),
      );
      return false;
    }
  }

  async close(): Promise<void> {
    await Promise.allSettled([
      this.redisPub?.quit(),
      this.redisSub?.quit(),
    ]);
    this.redisPub = null;
    this.redisSub = null;
  }

  getHubStats(): {
    activeSubscribers: number;
    totalBufferedEvents: number;
    redisConnected: boolean;
  } {
    let activeSubscribers = 0;
    for (const ev of this.emitter.eventNames()) {
      activeSubscribers += this.emitter.listenerCount(ev);
    }
    let totalBufferedEvents = 0;
    for (const list of this.replayBuffer.values()) {
      totalBufferedEvents += list.length;
    }
    return {
      activeSubscribers,
      totalBufferedEvents,
      redisConnected: Boolean(this.redisPub && this.redisSub),
    };
  }

  resetForTest(): void {
    this.replayBuffer.clear();
    this.seq = 0;
  }
}

export const realtimeBus = new HybridRealtimeBus();
