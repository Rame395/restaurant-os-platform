import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv, resetEnvCacheForTest } from './env.js';

const ORIGINAL_ENV = { ...process.env };

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL_ENV);
  resetEnvCacheForTest();
}

describe('production environment & security defaults', () => {
  afterEach(() => {
    restoreEnv();
  });

  it('defaults ALLOW_TENANT_SLUG_HEADER to false in production and rejects weak placeholder secrets', () => {
    process.env.NODE_ENV = 'production';
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@db.example.com:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL =
      'postgresql://u:p@db.example.com:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'ci-only-secret-key-must-be-at-least-32-chars-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0000000000000000000000000000000000000000000000000000000000000000';
    resetEnvCacheForTest();

    expect(() => loadEnv()).toThrow(/Unsafe production environment configuration/);

    process.env.JWT_SECRET = 'b4c9e8d7a6f512340987fedcba654321aabbccddeeff9988';
    process.env.TENANT_ENCRYPTION_KEY =
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    delete process.env.ALLOW_TENANT_SLUG_HEADER;
    resetEnvCacheForTest();

    const env = loadEnv();
    expect(env.ALLOW_TENANT_SLUG_HEADER).toBe(false);
    expect(env.COOKIE_SAMESITE).toBe('lax');
  });

  it('serves tenant-free /healthz and fails closed on /api/v1/metrics without METRICS_TOKEN in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@db.example.com:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL =
      'postgresql://u:p@db.example.com:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'b4c9e8d7a6f512340987fedcba654321aabbccddeeff9988';
    process.env.TENANT_ENCRYPTION_KEY =
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    delete process.env.METRICS_TOKEN;
    resetEnvCacheForTest();

    const app = await buildApp();
    try {
      const hz = await app.inject({ method: 'GET', url: '/healthz' });
      expect(hz.statusCode).toBe(200);
      expect(hz.json()).toMatchObject({ status: 'ok', service: 'shabankyo-api' });

      const metrics = await app.inject({ method: 'GET', url: '/api/v1/metrics' });
      expect(metrics.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});
