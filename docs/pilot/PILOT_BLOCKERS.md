# PILOT OPERATIONAL BLOCKERS & UNRESOLVED GATES
## Siddaganga Institute of Technology (SIT) — BVB Block, Second Floor Pilot
### Cohort: 50 Students • Cycle ID: `cyc_bvb_pilot_2026`

---

## Summary of Identified Blockers & Technical Gates

Prior to authorizing the live 50-student allocation pilot on BVB Block Floor 2, the following technical, infrastructure, and institutional governance gates must be acknowledged and signed off by the Pilot Steering Committee.

---

## Blocker & Gate Itemization

### Gate 1: Real PostgreSQL Distributed TCP Concurrency Under Load
- **Status**: **PARTIALLY VERIFIED**
- **Classification**: *Technical Gate / Performance Monitoring*
- **Relevant Files**: 
  - [`src/allocation/engine.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/allocation/engine.ts#L293-L302)
  - [`tests/real_postgresql_phase2_concurrency.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/real_postgresql_phase2_concurrency.test.ts)
  - [`tests/real_student_journey_and_concurrency.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/real_student_journey_and_concurrency.test.ts)
- **Tests Executed**: Synthetic in-memory concurrency suite passed 100%. Real multi-connection TCP suite skipped because external `ISOLATED_PG_TEST_URL` is unset in the local environment.
- **Operational Impact**: In the event of 50 students simultaneously reloading their browsers, the Node.js event loop and Postgres connection pool (default max 20 clients) could experience connection queuing or latency spikes.
- **Required Action**: 
  - Ensure Postgres connection pool max client limit is set to 30+ in `.env`.
  - Cap waiting room admission threshold to 20 students (15 standard + 5 reserved) with a turn concurrency limit of 3 simultaneous pickers.
- **Responsible Role**: System Super Admin (`SUPER_ADMIN`) & Lead Systems Engineer.

---

### Gate 2: Database Backup & Cold Restoration Drill
- **Status**: **NOT VERIFIED (MANUAL OPERATIONAL GATE)**
- **Classification**: *Disaster Recovery & Data Safety*
- **Relevant Files**:
  - [`docs/pilot/PILOT_OPERATIONS_RUNBOOK.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/PILOT_OPERATIONS_RUNBOOK.md#L43-L47)
  - [`docs/pilot/PILOT_DAY_CHECKLIST.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/PILOT_DAY_CHECKLIST.md#L29-L34)
- **Operational Impact**: If the primary database host suffers hardware or storage failure mid-allocation, recovery depends on cold backup restoration. Without a verified dry-run drill, restore latency cannot be guaranteed.
- **Required Action**:
  - Execute a physical `pg_dump` snapshot 15 minutes before queue opening (`T-15 min`).
  - Perform a dry-run test restore on a staging PostgreSQL instance and record restoration time.
- **Responsible Role**: College IT Lead / Database Administrator (`SUPER_ADMIN`).

---

### Gate 3: Hostel Office MFA Enforcement Policy Sign-Off
- **Status**: **PENDING INSTITUTIONAL DECISION**
- **Classification**: *Institutional Security Policy*
- **Relevant Files**:
  - [`src/auth/policy.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/policy.ts#L56)
  - [`src/auth/service.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/service.ts)
  - [`docs/pilot/STAFF_RESPONSIBILITY_MATRIX.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/STAFF_RESPONSIBILITY_MATRIX.md#L37)
- **Operational Impact**: Governance roles (`SUPER_ADMIN`, `CHIEF_WARDEN`, `WARDEN`, `DEPUTY_WARDEN`) strictly require TOTP MFA. For `HOSTEL_OFFICE`, system logic allows standard password login unless mandated by institutional policy. If staff lose or do not own smartphone authenticators, strict MFA could delay pilot-day fee reconciliations.
- **Required Action**:
  - Chief Warden and IT Registrar must formally declare whether Hostel Office operators authenticate via TOTP authenticator or institutional intranet IP-binding for the pilot.
- **Responsible Role**: Chief Warden (`CHIEF_WARDEN`) & IT Registrar.

---

### Gate 4: Single-Primary Failover & High-Availability SLA
- **Status**: **DOCUMENTED ARCHITECTURAL LIMITATION**
- **Classification**: *Infrastructure Architecture*
- **Relevant Files**:
  - [`docs/pilot/PILOT_OPERATIONS_RUNBOOK.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/PILOT_OPERATIONS_RUNBOOK.md#L53-L57)
- **Operational Impact**: DORMEX pilot is deployed on a single primary PostgreSQL server without automatic multi-region or hot standby failover. An unplanned server reboot will pause turns for the duration of the restart.
- **Mitigation Implemented**: The engine stores cycle state, queue arrivals, and turn timestamps authoritatively in PostgreSQL. Upon server restart, the engine reads `booking_sessions` and `allocation_cycles` directly and recalculates remaining seconds safely without corrupting seat state.
- **Required Action**: Formally accept the single-primary architecture SLA for the 50-student pilot.
- **Responsible Role**: Pilot Steering Committee.

---

### Gate 5: Offline Bank Challan / Fee Clearance Data Flow
- **Status**: **MANUAL PROCEDURE VERIFIED**
- **Classification**: *Operational Coordination*
- **Relevant Files**:
  - [`src/student/registry.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L78-L91)
  - [`docs/pilot/STUDENT_ONBOARDING_GUIDE.md`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/pilot/STUDENT_ONBOARDING_GUIDE.md#L21-L22)
- **Operational Impact**: Students who pay fees at the college bank branch immediately before the pilot may be blocked from entering the waiting room if the physical clearance scroll has not been keyed into DORMEX by the Hostel Office.
- **Required Action**: Establish a dedicated physical "Fee Clearance Desk" with an active Hostel Office session at the BVB Block hostel office from 08:30 AM to 11:30 AM.
- **Responsible Role**: Hostel Office Staff (`HOSTEL_OFFICE`).
