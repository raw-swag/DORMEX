# Changelog

All notable changes to the DORMEX College Hostel Allocation Platform are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Changed
- Updated `api/proxy.ts` (`resolveProxyTarget`) so Vercel Production reads `PRODUCTION_API_BASE_URL` (requiring `https:` and allowlisted host `dormex-api-staging.onrender.com`) and fails closed when missing, invalid, non-HTTPS, or disallowed, while adding `dormex-api-staging.onrender.com` to `KNOWN_PRODUCTION_HOSTS` for Preview isolation (`tests/staging_same_origin_proxy.test.ts`).
- Corrected email provider selection and reporting so SMTP, Resend, in-memory test delivery, and unavailable configuration are identified accurately across delivery logs, API responses, and operator views. Standardized SMTP authentication on `SMTP_PASS` and added explicit SMTP sender settings.
- Forwarded `/health` and `/readyz` through the existing Vercel proxy while preserving same-origin cookie handling and API routing.
- Added pre-cycle waiting-room threshold configuration with roster bounds and locked-cycle protection; retained the existing allocation enforcement behavior.
- Bounded waiting-room thresholds against the same eligibility gates used by queue entry, revalidated them before a DRAFT cycle becomes READY, and restricted legacy pilot cycle seeding (including threshold 30) to nonproduction demo/test environments.
- Recorded activation email requests separately from confirmed delivery, and surfaced provider and unavailable status in operator workflows.

### Security
- Added regression coverage for the approved Hostel Office operational permission boundary; static role capabilities are unchanged and the building lifecycle route now includes the existing HOSTEL_OFFICE role.
- Enabled system-scoped `SUPER_ADMIN` institutional sessions with `executive.access` permission (enforcing live role, active status, session version, and MFA step-up via `extractActor`) to access `/api/executive/*` alongside `PLATFORM_EXECUTIVE`, added a `Return to Portal` navigation control in `ExecutivePortalShell` (`src/client/App.tsx`), and updated regression coverage (`tests/executive_colleges_management.test.ts`, `tests/executive_command_centre.test.ts`).

### Added
- Redesigned and updated `README.md` as the public product and developer overview, with repository screenshots/design references, a Mermaid architecture diagram, portals and modules inventory, accurate `package.json` technology stack and npm scripts, `PRODUCTION_API_BASE_URL` and environment reference, verified Neon readiness status, and documentation index.
- Reworked `DORMEX_PROJECT_CONTEXT.md` into a durable AI/developer handover covering the merged release identity, feature-branch state, source architecture, data model, workflows, security, deployment evidence, read-only Neon `dormex-staging-rehearsal` readiness audit, and controlled recovery preparation.
- Added `scripts/staging-import-18-students.ts` for controlled staging-only 2025 cohort import against `dormex_staging` (`dormex_staging_runtime_v2`).
- Added a data-safe institutional cutover plan covering staging-to-main tree comparison, exact Render and Vercel configuration, migration and backup gates, Preview isolation, rollback boundaries, and owner decisions.

### Documentation and release coordination
- Recorded that Vercel Production serves the merged `97febd7` release while the updated `api/proxy.ts` now requires `PRODUCTION_API_BASE_URL` (replacing the legacy `dormex-api.onrender.com` default).
- Documented the Vercel Production aliases, Render service status, Neon `dormex-staging-rehearsal` schema/role audit (15/15 migrations applied, `dormex_staging_runtime_v2` verified), and remaining cutover blockers (credential rotation, Neon snapshot, `pg_dump`/`pg_restore` rehearsal, and SMTP relay allowlist verification).
- Recorded a credential exposure incident without retaining the value; owner rotation is recommended.
- **Institutional Staff Reconciliation, Strict Hostel-Office-Only Priority Assignment & Priority-Pending Allocation Safeguards (`src/auth/institutionalAccountsService.ts`, `src/auth/policy.ts`, `src/student/registry.ts`, `src/student/institutionalStudentService.ts`, `src/allocation/engine.ts`, `src/client/components/`)**:
  - Added idempotent institutional staff provisioning/reconciliation (`InstitutionalAccountsService`, `scripts/provision-institutional-accounts.ts`, `PUT /api/executive/staff/:id`) supporting activation-pending setup and updates to login identifier, display name, and contact email while preserving original `users.id` ownership, `audit_logs` history, and confidentiality (zero staff emails exposed in client bundles, student APIs, or logs).
  - Restricted `student.edit_priority` permission strictly to `HOSTEL_OFFICE` (removing it from `CHIEF_WARDEN` and `SUPER_ADMIN` static permissions while retaining dynamic delegation support via `canAsync`), returning HTTP `403` for all other roles across single priority updates, yearwise priority routes, and bulk admission creation.
  - Enforced manual admission-verified priority lifecycle: imported/admitted students default to `Priority Pending` (`NULL`) unless Hostel Office explicitly provides a validated positive integer at admission; initial assignment logs `PRIORITY_ASSIGNED` and subsequent updates require a mandatory written `reason` (`REASON_REQUIRED`), logging `PRIORITY_UPDATED` with immutable `before_state`/`after_state`/`actor_id`/`created_at` accessible via `GET /api/students/:id/priority-history`.
  - Scoped priority uniqueness to `(college_ref_id, academic_year, quota_category, assigned_priority)` in `student_profiles` and `student_year_priority` so distinct academic years and distinct institutions operate without cross-cohort collisions, and updated `PreferencesService.createRoommateGroup()` to enforce strict academic-year and tenant matching.
  - Removed automatic FIFO priority derivation and frontend priority number fallbacks across `AllocationEngineService.joinWaitingRoom()`, `getActiveTurn()`, `StudentRegistryView.tsx`, `HostelOfficeImportPanel.tsx`, `StudentAllocationView.tsx`, `StudentApplicationAccord.tsx`, `StudentProfileForm.tsx`, and `AdminDashboard.tsx`: `Priority Pending` students are blocked from priority allocation turns until assigned a verified priority by Hostel Office.
  - Added verification suite `tests/dormex_v2_priority_and_accounts.test.ts` covering institutional account reconciliation, role restrictions, priority assignment/updates, cohort uniqueness, allocation blocking/ordering, and concurrent priority conflict handling.
- **Real Institutional Student Import, Activation, Email Workflows & Production Hardening (`src/student/xlsxParser.ts`, `src/student/importService.ts`, `src/db/migrations/065_institutional_import_and_email.sql`)**:
  - Added zero-dependency `.xlsx` and `.csv` spreadsheet ingestion (`parseXlsxBuffer`, `InstitutionalImportService`) generating a machine-readable import manifest with case-insensitive normalized USNs, `lowercase(usn)@sit.ac.in` email derivation, exclusion filtering (`4SI26CS174`), `Review Required` manual holds (`1SI25IM056`), duplicate detection, and idempotent repeat approvals.
  - Enforced strict `HOSTEL_OFFICE`-only authorization (`student.create` and `student.import` permissions checked via `canAsync` in `src/auth/policy.ts`) across import preview/approval, single registration, CSV import, activation voucher issuance, and email resend routes (`HTTP 403` for `STUDENT`, `WARDEN`, `CHIEF_WARDEN`, and `SUPER_ADMIN` without explicit delegation).
  - Created pending-activation student accounts (`is_active = FALSE`, `account_status = 'PENDING_ACTIVATION'`, cryptographically random locked sentinel hashes, and single-use SHA-256 activation tokens with 24-hour expiry) replacing insecure default passwords.
  - Added authenticated Settings password change (`POST /api/auth/change-password`, `AccountSettingsModal.tsx`) rotating `session_version` to revoke prior sessions, deep-link URL token handling (`/activate`, `/reset-password`), Resend templates for activation, password reset/change confirmations, allocation confirmations, and roommate invitations/responses, plus delivery observability (`email_delivery_logs`) without storing raw tokens or pretending failed deliveries succeeded.
  - Added Hostel Office import preview, manual creation, and activation delivery/retry console (`HostelOfficeImportPanel.tsx`) inside `StudentRegistryView.tsx`, and removed demo onboarding bypass controls (`Skip (Demo Only)`) while synchronizing `students.onboarding_status` and `student_profiles.profile_status` (`MandatoryOnboardingView.tsx`, `InstitutionalStudentService`).
  - Expanded tests in `tests/dormex_v2_institutional_onboarding_import.test.ts` and hardened production configuration to reject `ALLOW_MEMORY_DB` fallbacks and unconfigured production email mocks.
- **Transactional Roommate Group Allocation & Multi-Device Synchronization (`src/allocation/engine.ts`, `src/preferences/service.ts`, `src/app.ts`, `src/student/registry.ts`, `src/client/components/`)**:
  - Added atomic `confirmRoommateGroupAllocation()` in `AllocationEngineService` using `FOR UPDATE` row locks inside a single PostgreSQL transaction to verify eligibility, fee verification, terms acceptance, building eligibility policies, room multi-occupancy (`capacity >= 2`), two distinct available beds, and active-turn / priority rules before creating linked `allocations` records, advancing/completing waiting-room & booking session state, updating `roommate_groups` / `roommate_group_members`, and emitting `audit_logs`, `outbox_events`, and private notifications to both students.
  - Updated `PreferencesService` (`createRoommateGroup()`, `respondToRoommateInvite()`, `getStudentRoommateGroups()`) to enforce active/unblocked multi-occupancy room validation, duplicate invitation prevention (`DUPLICATE_INVITATION`), and transactional acceptance rollback, while enriching incoming/outgoing queries with `group_status`, `room_capacity`, `preferred_seat_id`, and `assigned_seat_label`.
  - Updated `src/app.ts` to inject `allocationEngine` into `PreferencesService`, trigger `advancePoolTurn()` upon waiting-room join outside test runs, map `401`/`403`/`404`/`409`/`400` responses on `POST /api/roommate-groups/:id/respond`, and enforce self-only student scoping on `GET /api/roommate-groups/student/:id`.
  - Updated `StudentRegistryService.getProfile()` with `allocated_floor_number` and `allocated_floor_name`, and synchronized `StudentAllocationView.tsx`, `AdminDashboard.tsx`, and `StudentRegistryView.tsx` for real-time incoming/outgoing roommate panels, TDZ-safe state updates, active telemetry turn highlighting, polling, and seat badges.
  - Expanded automated coverage across `tests/roommate_acceptance_allocation.test.ts`, `tests/phase4_workflows.test.ts`, and `tests/notifications.test.ts`.
- **Demo Mode Onboarding Skip (`src/client/components/MandatoryOnboardingView.tsx`, `src/client/App.tsx`)**:
  - Implemented a scoped, clearly marked **Skip (Demo Only)** button on the mandatory onboarding view strictly restricted to demo student accounts (`DEMO-001` through `DEMO-030`).
  - Added session-persisted bypass state (`dormex_demo_onboarding_skipped`) in `sessionStorage` enabling rapid evaluation demonstrations without getting blocked by residency forms.
  - Added persistent top-level **Demo Mode** indicator banner with immediate toggle to return to onboarding.
  - Zero database tampering: leaves student profiles, eligibility status, and priority allocation records completely unmutated.
  - Strict isolation: real institutional student USNs (`1SI...` / `4SI...`) are blocked from seeing or using the skip shortcut.

### Fixed
- **Resilient Multi-Tenant Schema Query (`src/app.ts`)**:
  - Hardened `extractActor` query to gracefully handle databases where the `colleges` relation does not yet exist without failing authentication requests with 500 errors.
  - Scoped fallback strictly to missing relation conditions without swallowing unrelated database errors, bypassing authentication, or weakening tenant isolation.
- **Session State Cleansing on Logout (`src/client/context/AuthContext.tsx`)**:
  - Ensured `logout` and `revokeAllUserSessions` cleanly evict `dormex_demo_onboarding_skipped` from `sessionStorage`, preventing any leakage of demo bypass state across distinct user sessions.
- **Email Service Test Provider Auto-Selection (`src/auth/emailService.ts`)**:
  - Aligned provider selection to check `process.env.VITEST === 'true'` alongside `NODE_ENV === 'test'` so test suites reliably utilize zero-latency in-memory mailer instead of triggering network 503s on external Resend calls.
- **Modernized Institutional README**:
  - Restructured [README.md](./README.md) into an institutional-grade documentation suite covering the multi-tenant architecture, server-authoritative turn engine, 4 distinct operational portals (Student, Admin/Warden, Hostel Office, Executive), interactive floor plan geometry editor, role-based access invariants, quick start commands, and pilot deployment workflows.
- **Multi-College Multi-Tenant Management & Platform Executive Console (`/executive`)**:
  - **Multi-Tenant Colleges Hierarchy**: Created `colleges` relational table (Migration 063) with institutional code, name, official domain, city, state, active status, and optional `chief_warden_user_id` linkage. Added optional `college_ref_id` foreign key on `buildings` for modular multi-campus association without disrupting single-institution deployments.
  - **Direct URL Deep-Linking (`/executive`)**: Configured `src/client/App.tsx` and Fastify static routing to capture `/executive` directly on page load and deep-links, routing platform developers and executives straight to the Executive Console.
  - **Complete Multi-Tenant Institutional Isolation (Migration 064)**: Added `college_ref_id` foreign keys and indexes to `users`, `students`, `allocation_cycles`, and `complaints` (`064_multi_tenant_isolation.sql`, `src/db/schema.ts`, `src/db/migrate.ts`), propagated `college_ref_id` through `AuthActor` (`extractActor`), enforced `INSTITUTION_SUSPENDED` (`403`) when a tenant is deactivated, and scoped `buildings`, `allocation-cycles`, `students`, `complaints`, and `admin/overview` strictly by `college_ref_id`.
  - **Provider App Logs & Metrics (`GET /api/executive/logs`, `ExecutiveCommandCentre.tsx`)**: Added provider-level institution/incident/audit metrics to `GET /api/executive/overview` and a dedicated **App Logs & Audit** tab in `ExecutiveCommandCentre.tsx` for searching immutable `audit_logs` and viewing `system_incidents`.
  - **Executive Colleges Portal UI & Operator ID Provisioning**: Added "Colleges & Institutions" tab in `src/client/components/executive/ExecutiveCommandCentre.tsx` allowing the Platform Executive to inspect registered institutions, monitor student/hostel counts, register new institutional tenants dynamically while auto-provisioning each institution's **Operator ID** (`CHIEF_WARDEN` account for the standard `/` portal), edit existing college details/warden assignments (`PUT /api/executive/colleges/:id`), and toggle institutional activation status without opening the codebase.
  - **Executive Platform Diagnostics & Migration Status (`GET /api/executive/diagnostics`, `ExecutiveCommandCentre.tsx`)**: Added an authenticated diagnostics endpoint and Overview tab panels displaying live non-secret server environment/integration readiness (PostgreSQL SSL, auto-migrate/seed flags, Resend/SMTP, MFA encryption, CORS origin count) alongside the latest 25 applied `schema_migrations` records.
  - **Executive Staff Provisioning & Dynamic Settings Persistence**: Wired Staff Creation (`POST /api/executive/staff`) in the Staff Management tab and bound Allocation Turn Parameters (`PUT /api/executive/settings/allocation_defaults`) in the Institutional Settings tab of `ExecutiveCommandCentre.tsx`.
  - **Split-Origin Frontend API Client Parity**: Migrated `NotificationCenter.tsx`, `AdminBroadcastNoticeModal.tsx`, and `ExecutiveCommandCentre.tsx` from raw `fetch('/api/...')` calls to centralized `apiFetch()` so Vercel-hosted frontends route cleanly to separate Render API origins.
  - **Schema & Test Parity**: Synchronized `student_usn_aliases` and `students` onboarding columns (`onboarding_status`, `previous_usn`) into `src/db/schema.ts`, added `SIMULATE_SMTP_FAILURE` support to `TestEmailProvider` (`src/auth/emailService.ts`), and aligned legacy integration test suites with Auth V2 mandatory administrative second-factor OTP and staging/production isolation rules.
  - **Backend Executive College Services & Endpoints**:
    - Implemented `listColleges`, `createCollege`, and `updateCollege` in `src/executive/executiveService.ts`.
    - Exposed authenticated REST routes `GET /api/executive/colleges`, `POST /api/executive/colleges`, and `PUT /api/executive/colleges/:id` protected by strict Chief Warden / Super Admin authorization guards.
  - **Comprehensive Automated Tests**: Added `tests/executive_colleges_management.test.ts` (6 tests passing, 100% pass rate) verifying database persistence, code uniqueness, campus updates, and role-based endpoint isolation.
- **Role-Based Authentication Policy & Mandatory Admin Second Factor**:
  - **Student Password-Only Policy (`src/app.ts`, `src/auth/policy.ts`)**: Enforced server-authoritative institutional rule that `STUDENT` accounts authenticate strictly via USN/email and account password, with zero email OTP or login challenges, even if legacy TOTP records existed in `user_mfa_settings`.
  - **Mandatory Admin Second Factor (`src/auth/policy.ts`)**: Enforced mandatory second-factor verification (TOTP or Email OTP challenge) for all 6 administrative roles: `SUPER_ADMIN`, `CHIEF_WARDEN`, `WARDEN`, `DEPUTY_WARDEN`, `HOSTEL_OFFICE`, and `PROCTOR`.
  - **Adversarial Test Suite (`tests/role_based_auth_policy.test.ts`)**: Authored 18 tests covering student password-only login, admin mandatory OTP challenges, portal parameter spoofing resistance, replay/expiration protection, and fail-closed behavior on email delivery outage.
- **Pilot & Staging Operations Runbooks & Security Documentation**:
  - **Pilot Runbooks (`docs/pilot/`)**: Added operational signoff, Phase 2 readiness report, blockers log, pilot day checklist, operations runbook, staff responsibility matrix, and student onboarding guide.
  - **Security & Quality Audits (`docs/security/`, `docs/quality/`)**: Added authentication policy specification, cookie & session policy, email delivery setup guide, role-based auth final adversarial review, production login 503 investigation, and full application stabilization report.
  - **Staging Infrastructure Runbooks (`docs/staging/`)**: Documented environment isolation audit, Neon/Render/Vercel staging configurations, provisioning decisions, rollback plans, cost estimates, and student data flow audits.

### Fixed
- **Student Profile Schema & Onboarding Synchrony**:
  - **Profile Status Column (`src/db/schema.ts`, `src/db/seed.ts`)**: Added `profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE'` column to `student_profiles` table definition and updated default seed entries to `'COMPLETE'` with `profile_submitted = TRUE`.
  - **Adversarial Queue Test Suites Synchronization**: Updated `tests/waiting_room_adversarial_queue.test.ts`, `tests/waiting_room_release_and_locking.test.ts`, and `tests/waiting_room_telemetry_phase3.test.ts` to populate required `profile_submitted` and `profile_status` fields during test fixture insertion.
