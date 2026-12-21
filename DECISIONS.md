# Architectural Decisions & Spec Clarifications — Shabankyo Platform

This document records the core architectural decisions, pushbacks on the initial brief, security and bug fixes over `/design/index.html`, and open questions before full rollout.

---

## 1. Architecture & Multi-Tenancy Choices

### 1.1 Database-per-Tenant Isolation (Control Plane + Tenant DBs)
- **Choice**: Two separate Prisma schemas in `/backend`:
  - `backend/prisma/control/schema.prisma` (`restaurant_control`): holds `Tenant`, `TenantDomain`, and `PlatformAdmin`.
  - `backend/prisma/tenant/schema.prisma` (`restaurant_shabankyo` and future tenants): holds all restaurant-specific data (`Settings`, `FeatureFlags`, `OpeningHours`, `MenuCategory`, `MenuItem`, `ModifierGroup`, `ModifierOption`, `FloorZone`, `DiningTable`, `Reservation`, `TableSession`, `VisitRecord`, `OrderSequence`, `Order`, `OrderLine`, `OrderStatusEvent`, `Payment`, `HeldTicket`, `Promo`, `Offer`, `ContactEnquiry`, `Customer`, `StaffUser`, `DeviceToken`, `AuditLog`).
- **Connection encryption**: `Tenant.databaseUrlEncrypted` in the control DB is encrypted at rest with **AES-256-GCM** using `TENANT_ENCRYPTION_KEY` (`backend/src/lib/crypto.ts`).
- **Client caching & strict context injection**: `getTenantDb(tenant)` caches one `PrismaClient` per tenant ID. Every request resolves `{ tenant, db, user, requestId, ip }` into `request.ctx`. Services receive `ctx` explicitly and **never** import a global Prisma client.
- **Tenant resolution order**:
  1. `X-Tenant-Slug` header (allowed only when `ALLOW_TENANT_SLUG_HEADER=true` in development/testing).
  2. `X-Tenant-Host` header (forwarded by Next.js) or HTTP `Host` header: matched against `TenantDomain`, `Tenant.domain`, or subdomain `<slug>.*`.
  3. Fallback to `DEFAULT_TENANT_SLUG` when no host/slug matches in single-tenant local dev.

### 1.2 Prisma 6 Dual-Schema Client Generation
- **Choice**: Pin Prisma `^6.6.0` with explicit client output paths (`backend/src/generated/control-client` and `backend/src/generated/tenant-client`).
- **Why**: Prisma 6 supports dynamic per-tenant `datasources: { db: { url } }` instantiation directly in `PrismaClient` without adapter boilerplate, keeping `getTenantDb(tenant)` simple, deterministic, and fast.

### 1.3 Money, Tax & Timestamps
- **Money**: Stored and calculated exclusively as **integer minor units (pence)** (`Int`) in PostgreSQL, `@shabankyo/shared`, and `/backend`. Formatting to `£` (or tenant `currencySymbol`) happens only at UI/receipt boundaries (`formatMoney`).
- **VAT**: Configured per tenant in `Settings.vatRateBp` (basis points, e.g. `2000` = 20.00%, `pricesIncludeVat = true`). VAT is extracted from the discounted food/drink total using `Math.round(netMinor * vatRateBp / (10000 + vatRateBp))` matching `/design/index.html`. Service charge is applied to the discounted VAT-inclusive net total, matching the prototype.
- **Timestamps**: Stored in UTC `DateTime` (`TIMESTAMPTZ` in Postgres) and formatted in the tenant's configured `Settings.timezone` (`Europe/London` by default).

### 1.4 Double-Booking Prevention Readiness
- `Reservation` includes UTC `slotStartAt` and `slotEndAt` columns from Day 1 alongside `date` and `time` so Phase 3 can add a PostgreSQL `btree_gist` `EXCLUDE USING gist` constraint cleanly in a SQL migration.

---

## 2. Pushbacks on the Brief

