-- DORMEX Migration 059: Auth V2 Email OTP and Recovery Grants
-- Additive, safe migration adding email_otps and mfa_recovery_grants

CREATE TABLE IF NOT EXISTS email_otps (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_id TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'LOGIN_MFA', -- 'LOGIN_MFA', 'RECOVERY'
    destination_email TEXT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at TIMESTAMP WITH TIME ZONE,
    requested_ip TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_otps_challenge ON email_otps(challenge_id, purpose, consumed_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_email_otps_user ON email_otps(user_id, created_at);

CREATE TABLE IF NOT EXISTS mfa_recovery_grants (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    grant_token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mfa_recovery_grants_lookup ON mfa_recovery_grants(grant_token_hash, consumed_at, expires_at);
