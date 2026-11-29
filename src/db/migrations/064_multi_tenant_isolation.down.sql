-- Rollback Migration 064: Multi-Tenant Institutional Isolation
ALTER TABLE complaints DROP COLUMN IF EXISTS college_ref_id;
ALTER TABLE allocation_cycles DROP COLUMN IF EXISTS college_ref_id;
ALTER TABLE students DROP COLUMN IF EXISTS college_ref_id;
ALTER TABLE users DROP COLUMN IF EXISTS college_ref_id;