### 2.1 Auth: Fastify-Owned Cookie Sessions Instead of NextAuth v5 (Auth.js)
- **Brief suggestion**: "Auth.js (NextAuth v5) with credentials + staff PIN; role-based access" alongside "Separate Node.js + TypeScript REST API using Fastify... Owns all business logic, auth, realtime..." and "Auth uses httpOnly secure cookies issued by the backend."
- **Pushback**: Using Auth.js inside Next.js alongside a separate Fastify REST API creates split-brain session ownership (either Next.js has to mint tokens the backend trusts via shared secret, or Fastify cannot issue/revoke sessions directly for SSE `/kitchen` and `/display`).
- **Decision**: **Fastify owns authentication 100%**.
  - Endpoints: `POST /api/v1/auth/login` (email + password), `POST /api/v1/auth/pin` (staff PIN pad), `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `GET /api/v1/auth/staff`.
  - Passwords and PINs are hashed with **Argon2id** (`@node-rs/argon2`).
  - Fastify issues an `httpOnly`, `SameSite=Lax` (and `Secure` in production) signed JWT cookie (`sbk_session`) containing `{ sub, tenantId, role, tv }` (`tokenVersion`), verified by Fastify middleware on every protected API and SSE route.
  - Because `tenantId` is embedded in the JWT and verified against `ctx.tenant.id`, a session cookie from Tenant A can never access Tenant B.
  - Next.js stays purely UI/BFF-forwarding (forwarding `Cookie` and `X-Tenant-Host` headers during SSR).

### 2.2 PostgreSQL Naming & Local Setup
- **Decision**: Database names are strictly lowercase `snake_case` (`restaurant_control`, `restaurant_shabankyo`, and `restaurant_<slug_snake>` for provisioned tenants) to avoid case-quoting issues in PostgreSQL.

---

## 3. Prototype Bugs & Security Issues Fixed on the Server

Inspecting `/design/index.html` revealed several prototype shortcuts that are fixed in the backend architecture:
1. **`localStorage` as a database**: Replaced with PostgreSQL per-tenant storage and server-side business logic.
2. **PII exposure in reservations**: Prototype stored full `phone` and `email` in browser storage alongside reservations. In our backend, public reservation queries will return only `firstName + lastInitial` and never expose `phone`, `email`, or full surnames.
3. **Client-side order numbers & totals**: Prototype generated sequential order numbers (`sbk_seq`) and computed promo/total maths on the client. Now `OrderSequence` in PostgreSQL guarantees atomic sequential order numbers, and `@shabankyo/shared` + `/backend` services enforce authoritative server-side pricing.
4. **Hard-coded constants**: `PROMOS`, `VAT_RATE`, `BOOKING_MINUTES`, `HOURS`, `TABLES`, `ZONES`, `MENU`, `OFFERS`, and brand colours are now stored in the tenant database and seeded from the prototype data, with zero restaurant-specific hard-coding in application logic.
5. **Unauthenticated staff portal**: Prototype let anyone click `#/pos` or `#/kitchen`. Now `/pos`, `/kitchen`, `/floor`, `/admin` require server-verified `StaffUser` authentication and role-based authorization (`OWNER`, `MANAGER`, `WAITER`, `KITCHEN`, `CASHIER`).
6. **Silent reset vs explicit update**: Prototype noted changed lines resetting status to `'new'`. Schema includes `version` (optimistic locking), `isUpdated` / `updatedBadge`, `OrderLine.status`, and `OrderStatusEvent` audit log for Phase 4.

---

## 4. Open Questions for Product / Client

1. **Email sender domain (Phase 3)**: Which verified domain should Resend use for booking confirmations and contact enquiries (e.g., `bookings@shabankyo.co.uk`)?
2. **Online order acceptance (Phase 4)**: Should `Settings.autoAcceptOnlineOrders` default to `true` (enters kitchen `RECEIVED` queue immediately) or `false` (staff must accept on POS first)? Seeded as `true` to match prototype behaviour.
3. **Table cleaning state (Phase 5)**: When the final bill on a `TableSession` is paid, should the table transition to `NEEDS_CLEANING` (staff taps *Clear* on `/floor`) or immediately to `AVAILABLE`? Added `Settings.requireTableCleaning` (seeded `false` by default so auto-freeing works immediately, configurable in Admin).
4. **Demo PINs in production**: Seeded dev staff PINs (`1111`–`5555`) are for local development; should `tenant:create` require explicit owner email/password flags in production rather than seeding default PINs? (Planned: `--no-demo-staff` / production guard.)
