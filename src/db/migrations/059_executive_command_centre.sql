-- Migration 059: Executive Command Centre, Granular Permission Delegation & Database Operations
-- Forward Script

-- 1. Permission Delegations Table
CREATE TABLE IF NOT EXISTS permission_delegations (
    id TEXT PRIMARY KEY,
    delegator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    grantee_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permission_action TEXT NOT NULL,
    resource_type TEXT NOT NULL DEFAULT 'SYSTEM',
    scope_id TEXT,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    revocation_reason TEXT,
    delegation_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_perm_delegations_grantee_active 
ON permission_delegations (grantee_user_id, status, expires_at);

-- 2. Institutional System Settings & Feature Flags Table
CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value_json JSONB NOT NULL,
    description TEXT,
    updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Database Backups Metadata & Audit Table
CREATE TABLE IF NOT EXISTS database_backups (
    id TEXT PRIMARY KEY,
    backup_label TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    sha256_checksum TEXT NOT NULL,
    table_count INT NOT NULL DEFAULT 0,
    row_count_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at TIMESTAMP WITH TIME ZONE,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. Emergency Incidents & Audit Table
CREATE TABLE IF NOT EXISTS system_incidents (
    id TEXT PRIMARY KEY,
    incident_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'HIGH' CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    description TEXT NOT NULL,
    affected_module TEXT NOT NULL,
    action_taken TEXT NOT NULL,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED')),
    resolved_at TIMESTAMP WITH TIME ZONE,
    resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
