-- Migration 059: Executive Command Centre, Granular Permission Delegation & Database Operations
-- Rollback Script

DROP TABLE IF EXISTS system_incidents CASCADE;
DROP TABLE IF EXISTS database_backups CASCADE;
DROP TABLE IF EXISTS system_settings CASCADE;
DROP TABLE IF EXISTS permission_delegations CASCADE;
