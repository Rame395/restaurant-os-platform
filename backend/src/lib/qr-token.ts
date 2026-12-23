import { createHmac, timingSafeEqual } from 'node:crypto';
import { loadEnv } from '../config/env.js';

/**
 * Generates an HMAC-SHA256 signature binding a QR table number to a specific tenant,
 * preventing unauthorized guests from spoofing table orders remotely.
 */
export function signTableQrToken(tenantId: string, tableNumber: number): string {
  const env = loadEnv();
  return createHmac('sha256', env.JWT_SECRET)
    .update(`qr:${tenantId}:${tableNumber}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
}

export function verifyTableQrToken(
  tenantId: string,
  tableNumber: number,
  sig: string | undefined,
): boolean {
  if (!sig || !/^[0-9a-f]{32}$/i.test(sig.trim())) {
    return false;
  }
  const expected = signTableQrToken(tenantId, tableNumber);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(sig.trim().toLowerCase(), 'utf8');
  return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
}
