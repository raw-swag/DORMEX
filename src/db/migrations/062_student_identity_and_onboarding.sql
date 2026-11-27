-- Migration 062: Student Identity Hardening, USN Aliases, and Onboarding Lifecycle
-- Additive, safe schema migration: supports immutable student tracking, USN alias history (4SI -> 1SI),
-- and mandatory onboarding validation columns without modifying existing allocation records.

-- 1. Create student_usn_aliases table to track temporary or historical USNs (e.g. 4SI26CS174 -> 1SI26CS174)
CREATE TABLE IF NOT EXISTS student_usn_aliases (
    id TEXT PRIMARY KEY,
    student_usn TEXT NOT NULL REFERENCES students(usn) ON DELETE CASCADE,
    alias_usn TEXT UNIQUE NOT NULL,
    alias_type TEXT NOT NULL DEFAULT 'TEMPORARY_4SI' CHECK (alias_type IN ('TEMPORARY_4SI', 'LATERAL_ENTRY', 'REASSIGNMENT', 'HISTORICAL')),
    reason TEXT NOT NULL,
    authorized_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_student_usn_aliases_lookup ON student_usn_aliases(alias_usn);
CREATE INDEX IF NOT EXISTS idx_student_usn_aliases_student ON student_usn_aliases(student_usn);

-- 2. Add onboarding & mandatory personal profile columns to student_profiles
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE';
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS student_phone TEXT;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS permanent_address TEXT;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS pincode TEXT;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMP WITH TIME ZONE;

-- 3. Add onboarding tracking to students table
ALTER TABLE students ADD COLUMN IF NOT EXISTS onboarding_status TEXT NOT NULL DEFAULT 'INCOMPLETE';
ALTER TABLE students ADD COLUMN IF NOT EXISTS previous_usn TEXT;

-- 4. Index on student_profiles profile_status
CREATE INDEX IF NOT EXISTS idx_student_profiles_status ON student_profiles(profile_status);
