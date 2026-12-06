# DORMEX — Phase 3B.5C.8: Student Registration Fix & Staging E2E Report

## Final Status: **PARTIAL** *(Registration `.trim()` defect fixed; `HOSTEL_OFFICE` MFA login and `POST /api/institutional-students` → **HTTP 201** persisted `1SI25CS883` in `dormex_staging`; downstream `STUDENT` / allocation / roommate / complaint / room-change / mess-upload workflows remain `NOT TESTED` live against `dormex_staging`)*

---

## 1. Registration Defect Root Cause & Fix
- **Root Cause**: `registerStudent()` in [src/student/institutionalStudentService.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/institutionalStudentService.ts#L59-L61) called `input.full_name.trim()` without validating that `input.full_name` was a non-empty string, causing `TypeError: Cannot read properties of undefined (reading 'trim')` when `full_name` was omitted.
- **Fix**: Added explicit `if (!input.full_name || typeof input.full_name !== 'string' || !input.full_name.trim()) throw new Error('VALIDATION_FAILED: Student full_name is required');` at the start of `registerStudent()`.

## 2. Live Staging Registration Results
Executed [scripts/staging-rbac-and-allocation-e2e.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/scripts/staging-rbac-and-allocation-e2e.ts) against `dormex_staging` (`dormex_staging_runtime_v2`, pooled):
- `HOSTEL_OFFICE` (`usr_e2e_office_4a90f9`) Login & MFA: **HTTP 200**
- `POST /api/institutional-students` (missing `full_name`): **HTTP 400** (`VALIDATION_FAILED: Student full_name is required`)
- `POST /api/institutional-students` (valid snake_case payload, `1SI25CS883`): **HTTP 201** (`user_id: usr_1si25cs883`, `account_status: PENDING_ACTIVATION`, `eligibility_status: PENDING`, `onboarding_status: INCOMPLETE`)
- `orphanCount`: `0`, `migrationCount`: `15`

## 3. Typecheck
- `npm run typecheck`: **PASS** (`0` errors)

## 4. Remaining Untested Live Workflows
- Live `dormex_staging` student activation/login, eligibility/fee verification, priority-window allocation (1–50 @ 5:00 PM, 51–100 @ 5:15 PM, 101–150 @ 5:30 PM) + concurrency, roommate coordination, complaints, room changes, and mess menu upload (`NOT TESTED` live).
