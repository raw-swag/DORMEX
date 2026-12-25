-- Migration 065: Institutional Student Import Batches, Email Delivery Logs, and Activation Audit Fields
-- Supports verifiable Hostel Office spreadsheet/manual import, case-insensitive USN/email uniqueness,
-- account activation tracking, and Resend email delivery observability without storing sensitive tokens.

ALTER TABLE users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS correction_reason TEXT;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL;
UPDATE student_profiles SET college_ref_id = 'col_sit_tumakuru'
WHERE college_ref_id IS NULL AND EXISTS (SELECT 1 FROM colleges WHERE id = 'col_sit_tumakuru');
DROP INDEX IF EXISTS uq_student_profiles_pool_priority;
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_profiles_pool_priority
ON student_profiles (college_ref_id, academic_year, quota_category, assigned_priority)
WHERE assigned_priority IS NOT NULL;

CREATE TABLE IF NOT EXISTS student_import_batches (
    id TEXT PRIMARY KEY,
    source_filename TEXT NOT NULL,
    file_sha256 TEXT,
    college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL,
    total_rows INT NOT NULL DEFAULT 0,
    regular_2025_count INT NOT NULL DEFAULT 0,
    excluded_count INT NOT NULL DEFAULT 0,
    review_required_count INT NOT NULL DEFAULT 0,
    valid_count INT NOT NULL DEFAULT 0,
    duplicate_count INT NOT NULL DEFAULT 0,
    invalid_count INT NOT NULL DEFAULT 0,
    imported_count INT NOT NULL DEFAULT 0,
    skipped_existing_count INT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PREVIEW' CHECK (status IN ('PREVIEW', 'APPROVED', 'COMPLETED', 'PARTIAL')),
    summary_json TEXT,
    uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS student_import_rows (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL REFERENCES student_import_batches(id) ON DELETE CASCADE,
    source_row INT,
    usn TEXT,
    full_name TEXT,
    generated_email TEXT,
    department_code TEXT,
    department_name TEXT,
    admission_year INT,
    academic_year INT,
    current_semester INT,
    verification_status TEXT NOT NULL,
    import_eligible BOOLEAN NOT NULL DEFAULT FALSE,
    validation_errors TEXT,
    imported_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_student_import_rows_batch ON student_import_rows (batch_id);
CREATE INDEX IF NOT EXISTS idx_student_import_rows_usn ON student_import_rows (usn);

CREATE TABLE IF NOT EXISTS email_delivery_logs (
    id TEXT PRIMARY KEY,
    recipient_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    recipient_email TEXT NOT NULL,
    student_usn TEXT,
    purpose TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SENT', 'FAILED', 'PENDING')),
    provider_message_id TEXT,
    error_message TEXT,
    attempt_count INT NOT NULL DEFAULT 1,
    import_batch_id TEXT REFERENCES student_import_batches(id) ON DELETE SET NULL,
    sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_usn ON email_delivery_logs (student_usn);
CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_batch ON email_delivery_logs (import_batch_id);
CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status ON email_delivery_logs (status);

-- Enforce case-insensitive uniqueness on canonical institutional USNs and emails in PostgreSQL
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_college_id_lower ON users (LOWER(college_id));
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (LOWER(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_usn_lower ON students (LOWER(usn));
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_email_lower ON students (LOWER(email));