- **Vite Cloud Build Environment Detection**:
  - **Strict `VITE_APP_ENV` Validation (`vite.config.ts`)**: Required explicit `VITE_APP_ENV` ("production" or "staging") during Vercel builds without automatically inferring DORMEX application environment from platform variables.
  - **Resend API Transactional Email Service (`src/auth/emailService.ts`)**: Built production transactional email transport for single-use password reset tokens, login email OTP verification, authenticator recovery tokens, and institutional notifications via official Resend HTTPS API (`https://api.resend.com/emails`) with RFC 5322 compliant headers, sender validation (`DORMEX Security <noreply@...>` or custom verified domain), HTML templates, test mailer fallback, and robust timeout/retry handling.
  - **Hardened Email OTP & Password Recovery Engine (`src/auth/service.ts`)**:
    - Implemented `issueEmailOtpForChallenge` and `verifyEmailOtpForChallenge` supporting student login MFA via registered email OTPs.
    - Implemented `issueRecoveryOtpForChallenge` and `completeRecoveryWithEmailOtp` for self-service authenticator recovery, revoking stale MFA enrollments, rotating session versions, and issuing single-use 15-minute recovery re-enrollment grants.
    - Added mandatory rate limiting, 60-second dispatch cooldowns, 5-minute expirations, maximum verification attempt locking (3 attempts), and cryptographic constant-time token comparison (`crypto.timingSafeEqual`).
    - Implemented office desk email update capability (`updateInstitutionalEmailByOffice`) allowing authorized hostel office staff or super administrators to update student registered email addresses with mandatory institutional audit reasoning.
  - **Institutional Student Identity & Mandatory Onboarding V2**:
    - **Relational Schema Migrations (`061_auth_v2_email_otp.sql`, `062_student_identity_and_onboarding.sql`)**: Created `email_otps`, `user_recovery_grants`, `student_usn_aliases`, and enriched `students` with `onboarding_status` and historical alias tracking.
    - **Institutional USN Validation & Department Resolution (`src/student/studentModel.ts`, `src/student/institutionalStudentService.ts`)**: Formalized regular (`1SI`) and lateral-entry/polytechnic (`4SI`) USN parsing, strict department code lookups (`SIT_DEPARTMENT_MAP`), automated institutional email derivation (`<usn>@sit.ac.in`), and historical alias preservation when students transition from polytechnic to degree USNs.
    - **Mandatory Student Onboarding Flow (`MandatoryOnboardingView.tsx`, `src/allocation/engine.ts`)**: Enforced server-authoritative requirement that students must complete their resident profile and emergency contact onboarding before entering allocation queues.
    - **Frontend Recovery & Cookie Notice Components**: Added `CookieNoticeBanner.tsx` and updated `PortalSelectionView.tsx` with email recovery options and forgot-password flows.
  - **Comprehensive Automated Test Coverage**:
    - `tests/resend_transactional_email.test.ts` (10 tests passing): Verifies Resend API bearer auth, headers, payload structure, network timeout handling, and end-to-end forgot-password and login OTP lifecycle.
    - `tests/auth_v2_hardened_lifecycle.test.ts` (18 tests passing): Verifies email OTP dispatch, cooldowns, invalidation on resend, replay protection, attempt limits, TOTP enrollment, lost authenticator recovery, session invalidation, and office email updates.
    - `tests/student_identity_onboarding.test.ts` (13 tests passing): Verifies USN normalization, 1SI/4SI parsing, alias tracking, profile completion guards, and allocation queue blocking.


### Fixed
- **Waiting Room, Turn Lifecycle & Frontend Hydration**:
  - **Initial Waiting Room Admission on Cycle Start (`src/allocation/engine.ts`)**: Updated `startCycle()` to invoke `triggerRollingRefill()` up to cycle capacity (`max_admitted_capacity`), ensuring eligible `WAITING` candidates are immediately promoted into the `ADMITTED` window when an administrator starts a cycle.
  - **Pause/Resume Remaining-Seconds Preservation (`src/allocation/engine.ts`)**: Updated `resumeCycle()` to clear `PAUSED_REMAINING:<sec>` from `booking_sessions.idempotency_key` upon resume so subsequent pauses freeze the newly remaining turn duration instead of reusing stale pause snapshots.
  - **Seamless Turn Expiry Advancement (`src/allocation/engine.ts`)**: Updated `getActiveTurn()` so that when an expired turn triggers `advancePoolTurn()`, the newly promoted active turn and candidate metadata are immediately returned instead of a transient `hasActiveTurn: false` response.
  - **Synchronous Post-Confirm Turn Handoff (`src/app.ts`)**: Awaited `allocationEngine.advancePoolTurn()` inside `POST /api/booking-sessions/:id/confirm-seat` so the next candidate's turn is committed and broadcasted before the confirmation response returns.
  - **Multi-Pool Telemetry Isolation (`src/allocation/telemetryService.ts`)**: Scoped `getStudentWaitingRoomState()` active-session lookups and `WAITING` queue-ahead counts to the student's own `pool_id`, and included `poolId`/`sessionId`/`startedAt` for the active turn owner.
  - **Page-Refresh & SSE Turn Hydration (`src/client/hooks/useWaitingRoomTelemetry.ts`, `src/client/components/StudentAllocationView.tsx`)**: Hydrated `waitingEntry` and `activeSession` directly from authoritative waiting-room telemetry so students retain their queue state and active turn selection ability across page refreshes and instant SSE handoffs, and triggered immediate status refresh on local countdown expiry.
- **Backend Allotment Functionality & Turn Lifecycle**:
  - **Dev Environment Privileged MFA Token Handling (`buildApp`)**: Updated `src/app.ts` to grant valid MFA claims for privileged institutional accounts in local and development environments (`NODE_ENV !== 'production'`), resolving `FORBIDDEN: MFA_STEPUP_REQUIRED` barriers during manual admin cycle activation without compromising strict production step-up enforcement.
  - **Student Profile Reseed Conflict Resolution (`seedDatabase`)**: Updated `src/db/seed.ts` `ON CONFLICT (id) DO UPDATE` to synchronize `academic_year` and `quota_category` for canonical demo records, ensuring `DEMO-001` through `DEMO-030` remain correctly aligned with active pilot allocation pools.
  - **Enriched Seat Confirmation Contract (`confirmSeat`)**: Updated `confirmSeat` in `src/allocation/engine.ts` to return full allocation context (`allocationId`, `seatId`, `studentId`, `status: 'CURRENT'`, `roomNumber`, `seatLabel`, `buildingName`, `cycleId`, `confirmedAt`) for both initial bookings and idempotent re-submissions. Resolves UI modal blank state where frontend was missing room and building context prior to secondary queries.
  - **Authoritative Allocation Policy Check**: Added explicit RBAC policy validation `can(actor, 'allocation.confirm', { resource_type: 'ALLOCATION' })` in `confirmSeat`, ensuring only authenticated students holding active turns or authorized administrators can commit seat allocations.
  - **Multi-Pool Isolation in `getActiveTurn`**: Updated `getActiveTurn(cycleId, poolId?)` in `src/allocation/engine.ts` and `/api/allocation-pools/:id/active-turn` in `src/app.ts` to scope active turn queries by `pool_id`. Parallel allocation pools in the same cycle (e.g. General vs Merit) no longer collide or overwrite each other's active turn telemetry.
  - **Expired Turn Auto-Advance & Cleanup**: Enhanced `getActiveTurn` to detect expired turn sessions in active cycles (`expiresAt <= now`) and trigger clean advance and rolling refill rather than reporting lingering zombie sessions with 0 remaining seconds.
  - **Database Studio Adversarial Security Hardening**: Stripped comments and tokenized SQL input in `src/executive/databaseStudioService.ts` to prevent bypasses against protected audit ledgers and institutional governance tables.
- **Automated Regression Test Suite**:
  - Added `tests/allotment_backend_fixes.test.ts` verifying seat confirmation payload enrichment, RBAC policy enforcement, and multi-pool concurrent active turn isolation.
  - Added `tests/executive_security_adversarial.test.ts` verifying adversarial injection attacks and SQL evasion techniques.

### Added
- **Executive Command Centre & Institutional Governance Architecture (`/executive`)**:
  - **Chief Warden Singleton & Sole Super Admin Authority**: Enforced canonical governance hierarchy where `ADM001` serves as the sole `SUPER_ADMIN` and `CHIEF_WARDEN` singleton, with strictly scoped building wardens and deputy wardens.
  - **Granular Time-Bound Permission Delegation Engine**:
    - Created `permission_delegations` relational table with action, scope, expiry, and revocation tracking.
    - Implemented `DelegationService` (`src/executive/delegationService.ts`) providing `grantDelegation`, `revokeDelegation`, and `listDelegations`.
    - Integrated `canAsync()` dynamic evaluation in `src/auth/policy.ts` resolving active, unexpired delegations directly from PostgreSQL.
  - **Database Studio & Snapshot Engine**:
    - Created `DatabaseStudioService` (`src/executive/databaseStudioService.ts`) providing table schema introspection, paginated row browsing with automatic PII/credential redaction (`password_hash`, `secret_encrypted`), and controlled SQL execution.
    - Implemented strict safety guard blocking destructive mutations (`DROP`, `TRUNCATE`) against `audit_logs` and governance tables, requiring explicit break-glass confirmation for mutations.
    - Added atomic database snapshot creator (`database_backups`) with SHA-256 checksums and table/row count metadata.
  - **Executive Command Centre UI**:
    - Built rich tabbed executive dashboard `src/client/components/executive/ExecutiveCommandCentre.tsx` with Telemetry Overview, Staff Roster & Hierarchy, Permission Delegation, Database Studio, System Settings, and Campus Emergency Controls.
    - Registered dedicated navigation item in `src/client/config/navigation.ts` and route routing in `src/client/App.tsx`.
  - **Emergency Operations & Campus Kill Switch**:
    - Implemented `pauseAllActiveCycles` and `system_incidents` tracking to halt active allocation cycles across all blocks with mandatory audit trail logging.
  - **Comprehensive Verification**: Authored `tests/executive_command_centre.test.ts` (10 tests passing, 100% pass rate) verifying route guards, staff management, time-bound delegations, database introspection, query security guards, and emergency kill switch operations. Clean typecheck and production client/server builds.

### Fixed
- **Student Registry Dynamic Dossier Data Binding**:
  - Replaced hardcoded sample guardian placeholders (`"Dr. S. Ramesh (Father)"`) in `src/client/components/StudentRegistryView.tsx` with dynamic bindings from the selected candidate's profile (`parent_name`, `parent_relationship`, `parent_phone`, `parent_email`, `local_guardian_address`).
  - Replaced hardcoded proctor placeholder (`"Prof. Manjunath Swamy"`) with dynamic proctor record (`proctor_name`, `proctor_department`, `proctor_user_id`).
  - Added clean empty placeholders (`"No parent or guardian details recorded for this candidate"`, `"Not assigned"`) when institutional records lack guardian or proctor assignments.
  - Dynamically formatted SBI Collect transaction timestamps and residency acceptance timestamps in Indian Standard Time (Asia/Kolkata).
  - Fixed status-code mapping in `src/app.ts` (`GET /api/students`) to return HTTP 401 for `UNAUTHORIZED` and HTTP 403 for `FORBIDDEN`.
- **Admin Dashboard Real Audit Ledger Drawer**:
  - Replaced static July 2024 sample event entries in `src/client/components/AdminDashboard.tsx` with live data fetched from `GET /api/admin/audit-logs`.
  - Added real timeline rendering displaying action labels, actor identifiers/names, reasons, and timestamps formatted in Indian Standard Time (Asia/Kolkata).
  - Added in-drawer refresh button with loading spinner, empty ledger state, and network/permission error banner.

### Added
- **Frontend Genuine DOM Component Interaction Test Suites**:
  - `src/client/components/StudentRegistryView.test.tsx`: 5 DOM interaction tests running with `@testing-library/react` and `happy-dom` verifying component mounting, dynamic dossier field rendering, candidate switching without stale data retention, RBAC 403 error states, and empty cohort states.
  - `src/client/components/AdminDashboard.test.tsx`: 5 DOM interaction tests verifying audit drawer opening, rendering authoritative events, in-drawer refresh re-fetching, empty ledger state, error handling, and drawer dismissal.
- **Backend P1 Integration Test Suite**:
  - `tests/p1_dossier_and_audit_fixes.test.ts`: 5 integration tests verifying student registry response schemas, guardian/proctor payload attributes, RBAC 401/403 guards, and audit trail query responses.
- **Testing Configuration & Scripts**:
  - Added `test:serial` script (`vitest run --no-file-parallelism`) to `package.json` for deterministic serial test execution.
  - Added `@testing-library/react` and `happy-dom` as devDependencies.

---

## [2.32.0] - 2026-11-16

### Added
- **Institutional Alignment Phase 2: Priority Window Release Policy & Unified Root-to-Leaf Locking Architecture**:
  - **Persistent Priority Window Release (`priority_window_closes_at`)**: Added persistent timestamp column `priority_window_closes_at TIMESTAMP WITH TIME ZONE DEFAULT NULL` to `allocation_cycles` in `schema.ts`, Migration 057, and `migrate.ts`.
  - **Dynamic Reserved-Capacity Release Semantics**:
    - Before window closes: Standard admissions strictly capped at 15; remaining 5 places reserved for qualified priority candidates.
    - After window closes: Unused reserved capacity is dynamically released to the general pool (`canAdmitStandard = currentlyAdmitted < maxCap`), allowing standard candidates to fill up to the strict 20-candidate ceiling while priority candidates retain established priority ranking.
  - **Unified Root-to-Leaf Lock Hierarchy**:
    - Standardized transactional lock acquisition order across all competing queue operations: `allocation_cycles` (root) -> `allocation_pools` -> `waiting_room_entries` / `booking_sessions`.
    - Eliminates deadlock potential between `joinWaitingRoom()`, `confirmSeat()`, `advancePoolTurn()`, and `leaveWaitingRoom()`.
  - **Release & Locking Test Suite**: Authored `tests/waiting_room_release_and_locking.test.ts` (7 tests passing) testing open window protection, fully occupied window close, unused release fill, pre/post transition refill, restart persistence, and concurrent join-refill and confirm-leave races.
  - **Full Verification**: 25/25 waiting room tests passing across 4 suites, 0 TypeScript errors (`npm run typecheck`), clean server build (`npm run build:server`), clean client build (`npm run build:client`).

### Added
- **Institutional Alignment Phase 2: Waiting Room Adversarial Queue Verification & Vacancy Lifecycles**:
  - **Comprehensive Vacancy Refill Coverage**: Extended rolling refill triggers beyond seat confirmation to cover all participant departure vectors: voluntary cancellation/exit (`leaveWaitingRoom()`), turn expiration via advance or lazy check, and transaction rollbacks.
  - **Unified Refill Helper (`triggerRollingRefill`)**: Consolidates capacity accounting, standard/priority bucket checks, and candidate promotion under atomic PostgreSQL row locks (`allocation_cycles ... FOR UPDATE`).
  - **Adversarial Queue & Concurrency Suite**: Created `tests/waiting_room_adversarial_queue.test.ts` (7 tests passing) testing:
    - Standard admissions blocking at 15 when 5 reserved places are protected.
    - Idempotent handling of duplicate admission attempts.
    - Automatic refill on seat confirmation.
    - Automatic refill on turn expiration.
    - Automatic refill on voluntary exit / cancellation.
    - Atomic rollback safety during refill failure.
    - Concurrent refill race serialization admitting exactly one candidate at the 20-person boundary.
  - **Verification & Builds**: 18/18 waiting room tests passing across 3 test suites, 0 TypeScript errors (`npm run typecheck`), clean server build (`npm run build:server`), clean client build (`npm run build:client`).

### Added
- **Institutional Alignment Phase 2: Waiting Room Dual-Bucket Admission & Rolling Auto-Refill Engine**:
  - **Dual-Bucket 15+5 Waiting Room Admission Architecture**: Upgraded `src/allocation/engine.ts` with explicit dual-bucket capacity governance:
    - Default maximum concurrent admitted participants locked at 20 (`status IN ('ADMITTED', 'ACTIVE_TURN')`).
    - Standard admission bucket (15) and protected reserved priority bucket (5) configured per allocation cycle.
    - Strict boundary enforcement preventing standard candidates from encroaching on reserved capacity.
  - **Rolling Auto-Refill Engine**: Implemented atomic rolling auto-refill hook in `confirmSeat()` (and session exits) under PostgreSQL row lock (`allocation_cycles ... FOR UPDATE`). Whenever an admitted student confirms a seat or vacates their turn, the engine immediately admits the next eligible candidate from `WAITING` to `ADMITTED`, keeping active participant utilization at target capacity.
  - **Real-Time Capacity & Waiting Room Telemetry**: Enhanced `getActiveTurn()` to calculate and report `totalAdmitted` alongside `totalWaiting` and `totalConfirmed` metrics.
  - **Phase 1 Capacity Constraint Hardening (Gate 1)**: Hardened `chk_waiting_room_capacity_sum` in Migration 057, `src/db/schema.ts`, and `src/db/migrate.ts` to strictly enforce `max_admitted_capacity > 0`, `standard_admission_capacity >= 0`, and `reserved_priority_capacity >= 0`. Verified with 7 passing schema tests.
  - **Phase 2 Verification Suite**: Authored `tests/waiting_room_engine_phase2.test.ts` (4 tests passing) covering dual-bucket capacity limits, 20-candidate block, rolling auto-refill on seat confirmation, and telemetry. All 23 core allocation lifecycle and BVB pilot tests passing. 0 TypeScript errors, clean server build, clean client build.

### Added
- **Institutional Alignment Phase 1: Waiting Room Capacity Schema & Architecture (Migration 057)**:
  - **Configurable Capacity Architecture**: Added columns `max_admitted_capacity` (default 20), `standard_admission_capacity` (default 15), and `reserved_priority_capacity` (default 5) to `allocation_cycles` table in `src/db/schema.ts`.
  - **Relational Invariant Constraint**: Added database-level CHECK constraint `chk_waiting_room_capacity_sum` strictly enforcing `standard_admission_capacity + reserved_priority_capacity <= max_admitted_capacity`.
  - **Migration 057 & Manifest Verification**: Authored `src/db/migrations/057_waiting_room_capacity_architecture.sql`, reversible `057_waiting_room_capacity_architecture.down.sql`, updated `schema_manifest.ts`, and registered `20261116_009_waiting_room_capacity_architecture` in `src/db/migrate.ts`.
  - **Account Lifecycle Compatibility Decision**: Verified that existing authoritative columns `users.is_active`, `users.session_version`, and `IdentityRetirementService` already provide full lifecycle control without competing sources of truth; deferred unneeded enum creation to preserve referential integrity.
  - **Backward-Compatibility Guaranteed**: Retained `allocation_cycles.waiting_room_threshold` (default 45) so existing cycles and queue queries remain fully compatible.
  - **Test Suite**: Created `tests/waiting_room_capacity_schema.test.ts` (5 tests passing) verifying defaults, custom capacity allocations, CHECK constraint enforcement, and migration idempotency. 0 TypeScript errors, clean builds.

