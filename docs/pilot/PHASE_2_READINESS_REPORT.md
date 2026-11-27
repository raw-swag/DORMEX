# PHASE 2: PILOT READINESS & OPERATIONAL VALIDATION REPORT
## Siddaganga Institute of Technology (SIT) — BVB Block, Second Floor 50-Student Pilot
### Scope: BVB Block Second Floor (`flr_bvb_2`), Rooms 201–272 • Cycle: `cyc_bvb_pilot_2026`
**Audit Date**: November 23, 2026 • **System**: DORMEX Institutional Hostel Management

---

## Executive Summary

This validation report evaluates the operational and technical readiness of **DORMEX** for conducting a controlled 50-student live pilot on the Second Floor of BVB Block (`flr_bvb_2`, Rooms 201–272). 

Every documented workflow, authorization policy, onboarding transition, inventory configuration, allocation mechanism, and operational service was checked against the authoritative backend implementation in PostgreSQL and Node.js/Fastify.

Overall Pilot Assessment: **PARTIALLY VERIFIED WITH OPERATIONAL PREREQUISITES**.
Core allocation logic, row-level locking concurrency safeguards (`SELECT ... FOR UPDATE`), USN validation, terms acknowledgement, and room-change workflows are structurally implemented. However, production infrastructure gates (external PostgreSQL deployment, cold disaster recovery drills, offsite backups, and mandatory MFA policy sign-offs) require deliberate institutional sign-off prior to opening the live waiting room.

---

## 1. Documentation Accuracy Review

Review of all four operational documents in [`docs/pilot/`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/):
- [`docs/pilot/PILOT_OPERATIONS_RUNBOOK.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/PILOT_OPERATIONS_RUNBOOK.md)
- [`docs/pilot/PILOT_DAY_CHECKLIST.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/PILOT_DAY_CHECKLIST.md)
- [`docs/pilot/STAFF_RESPONSIBILITY_MATRIX.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/STAFF_RESPONSIBILITY_MATRIX.md)
- [`docs/pilot/STUDENT_ONBOARDING_GUIDE.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/STUDENT_ONBOARDING_GUIDE.md)

### Classification of Documented Procedures

