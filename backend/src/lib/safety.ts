const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'db']);

/**
 * Refuses to run destructive or demo seed logic against production-looking databases
 * unless `--force` is explicitly provided.
 */
export function assertSafeToSeed(databaseUrl: string, force = false): void {
  if (force) return;

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('Invalid database URL passed to seed safety check.');
  }

  const host = parsed.hostname.toLowerCase();
  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();

  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to seed non-local database host "${host}". Pass --force to override.`,
    );
  }

  if (dbName.includes('prod') || dbName.includes('live') || host.includes('prod')) {
    throw new Error(
      `Refusing to seed production-named database "${dbName}". Pass --force to override.`,
    );
  }
}