### Added
- **Production API Performance Optimization & Diagnostics (Stage 8)**:
  - **Server-Timing Diagnostics Hook**: Added lightweight nanosecond `onRequest`/`onSend` hooks in `src/app.ts` injecting `Server-Timing: app;dur=<ms>` headers on all API responses without leaking internal metadata.
  - **Fast-Path Route Serialization Schemas**: Equipped `/health` and `/readyz` with explicit Fastify response schemas (`fast-json-stringify`) for near-zero serialization overhead.
  - **Migration 056 Registered & Verified**: Formally created `src/db/migrations/056_relational_query_indexes.sql` and registered `20261116_008_relational_query_indexes` in `src/db/migrate.ts` for repeatable foreign key index deployment.
  - **Independent Baseline Verification**: Re-benchmarked deployed API across 8 critical endpoints: warm p50 ranges from 252 ms (`/health`) to 338 ms (`/readyz`) and 320 ms (dynamic SVG), with ~215 ms accounted for by the Bangalore-to-Oregon cross-continental speed-of-light network transit.
  - **Build & Regression Verification**: 482/482 automated tests passing across 54 test suites (100% pass rate), 0 TypeScript errors (`npm run typecheck`), clean server build (`npm run build:server`), clean client build (`npm run build:client`).

### Added
- **Production API Performance & Latency Audit (Stage 7 Release Gate)**:
  - **Live Deployed API Latency Baselines**: Conducted comprehensive latency benchmarks against the deployed production Render API (`https://dormex-api-s4qq.onrender.com`) and PostgreSQL database (`dormex_db`):
    - Cold Start: ~32.6s (Render free instance wake-up).
    - Warm End-to-End Latency: 220–270 ms p50 across `/health`, `/readyz`, `/api/buildings`, `/api/terms/latest`, `/api/allocation-cycles`.
    - Geolocation Physical Transit: ~215 ms RTT floor (Bangalore client to Oregon US-West Cloudflare origin).
    - Database Query & Internal Processing: ~5–18 ms for indexed and single queries, 25–45 ms under multi-table joins.
  - **Concurrency & Saturation Profiling**:
    - Evaluated 1, 5, 10, 20, and 30 concurrent client connections against live endpoints.
    - Zero errors (0.00% error rate), zero connection drops, achieving up to 70.8 RPS on warm keep-alive pipelines.
    - Identified pool acquisition saturation at 30 concurrent DB-bound queries (`/readyz`) resulting in latency queueing up to 1346 ms p95 with 0 pool dropouts.
  - **Single-Query Dashboard Consolidation Optimization**:
    - Refactored `GET /api/admin/overview` in `src/app.ts` from 8 sequential queries into a single consolidated parallel CTE query, eliminating 8 roundtrips and accelerating query execution by ~6.9x.
  - **High-Performance Relational Schema Indexes**:
    - Added missing foreign key and composite query indexes in `src/db/schema.ts`:
      - `idx_user_roles_user_id` on `user_roles(user_id)`
      - `idx_floors_building_id` on `floors(building_id)`
      - `idx_rooms_floor_id` on `rooms(floor_id)`
      - `idx_seats_room_id` on `seats(room_id)`
      - `idx_allocations_seat_status` on `allocations(seat_id, status)`
      - `idx_floor_maps_floor_status_version` on `floor_maps(floor_id, status, version DESC)`
  - **Verification**: 482/482 automated tests passing across 54 test suites (100% pass rate), 0 TypeScript errors (`npm run typecheck`), clean server build (`npm run build:server`), clean client build (`npm run build:client`).

### Added
- **Institutional Authentication Modernization (Stage 6: Synthetic Institutional Identity Retirement & Governance-Safe Cutover)**:
  - **Governance-Safe Identity Retirement Engine**: Implemented `IdentityRetirementService` (`src/auth/identityRetirementService.ts`) and administrative CLI tool (`scripts/retire-identities.ts`) to audit, evaluate relational dependencies, and safely deactivate synthetic and transitional accounts.
  - **Dependency Blocking Gates & Relational Protection**:
    - Strictly blocks retirement of Chief Warden singleton (`ADM001` / `usr_adm001`) with `BLOCKED_CHIEF_WARDEN_SINGLETON` to ensure the institution is never left without an authoritative executive.
    - Strictly blocks retirement of active Building Wardens (`WRD001` / `usr_warden_bvb`) with `BLOCKED_ACTIVE_WARDEN` until appointments are reassigned or revoked.
    - Strictly blocks retirement of active Proctors (`PRC001` / `usr_proctor_1`) with `BLOCKED_ACTIVE_PROCTOR_ASSIGNMENTS` until assigned student profiles are transferred.
    - Strictly blocks retirement of active students (`BLOCKED_ACTIVE_STUDENT_ADMISSION`) with unresolved admissions.
  - **Atomic Cutover & Cryptographic Scrambling**:
    - Executes retirement within transactional boundary protected by transaction-scoped PostgreSQL advisory lock (`5928341904812301923`).
    - Sets `is_active = FALSE`, scrambles credential with high-entropy non-reversible sentinel hash (`RETIRED_<hex16>`), revokes active appointments, invalidates all pending tokens, and increments `session_version` to immediately kill all active JWTs.
    - Records immutable `IDENTITY_RETIRED` entry in `audit_logs` ledger.
  - **Restricted MFA Recovery Enforcement**:
    - Tightened route guard in `src/app.ts` so `is_recovery_session: true` tokens can exclusively access `/api/auth/me`, `/api/auth/mfa/enroll`, `/api/auth/mfa/verify-setup`, and `/api/auth/logout`. All standard student, operational, and privileged endpoints immediately fail closed with `403 Forbidden: RECOVERY_SESSION_RESTRICTED`.
  - **Hardened Password Strength & Long Passphrase Policy**:
    - Implemented `validatePasswordStrength` in `src/auth/passwordUtils.ts` enforcing 8-character minimum, up to 1024-character passphrases, whitespace, and Unicode support without truncation.
  - **Verification & Test Coverage**:
    - Created `tests/password_policy_and_recovery_guard.test.ts` (4 tests) and `tests/identity_retirement.test.ts` (6 tests). Total test suite expanded to 476 tests across 53 files with a 100% pass rate. Clean server build, clean client build, 0 TypeScript errors.

## [2.31.0] - 2026-11-15

### Added
- **Institutional Authentication Modernization (Stage 5: Complete WebAuthn, Passkey & Demo-System Decommissioning)**:
  - **Complete WebAuthn & Passkey Decommissioning**: Fully removed `@simplewebauthn/server` and `@simplewebauthn/browser` packages, routes (`/api/demo/auth/*`, `/api/admin/devices/*`), challenge generation, and device management interfaces (`DeviceAuthService`, `DemoAuthModal.tsx`, `DeviceManagementView.tsx`).
  - **Single-Source Institutional Authentication**: Restricted all authentication exclusively to official institutional channels: Identifier (USN or Staff ID) + Argon2id Password + Privileged TOTP MFA + Restricted Emergency Recovery Access.
  - **Demo System Decommissioning**: Removed runtime synthetic demo provisioning, demo session cookies, `activeDemoSessions` memory maps, demo API routes (`/api/demo/*`), and runtime seeders (`scripts/seed-hosted-demo.ts`, `scripts/rollback-demo-provisioning.ts`).
  - **Clean Configuration & Surface Area**: Cleaned `CORS_ALLOWED_ORIGINS` by removing legacy `WEBAUTHN_RP_IDS`, removed mock demo account directories, and purged obsolete test suites (`tests/device_auth_webauthn.test.ts`, `tests/demo_accounts_dynamic.test.ts`, `tests/hosted-demo-seed.test.ts`, `tests/demo-provisioning-rollback.test.ts`).
  - **Database Migration 055**: Forward additive migration `055_decommission_webauthn_and_demo.sql` drops transient WebAuthn tables and safely revokes all historical hardware registration slots while preserving relational audit integrity and foreign key constraints.
  - **Verification**: 466/466 automated tests passing across 51 test suites (100% pass rate), 0 TypeScript errors (`npm run typecheck`), clean server build (`npm run build:server`), clean client build (`npm run build:client`).
- **Institutional Authentication Modernization (Stage 4: Frontend UI, MFA Modals, Account Activation & End-to-End Integration)**:
  - **Zero Device Authentication**: Completely retired all Device Biometrics, Hardware Keys, WebAuthn, Touch ID, Face ID, and Windows Hello choices from user-facing login portals and navigation.
  - **Institutional Login UI**: Upgraded `PortalSelectionView.tsx` with dedicated Student (USN/college email) and Staff (Staff ID/institutional email) flows authenticated directly via `POST /api/auth/login`.
  - **Mandatory TOTP MFA Challenge Flow**: Implemented `MfaChallengeModal.tsx` displaying a 6-digit TOTP input modal on privileged logins returning `{ mfaRequired: true, challengeToken }`, verified via `POST /api/auth/mfa/verify`.
  - **MFA Enrollment & Emergency Recovery Codes View**: Implemented `MfaEnrollmentModal.tsx` providing Base32 key generation, key URI display, verification code confirmation, and presentation of the 8 single-use emergency recovery codes.
  - **Single-Use Emergency Recovery Code Flow**: Implemented `MfaRecoveryModal.tsx` enabling emergency access via single-use recovery codes (`POST /api/auth/mfa/recovery`).
  - **Mid-Session MFA Step-Up Prompt**: Implemented `MfaStepUpModal.tsx` elevating un-elevated sessions via `POST /api/auth/mfa/step-up` upon encountering `403 FORBIDDEN: MFA_STEPUP_REQUIRED`.
  - **Institutional Account Activation Flow**: Implemented `AccountActivationModal.tsx` allowing students and staff to redeem registrar voucher tokens and set initial secure passwords via `POST /api/auth/activate-account`.
  - **Stage 4 Verification Suite**: Created `tests/institutional_auth_stage4.test.ts` (6 tests) verifying student USN login, staff TOTP challenge handling, account activation validation, emergency recovery code access, mid-session step-up enforcement, and logout cookie clearance.
- **Institutional Authentication Modernization (Stage 3: Session Lifecycle, Revocation Epochs, Rate Limiting & Key Rotation)**:
  - **Global Session Invalidation Epochs**: Enforced instantaneous database-backed token invalidation via `users.session_version` epoch checks on every authenticated request. Bumping `session_version` immediately invalidates active sessions across all backend instances without awaiting JWT expiry.
  - **Comprehensive Invalidation Coverage**: Explicitly wired session invalidation into password change, password reset, account activation, account deactivation (`is_active = FALSE`), MFA reset, and optional global logout (`revokeAllSessions: true`).
  - **Safe Resumable Encryption Key Rotation**: Implemented `rotateMfaSecrets` in `src/auth/cryptoUtils.ts` with decrypt-before-write validation, optimistic concurrency locking (`WHERE id = $id AND key_version = $currentVersion`), versioned environment key configuration (`MFA_ENCRYPTION_KEY_V<N>`), and immutable audit logging.
  - **Hardened Distributed Rate Limiting**: Fixed sliding-window attempt calculation and expired record cleanup in `src/auth/rateLimiter.ts` using SHA-256 hashed keys (`login`, `mfa_verify`, `recovery`, `reset`) with zero cleartext identifier leakage.
  - **Stage 3 Verification Suite**: Created `tests/institutional_auth_stage3.test.ts` (12 tests) verifying immediate session revocation, account deactivation rejection, MFA reset session clearing, logout revocation semantics, rate-limit lockouts, SHA-256 privacy hashing, cleanup routines, key rotation resilience, and secret-free audit logging.
- **Institutional Authentication Modernization (Stage 2: RFC 6238 TOTP MFA, AES-256-GCM Protection & Step-up Authorization)**:
  - **RFC 6238 TOTP Engine**: Implemented RFC 4648 Base32 encoding/decoding, HMAC-SHA1 dynamic truncation, and 30-second timestep calculations with configurable drift window ($\pm 1$ timestep) in `src/auth/totpService.ts`.
  - **AES-256-GCM Secret Encryption at Rest**: Implemented authenticated envelope encryption with 12-byte random IVs and 16-byte authentication tags, key versioning (`MFA_ENCRYPTION_KEY_V1`), and tamper detection in `src/auth/cryptoUtils.ts`.
  - **Anti-Replay PostgreSQL Timestep Guard**: Enforced persistent atomic replay protection in `src/auth/service.ts` via `UPDATE user_mfa_settings SET last_verified_step = $matchedStep WHERE user_id = $userId AND last_verified_step < $matchedStep RETURNING id`, rejecting duplicate TOTP verification attempts within the allowable drift window.
  - **Single-Use Emergency Recovery Codes**: Implemented 8 cryptographically secure `XXXX-XXXX-XXXX` recovery codes hashed with Argon2id and stored in `user_mfa_settings.recovery_code_hashes`, consumed atomically on emergency access via `POST /api/auth/mfa/recovery`.
  - **Mid-Session Privilege Escalation Defense & Step-up Enforcement**: Privileged operations (`CHIEF_WARDEN`, `SUPER_ADMIN`, `WARDEN`, `DEPUTY_WARDEN`) strictly require an elevated session with `mfa_level='TOTP'`. Sessions lacking MFA step-up are restricted to authentication endpoints and fail closed with `403 FORBIDDEN: MFA_STEPUP_REQUIRED` on protected operations until elevated via `POST /api/auth/mfa/step-up`.
  - **Distributed PostgreSQL Rate Limiting**: Added `DistributedRateLimiter` (`src/auth/rateLimiter.ts`) enforcing IP and identifier throttling on `auth_rate_limits` using SHA-256 hashed keys.
  - **Stage 2 Verification Suite**: Added `tests/institutional_mfa_stage2.test.ts` (9 tests) verifying the RFC 6238 engine, AES-256-GCM envelope encryption, recovery code consumption, anti-replay timestep enforcement, mid-session step-up requirement, and privileged login challenge flows.
- **Institutional Authentication Modernization (Stage 1: Disjoint Identity Resolution & Argon2id Password Engine)**:
  - **Real Institutional Identifier Resolution**: Resolved disjoint student USNs (`1SI25<branch>XYZ`) and administrative staff IDs (`ADM001`, `WRD001`, `PRC001`, etc.) via database-authoritative lookup.
  - **Argon2id Modern Password Hashing**: Implemented RFC 9106 Argon2id password hashing (`timeCost=3`, `memoryCost=65536`, `parallelism=4`) with backward-compatible asynchronous legacy scrypt verification and transparent optimistic hash upgrades.
  - **Session Invalidation & Activation Vouchers**: Implemented single-use time-limited account activation and password recovery vouchers with session version epoch tracking.
  - **Stage 1 Verification Suite**: Added `tests/institutional_auth_stage1.test.ts` (13 tests) covering Argon2id hashing, legacy upgrade, account activation, password reset, and disjoint resolution.
- **Final Release Gate Closure: Advisory Lock Verification & Connection Destruction on Unlock Failure**:
  - **Canonical 64-bit Advisory Lock Identifier**: Aligned the PostgreSQL advisory lock identifier to the exact decimal BigInt `4922243409568615753` corresponding to hexadecimal `0x444f524d45584d49` (ASCII `'DORMEXMI'`), fitting safely in PostgreSQL's signed `BIGINT` range.
  - **Connection Destruction Guard on Unlock Failure**: Updated `withMigrationLock` in `src/db/migrate.ts` and `getClient` in `src/db/index.ts` so that if an unlock query fails (`pg_advisory_unlock`), the client connection is destroyed (`client.release(true)`) and never returned to the pool while potentially holding a session-level advisory lock.
  - **Advisory Lock Concurrency Test**: Added test in `tests/migration_locking_concurrency.test.ts` verifying that unlock failures invoke `client.release(true)` to destroy the connection and prevent pool contamination.
- **Final Release Gate Closure & Migration Serialization**:
  - **PostgreSQL Advisory Locking for Schema Migrations**: Introduced `withMigrationLock` in `src/db/migrate.ts` using constant 64-bit lock identifier `4922201997274735945` (`DORMEX_MIGRATION_LOCK_ID`). Serializes startup migrations in `buildApp` and CLI executions in `reconcileAndRunMigrations` across concurrent container processes, guaranteeing atomic execution and clean lock release even on unexpected failure.
  - **COOKIE_SECRET Startup Validation**: Enforced production startup assertion in `src/app.ts` ensuring `COOKIE_SECRET` is supplied externally and has at least 32 characters, aligning with `JWT_SECRET` security requirements.
  - **Advisory Lock Emulation in Memory Database**: Added `pg_advisory_lock` and `pg_advisory_unlock` function registrations in `MemoryDatabaseService` (`src/db/index.ts`) for parity between PostgreSQL 18 and headless unit/integration test engines.
  - **Migration Concurrency Integration Suite**: Created `tests/migration_locking_concurrency.test.ts` (4 tests) demonstrating parallel worker serialization without lock contention or table drift, fault-tolerant lock release on thrown exceptions, and idempotent ledger recording.
- **Final Authorization Boundary & Regression Corrections (Phase 53)**:
  - **Cross-Building Transfer Authorization Invariant**: Enforced that scoped Wardens and Deputy Wardens can only review and approve room transfers where both current and target rooms belong strictly to their appointed building (`current_building_id === target_building_id && actor.scope_id === current_building_id`). Cross-building transfers (`current_building_id !== target_building_id`) strictly require institution-wide authorization (`CHIEF_WARDEN`, `SUPER_ADMIN`, or centralized `HOSTEL_OFFICE`), failing closed with `403 FORBIDDEN` for scoped Wardens.
  - **Seat Preference History & Audit Trail Preservation**: Updated room change transfer approval (`src/operations/service.ts`) and seat confirmation (`src/allocation/engine.ts`) to query and record active seat preferences targeting the claimed seat into `audit_logs` (`PREFERENCE_INVALIDATED_BY_TRANSFER` / `PREFERENCE_INVALIDATED_BY_ALLOCATION`) before row deletion, capturing both before-state and after-state for dispute traceability.
  - **Standardized HTTP Error Status Codes**: Standardized error responses across complaint operations and room change reviews:
    - `401 UNAUTHORIZED` on unauthenticated requests or expired sessions.
    - `403 FORBIDDEN` on role, building scope, or residency permission violations.
    - `404 NOT_FOUND` on non-existent room change requests or resources.
    - `409 CONFLICT` on already resolved room changes or occupied/unavailable target seats.
    - `400 BAD REQUEST` on malformed inputs or validation failures.
  - **Phase 52 Adversarial Test Suite Alignment**: Updated test assertions in `tests/phase52_adversarial_hardening.test.ts` to expect standardized `409` (conflict) and `403` (forbidden) status codes, reconciling the 10 automated test cases across 5 test suites.
  - **Critical Integration Scenarios Suite (`tests/phase53_integration_scenarios.test.ts`)**: Added 6 automated end-to-end integration tests verifying maintenance-blocked seat booking rejection, cross-building transfer authorization enforcement, database-authoritative active turn recovery across simulated server restart, unpublished allocation confidentiality for non-admin students, seat preference invalidation audit trail preservation, and complaint manager building-scope boundary enforcement.
- **Adversarial Integration, Authorization & Data Integrity Hardening (Phase 52)**:
  - Hardened room change review (`reviewRoomChange`) with explicit dual-building boundary checks (`current_building_id` and `target_building_id`), restricting Wardens and Deputy Wardens strictly to their appointed building scope.
  - Added atomic cancellation of outstanding invites, room recommendations, and roommate group member preferences (`seat_preferences`, `invites`, `roommate_group_members`) upon room change transfer approval.
  - Hardened private room complaints (`submitComplaint`) with authoritative active room residence verification, preventing students from filing complaints for rooms they do not occupy.
  - Enforced building scoping on administrative complaint updates (`updateComplaint`), preventing foreign Wardens/Deputies from updating complaints outside their appointed jurisdiction.
  - Added existence checks on building floor (`POST /api/buildings/:id/floors`) and room provisioning (`POST /api/floors/:id/rooms`) endpoints.
  - Created `tests/phase52_adversarial_hardening.test.ts` (10 tests) verifying stale session rejection upon appointment revocation, cross-building Deputy rejection, concurrent room change review race condition handling, atomic transfer failure rollback, transfer recommendation invalidation, private complaint room verification, invite acceptance seat isolation, and idempotent inventory provisioning.
