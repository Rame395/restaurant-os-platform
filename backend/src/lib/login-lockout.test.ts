import { beforeEach, describe, expect, it } from 'vitest';
import {
  assertNotLockedOut,
  clearLoginFailures,
  recordLoginFailure,
  resetLockoutStoreForTest,
} from './login-lockout.js';

describe('login-lockout', () => {
  beforeEach(() => {
    resetLockoutStoreForTest();
  });

  it('locks out after 5 consecutive failures with exponential backoff and clears on success', () => {
    const keys = ['t1:email:owner@example.com', 't1:ip:127.0.0.1'];
    const t0 = 1_700_000_000_000;

    for (let i = 1; i <= 4; i++) {
      const res = recordLoginFailure(keys, t0 + i * 100);
      expect(res.failures).toBe(i);
      expect(res.lockedUntilMs).toBeNull();
      expect(() => assertNotLockedOut(keys, t0 + i * 100)).not.toThrow();
    }

    // 5th failure triggers 30s lock
    const lock5 = recordLoginFailure(keys, t0 + 1000);
    expect(lock5.lockedUntilMs).toBe(t0 + 1000 + 30_000);
    expect(() => assertNotLockedOut(keys, t0 + 5000)).toThrow(/Try again in/);

    // Once 30s window elapses, 6th failure triggers 60s lock
    const lock6 = recordLoginFailure(keys, t0 + 32_000);
    expect(lock6.lockedUntilMs).toBe(t0 + 32_000 + 60_000);

    // Clear resets immediately
    clearLoginFailures(keys);
    expect(() => assertNotLockedOut(keys, t0 + 40_000)).not.toThrow();
  });
});
