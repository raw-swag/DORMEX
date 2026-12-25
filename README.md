# DORMEX — Modern Institutional College Hostel Management & Allocation Platform

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue.svg?logo=typescript)](https://www.typescriptlang.org/)
[![Fastify](https://img.shields.io/badge/Fastify-5.x-black.svg?logo=fastify)](https://www.fastify.io/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg?logo=react)](https://react.dev/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3.4-38B2AC.svg?logo=tailwind-css)](https://tailwindcss.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Authoritative-336791.svg?logo=postgresql)](https://www.postgresql.org/)
[![License](https://img.shields.io/badge/License-ISC-green.svg)](#license)

**DORMEX** is an enterprise-grade, privacy-first, centralized college hostel administration and seat allocation platform. Built on an authoritative relational core and a server-authoritative turn engine, DORMEX scales from single-campus hostel workflows to multi-institution tenant hierarchies with strict security and real-time floor plan visualization.

---

## Table of Contents
- [Key Features](#key-features)
- [Architectural Highlights](#architectural-highlights)
- [Portals & Access Control](#portals--access-control)
- [System Architecture & Invariants](#system-architecture--invariants)
- [Quick Start Guide](#quick-start-guide)
  - [Prerequisites](#prerequisites)
  - [Installation & Setup](#installation--setup)
  - [Running Tests & Build Checks](#running-tests--build-checks)
  - [Running the Application](#running-the-application)
- [Pilot Deployment & Demonstration](#pilot-deployment--demonstration)
- [API & Core Endpoints](#api--core-endpoints)
- [Environment Variables](#environment-variables)
- [Contributing & Protocol](#contributing--protocol)

---

## Key Features

### 🏢 Multi-Tenant Institutional Hierarchy
- **Multi-College Scoping (Migration 063 & 064)**: Run multi-campus deployments where buildings, allocation cycles, student registries, complaints, and admin actions are strictly partitioned by institutional college tenant (`college_ref_id`).
- **Platform Executive Command Centre (`/executive`)**: Centralized command hub for platform administrators to monitor institutional analytics, view platform diagnostics and applied schema migrations, provision campus operator identities, and manage tenant activation status.

### 🎯 Server-Authoritative Turn Engine
- **Fair Waiting Room & Turn Scheduling**: Real-time queue telemetry and turn progression. Client clocks and client-provided priorities are untrusted—seat selections, timeouts, and turnover are strictly governed by PostgreSQL row locks (`FOR UPDATE`) and monotonic server timestamps.
- **Relational Integrity Guarantees**: Database-level partial unique indexes prevent double booking, phantom allocations, or orphaned turn slots under high-concurrency race conditions.

### 🗺️ Interactive Floor Plan Studio & Geometry
- **Interactive SVG Floor Plans**: Dynamic pan/zoom 2D floor plans with live room status (available, reserved, maintenance, provisional bed counts).
- **In-Browser Floor Plan Editor**: Visual geometry builder for hostel administrators to trace rooms, define bed markers, and bind SVG polygons directly to inventory database records.

### 🛡️ Institutional Identity & Role-Based Security
- **Real Institutional USN Validation & Hostel Office Import (Migration 065)**: Automatic validation for regular (`1SI25<dept><num>`) and lateral-entry/polytechnic (`4SI...`) university seat numbers, case-insensitive USN/email uniqueness, `@sit.ac.in` email generation, Excel/CSV dry-run manifest previews, and idempotent Hostel Office-only student onboarding with single-use activation links delivered by the configured email provider.
- **Role-Based Auth, Settings Password Change & Mandatory Admin MFA**: Students sign in using their canonical USN/SIT email and personal password (with self-service password change via Settings and token-based recovery), while all administrative and staff roles (`SUPER_ADMIN`, `CHIEF_WARDEN`, `WARDEN`, `DEPUTY_WARDEN`, `HOSTEL_OFFICE`, `PROCTOR`) enforce second-factor authentication (TOTP or Email OTP).
- **Privacy-First Roommate Intent**: One-hop invite codes and mutual room interest signals allow friends to coordinate room selection without exposing individual private priority ranks.

### 🛠️ Daily Hostel Operations
- **48-Hour Room Change Workflow**: Time-boxed window post-allocation for students to request lateral room swaps with automated staff review and approval lifecycles.
- **Public & Anonymous Complaints Desk**: Priority voting, categorized tracking (plumbing, electrical, hygiene, discipline), and audit-logged resolutions.
- **Mess Menu & Meal Feedback**: Live daily/weekly meal schedules with student rating and feedback logging.

---

## Architectural Highlights

```text
┌────────────────────────────────────────────────────────────────────────┐
│                        DORMEX Modular Monolith                         │
├───────────────┬─────────────────┬───────────────────┬──────────────────┤
│   src/auth    │   src/student   │   src/inventory   │  src/allocation  │
│  Role Policy  │  USN Registry   │   SVG & Geometry  │  Turn Engine &   │
│  Admin MFA    │  Priority Model │   Beds & Rooms    │  Waiting Room    │
├───────────────┼─────────────────┼───────────────────┼──────────────────┤
│ src/executive │ src/preferences │   src/operations  │      src/db      │
│ Multi-Tenant  │  Wishlists &    │  Complaints Desk  │  PostgreSQL      │
│ Console       │  Invite Codes   │  48h Room Changes │  Migrations/Seed │
└───────────────┴─────────────────┴───────────────────┴──────────────────┘
```

- **Domain Boundaries**: Clean separation between core modules prevents circular dependencies and guarantees predictable state transitions.
- **Dual-Engine PostgreSQL Harness**: Works seamlessly with live production PostgreSQL databases via `DATABASE_URL` as well as embedded in-memory PostgreSQL (`pg-mem`) for instantaneous, zero-dependency testing.
- **Immutable Audit Logging**: Administrative overrides, tenant status modifications, and sensitive hostel operations write append-only records with mandatory reasons to `audit_logs`.

---

## Portals & Access Control

DORMEX provides tailored interfaces optimized for each stakeholder:

| Portal | Target Audience | Primary Capabilities |
| :--- | :--- | :--- |
| **Student Portal** (`/`) | Registered Students | Profile completion, fee verification status, turn queue participation, interactive bed picking, roommate groups, complaints desk, 48h room change requests. |
| **Admin / Warden Portal** (`/`) | Wardens, Chief Wardens, Hostel Staff | Allocation cycle lifecycle management (start, pause, resume, close), dry-run cohort simulation, room change approvals, in-person allocations, complaint dispatch. |
| **Hostel Office Portal** (`/`) | Registry & Admissions Officers | Student application & XLSX import review, manual registration, fee verification, exclusive priority number assignment/updates (with mandatory audit reason), activation email tracking, allocation readiness monitoring, and 2D floor plan editor. |
| **Executive Console** (`/executive`) | Platform Executives & Super Admins | Multi-college provisioning, tenant activation/deactivation, operator credential generation, system diagnostics, schema migration audits, and global metrics. |

---

## System Architecture & Invariants

All core business invariants are strictly enforced at the relational database tier:

- **`uq_seat_current`**: At most one `CURRENT` allocation per physical seat per allocation cycle.
- **`uq_student_current`**: At most one `CURRENT` allocation per student per allocation cycle.
- **`uq_pool_one_turn`**: Exactly one student holds an active booking turn per allocation pool at any given time.
- **Tenant Isolation**: Queries across cycles, rooms, students, and complaints are scoped by institutional `college_ref_id`. Suspended colleges immediately block authenticated operations with `INSTITUTION_SUSPENDED` (`403`).

---

## Quick Start Guide

### Prerequisites
- **Node.js**: >= v20.x
- **npm**: >= v10.x
- **PostgreSQL** *(optional for local testing; automatic in-memory fallback enabled)*

### Installation & Setup
```bash
# 1. Clone the repository
git clone https://github.com/raw-swag/DORMEX.git
cd dormex

# 2. Install dependencies
npm install

# 3. Configure environment variables (copy example if available)
cp .env.example .env
```

### Running Tests & Build Checks
```bash
# Run unit and integration tests (Vitest)
npm test

# Run TypeScript typecheck (0 errors policy)
npm run typecheck

# Build server and client distributions
npm run build:server
npm run build:client
```

### Running the Application
```bash
# Development mode (concurrent Fastify server + Vite HMR)
npm run dev

# Or start the production server directly
npm start
```
By default, the server runs at `http://localhost:3000`.

---

## Pilot Deployment & Demonstration

The system includes a pre-configured pilot demonstration representing:
- **Campus**: BVB Block
- **Floor**: Floor 2 (`bvb-floor-2.svg`, room markers 201 through 272)
- **Active Cohort**: 30 students verified with institutional USNs
- **Inventory**: Calibrated seat counts per room with provisional capacity badges

### Virtual Student Dataset Generator
Generate synthetic student cohorts with valid university seat number schemes for simulation:
```bash
# Display virtual student dataset with USN format validation
npm run generate:virtual-data

# Generate and seed 50 virtual students directly into the database
npx tsx scripts/generateVirtualData.ts --count 50 --seed
```

---

## API & Core Endpoints

### Public & Health
- `GET /health` — Process liveness; does not require PostgreSQL.
- `GET /readyz` — Database readiness probe.
- `GET /api/terms/latest` — Retrieve terms of responsibility agreement.

### Authentication & Tenant Scoping
- `POST /api/auth/login` — Student or staff login (issues session cookies/tokens).
- `POST /api/auth/verify-2fa` — Administrative second-factor verification (TOTP / Email OTP).
- `POST /api/auth/logout` — Revoke active session tokens.

### Multi-Tenant Platform Executive (`/api/executive`)
- `GET /api/executive/overview` — High-level platform health, tenant counts, and audit metrics.
- `GET /api/executive/colleges` — List all registered college tenants.
- `POST /api/executive/colleges` — Onboard a new institutional tenant and auto-provision chief warden operator account.
- `PUT /api/executive/colleges/:id` — Update tenant metadata or toggle active status.
- `GET /api/executive/diagnostics` — View runtime environment health and applied database migration log.

### Floor Plans & Geometry
- `GET /api/floors/:id/svg` — Fetch raw or enriched floor plan SVG markup.
- `GET /api/floors/:id/geometry` — Retrieve room and bed polygon coordinates.
- `PUT /api/floors/:id/geometry` — Save updated SVG coordinate mappings from the Floor Plan Editor.

### Allocation & Waiting Room
- `POST /api/allocation-cycles/:id/simulate` — Execute dry-run allocation simulation.
- `POST /api/allocation-cycles/:id/join` — Enter the student waiting room queue.
- `POST /api/allocation-pools/:id/advance` — Advance turn queue to next eligible student.
- `POST /api/booking-sessions/:id/confirm-seat` — Atomic seat selection and booking confirmation.

---

## Environment Variables

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `PORT` | Server listening port | `3000` |
| `NODE_ENV` | Application runtime environment | `development` / `production` |
| `DATABASE_URL` | PostgreSQL connection string | `postgres://user:pass@localhost:5432/dormex` |
| `JWT_SECRET` | Secret key for signing authorization tokens | `[secure-random-secret]` |
| `COOKIE_SECRET` | Secret key for Fastify cookie parsing | `[secure-random-secret]` |
| `RESEND_API_KEY` | Resend API key for transactional email & OTPs | `re_...` |
| `EMAIL_PROVIDER` | Explicit hosted provider selection (`smtp` or `resend`) | `smtp` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | SMTP connection and authentication; runtime reads `SMTP_PASS` | Provider-specific |
| `SMTP_SECURE` | SMTP implicit TLS toggle (`false` for common STARTTLS port 587) | `false` |
| `SMTP_FROM_EMAIL` | Preferred SMTP sender; `SMTP_FROM` is a compatibility alias | Verified sender |
| `VITE_APP_ENV` | Client environment flag during build | `production` / `staging` |

---

## Contributing & Protocol

We follow strict engineering and commit standards:
1. **Branching & Commits**: Development occurs directly on local `main`. We use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`).
2. **Quality Gates**: All commits require 100% test pass rate (`npm test`), zero TypeScript errors (`npm run typecheck`), and clean builds (`npm run build:server` & `npm run build:client`).
3. **Institutional Authoritativeness**: Never introduce hardcoded mock identities or bypass backend permission checks.

Refer to [AGENTS.md](./AGENTS.md) and [docs/implementation-status.md](./docs/implementation-status.md) for detailed architecture invariants and roadmap updates.

---

## License

This project is licensed under the [ISC License](./package.json).
