import { beforeEach, describe, expect, it } from 'vitest';
import { realtimeBus } from './hub.js';

describe('realtime hub replay buffer', () => {
  beforeEach(() => {
    realtimeBus.resetForTest();
  });

  it('replays missed events in order given Last-Event-ID for the matching tenant and channel', () => {
    const e1 = realtimeBus.publish('t1', 'kitchen', 'ORDER_CREATED', { orderNumber: 1001 });
    const e2 = realtimeBus.publish('t1', 'kitchen', 'ORDER_STATUS_CHANGED', { orderNumber: 1001 });
    const e3 = realtimeBus.publish('t1', 'kitchen', 'ORDER_CREATED', { orderNumber: 1002 });
    realtimeBus.publish('t2', 'kitchen', 'ORDER_CREATED', { orderNumber: 2001 });

    const missed = realtimeBus.getEventsSince('t1', 'kitchen', e1.id);
    expect(missed.map((e) => e.id)).toEqual([e2.id, e3.id]);
    expect(realtimeBus.getEventsSince('t1', 'kitchen', e3.id)).toEqual([]);
  });
});
