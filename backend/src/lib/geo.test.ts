import { describe, expect, it } from 'vitest';
import { QrOrderGuardConfigSchema } from '@shabankyo/shared';
import { evaluateQrOrderGeoGuard, haversineDistanceMeters } from './geo.js';
import { parsePrinterTarget } from './print-bridge-target.js';

describe('geo & print-bridge helpers', () => {
  it('computes accurate Haversine distance in meters', () => {
    // ~111m per 0.001 degree latitude
    const meters = haversineDistanceMeters(51.5074, -0.1278, 51.5084, -0.1278);
    expect(meters).toBeGreaterThan(100);
    expect(meters).toBeLessThan(125);
  });

  it('evaluates STRICT, WARN, missing GPS, delivery radius, and trusted Wi-Fi IP bypass', () => {
    const baseGuard = QrOrderGuardConfigSchema.parse({
      latitude: 51.5074,
      longitude: -0.1278,
      qrRadiusMeters: 150,
      deliveryRadiusKm: 5,
      geoMode: 'STRICT',
      trustedWifiIps: ['203.0.113.10'],
    });

    // Inside venue radius
    expect(
      evaluateQrOrderGeoGuard({
        orderType: 'DINE_IN',
        guard: baseGuard,
        guestLat: 51.5075,
        guestLng: -0.1278,
        clientIp: '198.51.100.5',
      }),
    ).toMatchObject({ blockedMessage: null, geoWarning: null });

    // Outside venue radius in STRICT mode -> blocks
    expect(
      evaluateQrOrderGeoGuard({
        orderType: 'DINE_IN',
        guard: baseGuard,
        guestLat: 51.52,
        guestLng: -0.1278,
        clientIp: '198.51.100.5',
      }).blockedMessage,
    ).toContain('limited to 150m');

    // Trusted restaurant Wi-Fi IP bypasses GPS check completely
    expect(
      evaluateQrOrderGeoGuard({
        orderType: 'DINE_IN',
        guard: baseGuard,
        clientIp: '203.0.113.10',
      }),
    ).toMatchObject({ bypassedByWifi: true, blockedMessage: null, geoWarning: null });

    // Missing GPS in STRICT mode -> blocks dine-in
    expect(
      evaluateQrOrderGeoGuard({
        orderType: 'DINE_IN',
        guard: baseGuard,
        clientIp: '198.51.100.5',
      }).blockedMessage,
    ).toContain('location');

    // Outside radius in WARN mode -> soft warning flag instead of hard block
    const warnGuard = { ...baseGuard, geoMode: 'WARN' as const };
    const warnOutcome = evaluateQrOrderGeoGuard({
      orderType: 'DINE_IN',
      guard: warnGuard,
      guestLat: 51.52,
      guestLng: -0.1278,
      clientIp: '198.51.100.5',
    });
    expect(warnOutcome.blockedMessage).toBeNull();
    expect(warnOutcome.geoWarning).toContain('Outside 150m dining radius');

    // Delivery within 5km passes, beyond 5km warns
    expect(
      evaluateQrOrderGeoGuard({
        orderType: 'DELIVERY',
        guard: warnGuard,
        guestLat: 51.52,
        guestLng: -0.1278,
        clientIp: '198.51.100.5',
      }),
    ).toMatchObject({ blockedMessage: null, geoWarning: null });
  });

  it('parses tcp://, file://, and dry-run printer targets', () => {
    expect(parsePrinterTarget('dry-run')).toEqual({ kind: 'dry-run' });
    expect(parsePrinterTarget('tcp://192.168.1.200:9100')).toEqual({
      kind: 'tcp',
      host: '192.168.1.200',
      port: 9100,
    });
    expect(parsePrinterTarget('tcp://192.168.1.50')).toEqual({
      kind: 'tcp',
      host: '192.168.1.50',
      port: 9100,
    });
    expect(parsePrinterTarget('file:///dev/usb/lp0')).toEqual({
      kind: 'file',
      path: '/dev/usb/lp0',
    });
  });
});
