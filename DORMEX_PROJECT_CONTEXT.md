# DORMEX Project Context and Engineering Handover

**Audience:** future DORMEX maintainers and AI coding agents.
**Institutional context:** Siddaganga Institute of Technology (SIT), Tumakuru, Karnataka, India.
**Repository:** [`raw-swag/DORMEX`](https://github.com/raw-swag/DORMEX).
**Last checked:** 2026-12-25. This document distinguishes source facts, dashboard observations, and owner-provided environment details. It is not an authorization to operate any hosted system.

## 1. Release and worktree snapshot

- PR #23 is merged to `main` at `97febd7e4056aaad1c12acb8f534113275c5f476` (GitHub PR evidence and signed-in Vercel/Render dashboard observations).
- Vercel showed the merge commit as a Ready Production deployment. The Production environment lists `dormex-sit.vercel.app` and `dormex-three.vercel.app` among its domains; these are aliases in the same Vercel Production environment, not evidence of separate staging deployments.
- The local checkout remains `feat/dormex-production-engineering-baseline` at `3d8cffee105068f6a9c32ceeebd56490893ee21c`. It is not the merged `main` commit.
- The working tree already contains local modifications to `CHANGELOG.md`, `README.md`, `docs/implementation-status.md`, `src/app.ts`, `src/client/App.tsx`, and `tests/executive_colleges_management.test.ts`; `DORMEX_PROJECT_CONTEXT.md` and the two student import artifacts are untracked. Preserve them. This documentation task did not alter the application source files or inspect the student import artifacts.
- The local source changes include an Executive Console path for a system-scoped `SUPER_ADMIN` with `executive.access`; this is local/uncommitted work and must not be assumed present in the merged Production deployment. The dedicated `PLATFORM_EXECUTIVE` path remains separate.

## 2. Product overview

DORMEX is an institutional hostel allocation and management platform. It covers student admission and onboarding, hostel building/room/seat inventory, eligibility and priority, allocation cycles, roommate coordination, complaints, room changes, notifications, and administrative audit workflows.

Target user groups are students, Hostel Office, wardens and deputy wardens, chief wardens, institutional Super Admins, and platform executives. The UI presents workflows, while PostgreSQL-backed services enforce identity, scope, permission, eligibility, queue, and allocation state.

“Implemented” means source code exists. It does not establish that a feature is configured, migrated, or exercised with the data in a particular hosted environment.

## 3. Release architecture assessment

### Frontend and Vercel

The React/Vite app is built to `dist/client`. `vercel.json` sends `/api/*`, `/health`, and `/readyz` to `api/proxy.ts`; the SPA fallback serves the client for app routes. Client requests use relative `/api` paths in `src/client/api/`.

`api/proxy.ts` chooses its upstream from runtime indicators:

| Vercel/runtime mode | Source behavior |
| --- | --- |
| Preview or `VITE_APP_ENV=staging` | `STAGING_API_BASE_URL`, then `VITE_API_BASE_URL`; rejects a list of known production hosts |
| Production or `VITE_APP_ENV=production` | Fixed `https://dormex-api.onrender.com` |

The Vercel dashboard showed Production on merged commit `97febd7`, with `dormex-sit.vercel.app` and `dormex-three.vercel.app` listed in the same Production domain set (along with `raw-swag.xyz`, `www.raw-swag.xyz`, and generated Vercel domains). This resolves the reported domain discrepancy: the two `dormex-*.vercel.app` domains are Production aliases for one project environment. Dashboard env values were not opened or revealed.

**Finding:** current source maps both Production aliases to the old `dormex-api` backend. The new `dormex-api-staging` is not selected by the Production branch of the proxy. The Vercel deployment being the merged commit does not change that hardcoded route. Production is therefore not currently wired to the owner-designated newer institutional backend.

### Render services

| Service | Identity and observed status | Data relationship / caveat |
| --- | --- | --- |
| `dormex-api` — `https://dormex-api.onrender.com` | Render dashboard showed repository branch `main`, last successful deployment at `97febd7`, and auto-deploy disabled. | Owner identifies it as the legacy service connected to the older demo Neon project. Preserve its records. Its exact current database identity and SMTP behavior were not independently verified. |
| `dormex-api-staging` — `https://dormex-api-staging.onrender.com` | Owner’s last confirmed deployment report identifies branch `feat/dormex-production-engineering-baseline` and commit `3d8cffee105068f6a9c32ceeebd56490893ee21c`. The current Render deployment was not independently rechecked in this assessment. | Owner identifies it as connected to the newer Neon environment. Current deploy SHA, health state, database identity, migration history, and SMTP status remain unverified. |

### Backend release comparison

GitHub’s read-only compare between the owner-reported staging commit `3d8cffee105068f6a9c32ceeebd56490893ee21c` and merged `main` commit `97febd7e4056aaad1c12acb8f534113275c5f476` reports `97febd7` one commit ahead, `3d8cffee` as the merge base, and **zero changed files**. The `97febd7` commit is the merge commit for PR #23; its resulting tree matches the feature commit. Therefore, if Render is still running `3d8cffee`, its application source tree is compatible with the merged application code without a source-code change. This does not verify the live service still runs that SHA, the runtime configuration, or database schema compatibility.

There are no application file or migration file differences between these two trees. The code contains the same checked-in migrations through `065` and the same `src/db/schema.ts` compatibility DDL. This does not mean migration `065` or earlier changes have been applied to the newer Neon database.

`src/server.ts`/`scripts/start-prod.js` create the Fastify app and listen using `process.env.PORT` with `0.0.0.0` hosting defaults in production/Render. Render does not execute migrations automatically from source merely because the service starts; `AUTO_MIGRATE` defaults off in staging/production. `AUTO_SEED` similarly defaults off. Actual service settings must still be checked without exposing values.

### Neon projects and compatibility

The signed-in Neon Console project list showed two distinct projects, `dormex-staging` and `dormex-staging-rehearsal`, in the Singapore region. The owner identifies:

- `dormex-staging` as the older project containing demo data and used by the legacy API.
- `dormex-staging-rehearsal` as the intended newer institutional project, with database `dormex_staging` and runtime-role names `dormex_staging_runtime`, `dormex_staging_app`, and `dormex_staging_runtime_v2`.

No SQL query, connection-string inspection, migration-history query, schema comparison, row inspection, or backup listing was performed. The name/project association and role list above are owner-provided, not runtime-verified. Compatibility between the newer database and the current merged API is **unknown**. Backup/restore readiness is **unknown**. Do not run `npm run migrate`, seed, import, or bootstrap to answer these questions.

### Production readiness

**NO-GO for institutional traffic through the current Vercel Production route** until the owner approves and validates the frontend-to-backend-to-database chain. The route currently reaches the legacy API host. The application source tree at the last owner-reported staging SHA matches merged `main`, but Render’s current deployed SHA and the newer database’s migration/backup and SMTP state have not been verified. Do not infer readiness from a Vercel “Ready” label or an API health response alone.

No environment, routing, domain, database, or deployment change was made during this handover. The exact future change is an owner decision: choose the intended production backend and then make a reviewed Vercel proxy/configuration change that selects it while retaining separate Preview/Staging routing. After that, align the Render API code with the approved release and verify database identity, schema history, backup recovery, CORS/cookies, and SMTP before institutional use. Do not point the new service at the old demo database or overwrite either database.

## 4. Institutional production cutover plan

This is a plan only. No routing, environment, database, or service setting has been changed.

### Render service configuration

For the owner-designated institutional service, set the runtime to production semantics even though the Render service name ends in `-staging`:

| Variable | Required configuration |
| --- | --- |
| `NODE_ENV` | `production` (also enforced by `scripts/start-prod.js` if unset) |
| `DORMEX_APP_ENV` | `production` for institutional service. Keeping `staging` leaves staging policy active and staging email restrictions confusingly enabled. |
| `HOST` | `0.0.0.0`; the start script supplies this default in production. |
| `PORT` | Let Render inject it; do not pin a port that disagrees with Render. |
| `DATABASE_URL` | Neon pooled connection for the selected database, using an owner-approved least-privilege runtime role. Keep the URL only in Render’s secret store. Do not use the database owner credential for ordinary API traffic. |
| `EXPECTED_DATABASE_NAME` | `dormex_staging` (exact match guard). |
| `EXPECTED_DATABASE_HOST` or `EXPECTED_NEON_COMPUTE_ENDPOINT` | Set the independently verified Neon endpoint identity as an additional fail-closed identity check. Do not copy the hostname/ID from an old project. |
| `JWT_SECRET` | Independently generated high-entropy value, at least 32 characters, not a development fallback. Changing it invalidates existing signed sessions/tokens. |
| `COOKIE_SECRET` | Independently generated high-entropy value, at least 32 characters, not a development fallback. Changing it invalidates signed cookies. |
| `CORS_ALLOWED_ORIGINS` | Comma-separated exact HTTPS browser origins for active Vercel domains, with no trailing slash or path. Current dashboard domains are `https://dormex-sit.vercel.app`, `https://dormex-three.vercel.app`, `https://raw-swag.xyz`, `https://www.raw-swag.xyz`, `https://dormex-saugat-rauniyars-projects.vercel.app`, and `https://dormex-git-main-saugat-rauniyars-projects.vercel.app`. If the owner keeps all six public, include all six; otherwise include only the owner-approved domains. |
| `FRONTEND_ORIGIN` | Canonical HTTPS frontend origin used to build activation/reset links; recommended canonical choice is `https://dormex-sit.vercel.app`. |
| `AUTO_MIGRATE` | Explicit `false` during normal service startup. |
| `AUTO_SEED` | Explicit `false`; never seed institutional data. |
| `PG_SSL` | Optional; Neon URLs are recognized as TLS-required by the source. |
| `PG_SSL_REJECT_UNAUTHORIZED` | Do not set to `false` for Neon; retain certificate verification. |
| `PG_MAX_CONNECTIONS`, `PG_IDLE_TIMEOUT_MS`, `PG_CONNECTION_TIMEOUT_MS` | Optional pool tuning; current defaults are 20, 30000 ms, and 5000 ms. Confirm Render plan and Neon connection limits before changing. |
| `EMAIL_PROVIDER` | Explicit `smtp` or `resend`; choose and verify one. For SMTP, the runtime provider is `SMTP_GATEWAY` only if all required SMTP credentials are configured. |
| SMTP settings | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `SMTP_FROM_EMAIL`. `SMTP_PORT` defaults to `587`; `SMTP_SECURE` is true only for literal `true`; sender fallback order is `SMTP_FROM_EMAIL` → `SMTP_FROM` → `SMTP_USER`. Do not expose values. |
| Resend alternative | If chosen instead of SMTP: `RESEND_API_KEY` and `EMAIL_FROM`; use a real sender domain/provider configuration. |
| Existing MFA secret (conditional) | Preserve the current `MFA_ENCRYPTION_KEY_V1` or `MFA_ENCRYPTION_SECRET` value if existing TOTP secrets in this database were encrypted with it. Do not rotate or replace it without a planned re-encryption/recovery process. |

Do not configure `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, or `INITIAL_ADMIN_HASH` as a shortcut; an existing administrator must not be created or overwritten by cutover. Platform Executive variables are only needed if the separate executive login is intentionally operated. No application source requires a production database owner role for request handling.

**Email risk:** the current staging SMTP adapter does not enforce the staging allowlist. Do not promote with a staging SMTP relay whose recipients are unrestricted. Verify the active provider and relay/recipient policy before any real email workflow. Do not send a test message to institutional users as a configuration check.

### Vercel Production routing

Current `api/proxy.ts` has **no environment variable for Production API destination**; Production is hardcoded to `https://dormex-api.onrender.com`. Adding a Vercel variable alone will have no effect until proxy code reads it.

Recommended reviewed code/config pair:

1. Change `resolveProxyTarget()` so the Production branch reads a server-side, non-`VITE_` variable named `PRODUCTION_API_BASE_URL`, validates HTTPS and the approved exact host `dormex-api-staging.onrender.com`, and fails closed if absent/invalid.
2. In Vercel **Production** only, set `PRODUCTION_API_BASE_URL=https://dormex-api-staging.onrender.com` and `VITE_APP_ENV=production`.
3. Preserve current Preview isolation. Do not point Preview at the institutional service after it contains real records. A dedicated preview API/database is required. Until one exists, leave Preview’s staging target unset so the existing proxy fails closed instead of exposing institutional data.
4. Keep `/api/*`, `/health`, `/readyz`, and SPA rewrites in `vercel.json` unchanged. Preserve the proxy’s cookie forwarding and host-only `Set-Cookie` rewrite. Keep the approved Vercel aliases; confirm all allowed browser origins in the Render CORS/CSRF list.

Canonical host decision: `FRONTEND_ORIGIN` should use one owner-selected primary (recommended `https://dormex-sit.vercel.app`). If both `dormex-sit` and `dormex-three` remain public entry points, allow both exact origins in `CORS_ALLOWED_ORIGINS`; cookies remain host-only and are not shared between aliases.

### Migration and backup gates

1. Identify the precise Neon project, branch, database, runtime role, compute endpoint, and identity marker through owner-controlled dashboard/authorized diagnostics. Do not use a database URL copied from Render to establish identity.
2. Read the applied migration history using a read-only query or approved Neon tooling. Compare it with migration files `054`–`065`, the migration manifest, and `src/db/schema.ts` compatibility DDL. A successful `/readyz` only proves a database connection, not schema readiness.
3. Review every pending migration and compatibility DDL effect for its effect on current student, inventory, account, and allocation records. Rehearse against an isolated Neon branch first. `runMigrations()` is mutating and only runs at API startup when `AUTO_MIGRATE=true`; `npm run migrate` is also mutating. Keep auto-migration off during cutover and use a separately approved, controlled migration action if needed.
4. Before migration or traffic cutover, make a protected logical `pg_dump` in custom format to access-controlled storage and verify it with `pg_restore --list`; restore it to a separate isolated database and confirm the restoration is usable. Keep restore credentials out of logs and shell history.
5. Check the project’s actual Neon plan and configured history window in the Neon Console. Neon instant restore can restore a branch within its retained history window; restoring overwrites the selected branch and temporarily interrupts connections. Scheduled snapshots depend on plan availability. These are provider capabilities, not evidence a snapshot/restore point currently exists for this project. See [Neon branch restore](https://neon.com/docs/postgres/backup-restore/branch-restore) and [Neon history window](https://neon.com/docs/postgres/backup-restore/history-window).
6. Record a tested rollback that keeps the newer institutional database as the data source. Do not rollback the Vercel proxy to the legacy `dormex-api`, because that would serve the old demo dataset to institutional users. Code rollback does not reverse database changes.

### Shortest safe cutover sequence

1. Confirm Render still runs `3d8cffee...`; verify its service and environment identity without opening secret values. Confirm the GitHub comparison: it is the exact source tree of merged `97febd7`.
2. Confirm the newer Neon identity and current schema/migration history. Back up and restore-test before any required migration. If the schema is not ready, rehearse and approve the required migration separately; do not cut traffic first.
3. Confirm the app config in the table above, SMTP and email-link origin, MFA encryption key continuity, CORS/CSRF origins, health/readiness, and the existing account/session compatibility. Keep `AUTO_MIGRATE=false` and `AUTO_SEED=false`.
4. Ensure Vercel Preview has an isolated noninstitutional backend/database or fails closed. Review and merge the small Production proxy variable support change separately from infrastructure edits.
5. Set the Render service to production semantics with the verified Neon database and provider configuration; deploy the merged tree only after configuration review. Verify `/health`, `/readyz`, and a safe authorized read-only workflow, without test emails or student mutations.
6. Set Vercel Production’s server-only `PRODUCTION_API_BASE_URL` and `VITE_APP_ENV=production`; deploy only after explicit owner approval. Verify from each intended Vercel origin that API requests, cookies, CSRF-protected session restore, and activation/reset links use the canonical host.
7. Keep old Render/Neon legacy resources untouched. Monitor logs and database identity diagnostics without printing secrets. Use the tested same-database rollback plan if the new route fails.

### Remaining owner decisions

- Confirm `dormex-api-staging` is the service to designate as institutional production and whether its current runtime should move from staging to `DORMEX_APP_ENV=production`.
- Choose the canonical Vercel domain and decide whether the other Production aliases stay accessible.
- Confirm Preview will use a separate noninstitutional backend/database or be intentionally unavailable for API requests.
- Select the least-privilege Neon runtime role from the existing roles and an independent migration operator identity.
- Confirm the migration compatibility result, the backup/restore test, and Neon plan/history window.
- Confirm the production mail provider/sender and the recipient restriction policy, especially SMTP relay behavior.
- Confirm the Render `dormex-api-staging` auto-deploy setting before any push to its tracked branch. It was not safely verified in this assessment; a push might deploy and therefore must remain blocked while the no-deploy constraint is active.

## 5. Technology and runtime

Dependency ranges in `package.json`:

- Node.js + TypeScript 7, Fastify 5, Zod 4, PostgreSQL client `pg`, and `pg-mem` for test/development use.
- React 19, Vite 8, Tailwind CSS 3, Konva and `react-konva`.
- JWT/cookie plugins, Argon2, OTP/TOTP and recovery services.
- Nodemailer for SMTP and a Resend HTTP adapter.
- Vitest 5, Testing Library, Supertest, and `pg-mem`.

Hosting shape: Vercel for the SPA/proxy, Render for Fastify, Neon for hosted PostgreSQL. No `render.yaml` or `.github/workflows` deployment workflow was found in the repository. The dashboard observations above are needed to understand hosted behavior.

## 6. Repository map

| Location | Purpose |
| --- | --- |
| `src/server.ts`, `scripts/start-prod.js`, `Dockerfile` | Server bootstrap and runtime entry |
| `src/app.ts` | Fastify plugins, HTTP routes, actor extraction, guards, and error handling |
| `src/config/index.ts` | Runtime environment parsing, database identity guards, CORS, safe email config status |
| `src/auth/` | Institutional auth, MFA, recovery, role policy, email provider selection |
| `src/student/` | Student registry, onboarding, admission and imports |
| `src/allocation/` | Queue, pool, turn, seat and telemetry logic |
| `src/inventory/` | Buildings, floor maps, rooms and seats |
| `src/preferences/` | Roommate preferences, groups and invitations |
| `src/operations/` | Complaints, room changes and mess menus |
| `src/executive/` | Platform console, colleges, delegation and database-studio services |
| `src/notifications/` | Notifications and persisted delivery-facing state |
| `src/db/schema.ts`, `src/db/schema_manifest.ts` | Relational schema and compatibility checks |
| `src/db/migrations/` | Versioned forward/down SQL files 054–065 |
| `src/db/migrate.ts`, `src/db/seed.ts` | Database-writing migration/seed commands; never run as diagnostics |
| `src/client/` | React app, role navigation, API client and workflows |
| `api/proxy.ts`, `vercel.json` | Vercel proxy and rewrite rules |
| `tests/` | Unit, route, authorization, allocation and integration suites |
| `docs/`, `qa_screenshots/` | Design assets, runbooks, status records and saved UI captures |

## 7. Database model and migrations

`users` contains login identity; role and permission relations include `roles`, `permissions`, `role_permissions`, and `user_roles`. `students.usn` is the student primary key. `student_profiles`, `student_year_priority`, and `student_usn_aliases` hold application, yearwise priority, and identity-alias data. Multi-college fields and `colleges` support tenant separation.

Inventory relations are `buildings → floors → rooms → seats`, with versioned floor-map records. Allocation uses cycles, pools, pool inventory, waiting-room entries, booking sessions, and allocations. Additional groups cover terms/acknowledgements, roommate groups/members/invites, complaints/votes, room changes, audit logs, outbox events, notifications, admissions, mess menus, reset tokens, MFA, governance, imports, and email delivery logs.

The checked-in forward/down migration files are:

`054_auth_modernization`, `055_decommission_webauthn_and_demo`, `056_relational_query_indexes`, `057_waiting_room_capacity_architecture`, `058_priority_window_release_policy`, `059_executive_command_centre`, `060_allocation_performance_indexes`, `061_auth_v2_email_otp`, `062_student_identity_and_onboarding`, `063_colleges_and_institutions`, `064_multi_tenant_isolation`, and `065_institutional_import_and_email`.

`src/db/schema.ts` also runs compatibility DDL/backfills; migration filenames alone do not represent every startup schema effect. Migration `055` drops an obsolete table. The migration command is state-changing. Confirm exact database identity, applied state, SQL effects, and a recoverable backup before any future migration. The migration/backup state of both Neon databases is currently unverified.

## 8. Authentication, roles, and account lifecycle

The institutional role union in `src/auth/policy.ts` is `STUDENT`, `PROCTOR`, `WARDEN`, `DEPUTY_WARDEN`, `CHIEF_WARDEN`, `HOSTEL_OFFICE`, and `SUPER_ADMIN`. Warden/deputy permissions are building-scoped; Hostel Office and Super Admin are system-scoped. Routes also enforce ownership, tenant, and resource checks.

The separate Platform Executive routes are under `/api/executive/*` and the browser entry is `/executive`. They use `PLATFORM_EXECUTIVE` auth in the baseline. The local uncommitted branch change also permits an active system-scoped `SUPER_ADMIN` with `executive.access` through an institutional session, subject to current actor/session/MFA checks; verify the current local diff before changing or documenting that as deployed behavior.

Staff MFA and recovery flows include email OTP/TOTP/recovery policy; staff session versioning supports revocation. Students use password-based sign-in and activation/reset workflows. Hostel Office admission creates pending activation and sends a single-use, expiring setup link when delivery is configured. Password reset is initiated by the supported application endpoint and stores a token hash, not the raw token. Never manually make/reset credentials or copy reset URLs into logs.

### Actual Hostel Office permission set

The `HOSTEL_OFFICE` static permissions are: `student.view_self`, `student.manage`, `student.create`, `student.import`, `student.edit_priority`, `fee.verify`, `terms.manage`, `inventory.view`, `inventory.manage`, `floor_plan.edit`, `floor_plan.publish`, `cycle.view`, `cycle.manage`, `cycle.publish`, `roommate.manage`, `complaint.manage`, `complaint.view_private`, `room_change.review`, `audit.view`, and `governance.view`.

It does not receive `database.admin`, `executive.access`, `delegation.manage`, `governance.manage`, `governance.submit_action`, `governance.review_action`, or `allocation.override` in the policy map. Avoid granting platform-level powers to make operational UI workflows convenient.

## 9. Email infrastructure

`src/auth/emailService.ts` selects the provider and delivery adapter. If `EMAIL_PROVIDER=smtp`, status resolves to `SMTP_GATEWAY` only when `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are present. `SMTP_PORT` defaults to `587`; `SMTP_SECURE` is enabled only by the exact string `true`. Sender precedence is `SMTP_FROM_EMAIL`, then compatibility alias `SMTP_FROM`, then `SMTP_USER`.

With no explicit provider, configured SMTP takes precedence over configured Resend; Resend uses `RESEND_API_KEY` and `EMAIL_FROM`. Tests use an in-memory provider. Staging recipient allowlisting is applied in the Resend adapter but not in the SMTP adapter; SMTP relay restrictions need separate verification. This handover did not inspect runtime variable values or send email. Current production/staging provider selection and delivery acceptance are unknown.

Backend variable names include `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `SMTP_FROM_EMAIL`, `SMTP_FROM`, `RESEND_API_KEY`, `EMAIL_FROM`, `STAGING_EMAIL_ALLOWLIST`, `EMAIL_RECIPIENT_ALLOWLIST`, `RESTRICT_EMAIL_DELIVERY`, and `FRONTEND_ORIGIN`. `SMTP_PASSWORD` is not the runtime SMTP password name.

## 10. Implemented workflows and rules

### Admission and onboarding

Hostel Office can create a student or preview/approve CSV/XLSX imports. Admissions preserve the institutional USN, can assign priority through authorized controls, and create pending activation. Students activate their account, complete required profile/terms steps, and use the supported password setup flow. Imports must be reviewed for duplicates/holds and never rerun casually against real records.

### Eligibility and allocation

The server checks active account, profile completion, eligibility, accepted terms, fee state where required, and assigned priority before queue entry. Cycle and pool state control access. Waiting-room thresholds are per-pool, are editable in DRAFT only, and are bounded by the eligible population; validation is repeated at transition. Queue order and turn timing come from the server. Seat confirmation is transactional and protected by row locks/unique constraints. A simulation is a dry run; cycle start, status publication/locking, seat confirmation and overrides mutate operational state.

### Roommates and operations

Students can create/join roommate coordination workflows, but an accepted invite is not itself an allocation. Group allocation checks eligibility, pool/turn conditions and distinct seat availability as one transaction. Complaint access distinguishes public and private cases. Staff review room-change requests. Notifications and audit events are persisted through service workflows. Actual live data and institutional operating policy remain the authority.

## 11. API map

Route families are registered in `src/app.ts`; inspect the route schema and called service for exact contracts:

- `GET /health`, `GET /readyz`.
- `/api/auth/*` for sign-in, session, MFA, activation, password change/reset, and recovery.
- `/api/students*`, `/api/institutional-students*`, `/api/admissions*`, profile/onboarding, fee, terms, and priority.
- `/api/buildings*`, `/api/floors*`, `/api/rooms*`, `/api/seats*`, floor-map and publish routes.
- `/api/allocation-cycles*`, `/api/allocation-pools*`, booking/seat confirmation.
- `/api/roommate-groups*`, `/api/invites*`, `/api/complaints*`, `/api/room-change-requests*`, `/api/mess/*`, `/api/notifications*`.
- `/api/admin/*` for operations, reports, audit, and notices.
- `/api/executive/*` for guarded platform console functions.

`/health` reports process health; `/readyz` checks database readiness. Neither endpoint proves that the service is connected to the intended institution database.

## 12. Environment variable names

Names only; never record values in this document.

| Area | Names observed in source/templates |
| --- | --- |
| Runtime | `NODE_ENV`, `DORMEX_APP_ENV`, `HOST`, `PORT`, `RENDER`, `IS_RENDER` |
| Database | `DATABASE_URL`, `EXPECTED_DATABASE_NAME`, `EXPECTED_DATABASE_HOST`, `EXPECTED_NEON_COMPUTE_ENDPOINT`, `EXPECTED_DATABASE_IDENTITY_MARKER`, `RENDER_INTERNAL_DB_HOST`, `PG_SSL`, `PG_SSL_REJECT_UNAUTHORIZED`, `PG_MAX_CONNECTIONS`, `PG_IDLE_TIMEOUT_MS`, `PG_CONNECTION_TIMEOUT_MS` |
| Auth/security | `JWT_SECRET`, `COOKIE_SECRET`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, `INITIAL_ADMIN_HASH`, `EXECUTIVE_USERNAME`, `EXECUTIVE_PASSWORD_HASH`, `EXECUTIVE_PASSWORD`, `MFA_ENCRYPTION_KEY_V1`, `MFA_ENCRYPTION_SECRET`, `DORMEX_MANDATORY_TOTP_SUPER_ADMIN`, `DORMEX_ALLOW_ADMIN_TOTP`, `DORMEX_DISABLE_ADMIN_MFA` |
| CORS/email | `CORS_ALLOWED_ORIGINS`, `FRONTEND_ORIGIN`, `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `SMTP_FROM_EMAIL`, `SMTP_FROM`, `RESEND_API_KEY`, `EMAIL_FROM`, `STAGING_EMAIL_ALLOWLIST`, `EMAIL_RECIPIENT_ALLOWLIST`, `RESTRICT_EMAIL_DELIVERY` |
| Lifecycle/dev | `AUTO_MIGRATE`, `AUTO_SEED`, `ALLOW_MEMORY_DB`, `SEED_DEMO_DATA`, `SIMULATE_SMTP_FAILURE` |
| Vercel proxy/client | `VERCEL_ENV`, `VITE_APP_ENV`, `STAGING_API_BASE_URL`, `VITE_API_BASE_URL` |

For remote staging databases, source validation requires an expected identity setting. A Neon project/branch still needs trusted dashboard/API identity verification; a database name by itself is not enough.

## 13. Local development and verification

Prerequisites stated by the root README: Node.js 20+ and npm 10+. Use only local credentials/data for local work.

```powershell
npm ci
Copy-Item .env.example .env
docker compose up -d postgres
npm run start:dev
```

Run `npm run dev:client` in another terminal or use `npm run dev` for the repository's combined dev launcher. Available checks:

```powershell
npm run typecheck
npm run build:server
npm run build:client
npm test
```

The status document records a full suite/build run of 86/86 test files and 767/767 tests plus passing typecheck/server/client builds for the stabilization work. A later repeat full-suite attempt was not observed completing before the requested restart. This handover did not rerun the suite; treat those counts as historical recorded results, not a new verification of the deployed merge commit or local uncommitted Executive change. The focused Executive suite was separately recorded as 8/8 in local development. Do not describe an incomplete run as passed.

## 14. Security and data-preservation rules

- Never print or commit credentials, connection strings, tokens, student data, or reset URLs.
- Treat PostgreSQL as authoritative. Never use client time, UI-only checks, or spreadsheet order for eligibility or priority.
- Keep multi-record workflows transactional and respect row locks/unique constraints.
- Do not alter student identity, role, email, eligibility, priority, onboarding, inventory, cycles, or allocations without explicit scope and approval.
- Do not run migration, seed, import, bootstrap, reset, or bulk-email actions as diagnostics.
- Preserve both Neon projects and the old service's demo data.
- Preserve the untracked student spreadsheet and staging-import script; never stage broad globs such as `git add .` or `git add -A`.
- Do not commit, push, merge, or deploy unless explicitly authorized for that exact action.

**Security incident to address:** during a read-only check of the old Render service, the dashboard accessibility snapshot unexpectedly surfaced an unmasked `DATABASE_URL` value. No credential is copied into this repository document. Treat the old service database credential as exposed and rotate it through the normal owner-controlled Neon/Render process, then verify the service reconnects. No credential was rotated by this handover.

## 15. Current blockers and owner actions

1. Decide which backend is intended for institutional Production. Current Vercel Production code points to `dormex-api`; it does not route to `dormex-api-staging`.
2. Verify the staging Render service’s current commit, health/readiness, and connection identity without opening or printing secret values.
3. Verify the newer Neon project/database/role identity and compare its applied schema/migration history against the intended API release using an approved read-only method.
4. Confirm a recoverable backup and restore procedure for the intended database before schema changes.
5. Verify CORS origin, same-origin cookie behavior, JWT/session settings, and reset/activation URL origin for the chosen frontend/backend pair.
6. Confirm the active SMTP provider and relay policy without revealing credentials or sending a test message; address the SMTP staging allowlist gap in a future approved code task.
7. Rotate the old Render database credential surfaced during the dashboard check (owner action).
8. Reconcile source release identity: local branch is at `3d8cffee...`, while merged Production is at `97febd7...`; do not assume the local uncommitted Executive changes are deployed.
9. Confirm the Preview API target is separate from institutional data. The current proxy will use `STAGING_API_BASE_URL` or `VITE_API_BASE_URL` for Preview, so any existing target must be reviewed before the institutional service is promoted.
10. Confirm the staging Render auto-deploy policy before pushing to the feature branch. It could deploy pushed commits; its current setting was not verified without opening a secret-bearing page.

## 16. Recommended reading and continuation order

1. `AGENTS.md` for repository and safety rules.
2. This handover for release state and infrastructure caveats.
3. `src/app.ts`, then the relevant domain service and policy in `src/auth/policy.ts`.
4. `src/db/schema.ts`, `src/db/migrations/`, and `src/config/index.ts` for data effects and runtime guards.
5. The focused test file(s) for the workflow being changed.
6. `docs/features.md`, `docs/system_design.md`, `docs/implementation-status.md`, and `CHANGELOG.md` for existing design and history.

Before any new task, inspect `git status --short`, the complete diff, branch, and HEAD. Keep pre-existing work intact. `AGENTS.md` directs development onto local `main` unless the project lead explicitly directs otherwise; this checkout is still on the feature branch and contains existing uncommitted work, so do not switch branches or overwrite it as a shortcut. Follow the project lead's direction and the `AGENTS.md` verification/commit protocol. For release architecture, first resolve the Vercel-to-Render-to-Neon identity without making changes, then present a concrete reviewed plan before any promotion.

## 17. Handover limits

No database query or write, migration, seed, student import, account bootstrap/change, email, environment change, routing/domain change, or deployment was performed for this cutover assessment. The saved repository screenshots and design references are not live operational evidence. The migration state, database compatibility, backup readiness, live SMTP provider, and staging auto-deploy setting remain unverified. A push to the feature branch is unsafe to perform while the no-deploy boundary is active and auto-deploy behavior is unknown.


## 13. Update 2026-12-26: Production Proxy Implementation

- Updated `api/proxy.ts` (`resolveProxyTarget`) so Vercel Production (`VERCEL_ENV=production` or `VITE_APP_ENV=production`) reads server-side `PRODUCTION_API_BASE_URL`, enforces `https:` protocol and exact host `dormex-api-staging.onrender.com`, and fails closed if missing, invalid, non-HTTPS, or disallowed (removing the hardcoded fallback to `https://dormex-api.onrender.com`).
- Added `dormex-api-staging.onrender.com` to `KNOWN_PRODUCTION_HOSTS` in `api/proxy.ts` so Vercel Preview/staging cannot accidentally proxy to the institutional production backend.
- Updated `tests/staging_same_origin_proxy.test.ts` to cover `PRODUCTION_API_BASE_URL` validation, fail-closed behavior, and Preview isolation.

## 14. Update 2026-12-26: Institutional Neon Readiness Audit (Read-Only)

### Verified Identity & Runtime Role
- **Neon Project**: `dormex-staging-rehearsal` (`id: raspy-cloud-13957333`, region `aws-ap-southeast-1`, `pg_version: 18`, proxy host `c-5.ap-southeast-1.aws.neon.tech`). Legacy project `dormex-staging` (`bold-silence-93020361`, `c-4.ap-southeast-1.aws.neon.tech`, `neondb`) remains separate and untouched.
- **Primary Branch**: `production` (`id: br-old-truth-bi43qbe4`, `logical_size: 44335104` bytes / ~42.3 MiB, `protected: false`).
- **Endpoint**: `ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech` (direct) / `ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech` (pooled).
- **Database**: `dormex_staging` (`id: 103956`, owner `neondb_owner`, PostgreSQL `18.7`).
- **Active Runtime Role**: `dormex_staging_runtime_v2` (verified via `pg_stat_activity` showing pooled `pgbouncer` connection from `dormex-api-staging` after `/readyz` probe, `neon roles list` showing `authentication_method: password`, and `scripts/staging-connection-check.ts`).
  - `dormex_staging_runtime` has `authentication_method: no_login` (cannot authenticate).
  - `dormex_staging_app` has `rolcreatedb: true` and `rolcreaterole: true` (over-privileged compared to `dormex_staging_runtime_v2`).
  - `dormex_staging_runtime_v2` has `rolsuper: false`, `rolcreatedb: false`, `rolcreaterole: false`, `public_create: false`, and full `SELECT`/`INSERT`/`UPDATE`/`DELETE` across all 56 `public` tables (`0` missing grants).

### Verified Schema & Migration History
- `schema_migrations` records **15/15** registered migration manifests (`20261103_001_core_schema` through `20261201_015_institutional_import_and_email`, covering SQL migrations `054`–`065`), all applied at `2026-12-02T14:50:43.490Z`.
- **Pending migrations**: `0` (`pendingManifestIds: []`).
- **Schema parity**: Deep verification via `verifyTableStructure()` across all 56 manifest checks (`ALL_33_SCHEMA_TABLES`, `NEWER_MIGRATION_TABLES`, `POST_065_SCHEMA_EXTENSIONS`) returned `0` mismatches; `062`–`065` onboarding and multi-tenant columns are present.
- **Data snapshot (aggregate counts only)**: `70` users, `19` students, `48` student_profiles, `1` college, `27` buildings, `22` allocation_cycles, `3` allocations, `0` synthetic `DEMO-%` users; roles: `1` `SUPER_ADMIN`, `13` `HOSTEL_OFFICE`, `55` `STUDENT`.
- **Local uncommitted schema note**: The local `src/app.ts` diff uses existing schema/permissions (`SUPER_ADMIN`, `executive.access`) and introduces no new tables or columns.

### Backup, Restore & Tooling Findings
- **History retention**: `history_retention_seconds: 21600` (**6 hours** only).
- **Neon snapshots**: `neon snapshots list` returned `[]` (no snapshots exist) and `neon snapshots schedule get` returned `[]` (no automatic snapshot schedule).
- **Local PostgreSQL client tools**: `pg_dump`, `pg_restore`, and `psql` are **not installed** on the Windows host; WSL returned `Wsl/E_ACCESSDENIED` and Docker Desktop engine is not running (`//./pipe/docker_engine` unavailable).
- **Safety of `pg_dump` + isolated restore**: A custom-format `pg_dump -Fc` is read-only against `dormex_staging`, and restore rehearsal can be performed safely against an isolated Neon branch (`rehearsal-restore`) or temporary database (`dormex_staging_restore_test`) once PostgreSQL 18 client tools (`pg_dump` / `pg_restore` 18.x, matching server 18.7) are available.

### Database Readiness Decision: NO-GO (Schema Ready; Blocked on Security & Backup Gates)
- **Schema & Runtime Role**: **READY** (0 missing migrations, 0 schema mismatches, 0 missing runtime grants, 0 demo users).
- **Blocker 1 — Credential Rotation**: Compromised/exposed role password (`dormex_staging_runtime_v2`, plus `neondb_owner` / `dormex_staging_app` if exposed) must be rotated with owner approval and updated in Render `dormex-api-staging` (`DATABASE_URL`).
- **Blocker 2 — Backup & Recovery**: Zero Neon snapshots exist, automatic snapshot schedule is unset, retention is 6 hours, branch `production` (`br-old-truth-bi43qbe4`) is unprotected (`protected: false`), and no verified `pg_dump` + isolated `pg_restore` rehearsal has been executed yet.

### Required Owner Actions & Exact Commands (Do Not Run Without Approval)
1. **Create Neon pre-cutover snapshot & enable branch protection**:
   - `neon snapshots create --project-id raspy-cloud-13957333 --branch br-old-truth-bi43qbe4 --name pre-cutover-20261226`
   - Protect `production` branch (`br-old-truth-bi43qbe4`) and configure automatic snapshot schedule / retention in Neon Console.
2. **Rotate exposed Neon role credentials & update Render `dormex-api-staging`**:
   - Reset passwords in Neon Console (`dormex-staging-rehearsal` → Roles) for `dormex_staging_runtime_v2` (and `neondb_owner` / `dormex_staging_app` if exposed), then update `DATABASE_URL` in Render `dormex-api-staging` and `.env.staging.local`.
3. **Install PostgreSQL 18 client tools (or start Docker Desktop) and run verified custom-format `pg_dump` + isolated restore rehearsal**:
   - Direct `pg_dump` using `neondb_owner` direct endpoint (`ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech`, `sslmode=require`):
     `pg_dump --format=custom --no-owner --no-privileges --file=dormex_staging_precutover.dump "<DIRECT_MIGRATION_URL>"`
   - Verify archive table of contents:
     `pg_restore --list dormex_staging_precutover.dump`
   - Create an isolated Neon rehearsal branch and restore into an isolated database (never `dormex_staging` or `neondb`):
     `neon branches create --project-id raspy-cloud-13957333 --parent br-old-truth-bi43qbe4 --name restore-rehearsal --no-compute` (or provision temporary branch/DB, run `createdb` / `pg_restore --dbname="<ISOLATED_REHEARSAL_URL>" --clean --if-exists --no-owner --no-privileges dormex_staging_precutover.dump`, verify row counts, then delete rehearsal branch).


## 15. Update 2026-12-26: Controlled Recovery Operation Preparation (Read-Only / Plan Only)

### 1. User-Count Discrepancy Reconciliation (70 vs 69)
- Read-only SQL against `dormex_staging` (`users` LEFT JOIN `user_roles`) confirmed:
  - `69` users have exactly `1` row in `user_roles` (`1` `SUPER_ADMIN`, `13` `HOSTEL_OFFICE`, `55` `STUDENT`; total `user_roles` rows = `69`).
  - `1` user has `0` rows in `user_roles`: `usr_e2e_a_13_1796398306033` (`is_active: true`, `activated_at IS NOT NULL`, `must_change_password: false`, `college_ref_id: 'col_sit_tumakuru'`, created `2026-12-04T15:31:49.798Z`, with `0` `students` rows and `0` `student_profiles` rows).
- Conclusion: This is a leftover E2E test account with no role assignment. Leave untouched until an explicit owner cleanup decision.

### 2. Pre-Cutover Neon Snapshot Procedure & Plan Verification
- **CLI Support**: Confirmed `neon snapshots create` supports `--project-id`, `-b/--branch`, `--name`, and optional `--expires-at` (omit `--expires-at` to keep indefinitely).
- **Plan Permit**: `neon projects get raspy-cloud-13957333` shows `subscription_type: "free_v3"` (`branches_limit: 10`, `history_retention_seconds: 21600`). Neon Free plan allows **1 manual snapshot per project** (0/1 currently used; `neon snapshots list` = `[]`), while automated snapshot schedules and `--protected` branches are paid-plan features.
- **Exact Pre-Cutover Snapshot Command** (run only after owner approval):
  ```powershell
  neon snapshots create --project-id raspy-cloud-13957333 --org-id org-solitary-surf-15389451 --branch br-old-truth-bi43qbe4 --name pre-cutover-20261226
  neon snapshots list --project-id raspy-cloud-13957333 --org-id org-solitary-surf-15389451 --output json
  ```

### 3. Credential Exposure Scope & Rotation Sequence
- **Exposure Scope Determination**:
  - The exposed credential came from a Render dashboard accessibility snapshot (`dormex-api-staging` → `DATABASE_URL`).
  - `dormex-api-staging` connects via pooled `pgbouncer` as **`dormex_staging_runtime_v2`** (verified in `pg_stat_activity` and `.env.staging.local`).
  - **No evidence** indicates `neondb_owner` (local `STAGING_MIGRATION_DATABASE_URL` only) or `dormex_staging_app` (unused legacy role) was exposed in Render. **Do not rotate `neondb_owner` or `dormex_staging_app` without exposure evidence.**
- **Every Service & Local File Referencing `dormex_staging_runtime_v2`**:
  - **Hosted Render Service**: `dormex-api-staging` (`DATABASE_URL` environment variable).
  - **Local Env File (gitignored)**: `.env.staging.local` (`STAGING_RUNTIME_DATABASE_URL`). Note: `.env` targets legacy `neondb` on `c-4.ap-southeast-1.aws.neon.tech` and does not reference `dormex_staging_runtime_v2`.
  - **Local Scripts (read `STAGING_RUNTIME_DATABASE_URL` from `.env.staging.local` and assert `current_user = 'dormex_staging_runtime_v2'`)**:
    - `scripts/staging-connection-check.ts`
    - `scripts/staging-verify-post-migration.ts`
    - `scripts/staging-allocation-concurrency-e2e.ts`
    - `scripts/staging-demo-rehearsal-16.ts`
    - `scripts/staging-import-18-students.ts`
    - `scripts/staging-phase14-e2e.ts`
    - `scripts/staging-workflows-gj-e2e.ts`
    - `scripts/staging-run-migrations.ts` (grants table/sequence privileges to `dormex_staging_runtime_v2` via `neondb_owner`)
- **Rotation Sequence for `dormex_staging_runtime_v2`** (after pre-cutover snapshot; note `neon roles reset-password` prints the new password to stdout, so execute via Neon Console or a private unlogged owner terminal):
  1. Confirm pre-cutover Neon snapshot exists (`neon snapshots list`).
  2. In Neon Console (`dormex-staging-rehearsal` → Branch `production` → Roles → `dormex_staging_runtime_v2`), reset the password and copy the new pooled connection string (`ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech/dormex_staging?sslmode=require`).
  3. Immediately update Render `dormex-api-staging` `DATABASE_URL` and local `.env.staging.local` `STAGING_RUNTIME_DATABASE_URL` (see Step 4 below).
  4. Verify connectivity and privileges with `npx tsx scripts/staging-connection-check.ts` and `npx tsx scripts/staging-verify-post-migration.ts`.

### 4. Render `DATABASE_URL` Update & Verification Procedure
1. Open Render Dashboard → `dormex-api-staging` → **Environment**.
2. Replace `DATABASE_URL` with the rotated pooled `dormex_staging_runtime_v2` URL (`postgresql://dormex_staging_runtime_v2:<NEW_PASSWORD>@ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech/dormex_staging?sslmode=require`).
3. Confirm identity guards remain intact (`EXPECTED_DATABASE_NAME=dormex_staging`, `EXPECTED_DATABASE_HOST=ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech`, `AUTO_MIGRATE=false`, `AUTO_SEED=false`) and legacy `dormex-api` is untouched.
4. Save changes (triggers Render redeploy/restart).
5. Verify Render deploy logs show clean startup with zero DB auth errors, probe `https://dormex-api-staging.onrender.com/health` (`200 UP`) and `/readyz` (`200 READY`, `database: CONNECTED`), and verify `pg_stat_activity` shows active `dormex_staging_runtime_v2` pooled connections.

### 5. Safest Windows PostgreSQL 18 Client Installation
- **Recommended**: Chocolatey client-only package `psql18` (`18.7.4`), verified via `choco info psql18`:
  - Provides 64-bit `psql`, `pg_dump`, `pg_dumpall`, and `pg_restore` matching Neon's PostgreSQL `18.7` without installing any PostgreSQL server or Windows background service.
  - Install command (requires elevated terminal + owner approval): `choco install psql18 --version=18.7.4 -y`
- **Alternative**: Start Docker Desktop (`docker.exe` is already present) and invoke ephemeral `postgres:18-alpine` containers (`docker run --rm -v "${PWD}:/work" postgres:18-alpine pg_dump ...`).

### 6. Custom-Format Backup & Isolated Restore Rehearsal Procedure
1. Store backup outside git worktree (e.g., `C:\Users\admin\.dormex-backups\`) using `neondb_owner` direct endpoint (`STAGING_MIGRATION_DATABASE_URL`, never logged):
   `pg_dump --format=custom --no-owner --no-privileges --file="dormex_staging_precutover.dump" "<STAGING_MIGRATION_DATABASE_URL>"`
2. Verify archive integrity (read-only):
   `pg_restore --list "dormex_staging_precutover.dump"`
3. Create an isolated Neon rehearsal branch (never target `production` / `br-old-truth-bi43qbe4` or `dormex_staging` / `neondb`):
   `neon branches create --project-id raspy-cloud-13957333 --org-id org-solitary-surf-15389451 --parent br-old-truth-bi43qbe4 --name restore-rehearsal --no-secrets --output json`
4. Create a fresh empty database on `restore-rehearsal`:
   `neon databases create --project-id raspy-cloud-13957333 --org-id org-solitary-surf-15389451 --branch restore-rehearsal --name dormex_staging_restore_test --owner neondb_owner`
5. Restore into `dormex_staging_restore_test` on the `restore-rehearsal` branch compute:
   `pg_restore --dbname="<ISOLATED_RESTORE_TEST_DIRECT_URL>" --no-owner --no-privileges --exit-on-error "dormex_staging_precutover.dump"`
6. Run read-only count/table parity check against `dormex_staging_restore_test`, verify `70` users / `19` students / `56` tables, then delete the temporary branch:
   `neon branches delete restore-rehearsal --project-id raspy-cloud-13957333 --org-id org-solitary-surf-15389451`

### 7. Expected Rollback Procedure
- **If `dormex_staging_runtime_v2` rotation causes Render auth failure**:
  - Re-verify exact pooled host (`-pooler.`), database (`dormex_staging`), `sslmode=require`, and URL-encoding of special characters in Render `DATABASE_URL`; or reset `dormex_staging_runtime_v2` password again in Neon Console and immediately re-apply in Render `dormex-api-staging`. Do **not** switch Render `dormex-api-staging` to `neondb_owner`, `dormex_staging_app`, or legacy `neondb`.
- **If a database state regression occurs during later cutover**:
  - Freeze Render traffic/maintenance mode, restore `br-old-truth-bi43qbe4` (`production`) from the verified Neon snapshot (`neon snapshots restore <snapshot-id> --branch br-old-truth-bi43qbe4` + `finalize`) or restore from the verified `dormex_staging_precutover.dump` into a newly branched recovery target, then re-verify `staging-connection-check.ts` and `staging-schema-audit.ts`.
  - Keep legacy `dormex-api` and `dormex-staging` (`neondb`) completely isolated; never fail over institutional traffic to the legacy demo database.

### 8. Exact Owner Approvals Required Next
1. **Approve Pre-Cutover Neon Snapshot**: Authorize creating the 1 allowed Free-plan manual snapshot (`pre-cutover-20261226`) on `dormex-staging-rehearsal` / `br-old-truth-bi43qbe4`.
2. **Approve PostgreSQL 18 Client Installation + Backup/Restore Rehearsal**: Authorize installing `psql18` (`18.7.4`) via Chocolatey (or starting Docker Desktop) and executing the read-only `pg_dump -Fc` + isolated `restore-rehearsal` branch `pg_restore` test.
3. **Approve `dormex_staging_runtime_v2` Credential Rotation**: Authorize resetting the `dormex_staging_runtime_v2` password in Neon Console and updating Render `dormex-api-staging` (`DATABASE_URL`) + local `.env.staging.local` (`STAGING_RUNTIME_DATABASE_URL`) — leaving `neondb_owner` and `dormex_staging_app` untouched.
