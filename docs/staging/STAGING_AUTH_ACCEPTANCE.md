# DORMEX — STAGING AUTHENTICATION ACCEPTANCE TEST MATRIX
## 10-Scenario Verification & 50-Student Synthetic Pilot Rehearsal Plan

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — Quality Assurance & Acceptance  
**Version:** 1.1.0 (Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. 10-Scenario Authentication Acceptance Test Matrix

These 10 acceptance scenarios must be executed in the isolated staging environment using authorized test mailboxes before opening student allocation:

| Scenario # | Test Target | Test Procedure | Expected Authoritative Result | Pass / Fail |
|---|---|---|---|---|
| **STG-AUTH-01** | **Student Email OTP Login** | Student enters USN `1SI25TS001` and password on portal. | System determines TOTP is un-enrolled. 6-digit Email OTP dispatched to authorized test mailbox (`dormex-test-student@sit.ac.in`). Masked email returned. Submitting OTP establishes authenticated session with HttpOnly `dormex_token`. | [ ] |
| **STG-AUTH-02** | **Student TOTP Enrollment & Login** | Student accesses Profile -> MFA Settings -> Enroll Authenticator. | Generates RFC 6238 QR code with SIT issuer tag. Student enters current 6-digit TOTP code. Enrolls successfully; displays 8 emergency backup codes. Subsequent logins require TOTP code without email OTP dispatch. | [ ] |
| **STG-AUTH-03** | **Hostel Office Dual-Method Auth** | Hostel Office operator logs in with `HOF_STG_01` credentials. | Depending on `DORMEX_MANDATORY_TOTP_OFFICE`: When `false`, prompts for Email OTP or enrolled TOTP. When `true`, enforces TOTP verification. Access granted to student management and cycle operations. | [ ] |
| **STG-AUTH-04** | **Warden Mandatory TOTP Enforcement** | Warden enters credentials for BVB Block (`WRD_BVB_01`). | Directly prompts for 6-digit TOTP code. If not enrolled, redirects to mandatory `TOTP_ENROLLMENT` modal. Email OTP fallback is blocked. Access granted to building-scoped operations only. | [ ] |
| **STG-AUTH-05** | **Super Admin Mandatory TOTP** | Super Admin logs in with `SAD_STG_01`. | System enforces mandatory RFC 6238 TOTP verification. Elevated token granted with `mfa_level: 'TOTP'`. Global institutional governance dashboard unlocked. | [ ] |
| **STG-AUTH-06** | **Lost Authenticator Self-Service Recovery** | Student/Staff clicks "Lost Authenticator?" on MFA challenge modal. | Single-use recovery OTP dispatched to verified registered email. Upon verification, old TOTP secret and backup codes are deleted from DB. Grants restricted 15-minute temporary session (`is_recovery_session: true`). All existing sessions are revoked via `session_version++`. | [ ] |
| **STG-AUTH-07** | **Emergency Backup Code Redemption** | User redeems 1 of 8 single-use emergency recovery codes. | Code is verified and pruned from `recovery_code_hashes` array in PostgreSQL. Grants restricted recovery session requiring immediate authenticator re-enrollment. Re-submitting same code fails with 401. | [ ] |
| **STG-AUTH-08** | **Session Invalidation on Password Reset** | User completes password reset via `/api/auth/reset-password`. | User's `session_version` in PostgreSQL is atomically incremented. Any pre-existing active session tokens across mobile/desktop browsers immediately receive 401 on next request. | [ ] |
| **STG-AUTH-09** | **Anti-CSRF Double-Submit Verification** | Client submits state-changing POST request without `dormex_csrf` header. | Server rejects request with `403 Forbidden` (`CSRF_TOKEN_MISMATCH`). When valid cookie and matching header are supplied, request proceeds cleanly. | [ ] |
| **STG-AUTH-10** | **Explicit Logout & Cookie Clearance** | Authenticated user clicks Logout with `revokeAllSessions: true`. | Response sets `Set-Cookie: dormex_token=; Max-Age=0`. PostgreSQL updates `session_version = session_version + 1`. Active Server-Sent Events (SSE) telemetry connection disconnects immediately. | [ ] |

---

## 2. Allocation Parameters Reconciled Against Source Code

The allocation parameters implemented in the codebase are authoritative:

| Parameter | Implemented Code Value (`src/allocation/engine.ts`) | Historical Docs Claim | Reconciled Audit Assessment |
|---|---|---|---|
| **Turn Duration** | **120 seconds** (`ac.turn_duration_seconds \|\| 120`) | 90 seconds | **CORRECTED**: The database and code default is 120s. An average turn is modeled at ~48s (40% of duration). |
| **Admitted Capacity Cap** | **20 students** (`max_admitted_capacity`) | 20 students | **VERIFIED**: Max 20 concurrent students in `ADMITTED` or `ACTIVE_TURN` state. |
| **Standard Capacity** | **15 students** (`standard_admission_capacity`) | 15 students | **VERIFIED**: General quota capped at 15 until priority window closes. |
| **Reserved Priority Capacity** | **5 students** (`reserved_priority_capacity`) | 5 students | **VERIFIED**: 5 protected places for quota/yearwise priority candidates. |
| **Active Turn Pickers** | **1 active picker per allocation pool** (`LIMIT 1`) | 3 simultaneous pickers | **CORRECTED**: Within a single pool, turns advance strictly sequentially (1 active turn at a time via `SELECT ... WHERE pool_id = $1 AND status = 'ACTIVE' LIMIT 1`). Multiple pickers only occur across multiple distinct pools. |
| **Waiting Room Threshold** | **45 participants** (`waiting_room_threshold`) | None mentioned | **VERIFIED**: Cycle default threshold is 45 participants before turns begin advancing (can be configured per cycle). |
| **BVB Block Floor 2 Inventory** | **72 rooms (Rooms 201–272), 184 total bed spaces** | "Rooms 201 to 225, 50 bed spaces" | **CORRECTED**: The floor contains 1 Single room (1 bed), 30 Double rooms (60 beds), and 41 Triple rooms (123 beds), totaling 184 beds. For a 50-student synthetic test, 50 beds across these rooms are targeted. |

---

## 3. 50-Student Synthetic Pilot Rehearsal Plan

A controlled synthetic rehearsal will simulate the entire student allocation journey with 50 synthetic students in the isolated staging database `dormex_staging`.

### 3.1 Synthetic Student Cohort
- **Cohort Identifier:** `1SI25TS001` through `1SI25TS050` (50 Second-Year Engineering Test Students).
- **Target Building:** BVB Block (`bld_bvb`).
- **Target Floor:** Second Floor (`flr_bvb_2`), targeting 50 available beds across Rooms 201 to 272 (total floor inventory: 72 rooms, 184 beds).
- **Test Allocation Cycle:** `cyc_staging_pilot_2026`.

### 3.2 Rehearsal Execution Stages

```mermaid
flowchart TD
    S1["1. Student Activation & Voucher Flow (50 Students)"] --> S2["2. Institutional Fee Clearance Verification (Hostel Office)"]
    S2 --> S3["3. Yearwise Priority Recalculation (Rank 1-50 Assigned)"]
    S3 --> S4["4. Waiting Room Launch (Threshold: 45, Capacity: 15 Std + 5 Res)"]
    S4 --> S5["5. Turn Engine Progression (1 Active Picker per Pool, 120s Clock)"]
    S5 --> S6["6. Atomic Seat Confirmation & Conflict Prevention Rejection"]
    S6 --> S7["7. Post-Allocation: 48-Hour Room Change & Incident Complaints"]
    S7 --> S8["8. Ledger Verification (Immutable Audit Logs & Governance Events)"]
```

#### Stage 1: Student Activation & Voucher Redemption
- 50 synthetic student profiles created with inactive status.
- Activation vouchers issued and redeemed via `/api/auth/activate-account`.
- Password and recovery methods initialized for all 50 accounts.

#### Stage 2: Institutional Fee Clearance Verification
- Authorized Hostel Office desk verifies mess and hostel fee clearance (`fee.verify`) for all 50 students.
- Un-cleared students are verified to be blocked from entering the allocation cycle.

#### Stage 3: Priority Assignment & Academic Staging
- System executes priority calculation based on academic CGPA and distance criteria.
- Queue priority verified to be strictly ordered: Priority 1 (Rank 1–15), Priority 2 (Rank 16–35), Priority 3 (Rank 36–50).

#### Stage 4: Waiting Room Admission & Capacity Throttling
- Cycle opens. 50 simulated browser sessions join waiting room.
- Waiting room threshold of 45 is satisfied.
- System enforces capacity threshold: **15 standard + 5 reserved = 20 admitted**.
- Remaining 30 students receive queued telemetry messages with position estimates.

#### Stage 5: Turn Scheduling & Concurrency Enforcement
- Turn engine schedules the active turn holder for the pool (1 student at a time).
- 120-second authoritative turn window timer enforced.
- Non-active students attempting confirmation receive `403 Forbidden` (`NOT_ACTIVE_TURN_OWNER`).

#### Stage 6: Atomic Seat Confirmation & Duplicate-Seat Rejection
- Active pickers select room and seat on SVG floor map.
- Transaction executes with PostgreSQL row lock: `SELECT ... FOR UPDATE` on `seats` record.
- **Concurrency Conflict Injection:** Simultaneously send confirmation for the same seat `flr2_rm205_bed1` from two simulated sessions.
- **Assertion:** Exactly 1 student confirmed (`ALLOCATED`), second student receives `409 Conflict` (`SEAT_ALREADY_TAKEN`) without corrupting state.

#### Stage 7: Post-Allocation Operational Workflows
- Student `1SI25TS005` submits a 48-Hour Room Change request via `/api/room-change/request`.
- Hostel Office reviews and approves; seat swap executes atomically within PostgreSQL transaction.
- Student `1SI25TS012` files a hostel maintenance incident via `/api/complaints`.

#### Stage 8: Audit Ledger & Immutability Verification
- Verify that every login, MFA change, fee verification, turn transition, seat allocation, and complaint generated a tamper-evident record in `audit_logs` and `governance_action_events`.
