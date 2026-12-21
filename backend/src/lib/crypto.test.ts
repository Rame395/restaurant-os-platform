import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from './crypto.js';

const TEST_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('crypto helpers', () => {
  it('round-trips encrypted connection strings', () => {
    const secret = 'postgresql://user:pass@localhost:5432/restaurant_shabankyo?schema=public';
    const encrypted = encryptSecret(secret, TEST_KEY);

    expect(encrypted).not.toContain('postgresql://');
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSecret(encrypted, TEST_KEY)).toBe(secret);
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = encryptSecret('secret-value', TEST_KEY);
    const parts = encrypted.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');

    expect(() => decryptSecret(parts.join(':'), TEST_KEY)).toThrow();
  });
});
