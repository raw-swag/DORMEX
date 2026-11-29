-- Migration 064: Multi-Tenant Institutional Isolation
-- Adds college_ref_id to users, students, allocation_cycles, and complaints so each college operates in strict isolation.

ALTER TABLE users ADD COLUMN IF NOT EXISTS college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL;
ALTER TABLE students ADD COLUMN IF NOT EXISTS college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL;
ALTER TABLE allocation_cycles ADD COLUMN IF NOT EXISTS college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_college_ref ON users (college_ref_id);
CREATE INDEX IF NOT EXISTS idx_students_college_ref ON students (college_ref_id);
CREATE INDEX IF NOT EXISTS idx_cycles_college_ref ON allocation_cycles (college_ref_id);
CREATE INDEX IF NOT EXISTS idx_complaints_college_ref ON complaints (college_ref_id);

-- Backfill existing baseline SIT records to col_sit_tumakuru if that canonical institution exists
UPDATE users SET college_ref_id = 'col_sit_tumakuru'
WHERE college_ref_id IS NULL AND EXISTS (SELECT 1 FROM colleges WHERE id = 'col_sit_tumakuru');

UPDATE students SET college_ref_id = 'col_sit_tumakuru'
WHERE college_ref_id IS NULL AND EXISTS (SELECT 1 FROM colleges WHERE id = 'col_sit_tumakuru');

UPDATE allocation_cycles SET college_ref_id = 'col_sit_tumakuru'
WHERE college_ref_id IS NULL AND EXISTS (SELECT 1 FROM colleges WHERE id = 'col_sit_tumakuru');

UPDATE complaints SET college_ref_id = 'col_sit_tumakuru'
WHERE college_ref_id IS NULL AND EXISTS (SELECT 1 FROM colleges WHERE id = 'col_sit_tumakuru');

UPDATE buildings SET college_ref_id = 'col_sit_tumakuru'
WHERE college_ref_id IS NULL AND EXISTS (SELECT 1 FROM colleges WHERE id = 'col_sit_tumakuru');
