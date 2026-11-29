-- Migration 061: Multi-College Multi-Tenant Hierarchy & App Operator Executive Console
-- Forward Script

-- 1. Colleges / Institutions Table
CREATE TABLE IF NOT EXISTS colleges (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    domain TEXT,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    chief_warden_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_colleges_code ON colleges (code);
CREATE INDEX IF NOT EXISTS idx_colleges_active ON colleges (is_active);

-- 2. Link Buildings to Colleges (Optional column for backward compatibility)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'buildings' AND column_name = 'college_ref_id'
    ) THEN
        ALTER TABLE buildings ADD COLUMN college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL;
    END IF;
END $$;
