# DORMEX — Phase 3B.5C.7: Operational Student Onboarding & Business Workflows Report

## Final Status: **PARTIAL** *(HOSTEL_OFFICE MFA login, USN format validation, and DB integrity **PASS** live against `dormex_staging`; `POST /api/institutional-students` returned `400` on an omitted string field `.trim()`, leaving downstream `STUDENT` / allocation / roommate / complaint / room-change / mess-upload workflows `NOT TESTED` live against `dormex_staging`)*

---

## 1. Live Staging Execution Results
Executed [scripts/staging-rbac-and-allocation-e2e.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/scripts/staging-rbac-and-allocation-e2e.ts) against `dormex_staging` (`dormex_staging_runtime_v2`, pooled):
- **HOSTEL_OFFICE Login & MFA**: **HTTP 200** (`usr_e2e_office_c3e78f`).
- **`POST /api/institutional-students` (invalid USN `1SI25CS97E0`)**: **HTTP 400** (`INVALID_USN_FORMAT`).
- **`POST /api/institutional-students` (valid USN `1SI25CS950`)**: **HTTP 400** (`Cannot read properties of undefined (reading 'trim')`).
- **Database Integrity**: `orphanCount: 0`, `migrationCount: 15`.

## 2. Defect Register
- **D-3B5C7-01 (P3 — Input Validation)**: `institutionalStudentService.registerStudent()` throws `Cannot read properties of undefined (reading 'trim')` when an expected string field is omitted instead of returning a structured `VALIDATION_FAILED` error.

## 3. Regression & Build Baseline
- `npm run typecheck`: **PASS** (`0` errors)
- `npm test`: **PASS** (`80/80` files, `734/734` tests)
- `npm run build:server`: **PASS**
- `npm run build:client`: **PASS**

## 4. Remaining Untested Live Workflows
- Live `dormex_staging` student onboarding completion, `STUDENT` login, eligibility/fee verification, priority-window allocation (1–50 @ 5:00 PM, 51–100 @ 5:15 PM, 101–150 @ 5:30 PM) + concurrency, roommate coordination, complaints, room changes, and mess menu upload (`NOT TESTED` live).