| Procedure / Workflow | Classification | Verification Detail & Source Reference |
|---|---|---|
| **USN Ingestion & Validation** | **IMPLEMENTED** | Regex `^1SI[0-9]{2}[A-Z]{2}[0-9]{3}$` enforced at database and API levels ([`src/student/registry.ts#L48-L53`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L48-L53), [`src/student/admissionService.ts#L77-L88`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/admissionService.ts#L77-L88)). |
| **Turn Dispatch (120s Countdown)** | **IMPLEMENTED** | Server-authoritative `booking_sessions` with `expires_at = NOW() + 120s` and active turn advancement ([`src/allocation/engine.ts#L268-L270`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/allocation/engine.ts#L268-L270)). |
| **Row Locking & Duplicate Seat Prevention** | **IMPLEMENTED** | Relational `SELECT ... FOR UPDATE` row locks and unique constraints prevent race conditions and duplicate claims ([`src/allocation/engine.ts#L293-L302`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/allocation/engine.ts#L293-L302)). |
| **Admission Limit (15 Standard + 5 Reserved)** | **IMPLEMENTED** | Dual-bucket rolling refill respecting `max_admitted_capacity` (20), `standard_admission_capacity` (15), and `reserved_priority_capacity` (5) ([`src/allocation/engine.ts#L41-L97`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/allocation/engine.ts#L41-L97)). |
| **48-Hour Room Change Window** | **IMPLEMENTED** | Validates cycle `room_change_enabled` and rejects submissions beyond `results_published_at + 48h` ([`src/operations/service.ts#L155-L172`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/operations/service.ts#L155-L172)). |
| **Anonymous Public Complaint Voting** | **IMPLEMENTED** | Upvoting public issues via `complaint_votes` with peer voter USN hidden ([`src/operations/service.ts#L74-L92`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/operations/service.ts#L74-L92)). |
| **Institutional Fee Reconciliation** | **MANUAL** | Offline bank challan/NEFT fee clearance reconciled manually by Hostel Office staff entering transaction reference into `student_profiles.fee_verified`. |
| **Emergency Password Reset Desk** | **MANUAL** | In-person physical verification at Hostel Office desk; staff issues time-bounded 15-minute reset token. |
| **Manual Warden Seat Allocation Override** | **MANUAL** | Ground floor / disability placement requires Warden justification and writes to `governance_actions`. |
| **Cold Database Restoration Drill** | **PROPOSED** | Scripted `pg_dump` and `pg_restore` commands documented in Runbook; physical drill remains an open prerequisite prior to pilot day. |
| **High Availability Multi-Node Failover** | **BLOCKED** | Standby PostgreSQL cluster streaming replication is not configured in the single-server pilot architecture. |

---

## 2. Role Readiness & RBAC Verification

RBAC policies defined in [`src/auth/policy.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/policy.ts) and [`src/auth/governanceService.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/governanceService.ts):

| System Role | Granted Permissions | Verified Authorization Boundaries & Findings | Readiness Status |
|---|---|---|---|
| **`SUPER_ADMIN`** | Full root authority (`governance.manage`, `inventory.manage`, `cycle.manage`, `allocation.override`, `audit.view`, `fee.verify`, `student.manage`, `device.manage`). | Strictly non-coexisting with operational roles. System prevents `SUPER_ADMIN` from also being `STUDENT` or `WARDEN`. Full institutional oversight. | **VERIFIED** |
| **`CHIEF_WARDEN`** | Institution-wide building executive (`cycle.publish`, `cycle.manage`, `governance.manage`, `allocation.override`, `room_change.review`, `audit.view`). | Can review all Wardens, approve cross-building transfers, publish cycle results. Cannot self-register as a student or bypass `SUPER_ADMIN` root bootstrap. | **VERIFIED** |
| **`WARDEN`** | Building-scoped executive (`inventory.manage`, `complaint.manage`, `complaint.view_private`, `room_change.review`, `audit.view`, `governance.review_action`). | Scope strictly enforced to assigned `building_id` (`bld_bvb`). Rejects actions targeting outside buildings. Appoints/revokes subordinate `DEPUTY_WARDEN`. | **VERIFIED** |
| **`DEPUTY_WARDEN`** | Building operations (`inventory.manage`, `complaint.manage`, `room_change.review`, `governance.submit_action`, `audit.view`). | Cannot appoint or revoke Wardens. Cannot publish allocation cycles. All structural proposals require supervising Warden or Chief Warden sign-off. | **VERIFIED** |
| **`HOSTEL_OFFICE`** | Student registration & registry admin (`student.manage`, `student.edit_priority`, `fee.verify`, `cycle.manage`, `inventory.manage`, `terms.manage`). | Can create students and cycles. Cannot appoint Wardens, approve governance transfers, or execute allocation overrides. | **VERIFIED** |
| **`STUDENT`** | Candidate residency (`student.view_self`, `terms.accept`, `inventory.view`, `cycle.view`, `allocation.join`, `allocation.confirm`, `complaint.create`, `complaint.vote`, `room_change.request`). | Cannot view other students' profiles or private complaints. Cannot override turn sequence or claim multiple beds. | **VERIFIED** |

---

## 3. Student Onboarding Readiness

Verification of the complete student journey:

```
[Registry CSV Import] -> [USN Validation] -> [Account Activation] -> [Login & Session] -> [Terms Acceptance] -> [Fee Eligibility] -> [Priority Assignment] -> [Waiting Room Entry]
```

1. **Student Registry Import**:
   - `StudentRegistryService.registerStudent` ([`src/student/registry.ts#L21-L75`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L21-L75)) and `StudentAdmissionService.createAdmission` ([`src/student/admissionService.ts#L59-L133`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/admissionService.ts#L59-L133)).
   - **Finding**: **VERIFIED**. Bulk import maps candidate attributes, establishes unique `students.usn` primary keys, and initializes status to `ADMITTED`.

2. **USN Validation**:
   - **Finding**: **VERIFIED**. Institutional regex `^1SI[0-9]{2}[A-Z]{2}[0-9]{3}$` rejects non-SIT USNs, automatically extracting batch year `2025`.

3. **Account Activation & Recovery**:
   - Time-bounded HMAC-SHA256 tokens (`POST /api/auth/activate`).
   - Single-use emergency recovery codes (`POST /api/auth/mfa/recover`).
   - **Finding**: **VERIFIED**. Tested in [`tests/institutional_auth_stage4.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/institutional_auth_stage4.test.ts).

4. **Login & Session Management**:
   - Authenticates via USN/email and bcrypt password, sets HttpOnly cookie, restores session via `GET /api/auth/me`.
   - **Finding**: **VERIFIED**. `session_version` invalidation terminates stale sessions on credential change.

5. **Terms Acknowledgement**:
   - `POST /api/terms/accept` enforces acceptance before allocation queue entry. Rejects non-student roles.
   - **Finding**: **VERIFIED**. Verified in [`tests/agreement_auth_and_acceptance.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/agreement_auth_and_acceptance.test.ts).

6. **Fee Eligibility & Priority Verification**:
   - `student_profiles.fee_verified = TRUE` mandatory.
   - `student_year_priority` unique partial index `uq_student_year_priority_slot` prevents slot collision.
   - **Finding**: **VERIFIED**. Engine refuses queue entry if `fee_verified` is false.

---

## 4. Allocation Readiness

Validation of BVB Block Floor 2 allocation mechanics:

1. **BVB Floor 2 Inventory**:
   - Defined in [`src/inventory/bvbRooms.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/inventory/bvbRooms.ts) (Rooms 201–272).
   - Coordinates, room numbers, and occupancy types match the CAD SVG floor plan `bvb-floor-2.svg`.
   - Floor 2 provides over 50 available beds, ensuring surplus bed capacity for the 50 pilot candidates.
   - **Status**: **VERIFIED**.

2. **Allocation Cycle Configuration & Freezing**:
   - Cycle `cyc_bvb_pilot_2026` parameters: 120s turn duration, 20 max admission capacity (15 standard + 5 reserved).
   - `POST /api/allocation/cycles/:id/freeze` locks parameters before start.
   - **Status**: **VERIFIED**.

3. **Waiting Room Admission Limits & Turn Dispatch**:
   - Rolling refill atomically checks capacity and admits candidates by priority ([`src/allocation/engine.ts#L37-L138`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/allocation/engine.ts#L37-L138)).
   - Top 3 pickers receive concurrent selection turns.
   - **Status**: **VERIFIED**.

4. **Turn Expiration & Forfeiture**:
   - Active turns expire when `NOW() > expires_at`. The engine auto-skips timed-out students and refills from the waiting room.
   - **Status**: **VERIFIED**. Verified in [`tests/architecture_enhancements.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/architecture_enhancements.test.ts).

5. **Seat Confirmation & Duplicate-Seat Prevention**:
   - Row-level lock `SELECT ... FOR UPDATE` on `seats` table inside PostgreSQL transaction.
   - Partial unique index prevents duplicate active allocations for the same seat or student.
   - **Status**: **VERIFIED**. Verified in [`tests/real_student_journey_and_concurrency.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/real_student_journey_and_concurrency.test.ts).

6. **Allocation Retrieval After Refresh**:
   - Student dashboard queries `GET /api/allocation/my-allocation`. If confirmed, authoritative details render directly without state regression.
   - **Status**: **VERIFIED**. Verified in [`src/client/components/StudentAllocationView.test.tsx`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/components/StudentAllocationView.test.tsx).

7. **Cycle Closure & Publication**:
   - `POST /api/allocation/cycles/:id/publish` stamps `results_published_at` and starts 48-hour room change countdown.
   - **Status**: **VERIFIED**.

---

## 5. Operations Readiness

Validation of post-allocation desk operations:

1. **Digital Complaints Desk**:
   - Public complaints allow anonymous peer upvoting without leaking voter USNs ([`src/operations/service.ts#L74-L92`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/operations/service.ts#L74-L92)).
   - Private complaints enforce room residency verification: only verified occupants can submit room tickets ([`src/operations/service.ts#L25-L40`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/operations/service.ts#L25-L40)).
   - **Status**: **VERIFIED**.

2. **48-Hour Room Change Requests**:
   - Students submit 1 room change request within 48 hours of cycle publication.
   - Warden reviews and executes atomic seat swap in `allocations`.
   - **Status**: **VERIFIED**. Verified in [`tests/hostel_lifecycle_complete.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/hostel_lifecycle_complete.test.ts).

3. **Audit Ledger & Telemetry**:
   - Governance actions, appointments, cycle state changes, and overrides are immutably logged to `governance_actions` and `security_audit_log`.
   - **Status**: **VERIFIED**.

---

## 6. Safe Synthetic Walkthrough & Test Results

A full synthetic student journey was executed using the isolated in-memory test harness:
- **Test Suites Executed**:
  - `tests/bvb_pilot.test.ts`: **6/6 PASSED** (BVB Block Floor 2 allocation, waiting room, priority turn, seat confirmation, conflict rejection).
  - `tests/real_student_journey_and_concurrency.test.ts`: **7/7 PASSED** (USN registration, terms acceptance, queue admission, live turn selection, concurrent claim collision prevention).
  - `src/client/components/StudentAllocationView.test.tsx`: **5/5 PASSED** (allocation retrieval on refresh, 401/403 boundary handling).
- **TypeScript Typecheck**: **0 ERRORS** (`npm run typecheck`).
- **Server & Client Production Builds**: **CLEAN SUCCESS** (`npm run build:server`, `npm run build:client`).

> [!NOTE]
> Synthetic in-memory tests prove application logic, state transitions, and SQL query syntax. True physical network concurrency across 50 separate TCP clients and connection pool saturation under real network latency cannot be verified by in-memory SQLite/pg-mem harnesses and must be monitored during live execution.

---

## 7. Operational Recommendations for Pilot Day

1. **Station 1 Dedicated Support Officer**: Provide an in-person Hostel Office desk at BVB Block to immediately assist with physical ID checks, fee clearance confirmations, and credential resets.
2. **Cap Turn Concurrency to 3 Simultaneous Pickers**: Maintain 3 active pickers with 120s countdowns to keep room claim collisions minimal and ensure students experience zero UI latency.
3. **Pre-Pilot Backup Snapshot**: Perform an immediate physical database backup at T-15 minutes prior to queue opening.
