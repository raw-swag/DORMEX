# STAFF RESPONSIBILITY MATRIX & RACI
## Siddaganga Institute of Technology (SIT) — DORMEX 50-Student Pilot
### Scope: BVB Block, Second Floor (Rooms 201–272, Cycle `cyc_bvb_pilot_2026`)

---

## 1. Institutional Roles & System Identifiers

| Role Title | System Role Identifier | Governance Level | Default/Pilot Seed Identity | System Scope & Authorization Boundary |
|---|---|---|---|---|
| **System Super Administrator** | `SUPER_ADMIN` | Root Governance & IT System | `ADM001` (`usr_super_admin`) | Institution-wide root authority. Sole role permitted to execute database bootstrap, appoint/revoke Chief Warden, appoint/revoke Wardens and Deputies, and execute emergency transfer overrides. Coexists with no operational roles. |
| **Chief Warden** | `CHIEF_WARDEN` | Institutional Executive | `WRD_CHIEF` (`Dr. Shivakumar` / `usr_chief_warden`) | Top institutional residence officer. Oversees all buildings, approves cross-building policies, reviews all Warden and Deputy Warden actions, executes cycle status transitions, broadcasts emergency notices, and manages appeals. |
| **BVB Block Warden** | `WARDEN` | Building Executive | `WRD001` (`Prof. Rao` / `usr_warden_bvb`) | Appointed to `bld_bvb`. Full administrative control over BVB Block floor plans, room status (maintenance freeze), room-change adjudications within BVB Block, complaint escalation, and appointment/revocation of BVB Deputy Warden. |
| **BVB Deputy Warden** | `DEPUTY_WARDEN` | Building Operations | `DEP001` (`usr_deputy_bvb`) | Appointed subordinate to BVB Warden. Submits room changes, reviews student issues, triages complaints. All structural actions require Warden or Chief Warden approval. |
| **Hostel Office Staff** | `HOSTEL_OFFICE` | Administrative & Registrations | `OFF001` (`usr_office_admin`) | Manages student registry batch CSV imports, verifies bank challan/NEFT fee clearance records, manages merit/quota priority slots, configures cycles and standard waiting room thresholds. |
| **Institutional Student** | `STUDENT` | Residency Candidate | `1SI25<branch>XYZ` | Real institutional student identified by authoritative University Seat Number (`usn`). Accepts terms, joins waiting room queue, receives live selection turn, selects room/bed, files maintenance tickets, and requests room change within 48-hour window. |

---

## 2. RACI Framework Definition
- **R — Responsible**: The role that conducts the actual operation or executes the procedure.
- **A — Accountable**: The sole role with institutional decision-making authority and final sign-off.
- **C — Consulted**: Roles that provide input, validation data, or departmental clearance.
- **I — Informed**: Roles notified of the outcome, status change, or audit record.

---

## 3. Comprehensive Workflow RACI Matrix

