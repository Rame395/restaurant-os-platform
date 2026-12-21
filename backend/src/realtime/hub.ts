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
}

class InMemoryRealtimeBus implements RealtimeBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(500);
  }

  private topic(tenantId: string, channel: string): string {
    return `${tenantId}:${channel}`;
  }

  publish<T>(tenantId: string, channel: string, type: string, payload: T): RealtimeEvent<T> {
    const event: RealtimeEvent<T> = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      tenantId,
      channel,
      type,
      payload,
      timestamp: new Date().toISOString(),
    };
    this.emitter.emit(this.topic(tenantId, channel), event);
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
}

export const realtimeBus: RealtimeBus = new InMemoryRealtimeBus();
