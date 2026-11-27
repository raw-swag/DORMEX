-- Migration 062 Down: Rollback student identity hardening and USN aliases
DROP TABLE IF EXISTS student_usn_aliases;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS profile_status;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS date_of_birth;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS student_phone;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS permanent_address;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS city;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS state;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS pincode;
ALTER TABLE student_profiles DROP COLUMN IF EXISTS onboarding_completed_at;
ALTER TABLE students DROP COLUMN IF EXISTS onboarding_status;
ALTER TABLE students DROP COLUMN IF EXISTS previous_usn;
