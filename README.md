<div align="center">
  <img src="public/assets/brand-logo-primary-transparent.png" alt="DORMEX — Hostel Allocation Platform" width="420" />

  <h1>DORMEX</h1>
  <p><strong>Clear queues. Better hostel operations.</strong></p>
  <p>An institutional platform for verified student onboarding, hostel inventory, server-authoritative priority allocation, and day-to-day residence operations.</p>

  <p>
    <a href="https://github.com/raw-swag/DORMEX"><img src="https://img.shields.io/badge/Repository-raw--swag%2FDORMEX-203653?logo=github" alt="GitHub repository" /></a>
    <img src="https://img.shields.io/badge/TypeScript-7.x-3178C6?logo=typescript&logoColor=white" alt="TypeScript 7" />
    <img src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/Fastify-5-111111?logo=fastify&logoColor=white" alt="Fastify 5" />
    <img src="https://img.shields.io/badge/PostgreSQL-Authoritative-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-ISC-2C8279.svg" alt="ISC license" /></a>
  </p>
</div>

> DORMEX is built for the real work behind hostel life: verified student records, transparent allocation rules, reliable room inventory, and accountable staff workflows.

**Institutional context:** Siddaganga Institute of Technology (SIT), Tumakuru, Karnataka, India.<br />
**Product:** Smart Hostel Allocation & Management Platform.<br />
**Branch note:** `main` holds merged PR #23 (`97febd7`); `feat/dormex-production-engineering-baseline` adds the fail-closed Vercel production proxy (`PRODUCTION_API_BASE_URL`), system-scoped `SUPER_ADMIN` access to `/executive`, and the Neon readiness audit. See [Deployment architecture](#deployment-architecture) before operating a hosted environment.

## Contents

