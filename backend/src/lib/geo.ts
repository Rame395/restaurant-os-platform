import type { OnlineOrderType, QrOrderGuardConfig } from '@shabankyo/shared';

const EARTH_RADIUS_METERS = 6_371_000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in rounded meters.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

function formatDistanceLabel(meters: number): string {
  if (meters < 1000) return `${meters}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

export interface GeoGuardOutcome {
  distanceMeters: number | null;
  geoWarning: string | null;
  blockedMessage: string | null;
  bypassedByWifi: boolean;
}

/**
 * Evaluates guest geolocation against the tenant's geofence configuration.
 * - COLLECTION orders bypass radius checks.
 * - Trusted venue Wi-Fi IPs bypass GPS checks automatically.
 */
export function evaluateQrOrderGeoGuard(input: {
  orderType: OnlineOrderType;
  guard: QrOrderGuardConfig;
  guestLat?: number;
  guestLng?: number;
  clientIp: string;
}): GeoGuardOutcome {
  const { orderType, guard, guestLat, guestLng, clientIp } = input;

  if (
    guard.geoMode === 'OFF' ||
    guard.latitude == null ||
    guard.longitude == null ||
    orderType === 'COLLECTION'
  ) {
    return {
      distanceMeters: null,
      geoWarning: null,
      blockedMessage: null,
      bypassedByWifi: false,
    };
  }

  const normalizedIp = clientIp.trim();
  if (normalizedIp && guard.trustedWifiIps.some((ip) => ip.trim() === normalizedIp)) {
    return {
      distanceMeters: null,
      geoWarning: null,
      blockedMessage: null,
      bypassedByWifi: true,
    };
  }

  if (
    guestLat != null &&
    guestLng != null &&
    Number.isFinite(guestLat) &&
    Number.isFinite(guestLng)
  ) {
    const distanceMeters = haversineDistanceMeters(
      guard.latitude,
      guard.longitude,
      guestLat,
      guestLng,
    );
    const limitMeters =
      orderType === 'DELIVERY' ? Math.round(guard.deliveryRadiusKm * 1000) : guard.qrRadiusMeters;

    if (distanceMeters > limitMeters) {
      const distLabel = formatDistanceLabel(distanceMeters);
      const limitLabel =
        orderType === 'DELIVERY'
          ? `${guard.deliveryRadiusKm}km delivery`
          : `${guard.qrRadiusMeters}m dining`;

      if (guard.geoMode === 'STRICT') {
        return {
          distanceMeters,
          geoWarning: null,
          blockedMessage:
            orderType === 'DELIVERY'
              ? `Your location is ${distLabel} away, outside our ${guard.deliveryRadiusKm}km delivery zone.`
              : `Table ordering is limited to ${guard.qrRadiusMeters}m of the restaurant (you appear ${distLabel} away). Please ask staff to place your order.`,
          bypassedByWifi: false,
        };
      }

      return {
        distanceMeters,
        geoWarning: `Outside ${limitLabel} radius (${distLabel} away)`,
        blockedMessage: null,
        bypassedByWifi: false,
      };
    }

    return {
      distanceMeters,
      geoWarning: null,
      blockedMessage: null,
      bypassedByWifi: false,
    };
  }

  if (orderType === 'DINE_IN') {
    if (guard.geoMode === 'STRICT') {
      return {
        distanceMeters: null,
        geoWarning: null,
        blockedMessage:
          'Please allow location access to confirm you are inside the restaurant, or ask a server to place your order.',
        bypassedByWifi: false,
      };
    }
    return {
      distanceMeters: null,
      geoWarning: 'Location not shared — verify table before printing',
      blockedMessage: null,
      bypassedByWifi: false,
    };
  }

  return {
    distanceMeters: null,
    geoWarning: null,
    blockedMessage: null,
    bypassedByWifi: false,
  };
}
