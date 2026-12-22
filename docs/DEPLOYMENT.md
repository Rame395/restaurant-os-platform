# Production Deployment, Multi-Tenant Onboarding & Backup Guide

## 1. Architecture Summary

Shabankyo runs as two decoupled Node/TypeScript applications sharing Zod contracts (`@shabankyo/shared`) and backed by **PostgreSQL 16 with database-per-tenant isolation**:

- **`frontend/`**: Next.js 16 App Router (UI only, PWA manifest + service worker, CSP & security headers).
- **`backend/`**: Fastify REST + SSE API, Argon2id staff auth, Prisma ORM (`control` DB + N `tenant` DBs), background cron jobs (`no-show` every 5m, `retention` daily at 03:15 UTC).

---

## 2. Deployment Option A — Vercel (Frontend) + Managed Postgres + Node Host (Backend)

1. **Databases (Managed Postgres 16 e.g. Neon / Supabase / RDS)**:
   - Provision `restaurant_control` and `restaurant_shabankyo` databases in the same region.
   - Ensure TLS is enabled (`?sslmode=require`).
2. **Backend (Render / Fly.io / Railway / Node VPS)**:
   - Build: `pnpm --filter @shabankyo/shared build && pnpm --filter @shabankyo/backend build`
   - Run migrations: `pnpm --filter @shabankyo/backend db:migrate`
   - Start: `pnpm --filter @shabankyo/backend start` (port `4000`)
   - Required secrets (set in secret manager, never committed):
     - `NODE_ENV=production`
     - `CONTROL_DATABASE_URL`, `DEFAULT_TENANT_DATABASE_URL`, `DEFAULT_TENANT_SLUG`
     - `JWT_SECRET` (`openssl rand -hex 32`)
     - `TENANT_ENCRYPTION_KEY` (`openssl rand -hex 32`, 64 hex chars)
     - `CORS_ORIGIN=https://your-restaurant-domain.com`
     - `ALLOW_TENANT_SLUG_HEADER=false` in production (resolve solely via `X-Tenant-Host` / `Host`)
     - Optional: `RESEND_API_KEY`, `EMAIL_FROM`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SENTRY_DSN`
3. **Frontend (Vercel)**:
   - Root Directory: `.` with build command `pnpm --filter @shabankyo/shared build && pnpm --filter @shabankyo/frontend build`.
   - Set `NEXT_PUBLIC_API_URL=https://api.your-restaurant-domain.com` and `INTERNAL_API_URL=https://api.your-restaurant-domain.com`.

---

## 3. Deployment Option B — Docker / VPS with Nginx Reverse Proxy

Run PostgreSQL 16 + built backend/frontend containers on an Ubuntu VPS with Nginx or Caddy handling TLS (Let's Encrypt). **SSE endpoints require buffering disabled**:

```nginx
server {
  listen 443 ssl http2;
  server_name shabankyo.co.uk;

  location /api/v1/realtime/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_read_timeout 3600s;
  }

  location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
  }

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

---

## 4. Onboarding Additional SaaS Tenants

Each new restaurant gets an isolated PostgreSQL database (`restaurant_<slug>`) registered in `restaurant_control`:

```powershell
pnpm tenant:create -- --name "Bamboo Noodle House" --slug bamboo-noodle
```

Bind custom domains in `TenantDomain` (control DB). Next.js server components forward the visitor host via `X-Tenant-Host`, and the backend resolves the matching tenant and caches a dedicated Prisma client (`getTenantDb`).

---

## 5. PostgreSQL Backup & Restore Guide

Because each restaurant owns a dedicated database, back up **`restaurant_control`** and **every active `restaurant_<slug>` database** on the same schedule.

### Automated Daily Dump (`pg_dump` custom compressed format)

```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP=$(date -u +%Y-%m-%d_%H%M)
BACKUP_DIR=/var/backups/shabankyo/$STAMP
mkdir -p "$BACKUP_DIR"

pg_dump "$CONTROL_DATABASE_URL" -Fc -f "$BACKUP_DIR/restaurant_control.dump"
pg_dump "$DEFAULT_TENANT_DATABASE_URL" -Fc -f "$BACKUP_DIR/restaurant_shabankyo.dump"

# Prune local backups older than 30 days (ship off-site to encrypted S3/R2 first)
find /var/backups/shabankyo -maxdepth 1 -type d -mtime +30 -exec rm -rf {} +
```

### Restore & Drill Procedure

1. Create a fresh target database (`createdb restaurant_shabankyo_restore`).
2. Ensure `btree_gist` extension is permitted (required for the reservation exclusion constraint migration).
3. Restore cleanly:
   ```bash
   pg_restore --no-owner --clean --if-exists -d "$RESTORE_DATABASE_URL" restaurant_shabankyo.dump
   ```
4. Smoke test row counts (`DiningTable`, `MenuItem`, `Order`, `Payment`, `VisitRecord`) and run `pnpm --filter @shabankyo/backend exec prisma migrate status` before switching `Tenant.databaseUrlEncrypted` in `restaurant_control`.