- [Why DORMEX](#why-dormex)
- [Product tour](#product-tour)
- [Capabilities](#capabilities)
- [Portals and roles](#portals-and-roles)
- [Architecture and modules](#architecture-and-modules)
- [Technology stack](#technology-stack)
- [Data model and allocation](#data-model-and-allocation)
- [Security and email](#security-and-email)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Database and migrations](#database-and-migrations)
- [Quality checks](#quality-checks)
- [Deployment architecture](#deployment-architecture)
- [Roadmap and known limitations](#roadmap-and-known-limitations)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## Why DORMEX

Hostel admissions and room allocation span multiple teams and depend on accurate identity, eligibility, fee, inventory, and priority information. Spreadsheet handoffs make it hard to see which record is authoritative, why a student is next in queue, or whether a bed has already been assigned.

DORMEX centralizes those workflows behind a single server-authoritative application. PostgreSQL is the relational source of truth; the browser presents and acts strictly on server-validated state. Staff manage admissions, priorities, and floor-plan inventory, while students activate accounts, complete onboarding, coordinate roommates, and confirm seats in real time.

## Product tour

The repository includes a saved desktop portal capture and clearly marked design references. Design-reference images use synthetic sample data and do not represent live institutional records.

<p align="center">
  <img src="qa_screenshots/login_1920.png" alt="DORMEX portal selection and sign-in screen at desktop width" width="760" />
</p>
<p align="center"><sub>Saved portal capture from <code>qa_screenshots/login_1920.png</code> (not a live deployment health indicator).</sub></p>

<details>
<summary>Explore interface design references</summary>

These are repository design/prototype captures, not current database screenshots.

| Allocation operations | Hostel Office registry |
| --- | --- |
| ![Allocation console design reference](docs/stitch_dormex_hostel_allocation_platform/admin_allocation_control/screen.png) | ![Hostel Office registry design reference](docs/stitch_dormex_hostel_allocation_platform/hostel_office_registry/screen.png) |

</details>

The platform also provides an interactive Konva/SVG floor-plan editor and viewer. The checked-in BVB Floor 2 map (`docs/bvb-floor-2.svg`) is a design/inventory asset; always verify the published floor-map version inside the running application before operational use.

## Capabilities

| Area | Implemented workflow |
| --- | --- |
| Student identity | Institutional USN records (`1SI...` / `4SI...`), account activation vouchers, password recovery, self-service password change, mandatory profile onboarding, terms acknowledgement |
| Hostel office | Student registry, CSV/XLSX import preview and idempotent approval, fee verification, priority assignment/updates with mandatory reason and audit history |
| Hostel inventory | Multi-college buildings, floors, rooms, seats, interactive floor-plan geometry editing and publishing |
| Allocation engine | Per-cycle pools, waiting room, configurable pre-start thresholds, priority windows, live turn progression, dry-run simulation, transactional seat confirmation, publication and locking |
| Roommates | Mutual preference and invitation workflow, cohort/year matching, atomic multi-occupancy group allocation |
| Residence operations | Public/private complaints with voting, 48-hour room-change requests, mess menus, real-time notifications, immutable audit trail |
| Platform operations | Multi-college tenant management, time-bound permission delegations, staff session revocation, database studio/diagnostics, emergency cycle pause |

Implementation presence in source does not guarantee that every workflow is enabled or configured in a given hosted environment.

## Portals and roles

DORMEX exposes two web entry points backed by server-side RBAC in `src/auth/policy.ts` (`STUDENT`, `PROCTOR`, `WARDEN`, `DEPUTY_WARDEN`, `CHIEF_WARDEN`, `HOSTEL_OFFICE`, and `SUPER_ADMIN`) plus the guarded `PLATFORM_EXECUTIVE` authentication path in `src/app.ts`.

| Portal / Route | Audience | Core responsibilities |
| --- | --- | --- |
| `/` (Student view) | `STUDENT` | Activate account, complete mandatory profile & terms, inspect eligible cycles/rooms, join waiting room, coordinate a roommate, confirm offered seat, submit complaints or room changes |
| `/` (Hostel Office & Staff) | `HOSTEL_OFFICE`, `WARDEN`, `DEPUTY_WARDEN`, `CHIEF_WARDEN`, `PROCTOR` | Admit/import students, verify fees, manage building-scoped inventory & floor plans, run allocation cycles, handle complaints and room-change reviews within policy scope |
| `/executive` (Executive Console) | `PLATFORM_EXECUTIVE` or system-scoped `SUPER_ADMIN` (`executive.access`) | Manage multi-college tenants and operator provisioning, issue time-bound delegations, revoke staff sessions, inspect read-only diagnostics/logs, trigger emergency cycle pauses |

> [!IMPORTANT]
> Route-level guards, PostgreSQL role assignments, MFA step-up checks, and scope boundaries are strictly authoritative. The UI is never an authorization boundary.

## Architecture and modules

```mermaid
flowchart LR
  Browser[Student and staff browser]
  Vercel[Vercel SPA and /api/proxy.ts]
  Render[Render Fastify API]
  Neon[(Neon PostgreSQL)]
  Mail[SMTP Gateway or Resend API]

  Browser -->|static SPA and relative /api requests| Vercel
  Vercel -->|Preview: STAGING_API_BASE_URL / VITE_API_BASE_URL| Render
  Vercel -->|Production: PRODUCTION_API_BASE_URL allowlist| Render
  Render -->|SQL queries and FOR UPDATE transactions| Neon
  Render -->|activation, recovery, and alerts| Mail
```

The repository is structured as a TypeScript modular monolith:

- `api/proxy.ts` & `vercel.json`: Same-origin Vercel proxy forwarding `/api/*`, `/health`, and `/readyz` while stripping upstream cookie `Domain` attributes for first-party cookies. Preview (`VERCEL_ENV=preview` or `VITE_APP_ENV=staging`) refuses `KNOWN_PRODUCTION_HOSTS`; Production (`VERCEL_ENV=production` or `VITE_APP_ENV=production`) requires `PRODUCTION_API_BASE_URL` (HTTPS and allowlisted `dormex-api-staging.onrender.com`) and fails closed otherwise.
- `src/app.ts` & `src/server.ts`: Fastify HTTP server, authentication/MFA extraction, origin/CORS validation, and route registration.
- `src/auth/`: RBAC policy (`policy.ts`), dynamic delegation checks (`canAsync`), Argon2/scrypt password & session management, TOTP/Email OTP, and `emailService.ts`.
- `src/student/`: Institutional `usn` registry, XLSX/CSV manifest parser & import service, onboarding guards, and yearwise priority history.
- `src/inventory/`: Multi-college buildings, floors, rooms, seats, and SVG floor-plan studio persistence.
- `src/allocation/`: Waiting-room queue, turn advancement, telemetry SSE/polling, dry-run simulation, and transactional seat confirmation.
- `src/preferences/`: Room wishlists and one-hop roommate invitations with atomic group confirmation.
- `src/operations/`: Complaints desk, 48-hour room-change workflow, and mess menus.
- `src/executive/`: Multi-college management, delegations, diagnostics, and controlled database studio.
- `src/notifications/`: User notifications and outbox-backed delivery records.
- `src/db/`: Connection pool, database identity safeguards, schema bootstrap, versioned SQL migrations (`054`–`065`), and non-production seeding.
- `src/config/`: Centralized fail-closed environment and database identity validation.
- `src/client/`: React 19 SPA with Tailwind CSS, Konva floor-plan canvas, and lazy-loaded portal views.

## Technology stack

| Layer | Technologies in `package.json` |
| --- | --- |
| Client | React 19, Vite 8, TypeScript 7, Tailwind CSS 3.4, Konva / `react-konva`, Lucide React |
| API | Node.js, Fastify 5, Zod 4 |
| Persistence | PostgreSQL (`pg`); `pg-mem` for isolated automated tests and local fallback |
| Authentication | `@fastify/jwt`, `@fastify/cookie`, `argon2`, `qrcode` (TOTP), Email OTP & recovery tokens |
| Email | `nodemailer` SMTP gateway and Resend HTTP API adapter |
| Testing | Vitest 5, `@testing-library/react`, `happy-dom`, `supertest`, `tsx` |
| Hosting target | Vercel static SPA + serverless proxy, Render Fastify API, Neon PostgreSQL |

Versions reflect `package.json` dependency specifications rather than guarantees about any live hosting container image.

## Data model and allocation

The relational schema is defined in `src/db/schema.ts` with versioned SQL migrations under `src/db/migrations/` (`054`–`065`). Core tables include `users`, `user_roles`, `students` (keyed by `usn`), `student_profiles`, `student_year_priority`, `colleges`, `buildings`, `floors`, `rooms`, `seats`, `floor_maps`, `allocation_cycles`, `allocation_pools`, `waiting_room_entries`, `booking_sessions`, `allocations`, `terms_versions`, `roommate_groups`, `roommate_group_members`, `complaints`, `room_change_requests`, `audit_logs`, `outbox_events`, `notifications`, and `email_delivery_logs`.

- **Authoritative priority lifecycle**: Imported or newly admitted students remain `Priority Pending` until `HOSTEL_OFFICE` assigns an explicit positive integer priority; subsequent priority changes require a written reason and append immutable audit history.
- **Pre-start thresholds & queue gates**: Waiting-room thresholds can be configured only while a cycle is `DRAFT`, bounded by the queue-entry-eligible roster, and are revalidated when moving to `READY`.
- **Transactional locking**: Seat confirmation and roommate group acceptance acquire `FOR UPDATE` row locks inside PostgreSQL transactions backed by partial unique indexes so concurrent clients cannot double-book beds.

**Never infer live student, priority, inventory, or allocation state from seeded examples or design images.**

## Security and email

- Cookie-authenticated mutating requests validate `Origin`/`Referer` against `CORS_ALLOWED_ORIGINS`; `api/proxy.ts` strips upstream `Domain` attributes so session cookies stay host-only on the Vercel frontend origin.
- `session_version` increments invalidate prior sessions across password resets, self-service password changes, and executive session revocations.
- Administrative and staff roles enforce second-factor authentication (TOTP or Email OTP) and server-side RBAC + building/tenant scope checks.
- Email provider selection (`resolveEmailProviderConfiguration`) inspects `EMAIL_PROVIDER`, `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`, and `RESEND_API_KEY`. Under `NODE_ENV=test` or `VITEST=true`, `TEST_IN_MEMORY` is selected automatically.
- `SMTP_PORT` defaults to `587`; `SMTP_SECURE` is enabled only when set to `'true'`; sender resolution uses `SMTP_FROM_EMAIL`, then `SMTP_FROM`, then `SMTP_USER`.
- **Staging email caveat**: The Resend adapter enforces a staging recipient allowlist, whereas the SMTP adapter does not currently enforce that allowlist. Verify relay restrictions before sending mail from a staging environment.

Never place backend secrets in client environment variables, commit `.env*` files, or expose tokens or student PII in logs or documentation.

## Run locally

Prerequisites: **Node.js 20+** and **npm 10+** (Docker is optional for local PostgreSQL; tests and local dev can also run against `pg-mem` when `DATABASE_URL` is unset).

```powershell
npm ci
Copy-Item .env.example .env
docker compose up -d postgres
npm run start:dev
```

The API listens on `http://127.0.0.1:3000` by default. Start the Vite client in a second terminal (`npm run dev:client`), or run the combined local launcher (`npm run dev`). Keep `.env` local and point local runs only at local databases.

Available npm scripts from `package.json`:

```powershell
npm run typecheck         # TypeScript check (tsc --noEmit)
npm run build:server      # Compile TypeScript server output to dist/
npm run build:client      # Build production React bundle via Vite
npm test                  # Run full Vitest suite
npm run test:serial       # Run Vitest sequentially (--no-file-parallelism)
npm run migrate           # Apply pending SQL migrations to configured DATABASE_URL
npm run admin:bootstrap   # Bootstrap initial super-admin via scripts/bootstrap-super-admin.ts
```

## Configuration

Start from [.env.example](.env.example), which contains non-secret placeholders. Production and staging secrets belong strictly in backend service environment settings—never in public Vite client variables.

| Purpose | Variable names (names only) |
| --- | --- |
| API runtime | `DORMEX_APP_ENV`, `NODE_ENV`, `HOST`, `PORT`, `ALLOW_MEMORY_DB` (blocked in production) |
| Database identity & pool | `DATABASE_URL`, `EXPECTED_DATABASE_NAME`, `EXPECTED_DATABASE_HOST`, `EXPECTED_NEON_COMPUTE_ENDPOINT`, `EXPECTED_DATABASE_IDENTITY_MARKER`, `PG_SSL`, `PG_SSL_REJECT_UNAUTHORIZED`, `PG_MAX_CONNECTIONS`, `PG_IDLE_TIMEOUT_MS`, `PG_CONNECTION_TIMEOUT_MS` |
| Auth, CORS & bootstrap | `JWT_SECRET`, `COOKIE_SECRET`, `CORS_ALLOWED_ORIGINS`, `FRONTEND_ORIGIN`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, `INITIAL_ADMIN_HASH` |
| Email | `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `SMTP_FROM_EMAIL`, `SMTP_FROM`, `RESEND_API_KEY`, `EMAIL_FROM` |
| Vercel proxy | `VERCEL_ENV`, `VITE_APP_ENV`, `PRODUCTION_API_BASE_URL`, `STAGING_API_BASE_URL`, `VITE_API_BASE_URL` |
| Schema & dev seed | `AUTO_MIGRATE`, `AUTO_SEED`, `SEED_DEMO_DATA` (blocked in production) |

Always use `SMTP_PASS` (not `SMTP_PASSWORD`) for SMTP authentication.

## Database and migrations

Local PostgreSQL can be started with `docker-compose.yml`. Versioned SQL migrations live under `src/db/migrations/` (`054`–`065` with paired down scripts), and `src/db/schema.ts` assembles the base DDL and compatibility constraints.

`npm run migrate` mutates the database targeted by `DATABASE_URL`—never run it just to inspect migration state. Before any non-local migration, verify the target Neon project, branch, database, and runtime role; inspect `schema_migrations`; confirm a tested snapshot or `pg_dump` backup; and obtain explicit approval.

## Quality checks

Before any commit, run the full verification sequence on the exact candidate tree:

```powershell
npm run typecheck
npm run build:server
npm run build:client
npm test
```

Report exact counts and note any environment-gated suites (such as real PostgreSQL 18 multi-connection tests that skip when `ISOLATED_PG_TEST_URL` / `STAGING_PG_TEST_URL` are unset).

## Deployment architecture

- **Vercel proxy (`api/proxy.ts`)**: Preview/staging resolves `STAGING_API_BASE_URL` or `VITE_API_BASE_URL` and rejects `KNOWN_PRODUCTION_HOSTS` (including `dormex-api-staging.onrender.com`). Production resolves server-side `PRODUCTION_API_BASE_URL`, enforces `https:` and allowlisted host `dormex-api-staging.onrender.com`, and fails closed if missing or disallowed.
- **Merged `main` vs feature branch**: Vercel Production dashboards earlier showed merged `main` (`97febd7`) serving `dormex-sit.vercel.app` and `dormex-three.vercel.app`, while legacy `dormex-api` on Render had auto-deploy disabled. Aligning Production routing requires setting `PRODUCTION_API_BASE_URL` on Vercel Production and promoting the verified branch cleanly.
- **Neon `dormex-staging-rehearsal` readiness audit**: Read-only verification against database `dormex_staging` confirmed `15/15` registered migration manifests (`054`–`065`) applied, `0` schema mismatches across 56 checks, `0` synthetic `DEMO-%` users, and least-privilege runtime role `dormex_staging_runtime_v2` active.
- **Open cutover blockers (NO-GO until resolved)**:
  1. Rotate the exposed `dormex_staging_runtime_v2` credential in Neon and update Render `dormex-api-staging` (`DATABASE_URL`).
  2. Create a pre-cutover Neon snapshot on `dormex-staging-rehearsal` (`production` branch) and complete an isolated `pg_dump -Fc` + `pg_restore` rehearsal.
  3. Verify Render `dormex-api-staging` environment variables, Vercel `PRODUCTION_API_BASE_URL`, CORS/cookie flow, and staging SMTP relay restrictions.

See [DORMEX_PROJECT_CONTEXT.md](DORMEX_PROJECT_CONTEXT.md) for the detailed cutover checklist, rollback boundaries, and verification commands.

## Roadmap and known limitations

- Complete the Neon snapshot, backup/restore rehearsal, and `dormex_staging_runtime_v2` credential rotation before production cutover.
- Align Vercel Production `PRODUCTION_API_BASE_URL` and Render `dormex-api-staging` deployment state under an approved release plan.
- Close the SMTP staging recipient allowlist gap to match the Resend adapter.
- Run controlled end-to-end verification across admission, activation, priority assignment, allocation, and residence operations, then refresh live UI screenshots.

## Documentation

| Document | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Mandatory development, security, documentation, and commit protocol |
| [DORMEX_PROJECT_CONTEXT.md](DORMEX_PROJECT_CONTEXT.md) | Release handover, Neon audit findings, cutover gates, and recovery plan |
| [docs/implementation-status.md](docs/implementation-status.md) | Phase-by-phase implementation status and architectural decisions |
| [docs/features.md](docs/features.md) | Detailed functional specifications across all modules |
| [docs/system_design.md](docs/system_design.md) | System architecture, state machines, and relational design |
| [docs/architecture.md](docs/architecture.md) | High-level modular monolith architecture |
| [docs/workflow.md](docs/workflow.md) | End-to-end operational and allocation workflows |
| [docs/rules.md](docs/rules.md) | Business and security invariants |
| [CHANGELOG.md](CHANGELOG.md) | Chronological record of notable changes |

## Contributing

Read [AGENTS.md](AGENTS.md) before modifying code. Keep changes modular, preserve institutional data and foreign-key integrity, synchronize documentation (`CHANGELOG.md`, `docs/implementation-status.md`, `README.md`), and pass `typecheck`, builds, and `npm test` before committing.

> [!CAUTION]
> Never stage broad path globs (`git add .` or `git add -A`): the workspace may contain gitignored `.env*` files or untracked institutional student import spreadsheets. Always stage explicit file paths.

## License

Distributed under the [ISC License](LICENSE).

<div align="center">
  <strong>Designed for clearer hostel operations and accountable allocation.</strong><br />
  <sub>DORMEX · SIT Tumakuru</sub>
</div>