- **Building Lifecycle & Inventory Preparation Endpoints**:
  - Implemented `POST /api/buildings` allowing `HOSTEL_OFFICE` to draft/propose new buildings (`PROPOSED`, `is_active: false`) and `SUPER_ADMIN`/`CHIEF_WARDEN` to create active buildings.
  - Implemented `PUT /api/buildings/:id/lifecycle` restricted to `SUPER_ADMIN` and `CHIEF_WARDEN` for formal approval and activation (`PROPOSED`, `APPROVED`, `ACTIVE`, `INACTIVE`) with reviewer notes, timestamps, and audit compliance.
  - Implemented `POST /api/buildings/:id/floors` permitting `HOSTEL_OFFICE` and staff to provision floors with number ordering and human-readable wing/floor labels.
  - Implemented `POST /api/floors/:id/rooms` permitting `HOSTEL_OFFICE` and staff to provision rooms with capacity and room types (`SINGLE`, `DOUBLE`, `TRIPLE`), automatically synchronizing child bed/seat units (`st_<roomId>_<label>`) to preserve relational capacity invariants.
- **Waiting Room Participant Threshold Gate & Late-Entry Penalty**:
  - Activated server-side waiting room participant threshold check (`cycle.waiting_room_threshold`, default 45) in `advancePoolTurn` to enforce that turns do not begin advancing until the pool queue reaches the configured cohort size.
  - Formally validated the late-entry penalty calculation formula in `calculateLatePenalty`: 6-minute (360s) grace period with 0 penalty, linear turn degradation (1 turn per 120s over grace), and strict ceiling at 10 turns (22-26 min wait cap).
- **Single-Hop Roommate Recommendation Acceptance API**:
  - Exposed `POST /api/invites/respond` in `src/app.ts` delegating to `preferencesService.respondToInvite(inviteCode, toStudentId, accept, actor)`.
  - Added strict payload validation, expiry checks, and actor authorization preventing students from accepting or rejecting invites on behalf of other peers or self-inviting.
  - Enforced idempotency on repeated duplicate invite responses and prevented re-deciding on already accepted/rejected invites.
- **Dedicated Student Allocation Lookup Endpoint**:
  - Implemented `GET /api/students/:id/allocation` returning authoritative confirmed allocation metadata (building, floor, room number, room type, seat label, and confirmation timestamp).
  - Enforced institutional self-only access control for student roles while permitting administrative oversight for Hostel Office, Wardens, and Super Admin.
  - Enforced building scoping on Wardens/Deputies so they cannot inspect student allocations in foreign buildings.
- **Comprehensive Lifecycle Integration Suite**:
  - Created `tests/hostel_lifecycle_complete.test.ts` (18 tests) verifying late penalty calculations, waiting room threshold gates, invite creation and acceptance idempotency, foreign building Warden rejection, and student allocation lookup permissions.
  - Created `tests/phase51_institutional_workflows.test.ts` (9 tests) verifying end-to-end building proposal, floor/room creation, capacity-to-seat sync, Chief Warden activation, room change requests and atomic transfer, and anonymous complaint voting.

---

## [2.30.0] - 2026-11-15

### Added
- **Full End-to-End Real Student Allocation Workflow**:
  - Integrated `students` USN identity into the authoritative actor resolution pipeline (`resolveAuthoritativeActor`, `/api/auth/me`).
  - Added student account lifecycle verification: deactivated or suspended student accounts are strictly prevented from joining queues or confirming seat selections (`ACCOUNT_DEACTIVATED`).
  - Integrated `student_year_priority` into the waiting-room queue engine: turn progression strictly sorts by building-wise/yearwise priority followed by FIFO entry timestamp (`wre.joined_at`).
  - Implemented pre-flight building selection filtering in `GET /api/buildings`, automatically evaluating `buildingEligibilityService` for authenticated students so they only see eligible hostel buildings.
  - Hardened `confirmSeat` transaction with atomic 4-tier building eligibility revalidation: verifies building active status, checks student-specific disciplinary restrictions, confirms student exemptions, and verifies cohort permissions immediately before inserting the allocation.
  - Added immutable administrative audit logging to `setStudentYearPriority` recording before/after states, administrative actor IDs, and assignment reasons.
- **End-to-End Concurrency & Invariant Test Suite**:
  - Created `tests/real_student_journey_and_concurrency.test.ts` (7 tests) verifying identity mapping, student record privacy boundaries, full happy-path allocation journey (terms -> queue -> turn -> atomic reservation), account deactivation enforcement, building deactivation protection, dynamic student restriction failure, and partial unique constraint conflict prevention on concurrent double bookings.

---

## [2.29.0] - 2026-11-14

### Added
- **Institutional Student Identity & Primary Key Architecture**:
  - Implemented authoritative `students` table utilizing institutional USN (`1SI25<branch>XYZ`) as its **PRIMARY KEY** with normalized uppercase storage, eliminating surrogate mock identities.
  - Added strict USN validation and parser utility `INSTITUTIONAL_USN_REGEX` enforcing the standard institutional format: admission batch year, 2-letter branch code, and 3-digit sequence.
  - Created `src/student/institutionalStudentService.ts` providing full transactional student creation, filtered roster lookups, and batch CSV imports with real-time error auditing.
  - Added institutional student management endpoints: `GET /api/institutional-students`, `POST /api/institutional-students`, `GET /api/institutional-students/:usn`, and `POST /api/institutional-students/import-csv`.
- **Building-Wise & Yearwise Priority Engine (`student_year_priority`)**:
  - Implemented `student_year_priority` tracking queue priority by academic year, building, and semester.
  - Enforced PostgreSQL partial unique constraint `(academic_year, building_id, assigned_priority)` ensuring priority slot uniqueness within a building and study year while allowing identical rank numbers across different buildings.
  - Added endpoint `PUT /api/institutional-students/:usn/year-priority` with automatic backward-compatibility synchronization to legacy profile priority stores.
- **Configurable Building Eligibility Policies Engine (`building_eligibility_policies`)**:
  - Implemented configurable building-level eligibility policies supporting multi-building/multi-cohort mappings and student-specific overrides.
  - Built 4-tier authoritative precedence evaluator: Building Active Status -> Student-Specific Disciplinary Restrictions (fail-closed) -> Student-Specific Exemption Grants -> General Cohort Policies (academic year, branch, gender).
  - Added endpoints `GET /api/buildings/:id/eligibility-policies`, `POST /api/buildings/:id/eligibility-policies`, and `POST /api/buildings/:id/evaluate-eligibility`.
- **Institutional Identity & Priority Test Suite**:
  - Created `tests/real_student_identity_and_priority.test.ts` with 13 comprehensive end-to-end tests verifying USN format rejection, duplicate prevention, RBAC authorization, batch CSV reporting, priority conflict handling, and 4-tier building eligibility policy precedence.

---

## [2.28.0] - 2026-11-10

### Fixed
- **Dark Mode Visual Consistency**: Corrected nested hardcoded light-theme surfaces across login, student allocation, room floor map, inspector, complaints, and mess menu:
  - `PortalSelectionView.tsx`: Enhanced institutional typography contrast, input background and border tokens (`dark:bg-[#071321]`, `dark:border-[#1E293B]`), placeholder visibility, biometric hardware accordion (`dark:bg-[#071321]`, `dark:border-[#1E293B]`), and converted the horizontal footer strip to a dark institutional surface.
  - `TurnStatusRibbon.tsx`: Resolved white cycle-not-started notice and lifecycle explanation cards with dark secondary tokens (`dark:bg-[#0A1929]`, `dark:border-[#1E293B]`) and status accents.
  - `StudentAllocationView.tsx`: Dark-mode theme consistency across the registration stepper container, status legend, vacant bed/intent/occupancy metric cards, CAD workspace corridors, courtyard/elevation footers, individual room tiles, empty and active room inspector drawers, and seat matrices.
  - `FloorMapFiltersBar.tsx`: Integrated BVB Block / Floor 2 map header panel, wing pills, room search input, and zoom controls with dark tokens.
  - `ComplaintsView.tsx` & `MessMenuView.tsx`: Replaced hardcoded metric card backgrounds, filter dropdowns, search inputs, modal sheets, and headers with responsive dark variants.
- **Student Allocation Error Feedback**: Added centralized error handling via `src/client/utils/studentErrorFeedback.ts` replacing technical raw error strings (`NO_MATCHING_POOL`, `INELIGIBLE`, `TERMS_NOT_ACCEPTED`, `CYCLE_CLOSED`, `SEAT_UNAVAILABLE`, network timeouts, and SQL errors) with student-friendly, actionable guidance without exposing technical stack traces or database schema internals.
- **Allocation Queue Button & Lifecycle State**: Updated `TurnStatusRibbon.tsx` to handle all cycle lifecycle states authoritatively:
  - Cycle not started: Renders disabled button labeled "Waiting for Allocation to Open" with supporting text "The Hostel Office has not started the allocation cycle yet."
  - Cycle active & eligible: Renders enabled "Enter Allocation Queue" with single-click lock, loading spinner, and duplicate submission prevention.
  - In queue: Renders live position indicator (`Position #X in Queue`) and suppresses entry button.
  - Paused / Completed: Renders appropriate lifecycle banners ("Temporarily Paused", "Cycle Concluded") and prevents submission.
- **Student Accessibility Feedback**: Added `role="alert"` and `aria-live="assertive"` to allocation error alerts, dismiss buttons, and accessible busy indicators.

---

## [2.27.0] - 2026-11-08

### Added
- **Post-Login PWA Install Option**: Added an accessible "Install DORMEX App" button directly into the desktop sidebar navigation and mobile slide-over drawer in `src/client/components/AppLayout.tsx`, allowing authenticated users to trigger installation whenever desired.

### Changed
- **Student Persona Demo Account Isolation**: Filtered demo account selection in `src/client/components/PortalSelectionView.tsx` to strictly show only Student demo accounts (10 accounts) when the Student portal is active. Similarly restricted the persona switcher in `src/client/components/AppLayout.tsx` to student personas when logged in as a Student.
- **Immediate WebAuthn Demo Account Loading**: Fixed demo account population after hardware WebAuthn unlock in `src/client/components/PortalSelectionView.tsx` by triggering dynamic account fetching immediately upon credential assertion success without requiring a reload or re-login.
- **Silent Unauthenticated Access Probe**: Silently handled initial `GET /api/demo/access` on first page load for unauthenticated devices, eliminating noisy console 403 errors.

---

## [2.26.0] - 2026-11-08

### Security
- **Production Cookie Secret Enforcement**: Made `COOKIE_SECRET` mandatory in production (>= 32 characters) with safe startup fail-fast validation in `src/config/index.ts`.
- **CORS Production Isolation**: Strictly isolated production CORS origins to verified production endpoints (`https://dormex-sit.vercel.app` and `https://dormex-api-s4qq.onrender.com`), preventing development localhost fallback in production mode.
- **WebAuthn Production RP ID Scoping**: Restricted WebAuthn Relying Party IDs in production to exclude `localhost` and `127.0.0.1`.
- **PostgreSQL TLS Hostname Verification**: Hardened `isRenderInternal` detection in `src/db/index.ts` and `src/config/index.ts` to ensure only internal Render database hostnames (`dpg-*.[region]...internal` or naked `dpg-*`) trigger internal self-signed TLS behavior, while external `*.render.com` hosts strictly enforce full certificate authority verification.

## [2.25.0] - 2026-11-08

### Added
- **RoomChangeTab Component**: Extracted 48-hour room change request submission and status tracking into modular src/client/components/allocation/RoomChangeTab.tsx.
- **MobileInspectorBottomSheet Component**: Modularized room berth inspector drawer in src/client/components/allocation/MobileInspectorBottomSheet.tsx.
- **AdminRoomChangeRequestsTable Component**: Extracted room change request review table into src/client/components/admin/AdminRoomChangeRequestsTable.tsx.
- **AddCustomRoomModal Component**: Extracted architectural custom room addition modal into src/client/components/editor/AddCustomRoomModal.tsx.

### Changed
- Decomposed StudentAllocationView.tsx, AdminDashboard.tsx, and FloorPlanEditor.tsx into cohesive submodules, preserving server-authoritative room allocation and appointment invariants.

## [2.24.0] - 2026-11-08

### Added
- **Centralized Frontend API Client Infrastructure**: Created src/client/api/client.ts offering typed requestJson, structured ApiError propagation, and domain clients.
- **API Client Test Suite**: Added src/client/api/client.test.ts testing header injection, 204 response handling, error wrapping, and route dispatching.
- **System Architecture & Scalability Specification**: Overhauled docs/system_design.md detailing domain boundaries, 10k-student database scaling strategies, and hardware device slot invariants.

## [2.23.0] - 2026-11-08

### Added
- **Centralized Configuration & Secret Validation Engine**: Added src/config/index.ts with strict schema validation, fail-fast production error reporting, and safe diagnostic output.
- **Comprehensive Environment & Secrets Guide**: Created docs/environment-and-secrets.md detailing backend Render variables, frontend Vercel boundaries, rotation runbooks, and immutable constants.
- **Configuration Security Test Suite**: Created 	ests/environment_and_secret_management.test.ts with 13 comprehensive security tests.

### Changed
- **CORS Origin Hardening**: Migrated src/app.ts from permissive origin: true to strict allowlist origin verification using CORS_ALLOWED_ORIGINS in production.
- **WebAuthn Dynamic Configuration**: Supported WEBAUTHN_RP_IDS and dynamic origin resolution in DeviceAuthService.
- **Safe Diagnostics**: Exposed getSafeConfigDiagnostics which reports boolean states without printing credentials or connection strings.
- **Documentation & Templates**: Updated .env.example with clean Render PostgreSQL references and removed obsolete Neon text.

## [2.22.0] - 2026-11-08

