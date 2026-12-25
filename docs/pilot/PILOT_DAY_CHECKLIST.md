# PILOT DAY EXECUTION CHECKLIST
## Siddaganga Institute of Technology (SIT) — BVB Block, Second Floor Pilot
### Cohort: 50 Students • Cycle ID: `cyc_bvb_pilot_2026` • Rooms 201–272

---

## 1. Timeline Overview (Pilot Day Schedule)

```
08:00 - 09:00 | T-120 min | Infrastructure, Database & Environment Verification
09:00 - 09:45 | T-60 min  | Staff Roles, MFA Verification & Inventory Maintenance Freezes
09:45 - 10:00 | T-15 min  | Executive Pre-Flight Sign-Off & Cycle Configuration Freeze
10:00 - 11:30 | T-00 min  | LIVE ALLOCATION: Waiting Room Open & Turn Management
11:30 - 12:00 | T+90 min  | Exception Handling, Residual Turn Resolution & Manual Overrides
12:00 - 12:30 | T+120 min | Cycle Closure, Results Freezing & Final Roster Publication
12:30 - 14:00 | Post-Pilot | 48-Hour Room Change Desk Opening & Audit Review
```

---

## 2. Phase-by-Phase Checklist

### Phase 1: T-120 Min (08:00 – 09:00) — Infrastructure & System Verification
- [ ] **Database Connection Health**: PostgreSQL connection pool is responsive and active connections are within operational thresholds (< 50 active).
- [ ] **Schema Version Check**: Verify migration ledger is at current version (`migration_ledger` contains all migrations including `057_waiting_room_capacity_architecture` and `058_priority_window_release_policy`).
- [ ] **Advisory Locks Clean**: Check `pg_locks` to ensure no stale migration or advisory locks exist.
- [ ] **Server Process Verification**: Node.js / Fastify backend service is running with `NODE_ENV=production` (or pilot staging) without unhandled promise rejections.
- [ ] **Frontend CDN / Static Bundle**: Client SPA loads cleanly across desktop and mobile browsers; verify no 404s on SVG assets (`bvb-floor-2.svg`).
- [ ] **Pre-Flight Database Snapshot**: Execute physical database dump:
  ```bash
  pg_dump -U dormex_user -d dormex_db -Fc -f /backups/dormex_pre_pilot_$(date +%Y%m%d_%H%M%S).dump
  ```
- [ ] **Unresolved Technical Gate Review**: Acknowledge that cold backup restoration drill is verified manually; pgpool/failover cluster operates in single-primary mode.

*Sign-Off*: System Super Admin (`ADM001`): `____________________`  Time: `__________`

---

### Phase 2: T-60 Min (09:00 – 09:45) — Staffing, Roster & Inventory Checks
- [ ] **Staff Portal Authentication**:
  - [ ] Chief Warden (`WRD_CHIEF` / `usr_chief_warden`) logged in and verified via MFA.
  - [ ] BVB Warden (`WRD001` / `usr_warden_bvb`) logged in and verified via MFA.
  - [ ] Hostel Office Lead (`OFF001` / `usr_office_admin`) authenticated with active session.
- [ ] **Hostel Office MFA Operational Status**:
  - [ ] Confirm institutional sign-off for Hostel Office staff MFA enforcement (Enrolled vs. Standard Password session per college directive).
- [ ] **50-Student Registry Ingestion Verification**:
  - [ ] All 50 pilot student records present with valid USNs (`1SI25<branch>XYZ`).
  - [ ] Zero unverified students in the pilot cohort.
  - [ ] 50/50 students marked `fee_verified = TRUE` with non-null `fee_receipt_reference`.
  - [ ] Building and floor eligibility set strictly to `bld_bvb` / `flr_bvb_2`.
- [ ] **Priority Assignment Verification**:
  - [ ] Priority ranks 1 to 50 populated in `student_year_priority` without collision.
  - [ ] Quota slots (Merit / Reserved / Sports / Discretionary) cross-checked against Physical Allotment Committee list.
- [ ] **BVB Floor 2 Inventory & Maintenance Freezes**:
  - [ ] All rooms on Floor 2 (Rooms 201–272) loaded into `rooms` and `seats`.
  - [ ] Any rooms with active maintenance issues (e.g., Room 215 plumbing, Room 202 socket) marked `MAINTENANCE` or `FROZEN` in Admin Floor Plan view.
  - [ ] Total available seats strictly exceeds or equals 50 (e.g., 60 available units).

*Sign-Off*: Hostel Office Staff (`OFF001`): `____________________`  Time: `__________`  
*Sign-Off*: BVB Block Warden (`WRD001`): `____________________`  Time: `__________`

---

### Phase 3: T-15 Min (09:45 – 10:00) — Pre-Flight Sign-Off & Parameter Freeze
- [ ] **Cycle Configuration Verification**:
  - [ ] Cycle ID: `cyc_bvb_pilot_2026`.
  - [ ] Academic Year: `2026-27`.
  - [ ] `turn_duration_seconds`: **120 seconds**.
  - [ ] Set `waiting_room_threshold` to a positive whole number no greater than the smallest active pool roster. The threshold is enforced per pool; use 20 only when every active pool has at least 20 expected participants.
  - [ ] `room_change_enabled`: `TRUE` (window set to 48 hours).
