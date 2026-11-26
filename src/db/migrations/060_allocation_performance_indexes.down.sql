-- Migration 060: High-Throughput Waiting Room & Allocation Query Performance Indexes
-- Revert / Down Script

DROP INDEX IF EXISTS idx_wre_cycle_status;
DROP INDEX IF EXISTS idx_wre_pool_status_priority;
DROP INDEX IF EXISTS idx_booking_sessions_cycle_status;
DROP INDEX IF EXISTS idx_seats_status_room;