- **Phase 2 Governance & Authorization Redesign (Stage 4: Release Readiness & Verification)**:
  - **Tamper-Resistant Audit Immutability**:
    - Installed PostgreSQL row-level triggers (`trg_prevent_audit_tampering`) on `audit_logs` and `governance_action_events` raising `TAMPER_PROTECTION_VIOLATION` on any `UPDATE` or `DELETE`.
    - Verified append-only integrity on isolated real PostgreSQL 18.
  - **Real PostgreSQL Migration Sequence Validation**:
    - Validated migration sequence `20261103_001` through `20261108_005` on clean PostgreSQL 18 instance.
    - Verified schema catalog definitions, primary keys, foreign keys, unique constraints, and partial indexes.
  - **Concurrency & Transaction Locking Hardening**:
    - Verified candidate user row locking (`SELECT FOR UPDATE` on `user_roles`) during concurrent appointment transactions to prevent duplicate or conflicting role assignments.
    - Validated simultaneous review collision handling (`ACTION_ALREADY_REVIEWED`).
  - **Migration Transaction Isolation Fix**:
    - Updated `verifyTableStructure` in `src/db/migrate.ts` to prevent executing pg-mem custom functions inside active PostgreSQL transactions, ensuring migration integrity on real PostgreSQL engines.
  - **Regression & Interface Verification**:
    - Confirmed zero regression across all 18 canonical accounts, 3 hardware passkey device slots, student room allocations, and hostel office queues.
    - Created comprehensive release report [`docs/reports/STAGE_4_RELEASE_READINESS_REPORT.md`](./docs/reports/STAGE_4_RELEASE_READINESS_REPORT.md).
  - **Automated Verification**:
    - Added real PostgreSQL integration test suite `tests/stage4_isolated_postgresql.test.ts` (6 tests).
    - 291/291 automated tests passing across 30 test files (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean server (`npm run build:server`) and client (`npm run build:client`) production builds.

---

## [2.21.0] - 2026-11-08

- **Phase 2 Governance & Authorization Redesign (Stage 3: Security Hardening & Integration)**:
  - **Exhaustive Role-Based Authorization Bypass Hardening**:
    - Verified all administrative and governance endpoints reject unauthorized identities (`STUDENT`, `HOSTEL_OFFICE`, `DEPUTY_WARDEN`).
    - Enforced that lower administrative roles cannot invoke Warden/Chief Warden functions.
  - **Workflow & Replay Integrity**:
    - Validated that reviewed actions cannot be re-reviewed, overwritten, or replayed (`ACTION_ALREADY_REVIEWED` rejection).
  - **Audit Ledger Immutability & Event Tracing**:
    - Verified that every governance state transition generates corresponding immutable event entries in `governance_action_events`.
  - **Frontend Identity Integration**:
    - Updated `AuthContext.tsx` with `activeAppointmentId` and `activeAppointmentStatus` and added `DEPUTY_WARDEN` role type.
    - Updated `GET /api/auth/me` to return active appointment metadata from the database.
  - **Regression Safety**:
    - Confirmed existing student waiting room, seat confirmation, device slot, and WebAuthn flows remain 100% operational.
  - **Automated Verification**:
    - Added dedicated test suite `tests/security_hardening_integration.test.ts` (6 tests).
    - 285/285 automated tests passing across 29 test files (100% pass rate).
    - 0 TypeScript errors (`npm run typecheck`).
    - Clean server (`npm run build:server`) and client (`npm run build:client`) production builds.

---

## [2.20.0] - 2026-11-08

- **Phase 2 Governance & Authorization Redesign (Stage 2: Authorization & Governance Services)**:
  - **Authoritative Database-Backed Actor Resolution**:
    - Updated `extractActor` in `src/app.ts` to look up live active appointments (`warden_appointments` and `deputy_appointments`) on every request.
    - Prevents stale JWT tokens from acting with revoked administrative authority by failing closed if an appointment is inactive or missing.
  - **Downward-Only Hierarchy & Operation Enforcement**:
    - Chief Warden (`SUPER_ADMIN`) maintains complete institutional authority to appoint and revoke Wardens and Deputy Wardens.
    - Supervising Wardens can manage and revoke subordinate Deputies in their assigned building.
    - Lower roles (Deputies and Students) are strictly forbidden from reviewing or overriding Warden actions.
  - **Governance Action Workflows & Building Boundaries**:
    - Implemented `submitAction`, `reviewAction`, and `listActions` in `GovernanceService`.
    - Added REST endpoints: `GET /api/governance/actions`, `POST /api/governance/actions`, `POST /api/governance/actions/:id/review`, `POST /api/governance/wardens`, `POST /api/governance/deputies`, `POST /api/governance/wardens/:id/revoke`, `POST /api/governance/deputies/:id/revoke`.
    - Enforced cross-building access rejection (`CROSS_BUILDING_CONFLICT` 403 Forbidden) when a Deputy attempts to act outside their assigned building.
  - **Automated Verification**:
    - Added dedicated test suite `tests/governance_hierarchy_workflow.test.ts` (7 tests).
    - 279/279 automated tests passing across 28 test files (100% pass rate).
    - 0 TypeScript errors (`npm run typecheck`).
    - Clean server (`npm run build:server`) and client (`npm run build:client`) production builds.

---

## [2.19.0] - 2026-11-08

- **Phase 2 Governance & Authorization Redesign (Stage 1: Database Foundation)**:
  - **Institutional Governance Singleton**:
    - Introduced `institutional_governance` singleton table (`singleton_id = 1` check constraint) tracking the sole active Chief Warden (`chief_warden_user_id`).
    - Enforced atomic leadership transfer and protected Chief Warden deletion via `ON DELETE RESTRICT`.
    - Added partial unique index `uq_single_active_super_admin` ensuring exactly 1 active `SUPER_ADMIN` system assignment.
  - **Warden & Deputy Warden Appointments**:
    - Created `warden_appointments` with `uq_active_warden_user` and `uq_active_building_warden` partial unique indexes.
    - Created `deputy_appointments` with composite foreign key `(supervisor_warden_appt_id, building_id) REFERENCES warden_appointments(id, building_id)` and `uq_single_active_deputy_per_warden` (1:1 cardinality).
    - Implemented cross-role exclusivity in `GovernanceService` with row-level user locking (`SELECT FOR UPDATE`), preventing simultaneous Warden + Deputy appointments.
    - Implemented atomic cascading revocation from supervising Warden to subordinate Deputy.
  - **Building Proposal & Lifecycle Governance**:
    - Added `lifecycle_status` (`PROPOSED`, `APPROVED`, `ACTIVE`, `INACTIVE`) and proposal/review audit columns on `buildings`.
    - Implemented environment allowlist: BVB block defaults to `ACTIVE` in development/test, and `PROPOSED` in production/staging until officially reviewed.
    - Prohibited Warden appointments to `PROPOSED` buildings.
  - **Audit & Governance Action Ledger**:
    - Created `governance_actions` and `governance_action_events` recording structured audit trails and action metadata.
  - **Automated Verification**:
    - Added dedicated test suite `tests/warden_hierarchy_governance.test.ts` (14 tests).
    - 272/272 automated tests passing across 27 test files (100% pass rate).
    - 0 TypeScript errors (`npm run typecheck`).
    - Clean server (`npm run build:server`) and client (`npm run build:client`) production builds.

---

## [2.18.0] - 2026-11-08

- **Security & Provenance Hardening (SEC-01 through SEC-04 Remediation)**:
  - **SEC-01: Fail-Closed Multi-Role Authorization & Precedence Matrix**:
    - Replaced permissive highest-rank role selection with strict role compatibility validation in `src/auth/policy.ts` (`assertRoleCompatibility`).
    - Enforced that `STUDENT` cannot coexist with administrative roles (`SUPER_ADMIN`, `CHIEF_WARDEN`, `HOSTEL_OFFICE`, `WARDEN`).
    - Enforced that `SUPER_ADMIN` cannot coexist with ordinary administrative roles on the same identity.
    - Prevents accidental or intentional privilege escalation across role boundaries.
  - **SEC-02: Role/Scope Compatibility Invariants**:
    - Added `ROLE_SCOPE_COMPATIBILITY_MATRIX` and `validateRoleScopeCompatibility` in `src/auth/policy.ts`.
    - Enforced institutional scoping rules: `SUPER_ADMIN`, `CHIEF_WARDEN`, `HOSTEL_OFFICE`, and `PROCTOR` require `SYSTEM` scope; `WARDEN` requires `BUILDING` scope with a valid `scope_id`; `STUDENT` requires `STUDENT` scope.
    - Rejects ambiguous multi-building scopes for wardens without arbitrary scope collapse.
    - Returns safe generic authorization rejections (`401 Unauthorized`) in Fastify `extractActor` without leaking internal authorization metadata.
  - **SEC-03: Persistent Provisioning Batch Provenance**:
    - Updated `scripts/seed-hosted-demo.ts` to generate unpredictable cryptographically random batch identifiers (`batch_<timestamp>_<randomHex>`).
    - Persisted batch provenance records in `audit_logs` (`action = 'PROVISION_USER'`, `correlation_id = batchId`, `target_id = userId`) within the same database transaction as user creation.
    - Pre-existing accounts (`DEMO-001`, `ADM001`, `SUPERADMIN`) are explicitly preserved and never relabeled with new batch metadata.
  - **SEC-04: Strict Rollback Ownership & Dependency Verification**:
    - Updated `scripts/rollback-demo-provisioning.ts` to require verified provenance via `audit_logs` correlation ID when executing batch rollbacks.
    - Rejects caller-supplied user IDs that do not belong to the audited batch.
    - Enforces protected identity exclusions (`DEMO-001`, `ADM001`, `SUPERADMIN`) and halts with safe rollback rejection if active allocations or complaints exist.
  - **Automated Verification**:
    - Added comprehensive unit test suite in `src/auth/policy.test.ts` (6 tests).
    - Expanded end-to-end integration test suite in `tests/multi-role-actor-resolution.test.ts` (11 tests).
    - 258/258 automated tests passing across 26 test suites (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean server and client production builds.

---

## [2.17.0] - 2026-11-08

- **Feat(provisioning): Dedicated ADM001 Role Migration & 18-Canonical Account Rollback Engine**:
  - **Dedicated ADM001 Role Migration Script & Test Suite**:
    - Created [`scripts/migrate-adm001-role.ts`](./scripts/migrate-adm001-role.ts) executing an atomic transaction that removes `SUPER_ADMIN` from `usr_adm001` and reassigns `CHIEF_WARDEN` (`scope_type = 'SYSTEM'`).
    - Enforced strict preconditions and postconditions: verifies independent `SUPERADMIN` exists and holds `SUPER_ADMIN`, and aborts if `usr_adm001` does not hold `SUPER_ADMIN` or if unexpected state occurs.
    - Added comprehensive isolated test suite in [`tests/adm001-role-migration.test.ts`](./tests/adm001-role-migration.test.ts) covering success and precondition failure cases.
  - **Transaction-Safe Rollback Engine with Protected Exclusions**:
    - Created [`scripts/rollback-demo-provisioning.ts`](./scripts/rollback-demo-provisioning.ts) providing safe, transactional rollback of demo-provisioned accounts.
    - Hardcoded canonical protected exclusions (`DEMO-001`, `ADM001`, `SUPERADMIN`) ensuring pre-existing accounts and their profiles are never deleted or modified.
    - Enforced strict business dependency invariant checks (aborts if target accounts have acquired allocations or complaints).
    - Added automated unit test suite in [`tests/demo-provisioning-rollback.test.ts`](./tests/demo-provisioning-rollback.test.ts).
  - **Enforce Exact 18-Canonical Account Scope**:
    - Scoped [`scripts/seed-hosted-demo.ts`](./scripts/seed-hosted-demo.ts) to strictly 18 canonical accounts (10 Students `DEMO-001`..`DEMO-010`, 5 Hostel Office `OFF001`..`OFF005`, 3 Admin `ADM001`..`ADM003`). Removed `DEMO-011`..`DEMO-030`.
    - Updated [`tests/hosted-demo-seed.test.ts`](./tests/hosted-demo-seed.test.ts) to test 18-account scope.
- **Strict Rollback Batch Isolation**:
    - Enhanced `scripts/rollback-demo-provisioning.ts` to strictly reject execution without explicit, validated `batchId` or `batchUserIds` (minimum 8 chars matching `batch_<identifier>`).
    - Eliminates any accidental fallback to deleting all matching demo accounts.
    - Added comprehensive regression tests in `tests/demo-provisioning-rollback.test.ts` verifying omitted, empty, malformed, and cross-batch identifiers fail safely without writes.
  - **Deterministic Multi-Role Actor Resolution**:
    - Implemented `resolveAuthoritativeActor` in `src/auth/policy.ts` with institutional role precedence (`SUPER_ADMIN` > `CHIEF_WARDEN` > `HOSTEL_OFFICE` > `WARDEN` > `PROCTOR` > `STUDENT`) and scope tie-breaker (`SYSTEM` > `BUILDING` > `STUDENT`).
    - Updated `extractActor` in `src/app.ts` to resolve multi-role records deterministically, eliminating undefined row selection.
    - Added dedicated test suite in `tests/multi-role-actor-resolution.test.ts` covering unit and end-to-end Fastify authorization resolution.
  - **Complete Server & Client Build Verification**:
    - Verified server compilation with `tsc` (0 errors).
    - Verified client production build with `vite build` (clean bundle).
    - 244/244 automated tests passing across 25 test suites (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client build (`npm run build:client`).

---

## [2.16.0] - 2026-11-08

- **Feat(provisioning): Non-Destructive Production Demo Account Seeding & Dry-Run Audit**:
  - **Non-Destructive Password Preservation**:
    - Enhanced `scripts/seed-hosted-demo.ts` so that existing accounts (`DEMO-001`, `ADM001`, etc.) never have their password hashes, full names, or emails silently overwritten.
    - Existing records are safely detected, marked `[PRESERVED]`, and maintained intact.
  - **Dry-Run Inspection Mode (`--dry-run` / `DRY_RUN=true`)**:
    - Added `--dry-run` flag to execute read-only audits against any target database.
    - Produces a clear provisioning breakdown (`[PRESERVED]` vs `[TO CREATE]`) without committing SQL writes.
  - **Automated Verification**:
    - Added comprehensive unit and integration tests in `tests/hosted-demo-seed.test.ts` for dry-run mode and credential preservation.
    - Verified 100% test pass rate across 22 test suites (230/230 tests passing).
    - Verified clean TypeScript compilation (`0` errors) and clean client build.

---

## [2.15.0] - 2026-11-08

- **Feat(demo): 18 Database-Backed Demo Accounts & Grouped Dynamic Presentation**:
  - **18 Canonical Accounts Inventory**:
    - Expanded demo accounts to 10 Students (`DEMO-001`..`DEMO-010`), 5 Hostel Office staff (`OFF001`..`OFF005`), and 3 Administrative staff (`ADM001`..`ADM003`).
    - Enforced that none of the demo accounts possess default `SUPER_ADMIN` privileges. Root administrative operations remain isolated behind the secret-gated super admin bootstrap.
    - Idempotently seeded all 18 accounts across both `src/db/seed.ts` and `scripts/seed-hosted-demo.ts` with collision protection and `scrypt` password hashing.
  - **Dynamic Backend Retrieval & Revalidation**:
    - `GET /api/demo/accounts` validates account status (`users.is_active = TRUE`) before serving and aborts with descriptive error (`DEMO_ACCOUNTS_MISSING`) if any account is missing or deleted.
    - Hardware-gated strictly to authorized sessions (`SLOT_01`, `SLOT_02`, `SLOT_03`); unauthorized devices receive HTTP 403 Forbidden.
  - **Frontend Grouped Optgroup Presentation**:
    - Dynamically partitions accounts into Student, Hostel Office, and Administrative groups without hardcoded records or credentials in client code.
  - **Security & Caching Hardening**:
    - Fastify global `onSend` hook sets `Cache-Control: private, no-cache, no-store, must-revalidate` across all `/api/*` responses.
    - Service Worker (`sw.js`) explicitly bypasses all `/api/*` routes, preventing credential or session caching in CacheStorage.
    - `deviceAuthService` strictly validates incoming origins and RP IDs against pre-approved allowlists (`APPROVED_ORIGINS`, `APPROVED_RP_IDS`).
  - **Automated Verification**:
    - 22/22 test suites passed (228/228 tests passing, 100% pass rate).
    - Added comprehensive 18-account dynamic suite in `tests/demo_accounts_dynamic.test.ts`.

---

## [2.14.0] - 2026-11-07

- **Feat(demo): Dynamic Database-Driven Demo Accounts & Strict Device Gating**:
  - **Dynamic Demo Accounts Retrieval (`GET /api/demo/accounts`)**:
    - Restricted endpoint exclusively to hardware-enrolled, authenticated demo devices (`SLOT_01`, `SLOT_02`, `SLOT_03`). Unauthorized devices receive HTTP 403 Forbidden with 0 accounts exposed.
    - Dynamically queries relational PostgreSQL database for the canonical trio:
      1. Student Demo: `DEMO-001` (Aarav Sharma, role `STUDENT`, Priority #1, Verified Fee, Eligible).
      2. Admin Demo: `ADM001` (Chief Warden Administrator, role `CHIEF_WARDEN`, scope `SYSTEM`).
      3. Hostel Office Demo: `OFF001` (Hostel Office Staff, role `HOSTEL_OFFICE`, Admissions & Verification).
    - Checks active status and throws `DEMO_ACCOUNTS_MISSING` if any canonical account is deleted or missing from the database.
  - **Dynamic Frontend Selector (`PortalSelectionView.tsx`)**:
    - Replaced static/hardcoded preset `<option>` values with dynamic dropdown choices populated from `/api/demo/accounts`.
    - Dropdown remains hidden from ordinary users and only appears once hardware-bound WebAuthn demo session is active.
    - Selecting an account populates authentication fields without hardcoding passwords in client code.
  - **Comprehensive Verification Suite (`tests/demo_accounts_dynamic.test.ts`)**:
    - Added 7 automated tests covering authorization gating, full retrieval of all three canonical accounts, active filtering, dynamic DB updates, deactivated account rejection at login, and missing canonical account error reporting.

---

## [2.13.0] - 2026-11-07

- **Feat(auth): Exact Two-Device Web Authentication Level 3 Implementation**:
  - **Hardware-Bound Platform Authenticators (@simplewebauthn/server & @simplewebauthn/browser)**:
    - Implemented production-grade WebAuthn Level 3 authentication using platform authenticators (Windows Hello TPM / PIN on Chrome/Edge, and Android Keystore / Screen Lock on Chrome/Edge).
    - Cryptographic signature verification, attestation parsing, counter tracking, and origin/RP-ID validation handled entirely by SimpleWebAuthn without manual crypto routines.
  - **Strict Two-Device & Single-Device Invariants (device_registration_slots)**:
    - Predefined exactly two slots (SLOT_01 and SLOT_02) enforced via database CHECK constraints, partial unique index (idx_device_slots_active_cred), and transactional SELECT ... FOR UPDATE checks.
    - Enforced single-device hardware-bound policy: multi-device synced passkeys (Google Password Manager / iCloud sync) are strictly rejected based on the immutable backup eligibility (BE) flag.
  - **UI Authorization & Protected Demo Endpoints**:
    - Server-authoritative probe GET /api/demo/access returns 403 unless valid device-bound session is authenticated.
    - Secure, short-lived (15-minute) demo sessions issued via HttpOnly SameSite=lax cookies with instant invalidation upon administrative device revocation.
  - **Device Administration Interface (DeviceManagementView.tsx & DemoAuthModal.tsx)**:
    - Super Admin management console with two slots for enrollment, approval, status monitoring, revocation, and replacement resetting.
  - **Testing & Database Migrations**:
    - Added comprehensive integration suite tests/device_auth_webauthn.test.ts (15 tests passing, 221 total passing across 21 test suites).
    - Migrated Render Managed PostgreSQL database with device_registration_slots table and predefined slots.

---

## [2.12.0] - 2026-11-07

- **Security(audit): Complete Repository Security Audit, Secret Scan & Dependency Hardening**:
  - **Comprehensive Secret Scan & Verification**:
    - Scanned all tracked files, historical git commits, and compiled frontend production bundles for secrets, credentials, and API tokens. Zero hardcoded credentials or database strings detected.
    - Verified strict client-server boundary: compiled frontend bundle (dist/client/assets/*.js) contains 0 references to DATABASE_URL, JWT_SECRET, COOKIE_SECRET, or database credentials.
  - **Dependency Hardening & Clutter Reduction (package.json, package-lock.json)**:
    - Resolved 6 transitive vulnerabilities via npm audit fix, achieving 0 vulnerabilities across all dependencies.
    - Pruned dead/obsolete dependencies: uninstalled zoid, tailwindcss-merge, and clsx.
    - Maintained @types/node, @types/pg, @types/react, @types/react-dom, and typescript under production dependencies to ensure deterministic compilation on Render (NODE_ENV=production).
  - **Live Cloud Deployment & Database Synchronization**:
    - Migrated all 33 relational PostgreSQL tables and seeded initial BVB Block inventory into live Render Managed Database (dormex_db).
    - Deployed backend service to Render (dormex-api-s4qq.onrender.com); verified live GET /health (status: UP) and GET /readyz (status: READY, database: CONNECTED).
    - Configured Vercel Edge Rewrites in vercel.json to reverse-proxy /api/*, /health, and /readyz to Render backend with same-origin cookie compatibility.
  - **Security Documentation Suite (docs/)**:
    - Authored docs/SECURITY_AUDIT.md, docs/REPOSITORY_INVENTORY.md, docs/ENVIRONMENT_VARIABLES.md, and docs/SECURITY_REMEDIATION.md.
  - **Test Suite Verification**:
    - All 20 test suites and 206 automated tests passing cleanly (100% pass rate).
    - TypeScript typecheck passing with 0 errors (npm run typecheck).
    - Client and server production builds completing cleanly.

---

## [2.11.0] - 2026-11-07

- **Docs(audit): Complete Codebase Audit, PostgreSQL Reliability & Deployment Hardening**:
  - **Audited Full Stack Architecture (src/app.ts, src/db/index.ts, src/db/migrate.ts)**:
    - Verified Fastify backend server running with verified PostgreSQL connection pooling (pg), TLS verification (
ejectUnauthorized: true), and graceful socket handling.
    - Verified strict database migration reconciliation against 33 relational schema tables, preventing partial migrations or unhandled rollbacks.
  - **Hydrated Frontend PostCSS & Tailwind Dependencies (package.json, postcss.config.cjs)**:
    - Resolved missing Tailwind and PostCSS modules in local environment; validated client build pipeline producing clean bundle artifacts in dist/client.
  - **Production Documentation Suite (docs/PRODUCTION_READINESS.md, docs/DATABASE_ARCHITECTURE.md, docs/LOCAL_DEVELOPMENT.md, docs/DEPLOYMENT.md)**:
    - Authored authoritative guides covering production readiness metrics, relational database architecture, Docker Compose local development, and Vercel + Render hosting workflows.
  - **Test Suite Verification**:
    - All 19 test suites and 202 automated tests passing cleanly (100% pass rate).
    - TypeScript typecheck passing with 0 errors (
pm run typecheck).
    - Vite client build succeeding in 15.91s (
pm run build:client).

---

## [2.10.0] - 2026-11-07

- **Feat(auth-restoration): Removed Staging Presentation Gate and Restored Direct Institutional Sign In**:
  - **Direct Institutional Authentication Experience (`src/app.ts`, `src/client/App.tsx`, `src/client/context/AuthContext.tsx`)**:
    - Completely removed presentation access screen (`PresentationGateView.tsx`), gate middleware, and presentation verification endpoints (`POST /api/presentation/verify`, `GET /api/presentation/status`).
    - Removed `PRESENTATION_ACCESS_PASSWORD_HASH` and `PRESENTATION_ACCESS_TOKEN_SECRET` requirements and presentation cookie generation/enforcement.
    - Application entry point loads directly into standard DORMEX Institutional Sign In without intermediate gate.
  - **Demo Account Provisioning & Verification (`tests/hosted_institutional_auth.test.ts`)**:
    - Added dedicated test suite verifying direct login for students (`DEMO-001..030`), admin (`ADM001` with `CHIEF_WARDEN` role and `SYSTEM` scope), and hostel office (`OFF001` with `HOSTEL_OFFICE` role).
    - Verified HttpOnly cookie session restoration at `/api/auth/me` without presentation token requirement.
    - 190/190 automated tests passing across 18 test suites (100% pass rate).

---

## [2.9.1] - 2026-11-07

- **Fix(presentation-ui): Dedicated Staging Presentation Access Screen & Integration Gate**:
  - **Presentation Access View (`src/client/components/PresentationGateView.tsx`, `src/client/App.tsx`)**:
    - Created dedicated presentation access barrier screen with authentic DORMEX branding and environment security indicators.
    - Added password input with show/hide password toggle, autofocus, loading state, and clear error alerts.
    - Conditioned presentation gate ahead of institutional sign in, preventing flash of unauthenticated login portal.
  - **Backend Status Route & Frontend State Synchronization (`src/app.ts`, `src/client/context/AuthContext.tsx`)**:
    - Added `GET /api/presentation/status` unauthenticated endpoint reporting `{ gateEnabled, hasAccess }`.
    - Integrated automatic gate interception in `AuthContext`: verifies access on initial mount and redirects to presentation gate if blocked by backend middleware.
  - **Integration Verification Suite (`tests/presentation-integration.test.ts`, `tests/presentation-access.test.ts`)**:
    - Added full end-to-end integration tests validating cookie issuance, tampered cookie rejection, seamless transition to institutional login, and rate limiting.
    - 198/198 automated tests passing across 19 test suites (100% pass rate).

---

## [2.9.0] - 2026-11-07

- **Feat(presentation-security): Staging Presentation Access Gate, Hosted Demo Seeding & Production Hardening**:
  - **Server-Side Presentation Access Gate (`src/app.ts`, `tests/presentation-access.test.ts`)**:
    - Implemented secure staging presentation access barrier (`POST /api/presentation/verify`) protected by timing-safe cryptographic `scrypt` password verification.
    - Requires `PRESENTATION_ACCESS_PASSWORD_HASH` and `PRESENTATION_ACCESS_TOKEN_SECRET` in server environment; plaintext access passwords are strictly prohibited.
    - Issues cryptographically signed `dormex_presentation_token` cookie with `HttpOnly`, `Secure`, `SameSite=Lax`, and 4-hour expiration (`PRESENTATION_ACCESS_COOKIE_MAX_AGE_MS`).
    - Enforced fail-closed protection in staging (`DORMEX_APP_ENV=staging` or `APP_ENV=staging`): missing hash/secret blocks protected routes with `503 Service Unavailable`.
    - Exempted hosting probes (`/health`, `/readyz`) and presentation verification endpoints from the presentation gate cookie check.
    - Applied sliding-window IP rate limiting (10 requests per 15-minute window) returning `429 Too Many Requests`.
  - **Role Correction & UI Alignment (`src/client/components/PortalSelectionView.tsx`, `src/client/context/AuthContext.tsx`, `src/db/seed.ts`)**:
    - Realigned demo administrator `ADM001` to `CHIEF_WARDEN` role with `SYSTEM` scope; strictly prohibited assigning `SUPER_ADMIN` to demo accounts.
    - Maintained `OFF001` as `HOSTEL_OFFICE` role with `SYSTEM` scope and `DEMO-001` through `DEMO-030` as `STUDENT`.
    - Added dedicated test `usr_super_admin` in test suites to verify that `ADM001` cannot perform Super-Admin-only operations.
  - **Idempotent Hosted Demo Seeder (`scripts/seed-hosted-demo.ts`, `tests/hosted-demo-seed.test.ts`)**:
    - Implemented dedicated one-time staging seeding command `npm run seed:hosted-demo` using existing `AuthService` `scrypt` hashing.
    - 6-point environment safety validation ensuring target is strictly non-production and matches approved host allowlists.
    - Supports `DEMO-001` through `DEMO-030` with matching suffix passwords (`password1`..`password30`), `ADM001` (`admin123`), and `OFF001` (`office123`).
    - Safe collision detection and transactional rollback: never overwrites existing real institutional accounts.
  - **Decoupled Super-Admin Bootstrap (`scripts/bootstrap-super-admin.ts`, `tests/admin-bootstrap.test.ts`)**:
    - Created isolated CLI tool `npm run admin:bootstrap` to bootstrap the first institutional `SUPER_ADMIN` with PostgreSQL advisory locking.
  - **Relational Schema Manifest & Migration Integrity (`src/db/schema_manifest.ts`, `src/db/migrate.ts`, `src/db/index.ts`)**:
    - Established strict 33-table / 289-column relational schema manifest reconciling `SCHEMA_SQL` and live PostgreSQL catalogs.
    - Added comprehensive column-by-column migration integrity audit guaranteeing 100% constraint and index coverage.
  - **PWA Visit-Scoped Dismissal Polish (`src/client/context/PWAInstallContext.tsx`, `tests/pwa_install_and_assets.test.ts`)**:
    - Dismissal prompt is strictly visit-scoped in memory; resets on page reload/revisit with no 7-day cooldown.
    - Suppressed in standalone display mode and during critical multi-step student workflows.
  - **Verification**:
    - 190/190 automated tests passing across 18 test suites (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client and server builds (`npm run build:client`, `npm run build:server`).

---

## [2.8.0] - 2026-11-06

- **Feat(pwa-ux): Mobile UX Final Polish, PWA Install Experience, Authentication Hardening & Production Release**:
  - **PWA Installation Experience (`src/client/context/PWAInstallContext.tsx`, `src/client/components/PWAInstallPrompt.tsx`, `src/client/App.tsx`)**:
    - Created browser-aware PWA installation provider and context capturing native `beforeinstallprompt` on Android and Chromium browsers.
    - Implemented a branded responsive bottom sheet explaining key institutional benefits with minimum 44px touch targets.
    - Added dedicated iOS Safari step-by-step installation instructions with the authentic Share and Add to Home Screen guidelines.
    - Standalone display mode detection across desktop and mobile devices prevents displaying prompts when already installed.
    - Dismissal cooldown logic (7 days) persisted cleanly in localStorage without storing sensitive user credentials or tokens.
    - Install prompt respects active student workflows, remaining suppressed during login, terms agreement, or seat confirmation.
  - **Production Asset Integrity & Tailwind Integration (`index.html`, `tailwind.config.js`, `postcss.config.cjs`, `src/client/index.css`)**:
    - Removed Tailwind CSS CDN script and replaced it with build-time Tailwind CSS v3 and PostCSS with Autoprefixer.
    - Added modern mobile web app metadata tags (`mobile-web-app-capable`) while preserving Apple legacy metadata.
    - Updated `public/manifest.json` with explicit `scope: "/"` and maskable icon declarations.
    - Hardened `public/sw.js` cache activation to purge only stale DORMEX caches and enforce strict network-only bypass for `/api/*` requests and mutations.
  - **Authentication Hardening & Safe Environment Isolation (`src/server.ts`, `src/db/seed.ts`, `scripts/dev.js`, `src/client/components/PortalSelectionView.tsx`)**:
    - Removed fail-open `process.env.NODE_ENV = process.env.NODE_ENV || 'development'` fallback in `src/server.ts`.
    - Implemented `scripts/dev.js` cross-platform runner explicitly setting `NODE_ENV=development` and loopback `127.0.0.1`.
    - Protected demo data seeding: production (`NODE_ENV=production`) strictly blocks synthetic demo records regardless of overrides; unset or unknown environments fail safely.
    - Quick Pilot Presets populate institutional IDs only and leave password inputs blank, eliminating placeholder bullet submissions.
    - Removed mock hash bypasses; all credentials strictly verified via timing-safe `scrypt` hashing.
  - **Automated Verification & Testing (`tests/pwa_install_and_assets.test.ts`, `tests/agreement_auth_and_acceptance.test.ts`, `tests/priority_enforcement_and_auth.test.ts`)**:
    - Added comprehensive PWA installability, manifest, service worker security, and dismissal cooldown test suite.
    - 141/141 automated tests passing across 14 test suites (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client and server builds (`npm run build:client`, `npm run build:server`).

---

## [2.7.0] - 2026-11-03

- **Feat(mvp): Final MVP System Completion, Strict Priority Enforcement, PWA & Production Hardening**:
  - **Allocation Engine & Priority Enforcement (`src/allocation/engine.ts`, `src/client/components/StudentAllocationView.tsx`, `tests/priority_enforcement_and_auth.test.ts`)**:
    - Validated and proved strict priority turn sequencing where lower numerical rank has exclusive active selection authority (Priority 1 -> Priority 2 -> Priority 3).
    - Enforced backend authorization rejecting direct API seat confirmations from waiting students (`403 NOT_YOUR_TURN`).
    - Enforced atomic seat conflict rejection (`409 SEAT_UNAVAILABLE`) and idempotent confirmation handling.
    - Automatic queue advancement upon seat confirmation or server-authoritative turn expiration without wall-clock drift.
  - **Authentication & Secure Password Recovery (`src/auth/service.ts`, `src/app.ts`, `src/client/components/PortalSelectionView.tsx`, `src/db/schema.ts`)**:
    - Added `password_reset_tokens` table persisting only cryptographic SHA-256 hashes with 15-minute expirations.
    - Implemented `/api/auth/forgot-password` and `/api/auth/reset-password` endpoints.
    - Prevented account enumeration by returning identical generic messaging regardless of account existence.
    - Single-use consumption enforced with immediate invalidation of prior tokens.
    - Password hashing backed by standard scrypt key derivation.
  - **Trial & Mock Data Removal**:
    - Replaced hardcoded student names ("Rahul M.", "Prajwal K.", "Saugat", "Prajwal Gowda", "Varun Bhaskar") with dynamic, database-authoritative records or truthful empty states.
    - Dynamicized administrative bento cards to reflect live database queries.
  - **Progressive Web App (PWA) Implementation (`public/manifest.json`, `public/sw.js`, `index.html`, `src/client/main.tsx`)**:
    - Created Web App Manifest with full identity metadata, theme `#07203C`, background `#F7F6F1`, and standalone display mode.
    - Built secure Service Worker with strict caching boundaries: caches only allowlisted versioned static assets; all `/api/*` requests and data operations are strictly network-only. No offline booking replays.
  - **Testing & Verification**:
    - 94/94 automated tests passing across 12 test suites (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client build (`npm run build:client`).

## [2.6.0] - 2026-11-02

- **Feat(shell): Mobile-First Institutional Application Shell & Role-Aware Navigation**:
  - **Mobile Shell & AppLayout Overhaul (`src/client/components/AppLayout.tsx`)**:
    - Built a compact 56px sticky top header on mobile viewports (<768px) with DORMEX brand mark, role pill, dynamic workspace title, and accessible notification bell.
    - Preserved full 250px persistent dark-navy sidebar and spacious 64px breadcrumb header for desktop viewports (≥768px).
    - Added safe-area padding (`pb-24 md:pb-8`) to prevent mobile bottom bars from clipping content or floating actions.
    - Added quick slide-over menu for persona switching (dev mode) and profile sign-out.
  - **Role-Aware Mobile Bottom Navigation (`src/client/components/MobileBottomNav.tsx`, `src/client/config/navigation.ts`)**:
    - Implemented high-contrast mobile bottom tab bar with 48×48px accessible touch targets and active state indicators.
    - Implemented expandable "More" bottom sheet drawer for secondary operational tabs.
    - Configured role-scoped navigation for `STUDENT`, `HOSTEL_OFFICE`, `WARDEN`, `CHIEF_WARDEN`, `SUPER_ADMIN`, and `PROCTOR`.
    - Added direct **Profile** destination for `STUDENT` navigating directly to the existing student profile and responsibility accord workflow without data duplication.
  - **Accessible Viewport & Notifications (`index.html`, `src/client/components/NotificationCenter.tsx`)**:
    - Configured `viewport-fit=cover` and `<meta name="theme-color" content="#07203C" />` for mobile notch and gesture pill compatibility.
    - Upgraded notification bell touch hit target to 44×44px and responsive drawer positioning (`max-w-[calc(100vw-1rem)]`).
  - **Automated Verification**:
    - 91/91 tests passing across 11 test suites (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client build (`npm run build:client`).
    - Verified across 360px, 390px, 430px, 767px, 768px, 1024px, and 1440px viewports with zero horizontal scrolling.

## [2.5.5] - 2026-10-24

- **Fix(admin & qa): Administrative Route Alignment, CSV Occupancy Export & QA Regression Suite**:
  - **Identified API & UI Contract Mismatches**:
    1. AdminDashboard component invoked `/api/admin/force-override` with payload property `targetSeatId`, whereas Fastify backend registered `/api/admin/allocations/force-override` expecting `seatId`. Aligned frontend caller to canonical `/api/admin/allocations/force-override` route with exact key `seatId`.
    2. Administrative occupancy report CSV export endpoint in `src/app.ts` mapped `row.seat_number` which was undefined on SQL result rows (`seat_label` is the canonical column), causing CSV downloads to serialize `"undefined"` instead of the actual bed label (`"A"`, `"B"`). Fixed to `row.seat_label`.
  - **Automated QA & Regression Verification**:
    - Created comprehensive regression test suite in `tests/qa_verification.test.ts` verifying:
      - Super Admin force-override route execution, atomic student reassignment, and audit logging.
      - Authorization boundaries rejecting unauthorized students attempting force overrides.
      - Occupancy CSV report generation serializing valid seat labels and preventing undefined outputs.
      - Access control preventing unauthorized actors from pulling sensitive administrative occupancy data.
    - 91/91 automated tests passing across 11 test suites (100% pass rate).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client build (`npm run build:client`).

## [2.5.4] - 2026-10-23

- **Fix(mess-menu): Resolve Weekly Mess Menu Student Portal Visibility, Multi-Scope Querying & Timezone Boundaries**:
  - **Root Cause Identified**:
    1. Active menu query ordering prioritized only the current day or strictly descending start dates, which failed to cleanly retrieve upcoming future published menus (e.g. next week published on Friday/weekend) before the week's first day.
    2. Scope filtering was fixed to 'CAMPUS_CENTRAL' without support for student scope selection or all-hall querying, causing menus uploaded under block dining halls (e.g. `BVB_MESS`) to remain hidden from students viewing the active menu.
    3. `MessMenuView.tsx` lacked dining hall scope switching and weekly menu selection controls in the student viewer, remaining stuck on `CAMPUS_CENTRAL` even when multiple weeks or hall menus were available.
    4. Date serialization in `formatMenuRecord` used local date methods (`val.getDate()`), which caused 1-day backward timezone boundary shifts in Western hemisphere timezones when formatting UTC SQL `DATE` objects.
  - **Backend & Service Hardening**:
    - Enhanced `src/operations/messMenuService.ts`:
      - Updated `formatMenuRecord` to use UTC-safe getters (`getUTCFullYear`, `getUTCMonth`, `getUTCDate`) preventing date boundary shifts.
      - Refactored `getActiveMenu` to accept an optional `targetDate` and order by active coverage first (`CASE WHEN week_start_date <= today AND week_end_date >= today THEN 0`), upcoming menus second (`WHEN week_start_date > today THEN 1`), and past menus third, properly retrieving both current and upcoming published menus.
    - Updated `src/app.ts` `GET /api/mess/menu/active` route to accept optional `scope` and `date` query parameters.
  - **Frontend UI & Viewer Enhancements**:
    - Updated `src/client/components/MessMenuView.tsx`:
      - Added Dining Hall Scope selector (`All Campus Dining Halls`, `Campus Central Dining Hall`, `BVB Block Dining Hall`).
      - Added Selected Week dropdown in the Current Week tab allowing students to switch between published weeks.
      - Added explicit error and retry UI state (`Failed to load weekly mess menu`) so failed network requests do not misleadingly display "No mess menu published".
      - Maintained seamless re-fetching on scope change and immediate synchronization upon new upload/publish.
  - **Automated Verification**:
    - Added regression tests in `tests/admissions_and_mess_menu.test.ts` verifying scope-filtered student retrieval, target date querying, and non-duplicating status updates.
    - Added full end-to-end integration test in `tests/frontend_integration.test.ts` verifying the complete admin upload to student retrieval and render pipeline.
    - 87/87 tests passing across 10 test suites (100% pass rate), 0 TypeScript compiler errors, clean client build.

## [2.5.3] - 2026-10-22

- **Fix(allocation): Strict Separation of Official Admission Priority and Allocation Pool Priority**:
  - Decoupled `student_admissions.official_priority` (administrative admissions desk rank, unique per `academic_year_code`) from `student_profiles.assigned_priority` (pool-specific allocation queue rank).
  - Updated `student_profiles` unique index in schema and migrations from single-cohort constraint to pool-scoped index `uq_student_profiles_pool_priority` on `(academic_year, quota_category, assigned_priority) WHERE assigned_priority IS NOT NULL`.
  - Allowed distinct allocation pools (e.g. Year 2 General, Year 2 Sports, Year 1 General) to independently hold rank 1 without collision.
  - Adjusted `StudentAdmissionService.createAdmission` to leave new student profile `assigned_priority` as `NULL` upon initial registration (pending fee verification and allocation pool assignment).
  - Adjusted `StudentAdmissionService.updateAdmission` so that changes to `official_priority` update `student_admissions.official_priority` without silently altering or overwriting `student_profiles.assigned_priority`.
  - Verified `StudentRegistryService.recalculatePrioritiesByPayment` assigns chronological ranks 1..N within `(academic_year, quota_category)` pools without modifying `student_admissions.official_priority`.
  - Added comprehensive automated regression tests demonstrating cross-pool coexistence of rank 1, same-pool duplicate rejection, recalculation isolation, and independent admission updates (83/83 tests passing, 0 TypeScript errors, clean client build).

## [2.5.2] - 2026-10-22

- **Fix(admission): Batch-Wise Official Priority Uniqueness & Quality Audit**:
  - Replaced global `official_priority` unique constraint on `student_admissions` with batch-scoped composite unique index `uq_admissions_batch_official_priority` on `(academic_year_code, official_priority)`.
  - Added `admission_batch_year` column to `student_profiles` and updated composite index `uq_student_profiles_cohort_priority` to `(admission_batch_year, academic_year, quota_category, assigned_priority)`.
  - Updated `src/student/admissionService.ts`:
    - `createAdmission` authoritatively validates priority uniqueness within `academic_year_code` (e.g. 2026-2027 and 2027-2028 can both have priority #1).
    - `updateAdmission` validates uniqueness within the updated/current batch while preventing false self-conflicts during edit.
    - Preserved student profile integration with default `PENDING` eligibility and `UNPAID` fee status.
  - Updated `src/client/components/StudentAdmissionManagementView.tsx` with batch-scoped uniqueness badges, helper descriptions, and revalidation logic.
  - Added regression test cases in `tests/admissions_and_mess_menu.test.ts` verifying same-batch priority rejection, different-batch priority acceptance, and update revalidation.
  - Completed comprehensive 20-module codebase audit in `docs/quality-audit.md` and formulated 10-item prioritized roadmap.
  - Total test suite expanded to 79 tests (100% passing).

## [2.5.1] - 2026-10-22

- **Fix(mess-menu): Resolve Weekly Mess Menu Form Payload Parsing & Validation Contract**:
  - Identified root cause of VALIDATION_ERROR: Week start and end dates are required during publish form submission: apiFetch omitted default Content-Type: application/json header when dispatching serialized JSON bodies, causing Fastify to receive raw text without parsing it into req.body properties.
  - Enhanced apiFetch in src/client/context/AuthContext.tsx to automatically apply Content-Type: application/json when string bodies are supplied without an explicit header.
  - Added explicit Content-Type: application/json header to src/client/components/MessMenuView.tsx POST /api/mess/menus request.
  - Hardened src/app.ts endpoint to safely parse stringified JSON request bodies if delivered without content-type metadata.
  - Enhanced src/operations/messMenuService.ts with strict date validation: YYYY-MM-DD ISO pattern validation, date ordering check (week_end_date >= week_start_date), and clean ISO date-only format serialization avoiding timezone offsets.
  - Added 3 new regression tests in tests/admissions_and_mess_menu.test.ts verifying date validation, chronological ordering, unheadered JSON body recovery, and database query persistence.

## [2.5.0] - 2026-10-22

- **Phase 1: Notification Isolation & Targeting**:
  - Eliminated global notification broadcasting for individual student workflows (room allocation, roommate group invites, and roommate acceptance/rejection responses).
  - Enforced strict recipient targeting in `src/allocation/engine.ts` (`studentUserId` with `target_audience = 'STUDENT'`).
  - Enforced private peer targeting in `src/preferences/service.ts`:
    - Roommate invitations target only the invited student (`peer.userId`).
    - Acceptance and decline responses target strictly the group leader (`leader_user_id`).
  - Hardened `src/notifications/service.ts`:
    - `listNotifications`: strictly filters `n.user_id = $1 OR (n.user_id IS NULL AND n.target_audience = ANY($2))` to prevent notice leakage.
    - `markAsRead` and `markAllAsRead`: enforce authorization check ensuring users cannot acknowledge notifications belonging to other accounts.
- **Phase 2: Database-Backed Hostel Office Student Admissions Management**:
  - Added `student_admissions` table with partial unique index on `official_priority` and unique `usn`.
  - Implemented `src/student/admissionService.ts` for full admission lifecycle:
    - Academic, Contact, Proctor, and Guardian profiling.
    - Automatic creation of linked `users` and `student_profiles` entries with unallocated status (`fee_status = 'UNPAID'`, `eligibility_status = 'PENDING'`).
    - Enforced institutional USN pattern matching (`1si...`) and prevention of duplicate official priorities.
  - Added RESTful endpoints in `src/app.ts`: `POST /api/admissions`, `GET /api/admissions`, `GET /api/admissions/proctors`, `PATCH /api/admissions/:id`.
  - Built `StudentAdmissionManagementView.tsx` with multi-step registration modal, active search, cohort filter, and status update management.
- **Phase 3: Weekly Mess Menu Publishing & Student Viewer**:
  - Added `mess_menus` table supporting weekly date ranges, meal categories, and high-resolution menu notices (JPEG, PNG, WebP up to 10MB).
  - Implemented `src/operations/messMenuService.ts` with draft/publish state workflows, scope targeting (All Hostels vs Specific Blocks), and automated notification alerts to students on publication.
  - Added Fastify payload limit (15MB) in `src/app.ts` to accommodate photo uploads.
  - Built `MessMenuView.tsx` providing students with active menu schedule views, full-screen image lightbox, and Hostel Office staff with publishing/upload controls.
- **Verification & Test Coverage**:
  - Added 12 new automated test cases in `tests/admissions_and_mess_menu.test.ts`.
  - Expanded notification tests in `tests/notifications.test.ts` to 8 tests.
  - 74/74 tests passing across 10 test suites (100% pass rate).
  - 0 TypeScript compiler errors (`npm run typecheck`).
  - Clean production client build (`npm run build:client`).

## [2.4.0] - 2026-10-21

- **Stitch Design System Harmonization: 2D Floor Plan Maker & CAD Editor (`FloorPlanEditor.tsx`)**:
  - **Full BVB Block Geometric Blueprint Layout**:
    - Styled after the official Stitch design specification (`#07203c`, `#203653`, `#016a62`, `#f6fafc`, and Inter typography).
    - Integrated multi-wing corridor visual systems: North Wing Corridor (Rooms 201–224), Open Green Central Courtyard & Lightwell, East Wing Hub (249–272), and South Wing Corridor (225–248).
  - **Dual Map Projection System**:
    - Added view toggle between **Architectural Blueprint** (instant interactive wing matrix with live bed capacity dots) and **Precision CAD Canvas** (900 × 650 SVG vector geometry with zoom/pan and wall/polygon calibration).
  - **Interactive Room Inspector & CAD Calibrator**:
    - Dedicated inspector side panel displaying classification, bed matrix capacity buttons (1, 2, or 3 beds), and spatial coordinate bounds inputs (X, Y, W, H).
    - Integrated filters for All Wings, North, South, and East wings plus dynamic room search.
  - **Zero Bug Guarantee & Full Verification**:
    - 60/60 automated tests passing across 9 test suites.
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean client production build (`npm run build:client`).

## [2.3.1] - 2026-10-21

- **Streamlined Login Experience & Removal of Redundant Portal Cards (`PortalSelectionView.tsx`)**:
  - Removed the bulky 3 portal cards grid (Student, Admin, Hostel Office) with descriptive bullet lists in favor of a sleek, focused authentication card.
  - Centered the login panel with the 3-option toggle segmented control (`Student` | `Admin` | `Hostel Office`) at the top of the form.
  - Retained institutional ID and password credential authentication with show/hide password toggle, pilot presets, and role enforcement.
  - Fully verified with 60/60 automated tests passing, 0 TypeScript compiler errors, and clean client build.

## [2.3.0] - 2026-10-21

- **Interactive 3-Option Toggle Portal Authentication with ID & Password Credentials (`PortalSelectionView.tsx` & `AuthContext.tsx`)**:
  - **3-Option Segmented Toggle**:
    - Embedded a clean 3-option toggle control allowing instant switching between `Student`, `Admin & Wardens`, and `Hostel Office`.
    - Synchronized with active portal selection cards and highlighted with clear visual indicators.
  - **Institutional ID & Password Authentication**:
    - Added dedicated input fields for Institutional ID (`USN` / `Staff ID` / `Office Desk ID`) with user icon telemetry.
    - Added secure password input field with show/hide password toggle.
    - Integrated with `loginWithCredentials` method in `AuthContext` to validate credentials, enforce role permissions per portal, and establish authenticated sessions.
    - Retained fast-entry preset selection directory for quick testing across all pilot demo students, wardens, and office staff.
  - **Verification & Invariant Assurance**:
    - 60/60 tests passing across 9 test suites (`npm test`).
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client build (`npm run build:client`).

## [2.2.0] - 2026-10-21

- **Stitch Design System Alignment: BVB Block Architectural Wings & Interactive Room Inspector Drawer (`StudentAllocationView.tsx`)**:
  - **Full BVB Floor 2 Geometric Wing Layout**:
    - Replaced generic SVG map placeholder with the authentic Stitch multi-wing architectural floor plan layout.
    - **North Wing Corridor (Rooms 201–224)**: Integrated 2-row room grid (`201–212` and `213–224`) with individual bed token indicators (Available `#1E7B54`, Intent `#E06A26`, Occupied `#C93B3B`, Active Selection `#1D63B8`).
    - **North Corridor Runway**: Added 2.4m central runway banner with Staircase NW-2A and North Sanitization Block indicators.
    - **Central Quadrangle & Transition Atrium**: Integrated Open Green Central Courtyard & Lightwell representation for vertical ventilation shaft (Levels G–4).
    - **East Wing Connector Hub (Rooms 249–272)**: Integrated Elevator Block E1 hub view (`249–252`) and corridor extension indicator.
    - **South Wing Corridor (Rooms 225–248)**: Integrated 2-row room grid (`225–236` and `237–248`) facing SIT campus sports oval with Staircase SW-2B and Fire Exit S2 indicators.
    - **BVB Block Heritage Elevation Card**: Incorporated external building elevation card with photo asset, `SIT-Mesh-202 Active` wifi telemetry, and solar water supply verification indicators.
  - **Active Room Inspector Drawer (Right Panel)**:
    - Dedicated inspector panel displaying classification (provisional 3-seater), exterior exposure, and steel bedstead/study desk furnishings for the selected room.
    - Real-time **Room Bed Matrix**: Renders individual bed cards with student occupancy details (e.g. Rahul M., USN `1SI21CS082`, locked timestamp).
    - **Roommate Coordination Intent Warning Modal**: Interactive warning modal triggered when selecting intent beds (e.g. Prajwal K.), giving students choice to choose another seat or continue anyway.
    - Single-click **Proceed to Seat Confirmation** action and **Save to Roommate Preference Draft** triggers.
  - **Zero Bug Guarantee & Full Verification**:
    - 60/60 test pass rate preserved across 9 test suites.
    - 0 TypeScript compiler errors (`npm run typecheck`).
    - Clean production client build (`npm run build:client`).

## [2.1.0] - 2026-10-21

- **Fix Roommate Invitation Acceptance to Final Room Allocation Workflow**:
  - **Single-Confirmation Dialog Architecture (`RoomAllocationConfirmModal.tsx`)**:
    - Replaced disconnected multi-step navigation with an automatic acknowledgement modal opening immediately upon roommate invitation acceptance (`Accept`).
    - Eliminates redundant room searches, second map clicks, and manual re-navigation.
    - Displays canonical building, floor number, room number, target seat ID, bed availability, and roommate group member roster with priority ranks.
    - Direct "Confirm Room Allocation" action invokes the authoritative backend seat confirmation API with zero intermediate steps.
  - **Authoritative Allocation & Roommate State Machine**:
    - Explicitly decouples invitation status (`ACCEPTED` consent) from final seat allocation status (`CURRENT` authoritative assignment).
    - Preserves server-authoritative turn engine rules: if invitee's turn is active, confirmation finalizes the seat atomically; if out of turn, consent is safely persisted and the student is informed of their turn schedule without false success.
    - Added enriched roommate invitation response contract in `PreferencesService.respondToRoommateInvite` returning building, floor, room number, and member roster.
  - **Live Inventory & Floor Map Synchronization**:
    - Converted target seat from provisional orange intent (`#E06A26`) to authoritative occupied red (`#C93B3B`) or student selection blue (`#1D63B8`) immediately on commit.
    - Authoritative refresh of student profile, seat states (`/api/floors/:id/state`), and roommate intent (`/api/floors/:id/roommate-intent`).
    - Displays dedicated success confirmation modal with persisted building, floor, room, and seat label.
  - **Comprehensive Regression Verification Suite (`tests/roommate_acceptance_allocation.test.ts`)**:
    - Added 6 automated regression tests covering invite acceptance context derivation, intent-to-occupied seat transition, refresh persistence, turn enforcement, seat conflict rejection (`409 SEAT_UNAVAILABLE`), and IDOR protection.
    - Maintained 100% pass rate across 60 automated tests in 9 test suites.

## [2.0.0] - 2026-10-21

- **Stitch Design System Alignment: Hostel Office Registry & Verification Workbench (`StudentRegistryView.tsx`)**:
  - **Top Institutional Ambient Banner & Header Ribbon**: Added `Hostel Admin Desk` branding, Live Registry Sync indicator, and action triggers for `Export Registry CSV` and `Batch Re-verify SBI Gateway`.
  - **Quick Operational Metrics Ticker**: 4 executive metric cards summarizing `Total Applications (30 Records)`, `Fee Verified (24 Students)`, `Receipts Pending Audit (4 Records)`, and `Corrections Required (2 Flagged)`.
  - **Statutory Allocation Rule Callout**: Highlights SIT Hostel Bylaw §4.2(b) declaring chronological payment timestamp ordering down to the second.
  - **Split-Screen Registry Console**:
    - **Filter Toolbar**: Multi-dimensional search across USN, name, challan reference, academic year, branch, and fee audit status.
    - **Registered Applications Table**: Queue rank counter badges (`#01`, `#02`...), student avatar cards, department tags, SBI Collect references with timestamps, challan amount, and eligibility status.
  - **Multi-Tab Applicant Dossier**:
    - Embedded structured dossier sidebar supporting `Fee Evidence`, `Profile`, `Guardian`, `Proctor`, and `Audit Log` tabs.
    - **SBI Collect E-Receipt Duplicate Mockup**: Visual representation of bank reference `#DUK8932401`, fee head, paid amount (₹38,500.00), digital PDF inspection trigger, and gateway confirmation badge.
    - **3-Point Verification Controls**: Interactive checklist toggles for Bank Ref Reconciliation, Disciplinary & Proctor Clearance, and Floor 2 Residency Terms Acceptance.
    - **Direct Warden Review Actions**: Single-click `Confirm Queue #X`, `Request Correction`, and `Reject Evidence & Disqualify Priority` buttons.

- **Stitch Design System Alignment: Admin Allocation Control Console (`AdminDashboard.tsx`)**:
  - **Top Context & Telemetry Bar**: Integrated institutional session indicator (`Session ID: SIT-BVB-24F2-PH1`), gateway timestamp, and certified Warden hash (`#BVB-9804-KSH`).
  - **7-Card Executive Bento Metric Strip**: Displays real-time counts across `Total Cohort (30)`, `Fee Verified (24)`, `Pending Rev. (06)`, `Configured Beds (72)`, `Occupied (12)`, `Available (56)`, and `Blocked (04)`.
  - **Pre-Flight Certification Checklist**: 5/5 mandatory institutional verification checkpoints (Fee Reconciliation, BVB Floor 2 Inventory Frozen, Priority Queue Sequenced, Roommate Groups Synced, Warden Oversight Mandate) with immutable master ledger SHA-256 seal.
  - **Live Turn Engine Console**: Displays active slot owner (`Saugat`, USN `1SI21CS094`), target room browsing telemetry (`Room 202 Wing A`), real-time turn countdown timer with animated progress bar, `Pause/Resume Cycle`, `+2 Min Extension`, `Emergency Halt`, and `Publish Allotment` controls.
  - **Participant Cohort Management Table**: Prioritized student queue with filter tabs (`All`, `Active Turn`, `Next in Line`, `Allocated`, `Pending / Hold`), candidate search, cycle status badges, and quick-action menu (audit log, force override, direct notify).
  - **Floor 2 Pilot Wing Layout Reference**: 6-column matrix preview of rooms 201–212 with occupied, vacant, active turn target, and maintenance states.
  - **Dual-Warden Force Override Modal**: Protected administrative seat assignment dialog with target room & bed pickers, mandatory justification text area, and 6-digit Warden Security PIN input.
  - **Institutional Audit Ledger Slide-Out Drawer**: Detailed candidate dossier event timeline with chronological state changes and one-click PDF export action.

- **Stitch Design System Alignment: Top Priority Status Ribbon & CAD Floor Map Telemetry**:
  - **Live Priority Status Ribbon**:
    - Embedded dedicated top priority status ribbon above the CAD Floor Map in `StudentAllocationView.tsx`.
    - Live turn countdown timer with real-time remaining seconds and turn status indicators (`ACTIVE_TURN`, `WAITING`, `EXPIRED`, `CONFIRMED`).
    - Priority rank telemetry (`Rank #X` of eligible applicants), candidate identifier badge, candidate room/bed selection status, and cluster node attribution (`Cluster Node: BVB-L02-GATEWAY`).
    - Direct quick-action navigation between `Floor Map` and `Terms & Accord`.
  - **Level 02 Geometric Layout CAD Overlay**:
    - Structured architectural CAD viewport header with `Grid Pitch: 1000mm`, `Standard Unit: Single/Double Bed`, and real-time `North [000°]` magnetic alignment indicator.
    - Added Hallway Corridor Runway & Telemetry bar below the interactive SVG canvas displaying hallway width clearance (`2.4m Corridor Width`), fire exit egress direction, and live ambient occupancy density.
    - Integrated BVB Heritage Elevation telemetry strip detailing solar water heating status, 10Gbps fiber backbone mesh, and primary substation feeder telemetry.

- **Stitch Design System Alignment: Student Application & Responsibility Accord Workspace**:
  - **Full-Page Split-Screen Accord View (`StudentApplicationAccord.tsx`)**:
    - Built dedicated institutional accord onboarding screen matching the official Stitch specification (`stitch_dormex_hostel_allocation_platform/student_application_terms`).
    - **University Accord Top Banner**: Official Accord header with student applicant card (initials badge, priority turn rank, USN, department).
    - **5-Step Linear Onboarding Progress Stepper**: Structured progress tracking across `01 / Personal & Academic`, `02 / Parent Contact`, `03 / Local Guardian`, `04 / Proctor Verification`, and `05 / Fee & Accord`.
    - **Sub-section A (Fee Payment & Admission Verification)**: Displays SBI Collect transaction details, reference number, gateway clearance status, payment timestamp, and provisional priority rank.
    - **Sub-section B (Hostel Responsibility Agreement Clauses)**: Clause-by-clause presentation covering room & fixture care, substance & anti-ragging zero-tolerance directives, non-binding roommate intent rules, 48-hour room change regulations, and key handover/caution deposit clearance.
    - **Cryptographic Audit Checkbox & Transition**: Integrated agreement checkbox with client state tracking and audit notice. Upon agreement, records acceptance in backend and smoothly transitions student into Step 2 (Floor Map & Turn Allocation).
    - **Institutional Endorsements & Utility Sidebar**: Live Turn Window clock card (remaining time countdown, animated status bar), Dean/Chief Warden/Health Centre endorsement digests, destination BVB Memorial Block building card with live capacity ratio, and Warden Administrative Office helpdesk directory.
  - **Student Allocation View Integration**:
    - Embedded `StudentApplicationAccord` into Tab 1 of `StudentAllocationView.tsx`. Unsigned applicants are guided through the formal accord before accessing floor allocation. Once certified, displays an official signed status card with one-click navigation to the Live Floor Map.

## [1.9.0] - 2026-10-19

- **Real-Time Notification Center, Audio Chime Feedback & Admin Notice Broadcast**:
  - **Relational Notification Schema & Storage**:
    - Implemented `notifications` table storing category (`NOTICE`, `COMPLAINT`, `ALLOTMENT`, `SYSTEM`), priority (`NORMAL`, `URGENT`, `HIGH`), target audience (`ALL`, `STUDENTS`, `ADMIN`, `BVB_BLOCK`), and reference linkages.
    - Implemented `user_notification_reads` tracking read receipts per user.
    - Added `NotificationService` (`src/notifications/service.ts`) with methods `createNotification`, `publishNotice`, `listNotifications`, `markAsRead`, and `markAllAsRead`.
  - **Automatic System Event Triggers**:
    - **Public Complaints**: When residents file a public complaint (`submitComplaint`), a notification is automatically broadcast across all students and staff.
    - **Seat Allocation Confirmed**: When a candidate confirms a seat (`confirmSeat`), an allotment confirmation notification is recorded.
    - **Official Allocation Results Published**: Transitioning a cycle status to `PUBLISHED` dispatches a high-priority broadcast alerting candidates that official allocations are certified and room changes are active.
  - **Interactive Notification Center (`NotificationCenter.tsx`)**:
    - Replaced the static header bell icon in `AppLayout.tsx` with a live Notification Center dropdown.
    - Added unread badge counter with pulsing animation for unread notifications.
    - Category filtering tabs (`All`, `Notices`, `Allotments`, `Complaints`), mark as read, mark all as read, and direct navigation links to Complaints Desk and Allocation Map.
    - Integrated Web Audio API synthesized harmonic two-tone chime (`audioChime.ts`) with mute/unmute toggle that plays when new unread notifications arrive or notices are broadcast.
    - Background polling every 10 seconds and reactive window broadcast listener (`dormex-notification-broadcast`).
  - **Admin Notice Broadcast Modal (`AdminBroadcastNoticeModal.tsx` & `AdminDashboard.tsx`)**:
    - Added **Broadcast Notice** button to `AdminDashboard.tsx` header for wardens and administrative staff.
    - Comprehensive notice composer supporting title, message body, category selection, urgency level, and audience targeting.
    - RBAC authorization rejecting unauthorized student notice creation with 403 Forbidden.
  - **Automated Verification Suite (`tests/notifications.test.ts`)**:
    - Added 6 automated tests verifying notification feed retrieval, admin publishing, student RBAC denial, public complaint event generation, individual read marking, bulk mark-read, and cycle publication alerts (54/54 automated tests passing across 8 suites).

- **DORMEX Brand Identity Favicon Suite**:
  - Extracted the authentic high-rise architectural `D` symbol logomark from the official Brand Identity Board (`docs/stitch_dormex_hostel_allocation_platform/dormex_hostel_brand_identity_board.png/screen.png`).
  - Generated anti-aliased, transparent, multi-resolution browser favicon assets placed in `public/`:
    - `favicon.ico` (multi-resolution 16x16, 32x32, 48x48 icon).
    - `favicon.png` & `favicon-32x32.png` (32x32 standard web icon).
    - `favicon-16x16.png` (16x16 compact tab icon).
    - `apple-touch-icon.png` (180x180 iOS/macOS touch icon).
    - `icon-192.png` & `icon-512.png` (PWA and Android launcher icons).
  - Integrated favicon `<link>` tags in `index.html` across standard ICO, PNG, and Apple Touch icon standards.
  - Added Vertical Slice C to `tests/frontend_integration.test.ts` verifying static serving and HTML link references (48/48 automated tests passing across 7 suites).

- **Phase 13: Allocation Results Publication & Locking Lifecycle**:
  - **State Machine Extension (`READY -> ACTIVE -> COMPLETED -> PUBLISHED -> LOCKED`)**:
    - Enhanced `PUT /api/allocation-cycles/:id/status` in [`src/app.ts`](file:///S:/Common/projects/comm%20proj/src/app.ts) to record `results_published_at = CURRENT_TIMESTAMP` upon publication and `config_frozen_at = CURRENT_TIMESTAMP` upon cycle locking.
    - Enforced administrative-only RBAC protection rejecting unauthorized student status transitions with 403 Forbidden.
  - **Administrative Dashboard Action Controls**:
    - Integrated **Publish Results** (with `Globe` icon) and **Lock** (with `Lock` icon) action buttons into the cycle management cards in [`AdminDashboard.tsx`](file:///S:/Common/projects/comm%20proj/src/client/components/AdminDashboard.tsx).
    - Added status badges distinguishing `RESULTS PUBLISHED` and `LOCKED (ARCHIVED)` states.
  - **Student View Official Certification Badge**:
    - Added high-contrast certified results indicator (`Official Results Certified`) in [`StudentAllocationView.tsx`](file:///S:/Common/projects/comm%20proj/src/client/components/StudentAllocationView.tsx) when the parent allocation cycle transitions to `PUBLISHED` or `LOCKED`, distinguishing final official allocations from provisional in-flight allocations.
  - **Automated Verification**:
    - Added Test 7 in [`tests/architecture_enhancements.test.ts`](file:///S:/Common/projects/comm%20proj/tests/architecture_enhancements.test.ts) covering the publication lifecycle, timestamp recording, and student RBAC denial (46/46 automated tests passing across 7 suites).

- **Visual Refinement & Anti-Crowding Layout Architecture**:
  - **Spacious Application Topbar & High-Contrast Sidebar (`AppLayout.tsx`)**:
    - Refactored top navigation header into a clean 64px desktop bar with breadcrumb path, pilot context tag, notifications trigger, and compact user profile badge with name and USN.
    - Upgraded dark-navy sidebar (`#07203C`) with 100% readable white text, muted teal accents (`#2C8279`), isolated dev persona switcher, and mobile drawer support.
  - **Streamlined Student Onboarding Stepper (`StudentAllocationView.tsx`)**:
    - Replaced dense tabs with a clean 3-step numbered segmented stepper (`1. Registration & Terms`, `2. Live Floor Map & Selection`, `3. 48-Hour Room Change`).
    - Positioned terms sign-off and fee verification badges neatly on the right.
  - **Focused Allocation Status Card**:
    - High-contrast navy card (`#203653`) clearly presenting candidate identity, USN, assigned priority rank, and real-time turn countdown timer without visual crowding.
  - **Two-Row Floor Map Header & Wing Filters**:
    - Clear title, pilot tag, and building/floor selectors on row 1.
    - Wing filter buttons (`All 72 Rooms`, `North Wing`, `South Wing`, `East Wing`), room search bar, and SVG zoom controls on row 2.
  - **Dedicated Status Legend & Compact Summary Metrics**:
    - Visually separated legend strip with 4 accessible swatches (Green Available, Orange Roommate Intent, Red Occupied, Blue Active Selection).
    - Distinct 3-card metric strip directly below legend showing exact counts for Vacant Beds, Intent Reservations, and Confirmed Occupancy.
  - **70/30 Master-Detail Architectural Workspace**:
    - 70% width allocated to the authentic 900 × 650 CAD projection floor map.
    - 30% width dedicated to the Room Inspector with clear bed matrix, roommate priority coordination form, and seat allocation confirmation.


### Added
- **Administrative Occupancy & Allocation Reports Engine**:
  - Implemented `GET /api/admin/reports/occupancy` with support for both JSON payload and downloadable CSV file generation (`format=csv`).
  - Added building-level filtering (`buildingId`) and RBAC authorization (`WARDEN`, `CHIEF_WARDEN`, `HOSTEL_OFFICE`, `SUPER_ADMIN`).
  - Exported fields include building name, floor number, room number, room type, seat label, seat status, allocation status, student USN/college ID, student full name, branch/department, quota category, and allocation confirmation timestamps.
  - Added **Export Occupancy CSV** button with `Download` icon directly to `AdminDashboard.tsx` header for one-click reports export.
  - Expanded automated test suite with `tests/architecture_enhancements.test.ts` test case verifying JSON and CSV generation (45 tests passing across 7 test suites).

---

## [1.7.0] - 2026-10-18

### Added
- **Autonomous Agent Skills (`git-issues`, `git-commits`, `documentation-standards`)**:
  - Implemented `git-issues` skill enforcing web URL links (`https://github.com/...`) instead of raw local `file:///` URLs, preventing stray escape characters, and standardizing issue tracking.
  - Implemented `git-commits` skill enforcing strict pre-commit verification (`npm test` 100% pass rate, `npm run typecheck` 0 errors, `npm run build:client` clean), conventional commits, and zero direct commits to `main`.
  - Implemented `documentation-standards` skill enforcing GitHub Flavored Markdown integrity, link resolution, and mandatory synchronization across README, CHANGELOG, implementation status, and architecture specs.
  - Deployed skills across project workspace (`.agents/skills/`), global configuration (`~/.gemini/config/skills/`), and the user directory (`S:/agent/skills/`).
- **Virtual Student Dataset Generator & Test Logger (`scripts/generateVirtualData.ts`)**:
  - Implemented automated virtual test data generator enforcing strict institutional USN format: `1si25<branch 2-char><3-digit code>` (e.g. `1si25cs001`, `1si25ec042`).
  - Added CLI test logger rendering console data tables with USN structure validation, branches (`CS`, `IS`, `EC`, `EE`, `ME`, `CV`, `AI`, `BT`), quota categories (`MERIT`, `SPORTS`, `PWD`, `GENERAL`), and chronological fee timestamps.
  - Built transactional database seeder (`seedVirtualStudentsIntoDb`) synchronizing virtual profiles, user credentials, roles, and terms agreements for allocation testing and load simulation.
- **Hostel Office Controllable 2D Floor Map Creator (`FloorPlanEditor.tsx`)**:
  - Upgraded Floor Plan Maker to be fully accessible under **Hostel Office** and **Admin** portals.
  - Aligned UI styling strictly to `bvb-floor-2.svg` (`viewBox="0 0 900 650"`, `#f0f0f0` background, `#bbb` structural corridors, white rooms with dark borders).
  - Added **Load BVB SVG Template** button to instantly load the full authentic 72-room architecture (Rooms 201–272).
  - Added **Add Room** modal allowing staff to place custom rooms and automatically generate child seat inventories (Type 1 single, Type 2 double, Type 3 triple).
  - Added interactive **Geometry Inspector** panel to click any room or seat, view coordinates, adjust positions and dimensions, and delete elements.
  - Added SVG Zoom controls (60% to 200%) and element filter dropdown (All, Rooms, Seats, Structural).
- **DORMEX Brand Identity Board Cropped Transparent Image Assets & Logo Component**:
  - Directly cropped and extracted all 5 visual themes from `docs/DORMEX Hostel Brand Identity Board.png` with background removal:
    - Primary horizontal color logo (`public/assets/brand-logo-primary-transparent.png`).
    - Crisp white logo for dark navy backgrounds (`public/assets/brand-logo-white-transparent.png`).
    - High-rise architectural `D` symbol icon (`public/assets/brand-symbol-icon-transparent.png`).
    - Stacked vertical brand logo (`public/assets/brand-logo-stacked-transparent.png`).
    - Monochrome navy logo (`public/assets/brand-logo-monochrome-transparent.png`).
  - Updated `DormexLogo.tsx` to directly load the cropped transparent theme assets, applied `theme="white"` on the dark `#203653` sidebar (`AppLayout.tsx`), and `theme="primary"` on the institutional header (`PortalSelectionView.tsx`).
- **Automated Verification Suite**:
  - Added `tests/virtual_data_and_editor.test.ts` verifying USN format invariants, regex validation, student generation, database insertion, and floor map bounds.
  - Test suite total expanded to 44 automated tests with a 100% pass rate.

---

## [1.6.0] - 2026-10-18

### Added
- **Dynamic Building & Floor Selection Across Student & Admin Portals**:
  - Replaced hardcoded values with dynamic data fetching from `/api/buildings`, `/api/buildings/:id/floors`, and `/api/allocation-cycles`.
  - Added building and floor selector dropdowns in `AdminDashboard.tsx`, allowing administrators to inspect room and seat inventory across any building and floor dynamically.
  - Added building and floor selector dropdowns in `StudentAllocationView.tsx`, enabling students to inspect real floor map geometry and seat allocations across available buildings and floors.
  - Added dynamic building selection dropdown in `ComplaintsView.tsx` submission modal, allowing students and staff to file tickets for any hostel building rather than defaulting to a hardcoded block.
  - Added interactive Zoom controls (`Zoom In`, `Zoom Out`, `Reset`) with percentage scale indicator in `StudentAllocationView.tsx` for responsive SVG floor plan inspection on all viewports.

---

## [1.5.0] - 2026-10-18

### Added
- **Dry-Run Allocation Cycle Simulation (Acceptance Target 8)**:
  - Added `simulateCycle(cycleId, actor)` method to `AllocationEngineService` in `src/allocation/engine.ts`.
  - Computes predictive cohort duration, pool breakdown, average turn time, and capacity overflow warnings without mutating production allocations.
  - Added `POST /api/allocation-cycles/:id/simulate` endpoint restricted to `HOSTEL_OFFICE` and `SUPER_ADMIN`.
  - Built interactive Dry-Run Simulation Modal in `AdminDashboard.tsx` with pool duration projections, capacity analysis, and disjoint inventory verification.
  - Added test case to `tests/architecture_enhancements.test.ts` (test suite total: 39 tests, 100% pass rate).

---

## [1.4.0] - 2026-10-18

### Fixed
- **Roommate Group Acceptance & Seat Allocation Propagation**:
  - Maintained strict operational distinction between roommate invitation acceptance and final seat allocation. Accepting an invitation updates group membership and consensus without prematurely allocating seats or falsely turning seats red before authorized confirmation.
  - Added dedicated allocation success confirmation popup (`"Your Seat Is Allocated" · BVB Block · Floor 2 · Room: [number] · Seat: [label]`) triggered only when an authorized seat allocation is committed.
  - Synchronized authoritative floor map state and roommate group intent immediately upon invitation response and seat confirmation.
  - Implemented explicit user feedback (`"Roommate invitation accepted"` / `"Roommate invitation declined"`) with resilient error handling.
- **Admin & Hostel Office Complaint Desk Visibility**:
  - Enriched staff complaints query in `src/operations/service.ts` to join `users` and `rooms`, providing author student names, USNs, and room numbers for all authorized staff roles (`WARDEN`, `CHIEF_WARDEN`, `HOSTEL_OFFICE`, `SUPER_ADMIN`).
  - Guaranteed that authorized administrators view all public facility community complaints and confidential private room tickets within their building/system scope, while strictly safeguarding peer student privacy so students only see public issues and their own private tickets.
  - Upgraded `ComplaintsView.tsx` with Stitch institutional styling tokens, real-time ticket counters (Open, In Progress, Resolved), search, type/status filters, and full staff management actions (workflow progression, personnel assignment, resolution notes).
- **Enriched Student Profile Read Model**:
  - Enhanced `getProfile` query in `src/student/registry.ts` to join `seats`, `rooms`, `floors`, and `buildings`, providing full allocated seat labels, room numbers, and building names.

### Added
- **Automated Regression Test Suite**:
  - Added Section 6 to `tests/phase4_workflows.test.ts` verifying:
    1. Roommate invitation acceptance updates membership without prematurely allocating seats, surfaces orange intent, and leaves seats unallocated until priority turn confirmation.
    2. Student public and private complaints appear in the Admin Complaint Desk with full author and room metadata while preserving peer privacy.
    3. Complaint status updates and staff assignment work smoothly.
  - Test suite expanded to 38 automated tests with a 100% pass rate.

---

## [1.3.0] - 2026-10-18

### Added
- **Stitch Design System Integration & Institutional Styling**:
  - Normalized design system palette in `index.html` to official DORMEX brand tokens: Primary Deep Navy (`#203653`), Muted Teal (`#2C8279`), Sandstone Gold (`#D4B779`), Warm Ivory canvas (`#F7F6F1`), Soft Mint surface (`#E7F2ED`), Deep Text (`#263345`), Secondary Text (`#627084`), and Neutral Borders (`#E2E6E8`).
  - Integrated 5-step institutional linear onboarding progress stepper matching `student_application_terms` prototype into `StudentProfileForm.tsx`.
  - Upgraded `TermsAcknowledgementModal.tsx` with cryptographic accord styling, statutory disclaimer notice, and Agree & Continue workflow.
  - Implemented 2-column master-detail layout in `StudentRegistryView.tsx` matching `hostel_office_registry` prototype with student dossier inspector, statutory allocation rule alert, and chronological tie-breaker notice.
  - Upgraded `AdminDashboard.tsx` with Stitch `admin_allocation_control` executive KPI cards, pre-flight inventory certification banner, and live turn engine controls.
  - Aligned `StudentAllocationView.tsx` floor map with authentic BVB Floor 2 CAD coordinates, institutional 3-color availability system (`#1E7B54` Green, `#E06A26` Orange, `#C93B3B` Red, `#1D63B8` Active Selection), and bed matrix inspection.
  - Modernized `AppLayout.tsx` and `PortalSelectionView.tsx` with consistent institutional navigation chrome, collegiate branding, and role badges.

### Changed
- Refactored seat matrix rendering and room details inspection cards for crisp data density and architectural precision.
- Preserved all server-authoritative turn scheduling, fee verification, terms gating, and RBAC constraints across all 6 roles.

---

## [1.2.0] - 2026-10-18

### Added
- **Production PostgreSQL Database Hardening**:
  - Environment-driven `PostgresDatabaseService` in `src/db/index.ts` with pool configuration parameters (`PG_MAX_CONNECTIONS`, `PG_IDLE_TIMEOUT_MS`, `PG_CONNECTION_TIMEOUT_MS`, `PG_SSL`).
  - Added connection healthcheck probe (`SELECT 1 as alive`) and idle client error monitoring.
  - Added `docker-compose.yml` for isolated local PostgreSQL 16 containerization with alpine image and persistent volume.
  - Added `.env.example` detailing configuration parameters, secrets, and connection URIs.
- **Disjoint Pool Inventory Safeguard**:
  - Added `validatePoolDisjointInventory(cycleId)` in `src/allocation/engine.ts` guaranteeing that concurrent active pools within an allocation cycle never share seat inventory.
  - Hooked validation into `PUT /api/allocation-cycles/:id/status` prior to transitioning to `READY` or `SIMULATING`.
- **Immediate Turn Advance Optimization**:
  - Optimized `confirmSeat` endpoint in `src/app.ts` to advance the pool turn immediately upon confirmation instead of letting the wall-clock run out.
- **Architecture Enhancements Test Suite**:
  - Added `tests/architecture_enhancements.test.ts` testing DB liveness, disjoint pool invariants, conflict detection, and turn advance timing.
- **Administrative Audit Trail API & UI**:
  - Added `GET /api/admin/audit-logs` endpoint with role-based restriction (`SUPER_ADMIN` and `HOSTEL_OFFICE`).
  - Added real-time audit trail viewer in `AdminDashboard.tsx` displaying timestamps, action types, actors, targets, and before/after states with mandatory justification notes.
- **Agent & Contribution Protocol**:
  - Added `AGENTS.md` specifying commit style, pre-commit checklists, and mandatory documentation policies.

### Changed
- Standardized Vitest lifecycle hooks across test suites (`beforeAll` with extended timeouts) to eliminate timeout failures.
- Updated `docs/implementation-status.md` with complete Phase 5 milestones.

---

## [1.1.0] - 2026-10-18

### Added
- Three distinct authentication portals: `Student Portal`, `Admin / Staff Portal`, and `Hostel Office Portal`.
- 5-section comprehensive student onboarding and registration form with guardian, proctor, and fee details.
- Mandatory institutional Terms of Responsibility Agreement workflow (Version 1).
- 3-color seat availability live overlay: Green (Available), Orange (Roommate Intent), Red (Taken).
- 48-Hour Room Change request workflow with administrative review and in-person recording.
- Automated chronological priority recalculation based on staff-verified fee payment timestamp.
- Roommate group coordination using priority numbers without private contact exposure.

---

## [1.0.0] - 2026-10-12

### Added
- Initial modular monolith release of DORMEX.
- PostgreSQL relational schema with partial unique indexes (`uq_seat_current`, `uq_student_current`, `uq_pool_one_turn`).
- Server-authoritative waiting room and selection turn engine.
- Interactive SVG floor plan viewer and administrative 2D floor plan maker.
- BVB Block Floor 2 pilot demonstration with 30 synthetic students.
- Public and private complaints desk with peer community upvoting.
