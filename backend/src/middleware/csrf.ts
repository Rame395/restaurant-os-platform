import type { FastifyRequest } from 'fastify';
import { ForbiddenError } from '../lib/errors.js';
import { isAllowedRequestOrigin } from '../lib/origins.js';
import { SESSION_COOKIE_NAME } from '../services/auth.service.js';
import { PLATFORM_COOKIE_NAME } from '../services/platform.service.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function extractOrigin(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  try {
    return new URL(headerValue).origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Blocks cross-site state-changing requests carrying a staff session cookie
 * when their Origin / Referer header is outside the configured allowed origins.
 */
export function assertSameOriginCsrf(
  request: Pick<FastifyRequest, 'method' | 'url' | 'headers' | 'cookies'>,
  allowedOrigins: string[],
): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return;
  if (request.url.startsWith('/api/v1/webhooks/')) return;

  const hasSessionCookie = Boolean(
    request.cookies?.[SESSION_COOKIE_NAME] || request.cookies?.[PLATFORM_COOKIE_NAME],
  );
  if (!hasSessionCookie) return;

  const originHeader = Array.isArray(request.headers.origin)
    ? request.headers.origin[0]
    : request.headers.origin;
  const refererHeader = Array.isArray(request.headers.referer)
    ? request.headers.referer[0]
    : request.headers.referer;

  const sourceOrigin = extractOrigin(originHeader) ?? extractOrigin(refererHeader);
  if (!sourceOrigin) {
    // Allow same-site programmatic API test/CLI clients without Origin/Referer headers,
    // while browser cross-site requests always attach Origin or Referer.
    const secFetchSite = request.headers['sec-fetch-site'];
    if (secFetchSite === 'cross-site') {
      throw new ForbiddenError('Cross-site CSRF check failed');
    }
    return;
  }

  const normalizedAllowed = new Set(allowedOrigins.map((o) => o.trim().toLowerCase()));
  const hostHeader = Array.isArray(request.headers.host)
    ? request.headers.host[0]
    : request.headers.host;
  if (hostHeader) {
    normalizedAllowed.add(`http://${hostHeader.toLowerCase()}`);
    normalizedAllowed.add(`https://${hostHeader.toLowerCase()}`);
  }

  if (!isAllowedRequestOrigin(sourceOrigin, Array.from(normalizedAllowed))) {
    throw new ForbiddenError(`Cross-origin mutation rejected for origin "${sourceOrigin}"`);
  }
}
