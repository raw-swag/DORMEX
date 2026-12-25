-- Rollback Migration 065: Institutional Student Import Batches & Email Delivery Logs
DROP INDEX IF EXISTS uq_students_email_lower;
DROP INDEX IF EXISTS uq_students_usn_lower;
DROP INDEX IF EXISTS uq_users_email_lower;
DROP INDEX IF EXISTS uq_users_college_id_lower;
DROP TABLE IF EXISTS email_delivery_logs;
DROP TABLE IF EXISTS student_import_rows;
DROP TABLE IF EXISTS student_import_batches;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS correction_reason;
ALTER TABLE users DROP COLUMN IF EXISTS must_change_password;
ALTER TABLE users DROP COLUMN IF EXISTS activated_at;
