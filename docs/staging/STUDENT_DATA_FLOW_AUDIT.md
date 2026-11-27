# DORMEX — Student Data Flow & Transition Audit
**Focus:** Transitioning from Synthetic Demo Data (`DEMO-001`..`030`) to Real SIT Tumakuru Student Population Data (`1SI25<branch>XYZ`)  
**Scope:** Strictly Read-Only Architecture & Data-Flow Audit  
**Date:** November 27, 2026  
**Auditor:** Autonomous Integration Agent  

---

## 1. Executive Summary

This audit assesses the current DORMEX codebase for its readiness to ingest real institutional student data from Siddaganga Institute of Technology (SIT), Tumakuru, adhering to strict data safety rules:
1. **USN as Primary Identifier**: Normalized uppercase `1SI<year><branch><seq>` (e.g., `1SI25CS217`).
2. **Deterministic Email Generation**: `lowercase(USN) + "@sit.ac.in"`.
3. **Department Code Mapping**: Branch code extracted directly from USN (e.g., `CS` -> Computer Science; `IM` -> Industrial Engineering and Management; other codes require explicit dictionary mapping).
4. **Import State**: Imported student profiles must initialize as `INCOMPLETE` without auto-assigned default passwords and without triggering premature notification emails.
5. **Two Separate Onboarding Workflows**:
   - **Workflow A (Existing Residents)**: Office imports basic record -> student logs in -> incomplete notice shown -> student fills missing details -> student submits -> backend validates completeness -> `COMPLETE`.
   - **Workflow B (New Admissions)**: Office staff inputs admission & fee details in Admissions module -> backend creates/activates record -> student gains login access -> student edits personal fields.

---

## 2. Actual Database Schemas & Table Relationships

The DORMEX database maintains three distinct student-related entities alongside core institutional `users`. They are **not** interchangeable:

```mermaid
erDiagram
    users ||--o| students : "1:1 by user_id"
    users ||--o| student_profiles : "1:1 by user_id"
    users ||--o{ student_admissions : "1:N registered_by / proctor"
    students ||--o{ student_year_priority : "1:N by student_usn"
    students ||--o{ building_eligibility_policies : "1:N by student_usn"
    student_profiles ||--o{ allocations : "1:N by student_id"
    student_profiles ||--o{ waiting_room_entries : "1:N by student_id"
    student_profiles ||--o{ room_wishlists : "1:N by student_id"
    student_profiles ||--o{ roommate_invites : "1:N from/to_student_id"
    buildings ||--o{ student_admissions : "1:N hostel_building_id"
    buildings ||--o{ student_year_priority : "1:N building_id"
```

### Table Breakdown

#### 1. `users` ([`src/db/schema.ts#L6-L19`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/schema.ts#L6-L19))
- **Primary Key**: `id` (`TEXT`, e.g. `usr_1si25cs217`).
- **Keys & Constraints**: `college_id` (`UNIQUE NOT NULL`), `email` (`UNIQUE NOT NULL`).
- **Role**: Base identity, authentication credentials (`password_hash`), session invalidation (`session_version`), and MFA state (`user_mfa_settings`).

#### 2. `students` ([`src/db/schema.ts#L604-L619`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/schema.ts#L604-L619))
- **Primary Key**: `usn` (`TEXT PRIMARY KEY`, e.g. `1SI25CS217`).
- **Foreign Keys**: `user_id` (`UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE`).
- **Columns**: `full_name`, `email` (`UNIQUE`), `phone`, `admission_year` (`INT`), `branch` (`TEXT`), `academic_year` (`INT`), `current_semester` (`INT`), `gender`, `account_status`, `eligibility_status`.
- **Purpose**: Authoritative institutional academic population registry introduced in Phase 19.

#### 3. `student_profiles` ([`src/db/schema.ts#L46-L81`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/schema.ts#L46-L81))
- **Primary Key**: `id` (`TEXT PRIMARY KEY`, e.g. `prof_1si25cs217`).
- **Foreign Keys**: `user_id` (`UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE`).
- **Columns**: `college_id` (`UNIQUE`), `admission_batch_year`, `academic_year`, `department`, `gender`, `quota_category`, `eligibility_status`, `assigned_priority`, `parent_*`, `local_guardian_*`, `proctor_*`, `fee_status`, `profile_submitted` (`BOOLEAN DEFAULT FALSE`), `profile_submitted_at`.
- **Critical Note**: All allocation engine locks, waiting room entries, room reservations, roommate invitations, and beds are foreign-keyed to `student_profiles.id` (`REFERENCES student_profiles(id)`).