- [ ] **Broadcast Pilot Commencement Announcement**:
  - [ ] Send high-priority broadcast notice to `BVB_BLOCK` cohort: *"BVB Block Floor 2 allocation cycle opens at 10:00 AM. Please sign in and join the waiting room."*
- [ ] **Configuration Freeze Execution**:
  - [ ] Super Admin / Chief Warden clicks **"Freeze Cycle Configuration"** (`POST /api/allocation/cycles/cyc_bvb_pilot_2026/freeze`).
  - [ ] Cycle status transitions to `FROZEN`.

*Sign-Off*: Chief Warden (`WRD_CHIEF`): `____________________`  Time: `__________`

---

### Phase 4: T-00 to T+90 Min (10:00 – 11:30) — Live Allocation Operations
- [ ] **Cycle Activation**:
  - [ ] At 10:00:00 AM, Chief Warden clicks **"Start Cycle"** (`POST /api/allocation/cycles/cyc_bvb_pilot_2026/start`).
  - [ ] Cycle status transitions to `ACTIVE`.
- [ ] **Waiting Room Admission Monitoring**:
  - [ ] Observe incoming students entering waiting room.
  - [ ] Monitor queue depth: confirm maximum standard cohort (15) and reserved capacity (5) respects 20-student threshold.
- [ ] **Active Turn Dispatch**:
  - [ ] Verify first 3 concurrent turns are dispatched to top priority students.
  - [ ] Confirm 120-second countdown runs synchronously on client and server.
  - [ ] Verify telemetry dashboard updates in real time (turn start, room selection, seat confirmation).
- [ ] **Seat Confirmation Verification**:
  - [ ] Confirm each selection updates `seats.is_occupied = TRUE` and creates a row in `allocations`.
  - [ ] Check server logs for any concurrency exceptions (`409 Conflict`, `423 Locked`).
- [ ] **Help Desk & Live Inquiries**:
  - [ ] Monitor in-person / telephone student support desk at BVB Warden office.
  - [ ] Log student USN, issue description, and timestamp for any connection drop.

*Sign-Off*: Live Operations Officer (`WRD001`): `____________________`  Time: `__________`

---

### Phase 5: T+90 to T+120 Min (11:30 – 12:00) — Exception & Forfeiture Handling
- [ ] **Review Forfeited / Missed Turns**:
  - [ ] Identify students who timed out (status `FORFEITED` or `EXPIRED`).
  - [ ] Hostel Office contacts student via college phone/email.
  - [ ] If legitimate failure (power outage, medical), Warden dispatches second-chance priority turn or manual assignment.
- [ ] **Manual Allocations (Disability / Medical)**:
  - [ ] Ground floor / specific elevator-adjacent beds assigned via Warden Force Allocation modal.
  - [ ] Enter authoritative justification note in audit record.
- [ ] **Confirm 50/50 Allocation Completion**:
  - [ ] Total allocations in `cyc_bvb_pilot_2026` equals 50 (or all active candidates accommodated).

*Sign-Off*: BVB Block Warden (`WRD001`): `____________________`  Time: `__________`

---

### Phase 6: T+120 Min (12:00 – 12:30) — Cycle Closure & Publication
- [ ] **Stop & Close Cycle**:
  - [ ] Chief Warden clicks **"Close & Publish Cycle"** (`POST /api/allocation/cycles/cyc_bvb_pilot_2026/publish`).
  - [ ] Status updates to `PUBLISHED` (`results_published_at = CURRENT_TIMESTAMP`).
- [ ] **Inventory Reconciliation**:
  - [ ] Verify exactly 50 seats marked occupied on BVB Floor 2.
  - [ ] Ensure remaining inventory is correctly tagged as available for regular general rounds.
- [ ] **Official Roster Export**:
  - [ ] Export preliminary room allotment CSV and PDF report for institutional notice board.
  - [ ] Physical copy signed by Chief Warden and posted at BVB Block hostel notice board.
- [ ] **48-Hour Room Change Desk Activation**:
  - [ ] Verify `room_change_enabled = TRUE` and countdown timer displays 48:00:00 remaining.

*Sign-Off*: Chief Warden (`WRD_CHIEF`): `____________________`  Time: `__________`

---

### Phase 7: Post-Pilot Audit & Debrief (12:30 – 14:00)
- [ ] **Audit Trail Extraction**:
  - [ ] Query `security_audit_log` and `governance_actions` for all transactions between 10:00 and 12:30.
  - [ ] Verify zero unauthorized role elevation attempts or broken actor boundaries.
- [ ] **Incident Log Compilation**:
  - [ ] Record total technical incidents: ______
  - [ ] Record total turn timeouts: ______
  - [ ] Record total manual overrides: ______
- [ ] **Pilot Debrief Meeting**:
  - [ ] Convene Pilot Committee (Chief Warden, BVB Warden, Hostel Office Lead, Super Admin).
  - [ ] Review feedback for Phase 2 rollout (entire BVB Block & subsequent hostels).

*Final Sign-Off*: Pilot Committee Chair (`Dr. K. Shivakumar`): `____________________` Date: `__________`
