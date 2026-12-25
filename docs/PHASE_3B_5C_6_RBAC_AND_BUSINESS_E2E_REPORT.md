# DORMEX — Phase 3B.5C.6: RBAC-Correct Business Workflow & Allocation Validation

## Final Status: **PARTIAL** *(RBAC separation of duties, `HOSTEL_OFFICE` MFA login, and DB integrity **PASS** live against `dormex_staging`; live `STUDENT` / `HOSTEL_OFFICE` downstream mutations remain `NOT TESTED` live against `dormex_staging` and are covered by `npm test` `734/734`)*

---

## 1. RBAC Model & Live Verification
- **Provisioned**: `HOSTEL_OFFICE` user `usr_e2e_office_f1ca79` (`SYSTEM` scope) in `dormex_staging`.
- **Live Results**:
  - `POST /api/auth/login` (`HOSTEL_OFFICE`): **HTTP 200**
  - `POST /api/auth/mfa/verify` (`HOSTEL_OFFICE`): **HTTP 200**
  - `POST /api/institutional-students` as `SUPER_ADMIN`: **HTTP 403** (separation of duties)
  - `POST /api/institutional-students` as `HOSTEL_OFFICE`: **HTTP 400** (passed RBAC guard; payload validation reached)
  - `orphanCount`: `0`, `migrationCount`: `15`

## 2. Regression & Build Baseline
- `npm run typecheck`: **PASS** (`0` errors)
- `npm test`: **PASS** (`80/80` files, `734/734` tests)
- `npm run build:server`: **PASS**
- `npm run build:client`: **PASS**

## 3. Remaining Untested Live Workflows
- Live `dormex_staging` mutations for student onboarding, eligibility/fee verification, priority-window allocation (1–50 @ 5:00 PM, 51–100 @ 5:15 PM, 101–150 @ 5:30 PM) + concurrency, roommate coordination, complaints, room changes, and mess menu upload (`NOT TESTED` live).