| Workflow Stage & Specific Operational Task | Super Admin (`SUPER_ADMIN`) | Chief Warden (`CHIEF_WARDEN`) | BVB Warden (`WARDEN`) | Deputy Warden (`DEPUTY_WARDEN`) | Hostel Office (`HOSTEL_OFFICE`) | Student (`STUDENT`) |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **1. Super Admin Bootstrap & Environment Verification** | **R / A** | I | I | - | I | - |
| **2. Chief Warden Singleton Appointment & System Initialization** | **R / A** | C / I | - | - | I | - |
| **3. BVB Block Warden Appointment (`POST /api/governance/wardens`)** | **R / A** | C | I | - | I | - |
| **4. BVB Deputy Warden Appointment (`POST /api/governance/deputies`)** | **A** | C | **R** | I | I | - |
| **5. Hostel Office Staff Account Creation & Role Assignment** | **R / A** | C | I | - | I | - |
| **6. Hostel Office MFA Policy Determination & Step-Up Sign-Off** | C | **A** | C | - | **R** | - |
| **7. 50-Student Pilot Registry CSV Preparation & USN Validation** | I | I | C | - | **R / A** | - |
| **8. Batch CSV Student Ingestion (`POST /api/students/import-csv`)** | I | I | I | - | **R / A** | - |
| **9. Institutional Fee Reconciliation & Bank Clearance Logging** | - | I | I | - | **R / A** | C |
| **10. Building & Floor Eligibility Assignment (`flr_bvb_2`)** | I | C | **R** | - | **A** | I |
| **11. Academic Priority & Reserved Quota Verification (`student_year_priority`)** | - | C | C | - | **R / A** | I |
| **12. Student Account Activation Link Generation & Credential Issuance** | - | - | - | - | **R / A** | C |
| **13. Student Password Initialization & Account Self-Activation** | - | - | - | - | I | **R / A** |
| **14. Student MFA Enrollment & Emergency Recovery Code Setup** | - | - | - | - | - | **R / A** |
| **15. Emergency Password/Credential Reset Assistance** | - | - | - | - | **R / A** | C |
| **16. Allocation Cycle Creation (`cyc_bvb_pilot_2026`) & Parameter Definition** | I | **A** | C | - | **R** | - |
| **17. Waiting Room Threshold & Turn Duration Configuration** | I | **A** | C | - | **R** | - |
| **18. BVB Floor 2 Inventory Verification & Room Maintenance Locking** | - | I | **R / A** | C | I | - |
| **19. Freeze Cycle Configuration (`POST /api/allocation/cycles/:id/freeze`)** | - | **A** | C | - | **R** | - |
| **20. Open Waiting Room Queue (`POST /api/allocation/cycles/:id/start`)** | - | **A** | I | - | **R** | I |
| **21. Student Queue Admission & Real-Time FIFO Turn Dispatch** | System | System | System | System | System | System |
| **22. Room & Bed Unit Selection (`POST /api/allocation/claim`)** | - | - | - | - | - | **R / A** |
| **23. Allocation Final Confirmation & Institutional Summary Slip Issuance** | - | - | - | - | I | **R / A** |
| **24. Manual Warden Seat Allocation Override (Disability / Exceptional Quota)** | I | **A** | **R** | C | I | I |
| **25. Cycle Emergency Pause / Resume (`POST /api/allocation/cycles/:id/pause`)** | I | **R / A** | C | - | C | I |
| **26. Post-Allocation 48-Hour Room Change Submission** | - | - | - | - | - | **R / A** |
| **27. Within-Building Room Change Adjudication (BVB Block Floor 2)** | - | I | **R / A** | C | I | I |
| **28. Cross-Building Room Transfer Adjudication (Escalated)** | - | **R / A** | C | - | I | I |
| **29. Maintenance & Infrastructure Complaint Desk Triage** | - | I | **A** | **R** | - | C / I |
| **30. Cycle Closure & Results Freezing (`POST /api/allocation/cycles/:id/publish`)** | - | **R / A** | C | - | I | I |
| **31. Security Audit Ledger & Turn Telemetry Verification** | **R / A** | C | C | - | I | - |

---

## 4. Operational Sign-Off Protocol

Every pilot operational milestone requires formal dual sign-off between the responsible operational officer and the accountable executive authority before progressing to subsequent steps:

1. **Pre-Allocation Readiness Sign-Off**:
   - *Operational*: Hostel Office Lead (`OFF001`) certifies 50 students imported, 50 fees reconciled, priorities verified.
   - *Executive*: Chief Warden (`WRD_CHIEF`) countersigns cycle parameters and authorizes queue opening.
2. **Allocation Live Operations Sign-Off**:
   - *Operational*: BVB Block Warden (`WRD001`) monitors active turns and room inventory state.
   - *Executive*: Chief Warden verifies audit log telemetry and confirms zero deadlock/concurrency anomalies.
3. **Cycle Closure & Final Occupancy Sign-Off**:
   - *Operational*: Hostel Office Lead confirms all 50 beds claimed or accounted for in provisional rosters.
   - *Executive*: Chief Warden signs off publication of finalized room allocation roster.
