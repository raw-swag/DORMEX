-- Migration 061: Multi-College Multi-Tenant Hierarchy & App Operator Executive Console
-- Rollback / Down Script

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'buildings' AND column_name = 'college_ref_id'
    ) THEN
        ALTER TABLE buildings DROP COLUMN college_ref_id;
    END IF;
END $$;

DROP TABLE IF EXISTS colleges CASCADE;
