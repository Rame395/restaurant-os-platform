import 'dotenv/config';
import { z } from 'zod';

const emptyToUndefined = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().min(1).default('0.0.0.0'),
  CONTROL_DATABASE_URL: z.string().url('CONTROL_DATABASE_URL must be a valid PostgreSQL URL'),
  DEFAULT_TENANT_DATABASE_URL: z
    .string()
    .url('DEFAULT_TENANT_DATABASE_URL must be a valid PostgreSQL URL'),
  DEFAULT_TENANT_SLUG: z
    .string()
    .regex(/^[a-z0-9-]+$/, 'DEFAULT_TENANT_SLUG must be lowercase alphanumeric/hyphen')
    .default('shabankyo'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  TENANT_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'TENANT_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
  ALLOW_TENANT_SLUG_HEADER: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RESEND_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  EMAIL_FROM: z.string().email().default('bookings@shabankyo.local'),
  STRIPE_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  STRIPE_WEBHOOK_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SENTRY_DSN: z.preprocess(emptyToUndefined, z.string().url().optional()),
  REDIS_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  METRICS_TOKEN: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  S3_ENDPOINT: z.preprocess(emptyToUndefined, z.string().url().optional()),
  S3_REGION: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  S3_BUCKET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  S3_ACCESS_KEY_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  S3_SECRET_ACCESS_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  S3_PUBLIC_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  S3_SERVE_MODE: z.enum(['proxy', 'direct']).default('proxy'),
  TENANT_DB_MAX_CLIENTS: z.coerce.number().int().min(1).max(500).default(50),
  TENANT_DB_IDLE_TTL_MS: z.coerce.number().int().min(10_000).default(900_000),
});

export type BackendEnv = Omit<z.infer<typeof EnvSchema>, 'ALLOW_TENANT_SLUG_HEADER'> & {
  ALLOW_TENANT_SLUG_HEADER: boolean;
};

let cachedEnv: BackendEnv | null = null;

export function loadEnv(): BackendEnv {
  if (cachedEnv) return cachedEnv;

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid backend environment configuration:\n${details}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === 'production';

  if (isProd) {
    const errors: string[] = [];
    if (
      data.JWT_SECRET.includes('replace-with') ||
      data.JWT_SECRET.includes('dev-only') ||
      data.JWT_SECRET.includes('ci-only')
    ) {
      errors.push('JWT_SECRET must not use a development/example/CI placeholder in production');
    }
    if (
      /^0{64}$/.test(data.TENANT_ENCRYPTION_KEY) ||
      data.TENANT_ENCRYPTION_KEY.toLowerCase() ===
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    ) {
      errors.push('TENANT_ENCRYPTION_KEY must not use a placeholder key in production');
    }
    if (data.RESEND_API_KEY && data.EMAIL_FROM.toLowerCase().endsWith('.local')) {
      errors.push('EMAIL_FROM must use a verified domain (not .local) when RESEND_API_KEY is set');
    }
    if (errors.length > 0) {
      throw new Error(
        `Unsafe production environment configuration:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
      );
    }
  }

  cachedEnv = {
    ...data,
    ALLOW_TENANT_SLUG_HEADER: data.ALLOW_TENANT_SLUG_HEADER ?? !isProd,
  };
  return cachedEnv;
}

export function resetEnvCacheForTest(): void {
  cachedEnv = null;
}
