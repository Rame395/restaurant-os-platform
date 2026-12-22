# Shabankyo Restaurant Platform (SaaS-Ready)

Production-grade, database-per-tenant restaurant platform for **Shabankyo** ("A taste of Japan, Thailand and China"), built from the approved `/design/index.html` design system.

## Architecture Overview

- **`/frontend`** (`@shabankyo/frontend`): Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS v4 with flat-colour design tokens. Pure UI layer; communicates with `/backend` over HTTP/SSE.
- **`/backend`** (`@shabankyo/backend`): Fastify + TypeScript REST API, Zod validation, Prisma 6 (control plane DB + per-tenant DB), Argon2id auth, httpOnly JWT cookies, and SSE realtime hub.
- **`/packages/shared`** (`@shabankyo/shared`): Shared Zod schemas, enums, and integer-pence money/VAT calculation helpers.
- **`/design/index.html`**: Approved static prototype (reference only).

See [DECISIONS.md](./DECISIONS.md) for architecture decisions and rationale.

---

## Prerequisites

- **Node.js** 22+ (tested on v24.14.0)
- **pnpm** 10+ (tested on v11.9.0)
- **PostgreSQL 16+** (via Docker Compose or local PostgreSQL installation)

---

## Quick Start (Local Development)

### 1. Configure environment variables

Copy the example env files (never commit `.env` files):

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

Update `backend/.env` with your local PostgreSQL credentials, a 32+ char `JWT_SECRET`, and a 64-hex-char `TENANT_ENCRYPTION_KEY`:

```env
CONTROL_DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/restaurant_control?schema=public"
DEFAULT_TENANT_DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/restaurant_shabankyo?schema=public"
DEFAULT_TENANT_SLUG="shabankyo"
JWT_SECRET="replace-with-at-least-32-character-random-secret"
TENANT_ENCRYPTION_KEY="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
CORS_ORIGIN="http://localhost:3000"
ALLOW_TENANT_SLUG_HEADER="true"
```

### 2. Start PostgreSQL

**Option A — Docker Compose** (creates `restaurant_control` and `restaurant_shabankyo` automatically):

```powershell
docker compose up -d
# If local PostgreSQL already occupies port 5432:
# $env:POSTGRES_PORT = "5433"; docker compose up -d --wait
```

**Option B — Local PostgreSQL**: Ensure PostgreSQL is running on `localhost:5432` and both `restaurant_control` and `restaurant_shabankyo` databases exist.

### 3. Install dependencies, generate Prisma clients, migrate & seed

```powershell
pnpm install
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```

### 4. Run frontend & backend together

```powershell
pnpm dev
```

- Frontend: http://localhost:3000
- Backend API: http://localhost:4000
- Health endpoint: http://localhost:4000/api/v1/health

---

## Provisioning a New Tenant (Multi-Tenant CLI)

Create a dedicated PostgreSQL database, run tenant migrations, seed defaults, and register the tenant in `restaurant_control`:

```powershell
pnpm tenant:create -- --name "Demo Bistro" --slug demo-bistro
```

Test resolving the new tenant in development using the `X-Tenant-Slug` header:

```powershell
curl.exe -H "X-Tenant-Slug: demo-bistro" http://localhost:4000/api/v1/health
```

---

## Development Staff Accounts (Seeded)

| Role | Email | Password | PIN |
|---|---|---|---|
| OWNER | `owner@shabankyo.local` | `shabankyo-owner-dev` | `1111` |
| MANAGER | `manager@shabankyo.local` | `shabankyo-manager-dev` | `2222` |
| WAITER | `waiter@shabankyo.local` | `shabankyo-waiter-dev` | `3333` |
| KITCHEN | `kitchen@shabankyo.local` | `shabankyo-kitchen-dev` | `4444` |
| CASHIER | `cashier@shabankyo.local` | `shabankyo-cashier-dev` | `5555` |

---

## Staff Screens (Auth Required)

- **`/staff/login`** — PIN & email/password login
- **`/pos`** — POS Till (categories, dish grid, modifiers, discounts/promo, Hold/Recall, Send/Update to Kitchen, Cash/Card/Split/optional Stripe payment settlement, 80mm print receipt, and Daily Sales summary)
- **`/kitchen`** — Kitchen Display System (live SSE updates, 4 status columns, station filters, timers, Undo, Manager-PIN Void, `UPDATED` edit-after-send badge)
- **`/floor`** — Live floor plan & table status
- **`/admin`** — Manager/Owner Admin Console (Menu CRUD & one-tap 86 toggle with live POS sync, Tables/Zones, Opening Hours & Special Days, Promos & Offers, Staff CRUD, Settings/Feature Flags/Display Tokens/GDPR, Daily/Weekly Reports + CSV Export, and Audit Log viewer)

## Customer Hall Display (Device Token Auth)

- **`/display?token=sbk_disp_dev_shabankyo_hall_0001`** — 16:9 airport-style collection screen (Preparation / Ready — Please Collect columns, opt-in ready chime, auto-fade, idle offers showcase, and exponential-backoff SSE reconnect). Shows order numbers and first-name initial only.
- Owners/Managers can issue or revoke device tokens via `GET/POST /api/v1/display/tokens` and `DELETE /api/v1/display/tokens/:id`.

---

## Documentation & Production Hardening

- **Deployment, Multi-Tenant Onboarding & Backups**: See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).
- **CI Pipeline**: [.github/workflows/ci.yml](./.github/workflows/ci.yml) runs typecheck, Vitest unit tests, workspace builds, and the 50-concurrent-orders load check against PostgreSQL 16.
- **PWA & Three.js Hero**: Installable offline-safe manifest (`/manifest.webmanifest`, `/sw.js`), strict frontend CSP & Permissions-Policy headers, same-origin CSRF origin checks on cookie-authenticated mutations, daily UK GDPR retention cron (`03:15 UTC`), optional `SENTRY_DSN` exception hook, and lazy-loaded Three.js hero gated by `FeatureFlags.threeHero` (`false` by default, disabled under `prefers-reduced-motion`).

---

## Scripts

- `pnpm dev` — Start both backend (`:4000`) and frontend (`:3000`)
- `pnpm build` — Build shared, backend, and frontend
- `pnpm typecheck` — Run TypeScript strict type checking across all workspaces
- `pnpm test` — Run unit tests (`packages/shared` and `backend`)
- `pnpm test:e2e` — Run Playwright end-to-end tests (`tests/e2e`, set `E2E_BASE_URL` / `E2E_API_URL` if running against custom ports)
- `pnpm test:load` — Run 50-concurrent-orders database concurrency stress test (`tests/load/concurrent-orders.ts`)
- `pnpm db:generate` — Generate Prisma clients for control and tenant schemas
- `pnpm db:migrate` — Apply control and default tenant database migrations
- `pnpm db:seed` — Seed control DB and default Shabankyo tenant DB
- `pnpm tenant:create` — Provision a new tenant database and register it
