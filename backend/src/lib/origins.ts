const DEV_LOCAL_ORIGIN_RE =
  /^http:\/\/(?:[a-z0-9-]+\.)?(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;

/**
 * Checks whether an HTTP Origin matches the configured CORS whitelist.
 * Outside production, also permits local dev ports and multi-tenant `*.localhost`
 * subdomains (e.g. `http://localhost:3001`, `http://sakura.localhost:3000`).
 */
export function isAllowedRequestOrigin(
  origin: string | undefined,
  allowedOrigins: string[],
  nodeEnv: string = process.env.NODE_ENV ?? 'development',
): boolean {
  if (!origin) return true;
  const cleanOrigin = origin.trim().toLowerCase();
  if (!cleanOrigin) return false;

  for (const allowed of allowedOrigins) {
    if (allowed.trim().toLowerCase() === cleanOrigin) {
      return true;
    }
  }

  if (nodeEnv !== 'production' && DEV_LOCAL_ORIGIN_RE.test(cleanOrigin)) {
    return true;
  }

  return false;
}
