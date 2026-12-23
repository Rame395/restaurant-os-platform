/**
 * Executes a callback only if a PostgreSQL session advisory lock can be acquired
 * for the given tenant + job key, preventing duplicate cron runs across replicas.
 */
export async function withTenantAdvisoryLock<T>(
  db: unknown,
  lockKey: string,
  fn: () => Promise<T>,
): Promise<T | null> {
  const client = db as {
    $queryRawUnsafe?: <R = unknown>(sql: string, ...params: unknown[]) => Promise<R>;
  } | null;

  if (!client || typeof client.$queryRawUnsafe !== 'function') {
    return fn();
  }

  const rows = await client.$queryRawUnsafe<Array<{ locked: boolean }>>(
    'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
    lockKey,
  );
  const acquired = Boolean(rows?.[0]?.locked);
  if (!acquired) {
    return null;
  }

  try {
    return await fn();
  } finally {
    await client
      .$queryRawUnsafe('SELECT pg_advisory_unlock(hashtext($1))', lockKey)
      .catch(() => undefined);
  }
}
