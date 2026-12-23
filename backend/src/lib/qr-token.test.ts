import { beforeEach, describe, expect, it } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import { signTableQrToken, verifyTableQrToken } from './qr-token.js';

describe('qr-token', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetEnvCacheForTest();
  });

  it('signs and verifies table QR signatures scoped per tenant and table', () => {
    const sig = signTableQrToken('tenant-1', 7);
    expect(sig).toMatch(/^[0-9a-f]{32}$/);
    expect(verifyTableQrToken('tenant-1', 7, sig)).toBe(true);
    expect(verifyTableQrToken('tenant-1', 8, sig)).toBe(false);
    expect(verifyTableQrToken('tenant-2', 7, sig)).toBe(false);
    expect(verifyTableQrToken('tenant-1', 7, 'invalid')).toBe(false);
  });
});
