import { TooManyRequestsError } from './errors.js';

interface LockoutEntry {
  failures: number;
  lockedUntilMs: number | null;
  lastFailureAtMs: number;
}

const FAILURE_THRESHOLD = 5;
const BASE_LOCK_MS = 30_000; // 30s -> 60s -> 120s -> 240s -> 480s -> capped at 900s
const MAX_LOCK_MS = 900_000; // 15 minutes
const STALE_RESET_MS = 60 * 60_000; // Clear stale counters after 1 hour of inactivity

const store = new Map<string, LockoutEntry>();

function pruneIfNeeded(key: string, entry: LockoutEntry, nowMs: number): LockoutEntry | null {
  if (nowMs - entry.lastFailureAtMs > STALE_RESET_MS && (!entry.lockedUntilMs || nowMs >= entry.lockedUntilMs)) {
    store.delete(key);
    return null;
  }
  return entry;
}

/**
 * Throws `TooManyRequestsError` if any tracking key (email, PIN target, or IP)
 * is currently inside an exponential backoff lockout window.
 */
export function assertNotLockedOut(keys: string[], nowMs = Date.now()): void {
  let maxWaitMs = 0;
  for (const key of keys) {
    const raw = store.get(key);
    if (!raw) continue;
    const entry = pruneIfNeeded(key, raw, nowMs);
    if (!entry || !entry.lockedUntilMs) continue;
    if (nowMs < entry.lockedUntilMs) {
      maxWaitMs = Math.max(maxWaitMs, entry.lockedUntilMs - nowMs);
    }
  }
  if (maxWaitMs > 0) {
    const retryAfterSec = Math.max(1, Math.ceil(maxWaitMs / 1000));
    throw new TooManyRequestsError(
      `Too many failed login attempts. Try again in ${retryAfterSec}s.`,
      { retryAfterSec },
    );
  }
}

/**
 * Records a failed authentication attempt and applies exponential lockout once
 * consecutive failures reach `FAILURE_THRESHOLD`.
 */
export function recordLoginFailure(
  keys: string[],
  nowMs = Date.now(),
): { failures: number; lockedUntilMs: number | null } {
  let highestFailures = 0;
  let latestLock: number | null = null;

  for (const key of keys) {
    const raw = store.get(key);
    const existing = raw ? pruneIfNeeded(key, raw, nowMs) : null;
    const failures = (existing?.failures ?? 0) + 1;

    let lockedUntilMs: number | null = existing?.lockedUntilMs ?? null;
    if (failures >= FAILURE_THRESHOLD) {
      const exponent = failures - FAILURE_THRESHOLD;
      const durationMs = Math.min(MAX_LOCK_MS, BASE_LOCK_MS * Math.pow(2, exponent));
      lockedUntilMs = nowMs + durationMs;
    }

    store.set(key, {
      failures,
      lockedUntilMs,
      lastFailureAtMs: nowMs,
    });

    highestFailures = Math.max(highestFailures, failures);
    if (lockedUntilMs !== null) {
      latestLock = Math.max(latestLock ?? 0, lockedUntilMs);
    }
  }

  return { failures: highestFailures, lockedUntilMs: latestLock };
}

export function clearLoginFailures(keys: string[]): void {
  for (const key of keys) {
    store.delete(key);
  }
}

export function resetLockoutStoreForTest(): void {
  store.clear();
}
