# DORMEX INSTITUTIONAL PILOT OPERATIONS RUNBOOK
## Siddaganga Institute of Technology (SIT) — BVB Block, Second Floor Pilot
### Controlled 50-Student Live Allocation • Cycle ID: `cyc_bvb_pilot_2026`

---

## Executive Summary & Scope

This Runbook defines the standard operating procedures, architectural invariants, administrative controls, and emergency protocols for executing a controlled **50-student live hostel room allocation pilot** at **Siddaganga Institute of Technology (SIT), Tumakuru**.

### Target Environment & Boundaries
- **Institution**: Siddaganga Institute of Technology, Tumakuru
- **Hostel Building**: BVB Block (`bld_bvb`, COED / Men's Wing, 4 floors)
- **Pilot Floor**: Second Floor (`flr_bvb_2`), containing Rooms 201 to 272 (Double and Triple occupancy units)
- **Target Student Population**: 50 second-year engineering students (`1SI25<branch>XYZ`)
- **Authoritative Backend**: PostgreSQL Relational Database with Row-Level Locking (`SELECT ... FOR UPDATE`)
- **System Cycle ID**: `cyc_bvb_pilot_2026`
- **Allocation Geometry**: SVG Floor Plan Geometry (`bvb-floor-2.svg`, 900x650 viewport)

> [!IMPORTANT]
> **Production Deployment Status**: This system is prepared for operational pilot execution on institutional infrastructure. Final production deployment, institutional DNS routing, SSL certificates, automated backup offsite replication, and high-availability database replication failover remain outstanding institutional implementation tasks.

---

## 1. Unresolved Technical & Institutional Gates

Before conducting live student operations, the institutional steering committee must formally review and sign off on these four open technical and governance gates:

```mermaid
flowchart LR
    G1[Gate 1: Real PG Concurrency Under Load] --> SignOff{Steering Committee Sign-Off}
    G2[Gate 2: Database Backup & Cold Restore Drill] --> SignOff
    G3[Gate 3: Hostel Office MFA Enforcement Policy] --> SignOff
    G4[Gate 4: Single Primary Failover & Recovery SLA] --> SignOff
    SignOff --> GoNoGo[GO / NO-GO Pilot Authorization]
```

### Gate 1: Real PostgreSQL Concurrency Under Physical Load
- **Status**: *Partially Resolved via Automated Vitest In-Process Concurrency Tests*.
- **Technical Risk**: In automated tests (`tests/real_postgresql_phase2_concurrency.test.ts`), atomic database row locks (`SELECT ... FOR UPDATE`) successfully prevent double-booking. However, true distributed TCP network concurrency across 50 concurrent student browser tabs, real network jitter, websocket/polling reconnection bursts, and connection pool saturation under 20+ active Postgres clients must be monitored continuously during live execution.
- **Remediation**: Set max waiting room admission threshold to **20 students** (15 standard + 5 reserved) with a turn concurrency limit of **3 simultaneous pickers** to cap database thread contention.

### Gate 2: Database Backup & Cold Restoration Drill
- **Status**: *Manual Operational Gate*.
- **Technical Risk**: The database contains versioned SQL migrations (001–058) with idempotent reconciliation. However, an automated streaming standby replica is not yet configured.
- **Remediation**: Execute a manual physical `pg_dump` snapshot immediately prior to opening the waiting room, and keep an active terminal session with `pg_restore` verified on a cold staging database instance.

### Gate 3: Hostel Office Staff MFA Enforcement Policy (Institutional Approval)
- **Status**: *Outstanding Institutional Decision*.
- **Technical Context**: In DORMEX, executive governance roles (`SUPER_ADMIN`, `CHIEF_WARDEN`, `WARDEN`, `DEPUTY_WARDEN`) strictly require TOTP Multi-Factor Authentication (`mfa_level = 'TOTP'`) for privileged actions. For `HOSTEL_OFFICE` staff, MFA enrollment is cryptographically supported, but system policy permits standard password login unless the institution explicitly mandates MFA.
- **Institutional Decision**: The Chief Warden and College IT Registrar must decide whether Hostel Office operators must enroll their smartphones in TOTP authenticator apps or authenticate via verified institutional intranet IP binding.

### Gate 4: Single-Primary Failover & Recovery SLA
- **Status**: *Documented Architecture Gate*.
- **Technical Risk**: If the primary PostgreSQL instance crashes mid-allocation, active turn timers will pause.
- **Remediation**: The DORMEX allocation engine stores cycle state, queue arrivals, and turn timestamps authoritatively in PostgreSQL. Upon server restart, the engine reads `booking_sessions` and `allocation_cycles` directly from the database and recalculates remaining seconds safely without corrupting seat state.

---

## 2. Institutional Staff Roles & System Governance

DORMEX enforces a **downward-only administrative hierarchy**. Permissions cannot be escalated horizontally, and lower authorities cannot override decisions made by higher authorities.

| Institutional Role | System Role Name | Primary Responsibilities | Scope Boundary |
|---|---|---|---|
| **System Super Admin** | `SUPER_ADMIN` | Initial database bootstrap, emergency system transfer, root role assignments. | Global System |
| **Chief Warden** | `CHIEF_WARDEN` | Appoints/revokes Wardens, approves cross-building transfers, closes/publishes cycles, emergency broadcast. | Institution-Wide (All Blocks) |
| **BVB Block Warden** | `WARDEN` | Manages BVB Block inventory, freezes rooms for maintenance, adjudicates BVB room changes, appoints Deputy. | Building-Scoped (`bld_bvb`) |
| **BVB Deputy Warden** | `DEPUTY_WARDEN` | Reviews maintenance tickets, assists student verification, drafts room change recommendations. | Building-Scoped (`bld_bvb`) |
| **Hostel Office Staff** | `HOSTEL_OFFICE` | Imports student CSVs, validates fee clearance, configures priority slots, assists password resets. | Administrative & Student Registry |
| **Institutional Student** | `STUDENT` | Signs in with USN, accepts terms, joins waiting room, selects room/bed, downloads allocation slip. | Individual Candidate |

---

## 3. End-to-End Pilot Operational Workflows

---

### Workflow 1: Initial Super Admin Bootstrap

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Super Admin (IT Lead)
    participant CLI as Server Terminal
    participant DB as PostgreSQL Database
    participant API as DORMEX API

    Admin->>CLI: Execute DB migration & reconciliation
    CLI->>DB: Run migrations (001-058) with advisory locking
    DB-->>CLI: Schema initialized & verified
    Admin->>CLI: Run authoritative seed / bootstrap
    CLI->>DB: INSERT / Reconcile ADM001 with role SUPER_ADMIN
    Admin->>API: POST /api/auth/login (ADM001 + Password)
    API->>API: Detect privileged role -> Issue MFA Challenge
    Admin->>API: POST /api/auth/mfa/verify-setup (TOTP Code)
    API-->>Admin: Elevated Session Token (mfa_level: TOTP)
```

#### Manual Institutional Steps
1. College IT Lead logs into the secure host machine via SSH.
2. Confirm `.env` file contains cryptographic secrets:
   - `JWT_SECRET` (minimum 32-byte high-entropy string)
   - `MFA_ENCRYPTION_KEY` (32-byte hex key for AES-256-GCM secret storage)
   - `DATABASE_URL` (authoritative PostgreSQL connection string)
3. Run the database migration check:
   ```bash
   npm run db:migrate
   ```
4. Verify bootstrap ledger: confirm `ADM001` exists in the `users` table holding the singular `SUPER_ADMIN` role.

#### Automated System Operations
- System checks table `institutional_governance` singleton (`singleton_id = 1`).
- Reconciles `ADM001` as the sole active Chief Warden / Super Admin identity in `users` and `user_roles`.
- Strict anti-coexistence check ensures `SUPER_ADMIN` holds no operational roles.

#### Failure Scenarios & Recovery Procedures
- **Failure**: Database connection refused or migration lock timeout.
  - *Recovery*: Check Postgres daemon status (`systemctl status postgresql`). Query `SELECT * FROM pg_locks WHERE locktype = 'advisory';` and terminate any zombie migration process.

---

### Workflow 2: Chief Warden & Warden Appointment

#### Operational Procedure
1. **Appoint Chief Warden**:
   - Super Admin (`ADM001`) navigates to **Admin Dashboard -> Institutional Governance**.
   - Selects user identity for Chief Warden (e.g., `Dr. K. Shivakumar` / `usr_chief_warden`).
   - Executes atomic role assignment. System records event `TRANSFER_SUPER_ADMIN` in immutable `governance_actions` table.
2. **Appoint BVB Block Warden**:
   - Chief Warden signs into the **Admin Portal** using credentials + TOTP MFA.
   - Navigates to **Warden Appointments**.
   - Enters BVB Block code (`BVB`), selects faculty candidate (`Prof. Rao` / `usr_warden_bvb`), and enters appointment term dates.
   - Submits appointment request (`POST /api/governance/wardens`).
   - System verifies BVB Block status is `ACTIVE` (not `PROPOSED`), enforces 1:1 Warden cardinality, and records `APPOINT_WARDEN` in `governance_actions`.

#### Governance Invariants Enforced
- Exactly **one active Warden** per building.
- Wardens cannot hold active appointments in multiple buildings simultaneously.
- An active Warden cannot be appointed as a Deputy Warden without prior revocation.

---

### Workflow 3: Hostel Office Account Creation & Permissions

#### Operational Procedure
1. Super Admin or Chief Warden creates administrative user for Hostel Office staff (`OFF001` / `usr_office_admin`).
2. Assigns system role `HOSTEL_OFFICE`.
3. System verifies role separation: `HOSTEL_OFFICE` cannot be granted building-level governance titles (`WARDEN` or `DEPUTY_WARDEN`) on the same account.
4. Hostel Office operator logs in via the **Office** portal tab (`http://<host>/login?portal=office`).
5. **MFA Protocol**:
   - *If Institutional MFA Policy is Enforced*: Operator is redirected to `MfaEnrollmentModal.tsx` to scan QR code and store recovery codes.
   - *If Standard Policy is Enforced*: Operator authenticates with credentials; access is strictly scoped to student records, fee approvals, and cycle setup.

---

### Workflow 4: Student Registry Import & USN Validation

```mermaid
flowchart TD
    A[Hostel Office: Prepare 50-Student CSV] --> B[Validate Headers & Format]
    B --> C[POST /api/students/import-csv]
    C --> D{Authoritative Invariant Checks}
    D -- Invalid Format / Missing USN --> E[Row Rejected & Logged in Error Report]
    D -- Valid USN: 1SI25<branch>XYZ --> F[Atomic DB Insert into students & student_profiles]
    F --> G[Generate 50 Verified Candidate Profiles]
```

#### Manual Institutional Steps
1. Hostel Office staff exports 50 eligible second-year candidates from the SIT Academic Registrar database.
2. Format the CSV file (`pilot_50_students.csv`) with the required columns:
   ```csv
   usn,name,email,branch,admission_year,academic_year,gender,category,contact_number
   1SI25CS001,Abhishek Gowda,abhishek.cs25@sit.ac.in,CS,2025,2,MALE,GM,9845000001
   1SI25IS012,Bhavana M,bhavana.is25@sit.ac.in,IS,2025,2,FEMALE,OBC,9845000002
   ```
3. In DORMEX **Student Registry** view, click **"Batch Import Students"** and upload the file.

#### Automated Invariant Validation
- **USN Format Validation**: System regex `^1SI[0-9]{2}[A-Z]{2}[0-9]{3}$` strictly validates that USN belongs to Siddaganga Institute of Technology (starts with `1SI`).
- **Primary Key Constraint**: Database uses `students.usn` as the PRIMARY KEY. Duplicate USNs are rejected with conflict error.
- **Initial State**: All imported rows default to `status = 'ADMITTED'`, `fee_verified = FALSE`, `is_active = FALSE`.

---

### Workflow 5: Fee Verification & Residency Eligibility

#### Operational Procedure
1. Institutional students submit hostel deposit payments via College Bank Challan / NEFT transaction.
2. Accounts Section provides physical clearance scrolls or bank payment ledger to the Hostel Office.
3. In **Student Registry Management**, Hostel Office staff opens the verification desk.
4. For each student, the officer inputs the authoritative transaction ID:
   - Example: `FEE-2026-BVB-001`
   - Sets fee status to `VERIFIED` (`fee_verified = TRUE`).
5. **Building & Floor Eligibility**:
   - Assign student to building `bld_bvb` and floor `flr_bvb_2`.
   - System updates `student_profiles.eligible_building_id = 'bld_bvb'` and records verified timestamp.
6. **Hard Invariant**: The allocation engine rejects any student from joining the queue whose `fee_verified` flag is `FALSE`.

---

### Workflow 6: Priority Assignment & Quota Verification

#### Operational Procedure
1. Second-year room priority at SIT is governed by academic merit (CGPA), category reservations, and distance.
2. Hostel Office staff inputs priority ranks (1 through 50) in the **Yearwise Priority Desk**:
   - `assigned_priority`: Integer rank (1 is highest priority).
   - `priority_tier`: `MERIT`, `RESERVED`, `SPORTS`, `GENERAL`.
   - `building_id`: `bld_bvb`.
   - `academic_year`: `2`.
3. System executes upsert into table `student_year_priority`:
   - Unique partial index `uq_student_year_priority_slot` prevents two students from being assigned the same priority rank in the same building and academic year.
   - Unique index `uq_student_year_priority_student` guarantees one rank per student per academic year.

---

### Workflow 7: Student Activation & Account Recovery

#### Operational Procedure
1. **Activation Link Issuance**:
   - In **Student Registry**, click **"Generate Batch Activation Links"**.
   - System generates time-bounded, single-use activation tokens (cryptographic HMAC-SHA256, 48-hour expiration).
   - Broadcast or email activation links to students: `http://<host>/activate?token=<token>`.
2. **Student Self-Activation**:
   - Student clicks activation link, enters their USN (`1SI25CS001`), and creates a password (minimum 8 characters, complex character requirements).
   - Account status flips from `ADMITTED` to `ACTIVE`.
3. **Emergency Credential Recovery Desk**:
   - If a student forgets their password on pilot day, they present in-person at the Hostel Office with physical College ID.
   - Hostel Office staff verifies USN and clicks **"Issue Emergency 15-Minute Reset Link"**.
   - The reset link invalidates previous tokens and increments `session_version` in the database to terminate any zombie sessions.

---

### Workflow 8: Allocation Cycle Configuration

#### Operational Procedure
1. Hostel Office or Chief Warden navigates to **Allocation Cycle Manager**.
2. Create or verify Cycle `cyc_bvb_pilot_2026`:
   - **Name**: `BVB Block Floor 2 Pilot Allocation (50 Students)`
   - **Academic Year**: `2026-27`
   - **Turn Duration**: `120` seconds (2 minutes).
   - **Waiting Room Threshold**: `20` students maximum concurrent queue admission.
   - **Standard Admission Capacity**: `15` students.
   - **Reserved Priority Capacity**: `5` students.
   - **Room Change Window**: `48` hours.
3. Click **"Freeze Configuration"** (`POST /api/allocation/cycles/cyc_bvb_pilot_2026/freeze`).
   - Status updates to `FROZEN`. Configuration parameters become immutable.

---

### Workflow 9: Waiting Room Opening & Turn Management

```mermaid
sequenceDiagram
    autonumber
    actor CW as Chief Warden
    actor S as Eligible Student
    participant API as Allocation API
    participant Engine as Allocation Engine
    participant DB as PostgreSQL DB

    CW->>API: POST /cycles/cyc_bvb_pilot_2026/start
    API->>DB: UPDATE allocation_cycles SET status = 'ACTIVE'
    S->>API: POST /waiting-room/enter
    API->>Engine: Evaluate fee, eligibility & capacity
    Engine->>DB: INSERT INTO waiting_room_entries (status = 'WAITING')
    Engine->>Engine: Run Dispatch Cycle (evaluate top priority)
    Engine->>DB: UPDATE waiting_room_entries SET status = 'ACTIVE_TURN'
    Engine->>DB: INSERT INTO booking_sessions (expires_at = NOW() + 120s)
    Engine-->>S: Push Turn Notification (120s Countdown Started)
```

#### Live Queue Rules
1. **Admissions Window**: Waiting room admits up to 20 eligible students at any given time.
2. **Turn Dispatch**: The system dispatches active selection turns to the top **3 candidates** concurrently.
3. **Countdown Clock**: Each active student has exactly **120 seconds** to complete their selection.
4. **Forfeiture Policy**: If the 120-second timer expires without confirmation, the turn expires (`status = 'EXPIRED'`). The student is moved to the rear of the priority queue, and the next waiting candidate is immediately dispatched.

---

### Workflow 10: Seat Selection & Confirmation

#### Operational Walkthrough
1. **Interactive CAD Floor Plan**: The student's browser renders `bvb-floor-2.svg` representing Rooms 201 to 272.
2. **Visual Bed States**:
   - **Green**: Available.
   - **Gray**: Occupied / Confirmed.
   - **Amber Striped**: Maintenance Freeze.
   - **Blue**: Selected by current user.
3. **Claim Seat (`POST /api/allocation/claim`)**:
   - Student clicks Room 204, Bed B (`seat_bvb_2_204_b`).
   - Clicks **"Confirm Bed Selection"**.
   - Database executes transactional lock:
     ```sql
     BEGIN;
     SELECT id, is_occupied FROM seats WHERE id = 'seat_bvb_2_204_b' FOR UPDATE;
     -- Check seat is still vacant
     UPDATE seats SET is_occupied = TRUE WHERE id = 'seat_bvb_2_204_b';
     INSERT INTO allocations (id, cycle_id, student_id, seat_id, room_id, status)
       VALUES ('alloc_001', 'cyc_bvb_pilot_2026', 'usr_stu_01', 'seat_bvb_2_204_b', 'rm_bvb_204', 'CONFIRMED');
     UPDATE booking_sessions SET status = 'COMPLETED' WHERE id = 'session_001';
     COMMIT;
     ```
4. **Confirmation Slip**: System renders a digitally verifiable allocation summary slip with student USN, assigned room number, bed identifier, and cryptographic confirmation hash.

---

### Workflow 11: Complaints & Room-Change Handling

#### Part A: 48-Hour Room Change Desk
1. After cycle publication, a 48-hour countdown begins (`room_change_window_hours = 48`).
2. Students desiring a room change navigate to the **Room Change Request Tab**.
3. Select desired vacant bed and state reason (e.g., medical need, roommate mutual exchange).
4. **Adjudication**:
   - BVB Block Warden reviews requests within BVB Block.
   - Chief Warden reviews cross-building requests.
   - Approving a request atomically swaps the seat assignments in `allocations` and logs the transfer in `room_change_requests`.
5. When the 48-hour window expires, the system rejects any further submissions.

#### Part B: Maintenance & Complaints Desk
1. Students or staff file tickets under **Complaints Desk**:
   - **Private Complaints**: Tagged directly to the allocated room (e.g., loose socket in Room 202).
   - **Public Complaints**: Tagged to the building floor (e.g., RO drinking water dispenser filter near Room 215).
2. BVB Deputy Warden triages the ticket, changes status from `OPEN` to `ASSIGNED`, and assigns the campus maintenance contractor.
3. Once repaired, the ticket is updated to `RESOLVED` with technician completion notes.

---

### Workflow 12: Allocation Cycle Closure

#### Operational Procedure
1. When all 50 students have either confirmed their beds or forfeited their turns, the Chief Warden reviews the live dashboard.
2. In **Cycle Administration**, click **"Close & Publish Cycle"** (`POST /api/allocation/cycles/cyc_bvb_pilot_2026/publish`).
3. Automated actions triggered:
   - Cycle status transitions to `PUBLISHED`.
   - `results_published_at` is stamped with the authoritative current database timestamp.
   - Any remaining active turns or unconsumed booking sessions are terminated.
   - Unallocated seats on Floor 2 remain marked available for subsequent general admission rounds.
4. Export the finalized roster to CSV/PDF, sign physically, and publish to the BVB hostel notice board.

---

### Workflow 13: Audit Log Review & Incident Handling

#### Operational Procedure
1. Super Admin navigates to **Security Audit Log & Turn Telemetry**.
2. Inspect the audit ledger for the cycle:
   - Verify every state change has an immutable record in `security_audit_log` or `governance_actions`.
   - Confirm zero unauthorized role elevation attempts or broken actor boundaries.
3. **Incident Classification & Escalation Matrix**:

| Incident Level | Example Scenario | Immediate Action | Escalation Role |
|---|---|---|---|
| **P1 — Critical** | Database connection pool exhausts; allocation engine freezes. | Click **"Pause Cycle"** in UI. Terminate idle DB connections. Verify state before resume. | Super Admin & Chief Warden |
| **P2 — High** | Student network disconnects mid-turn (120s timer running). | Direct student to re-login immediately. If expired, Warden grants manual second-chance turn. | BVB Block Warden |
| **P3 — Medium** | Candidate disputes priority rank or category quota. | Place student on provisional hold. Hostel Office cross-checks physical allotment sheet. | Hostel Office Staff |
| **P4 — Low** | Typo in student name or minor complaint ticket filed. | Triage at complaint desk. Does not impede allocation. | Deputy Warden |

---

## 4. Emergency Procedures & Rollback Plan

### Emergency Cycle Pause (`POST /api/allocation/cycles/:id/pause`)
If any data anomaly, network disruption, or physical dispute occurs during live operations:
1. Chief Warden or Super Admin clicks the prominent red button **"Pause Allocation Cycle"**.
2. **System Behavior**:
   - Cycle status flips to `PAUSED`.
   - Active turn timers are frozen.
   - Waiting room admits zero new students.
   - Students in active turns receive an on-screen modal: *"Allocation paused by administration. Your turn will resume automatically."*
3. Once the issue is resolved, click **"Resume Cycle"** to reactivate turns with full remaining seconds intact.

### Manual Force Allocation Override
In rare circumstances where a student with physical mobility impairment cannot operate the UI or requires a specific ground-floor accessible room:
1. BVB Warden opens **Admin Floor Plan**.
2. Selects the target room/bed and clicks **"Manual Force Allocation"**.
3. Inputs the student's USN and enters mandatory administrative justification.
4. System assigns the seat, sets `is_occupied = TRUE`, and writes a high-priority audit event into `governance_actions`.

### Database Recovery & Rollback Procedure
If catastrophic data corruption occurs during pilot execution:
1. Immediately kill the web application server to halt incoming transactions.
2. Inspect `security_audit_log` and `allocations` to determine the exact timestamp of the anomaly.
3. If rollback is necessary, restore from the pre-pilot snapshot:
   ```bash
   pg_restore -U dormex_user -d dormex_db -c /backups/dormex_pre_pilot_<timestamp>.dump
   ```
4. Verify schema integrity and reconcile migrations. Reopen the cycle under manual supervision.
