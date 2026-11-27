# DORMEX — Real Student Import Dry Run & Readiness Report

**Generated At:** 2026-11-27T12:30:00+05:30  
**Source Workbook:** [`DORMEX_Student_Import_Preparation.xlsx`](file:///C:/Users/admin/OneDrive/Desktop/dormex/DORMEX_Student_Import_Preparation.xlsx)  
**Target Staging Artifact:** [`docs/staging/STUDENT_IMPORT_STAGING.csv`](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/staging/STUDENT_IMPORT_STAGING.csv)  
**Operational Status:** **STRICT DRY RUN ONLY — 0 DATABASE MODIFICATIONS MADE**

---

## 1. Migration 062 Inspection & Compatibility

Before proceeding with any student data ingestion, [`src/db/migrations/062_student_identity_and_onboarding.sql`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/migrations/062_student_identity_and_onboarding.sql) was audited against the live schema and migration history (`001` through `061`):

### A. Column Alignment with `student_profiles`
Migration 062 adds the following columns to `student_profiles`:
- `profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE'` &mdash; Tracks onboarding lifecycle (`INCOMPLETE`, `COMPLETE`).
- `date_of_birth DATE` &mdash; Validated student DOB.
- `student_phone TEXT` &mdash; 10-digit Indian mobile contact.
- `permanent_address TEXT`, `city TEXT`, `state TEXT`, `pincode TEXT` &mdash; Permanent domicile fields.
- `onboarding_completed_at TIMESTAMP WITH TIME ZONE` &mdash; Audit timestamp.

> [!NOTE]
> All columns use `ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS ...`, making the migration strictly additive, idempotent, and non-blocking for existing rows.

### B. `student_usn_aliases` Table Invariants
- `student_usn TEXT NOT NULL REFERENCES students(usn) ON DELETE CASCADE` &mdash; Correctly references the primary key of `students`.
- `alias_usn TEXT UNIQUE NOT NULL` &mdash; Guarantees no two students or aliases can claim the same USN.
- `alias_type` check constraint: `CHECK (alias_type IN ('TEMPORARY_4SI', 'LATERAL_ENTRY', 'REASSIGNMENT', 'HISTORICAL'))`.
- Foreign key: `authorized_by TEXT REFERENCES users(id) ON DELETE SET NULL`.
- Performance indexes: `idx_student_usn_aliases_lookup` on `alias_usn` and `idx_student_usn_aliases_student` on `student_usn`.

### C. Down Migration Safety
- `DROP TABLE IF EXISTS student_usn_aliases;`
- `ALTER TABLE student_profiles DROP COLUMN IF EXISTS ...;`
- `ALTER TABLE students DROP COLUMN IF EXISTS ...;`
- **Assessment:** Safely removes added columns and alias table without truncating or deleting user accounts, student identities, or allocation records.

---

## 2. Workbook Validation & Data Mapping

All 19 records from Sheet 1 ("Student Data") of `DORMEX_Student_Import_Preparation.xlsx` were extracted, normalized, and validated against institutional rules:

| Summary Metric | Value | Audit Verdict |
|---|---|---|
| **Total Survey Records** | **19** | Complete dataset verified |
| **Valid & Mappable Records** | **19** | 100% syntactically valid |
| **Normalized USN Uniqueness** | **19 Unique (0 Collisions)** | Pass |
| **Generated Institutional Email Uniqueness** | **19 Unique (0 Collisions)** | Pass |
| **Admission Year Extracted** | 18 &times; `2025` (Regular), 1 &times; `2026` (Lateral/Diploma) | Pass |
| **Department Codes Mapped** | 18 &times; `CS` (Computer Science & Engg), 1 &times; `IM` (IEM) | Pass |
| **Database Modifications** | **0 (None)** | Strictly enforced |

### Complete Record Mapping Manifest

| # | Clean USN | Student Full Name | Generated Institutional Email | Dept Code | Extracted Department Name | Admission Year | Prefix | Initial Profile Status |
|---|---|---|---|---|---|---|---|---|
| 1 | `4SI26CS174` | Shrish pokharel | `4si26cs174@sit.ac.in` | `CS` | Computer Science and Engineering | 2026 | `4SI` | `INCOMPLETE` |
| 2 | `1SI25CS233` | Siddharth Yadav | `1si25cs233@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 3 | `1SI25CS217` | Saugat Rauniyar | `1si25cs217@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 4 | `1SI25CS223` | Shivam kishore | `1si25cs223@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 5 | `1SI25IM056` | Somnath P | `1si25im056@sit.ac.in` | `IM` | Industrial Engineering and Management | 2025 | `1SI` | `INCOMPLETE` |
| 6 | `1SI25CS232` | Siddhant Sinha | `1si25cs232@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 7 | `1SI25CS225` | Shresth raj | `1si25cs225@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 8 | `1SI25CS276` | Vivek Kumar | `1si25cs276@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 9 | `1SI25CS222` | Shiv Dyuti Verma | `1si25cs222@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 10 | `1SI25CS250` | Suprem Timsina | `1si25cs250@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 11 | `1SI25CS247` | sudarshan raj bhattarai | `1si25cs247@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 12 | `1SI25CS171` | Prajwal | `1si25cs171@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 13 | `1SI25CS176` | Prateek | `1si25cs176@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 14 | `1SI25CS235` | Simran vats | `1si25cs235@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 15 | `1SI25CS035` | Avnish Aman | `1si25cs035@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 16 | `1SI25CS219` | Shariya devi | `1si25cs219@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 17 | `1SI25CS034` | Aryan Shandilya | `1si25cs034@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 18 | `1SI25CS038` | Ayush Ranjan | `1si25cs038@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |
| 19 | `1SI25CS005` | Abhijeet Satyam | `1si25cs005@sit.ac.in` | `CS` | Computer Science and Engineering | 2025 | `1SI` | `INCOMPLETE` |

---

## 3. Detailed Review of Flagged Records

1. **`1SI25IM056` (Somnath P):**
   - In Sheet 2 ("Review Required"), row 6 was flagged because the raw survey submission initially lacked a clean full name (had an internal timestamp error).
   - In the corrected workbook, the student's name is explicitly verified as **`Somnath P`**.
   - Department code `IM` maps to **Industrial Engineering and Management**.
2. **`4SI26CS174` (Shrish pokharel):**
   - Uses the diploma / polytechnic lateral-entry `4SI` format.
   - Admission year parsed as `2026`, branch `CS`.
   - Mapped to institutional email `4si26cs174@sit.ac.in`.
   - Supports downstream transition to `1SI26CS174` via `student_usn_aliases` if and when assigned by the VTU registrar.

---

## 4. Collision Check Against Code-Defined Seeds

We audited the codebase fixtures and seed scripts (`src/db/seed.ts`):
- Existing synthetic demo dataset uses identifiers `DEMO-001` through `DEMO-030` (`college_id = DEMO-001`).
- Existing demo emails use `demo001@dormex.local` through `demo030@dormex.local`.
- **Finding:** **Zero collisions** exist between the 19 real student records and existing demo records in code or seed scripts.

---

## 5. End-to-End Import Execution Strategy

When authorized by project leadership to execute the import on staging, the following execution strategy will be used:

### A. Atomicity & Transaction Strategy
- Each record insertion will execute within a single PostgreSQL transaction (`BEGIN ... COMMIT`).
- Service to invoke: [`institutionalStudentService.registerStudent()`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/institutionalStudentService.ts).
- For each student:
  1. Creates user in `users` with `id = 'usr_' + lowercase(usn)`, `college_id = USN`, `email = lowercase(usn) + '@sit.ac.in'`, `password_hash = 'UNASSIGNED_' + crypto.randomBytes(24).toString('hex')`.
  2. Assigns `STUDENT` role in `user_roles`.
  3. Generates 32-byte single-use activation voucher in `password_reset_tokens` (`purpose = 'ACTIVATION'`, `expires_at = NOW() + 24 hours`).
  4. Inserts into `students` table (`usn PRIMARY KEY`, `account_status = 'ACTIVE'`, `eligibility_status = 'PENDING'`).
  5. Inserts corresponding compatibility record in `student_profiles` (`id = 'prof_' + lowercase(usn)`, `profile_submitted = FALSE`, `profile_status = 'INCOMPLETE'`).
  6. Emits structured entry in `audit_logs` (`action = 'STUDENT_REGISTERED'`).

### B. Invariants Preserved
- **No Predictable Passwords:** Password hashes are strictly unassigned sentinels.
- **No Automatic Email Blast:** Zero emails are dispatched during the import script run.
- **No Premature Allocation Access:** `profile_submitted = FALSE` blocks students from queueing or claiming rooms until personal onboarding is completed after login.
- **No Fee Tampering:** Fee status remains `UNPAID` until authoritatively verified by Hostel Office staff (`fee.verify`).
- **No Admission Interference:** No artificial admission records are created for these already-resident students.

### C. Rollback Procedure
If any unexpected failure occurs during import:
1. Since insertions are transactional per student (or wrapped in a single batch transaction), any failed statement triggers an immediate `ROLLBACK`.
2. Existing allocations, rooms, floors, and buildings remain completely isolated and unaffected.

---

## 6. Blockers & Prerequisites Before Live Execution

1. **Migration 062 Application:** Migration `062_student_identity_and_onboarding.sql` must be formally reviewed and run against the staging database before the import script is executed.
2. **Explicit Authorization Required:** As mandated by system safety rules, no database connections or write operations will take place without explicit user instruction.