#### 4. `student_admissions` ([`src/db/schema.ts#L379-L403`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/schema.ts#L379-L403))
- **Primary Key**: `id` (`TEXT PRIMARY KEY`, e.g. `adm_...`).
- **Keys & Constraints**: `college_id` (`UNIQUE NOT NULL`), `academic_year_code` (`TEXT`), `official_priority` (`INT`).
- **Partial Unique Index**: `uq_admissions_batch_official_priority` on `(academic_year_code, official_priority) WHERE official_priority IS NOT NULL` ([`src/db/schema.ts#L405-L407`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/schema.ts#L405-L407)).
- **Purpose**: Hostel Office intake module for new admissions. When an admission is created via `createAdmission()`, it automatically creates or upserts into `student_profiles` ([`src/student/admissionService.ts#L187-L208`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/admissionService.ts#L187-L208)).

#### 5. `allocations` ([`src/db/schema.ts#L207-L224`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/schema.ts#L207-L224))
- **Foreign Keys**: `student_id REFERENCES student_profiles(id) ON DELETE RESTRICT`.
- **Constraint**: `uq_student_current` on `(cycle_id, student_id) WHERE status = 'CURRENT'`.

---

## 3. Existing Onboarding & Profile-Completion Implementation Trace

### 1. User Registration & Bulk Import
- **Single Institutional Registration**: [`src/student/institutionalStudentService.ts#L20-L123`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/institutionalStudentService.ts#L20-L123)
  - Checks duplicate USN and duplicate email.
  - Automatically inserts into `users`, assigns role `STUDENT`, inserts into `students`, and creates compatibility row in `student_profiles`.
  - **Risk**: Line 64 assigns a hardcoded default password hash `authService.hashPassword('password')`. **Must be removed/disabled for real import**.
- **Batch CSV Import**: [`src/student/institutionalStudentService.ts#L129-L177`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/institutionalStudentService.ts#L129-L177)
  - Accepts rows of `StudentImportRow`, validates USN regex `1SI(\d{2})([A-Z]{2})(\d{3})`, and calls `registerStudent()`.

### 2. Profile Creation & Updates
- **Profile Update Endpoint**: `PUT /api/students/:id/profile` ([`src/app.ts#L2489-L2498`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L2489-L2498)) calling `studentRegistry.updateStudentProfile()` ([`src/student/registry.ts#L115-L181`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L115-L181)).
  - Enforces ownership: `if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) throw FORBIDDEN`.
  - Students can update parent contact, local guardian contact, proctor name/dept, and `fee_receipt_ref`.
  - **USN & College ID Protection**: The query ([`src/student/registry.ts#L139-L157`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L139-L157)) does **not** update `college_id`, `department`, `academic_year`, `assigned_priority`, or `eligibility_status`.

### 3. Profile Submission & Completion Logic
- **Submission Endpoint**: `POST /api/students/:id/submit-profile` ([`src/app.ts#L2500-L2509`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L2500-L2509)) calling `studentRegistry.submitStudentProfile()` ([`src/student/registry.ts#L183-L196`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L183-L196)).
  - Current implementation only flips `profile_submitted = TRUE` and sets `profile_submitted_at`.
  - **Gap Identified**: There is currently **no backend validation of mandatory fields** during `submitStudentProfile`. Completion state is only partially tracked by the boolean `profile_submitted` rather than an explicit `INCOMPLETE` / `COMPLETE` enum state machine verifying parent name, phone, local guardian, and fee receipt.

### 4. Fee & Admission Verification
- **Fee Verification**: `PUT /api/students/:id/verify-fee` ([`src/app.ts#L2512-L2521`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L2512-L2521)) calling `studentRegistry.verifyFeePayment()` ([`src/student/registry.ts#L202-L243`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L202-L243)).
  - Strictly requires `can(actor, 'fee.verify')` (Hostel Office / Admin).
  - Updates `fee_status = 'VERIFIED' | 'REJECTED'`, sets timestamp, `fee_verified_by`, and sets `eligibility_status = 'ELIGIBLE' | 'FEE_PENDING'`.
  - Logs `FEE_PAYMENT_VERIFIED` audit log ([`src/student/registry.ts#L236-L240`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L236-L240)).

### 5. Admission Intake Workflow
- **Admissions Service**: [`src/student/admissionService.ts#L48-L208`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/admissionService.ts#L48-L208)
  - Endpoint `POST /api/admissions` ([`src/app.ts#L2618-L2627`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L2618-L2627)).
  - Requires `can(actor, 'student.manage')`.
  - Atomically creates `student_admissions` record and upserts into `student_profiles`.

---

## 4. Current RBAC & Permissions Enforcement

Permissions are strictly enforced via `can(actor, action)` defined in [`src/auth/policy.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/policy.ts):

| Operation | Required Permission | Allowed Roles | Enforcement Location |
|:---|:---|:---|:---|
| Register Institutional Student | `student.manage` | `HOSTEL_OFFICE`, `CHIEF_WARDEN`, `SUPER_ADMIN` | [`src/student/institutionalStudentService.ts#L32`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/institutionalStudentService.ts#L32) |
| Batch Import Students | `student.manage` | `HOSTEL_OFFICE`, `CHIEF_WARDEN`, `SUPER_ADMIN` | [`src/student/institutionalStudentService.ts#L130`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/institutionalStudentService.ts#L130) |
| Update Personal Profile | Ownership (`actor.student_profile_id === id`) | `STUDENT` (Self only) | [`src/student/registry.ts#L133-L135`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L133-L135) |
| Submit Profile | Ownership (`actor.student_profile_id === id`) | `STUDENT` (Self only) | [`src/student/registry.ts#L184-L186`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L184-L186) |
| Verify Fee Payment | `fee.verify` | `HOSTEL_OFFICE`, `SUPER_ADMIN` | [`src/student/registry.ts#L211`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L211) |
| Create Admission Record | `student.manage` | `HOSTEL_OFFICE`, `CHIEF_WARDEN`, `SUPER_ADMIN` | [`src/student/admissionService.ts#L54`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/admissionService.ts#L54) |
| Assign Priority Rank | `student.edit_priority` | `HOSTEL_OFFICE`, `CHIEF_WARDEN`, `SUPER_ADMIN` | [`src/student/institutionalStudentService.ts#L194`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/institutionalStudentService.ts#L194) |

- **Integrity Guarantee**: Students **cannot** modify their USN, college ID, admission year, academic year, assigned priority rank, or fee verification status.
- **Audit Logging**: Verified fee actions log to `audit_logs` ([`src/student/registry.ts#L236`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/registry.ts#L236)). However, routine student profile edits in `updateStudentProfile` do **not** write to `audit_logs` yet.

---

## 5. Demo Data Locations & Hardcoded References

The audit traced the following synthetic demo student artifacts in the repository:

1. **Database Seeder (`src/db/seed.ts`)**:
   - Lines 129–254 create 30 synthetic demo students (`DEMO-001` through `DEMO-030`, `usr_demo_001`..`030`, `prof_demo_001`..`030`) with passwords `password1`..`password29`.
   - Lines 247–250 seed test mappings `usr_student_1`..`4`.
   - Lines 473–484 link sample complaints to `usr_demo_001` and `usr_demo_002`.
2. **Schema Migration Cleanup (`src/db/migrate.ts`)**:
   - Line 651 verifies that `DEMO-%` users are safely detected.
3. **Frontend Placeholders (`src/client/components/`)**:
   - `PortalSelectionView.tsx#L397-L437`: Placeholder text referencing `ADM001` and `OFF001`.
   - `StudentAllocationView.test.tsx`: Test mocks using `DEMO-001`.

---

## 6. Audit of the Local Excel Sheet: `DORMEX_Student_Import_Preparation.xlsx`

Inspection of the shared strings and sheet metadata from the workspace Excel file reveals:
- **Sheet 1 ("Import Preparation")**:
  - Columns: `USN`, `Full Name`, `Generated SIT Email`, `Department Code`, `Department Name`, `Academic Year`, `Semester`, `Profile Status`, `Account Status`, `Password`, `Send Email Automatically`, `Source Excel Row`.
  - Sample rows contain real USNs matching SIT syntax:
    - `1SI25CS233` (Siddharth Yadav) -> `1si25cs233@sit.ac.in` -> Department `CS` (Computer Science).
    - `1SI25CS217` (Saugat Rauniyar) -> `1si25cs217@sit.ac.in` -> Department `CS`.
    - `1SI25IM056` -> `1si25im056@sit.ac.in` -> Department `IM` (Industry and Management / IEM).
    - `4SI26CS174` (Shrish Pokharel) -> **Note prefix `4SI`**: This is a lateral-entry or polytechnic transfer student USN format at SIT.
  - Stored default values: `Profile Status` = `INCOMPLETE`, `Account Status` = `IMPORT_PENDING`, `Password` = `NOT ASSIGNED`, `Send Email Automatically` = `NO`.
- **Sheet 2 ("Review Required")**: Flags rows where full name or data was corrupted/missing in the initial source survey.
- **Sheet 3 ("Summary")**: Audit stats confirming 0 database modifications made yet.

---

## 7. Workflow Feasibility & Code Reuse Analysis

### Workflow A: Existing Hostel Residents (Import -> Student Fill -> Complete)
- **Feasibility**: High. Can reuse `institutionalStudentService.registerStudent` and `studentRegistry.updateStudentProfile`.
- **Modifications Needed**:
  1. During import, create `users`, `students`, and `student_profiles` with `password_hash = 'UNASSIGNED'` and `profile_submitted = FALSE`.
  2. Implement an explicit `profile_status` enum (`INCOMPLETE`, `PENDING_VERIFICATION`, `COMPLETE`) on `student_profiles` or compute it strictly from mandatory fields.
  3. Update `submitStudentProfile` in `src/student/registry.ts` to execute strict backend field validation (phone, emergency contact, local guardian, fee receipt). Only transition to `PENDING_VERIFICATION` / `COMPLETE` if all pass.
  4. Emit audit log entry on profile submission.

### Workflow B: New Hostel Admissions (Hostel Office Admission Intake)
- **Feasibility**: Very High. The module [`src/student/admissionService.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/student/admissionService.ts) and the UI component [`StudentAdmissionManagementView.tsx`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/components/StudentAdmissionManagementView.tsx) already exist!
- **Modifications Needed**:
  1. Ensure that when staff saves an admission with fee verification in `student_admissions`, it activates the corresponding `students` table record and syncs `fee_status = 'VERIFIED'` to `student_profiles`.
  2. Normalize USN to uppercase and auto-derive institutional email.

---

## 8. Questions & Decisions Requiring Confirmation

Before any implementation begins, the following decisions must be confirmed by the lead:

1. **Department Code Mapping Dictionary**:
   - `CS` = Computer Science and Engineering.
   - `IM` = Industrial Engineering and Management (or IEM?).
   - What are the approved mappings for other SIT branches (e.g., `IS` for Information Science, `EC` for Electronics, `ME` for Mechanical, `CV` for Civil, `AI` for AI & Data Science, `EE` for Electrical)?
2. **USN Prefix Variation**:
   - Row 13 in the Excel file has USN `4SI26CS174` (Lateral entry prefix `4SI` instead of `1SI`). Does the institutional USN regex need to accept both `1SI` and `4SI`?
3. **Password & First-Login Mechanism for Imported Students**:
   - Imported students have no initial password (`NOT ASSIGNED`).
   - How should existing residents set their first password?
     - **Option 1 (Recommended)**: Use the verified Forgot Password / Email OTP recovery flow via their `@sit.ac.in` address (Resend integration).
     - **Option 2**: Administrative one-time activation voucher issued at the Hostel Office desk (`/api/auth/activate-account`).
4. **Mandatory Profile Fields for Completion**:
   - What fields are strictly mandatory for a profile to become `COMPLETE`?
     - Student phone number?
     - Parent/Guardian name, relationship, and phone?
     - Local guardian Tumakuru/Bengaluru address?
     - Fee receipt transaction reference?
5. **Dual Table Sync Invariant**:
   - When importing students into `students`, should a matching `student_profiles` record always be created with identical USN/college_id to ensure zero disruption to the room allocation engine? (Recommended: Yes).

---

## 9. Exact Files Planned for Implementation Phase

When implementation is authorized, modifications will be restricted to:
1. `src/student/studentModel.ts`: Update USN regex (support `1SI`/`4SI`) and add SIT department mapping dictionary.
2. `src/student/institutionalStudentService.ts`: Remove default `'password'` generation; support unassigned imported accounts and profile completeness flags.
3. `src/student/registry.ts`: Add strict backend validation in `submitStudentProfile`; add audit logging for profile submissions.
4. `src/student/admissionService.ts`: Synchronize admission creation with `students` table in addition to `student_profiles`.
5. `src/client/components/StudentProfileForm.tsx`: Display banner when profile is incomplete; highlight missing mandatory fields.
6. `src/client/components/PortalSelectionView.tsx`: First-time student login guidance.
