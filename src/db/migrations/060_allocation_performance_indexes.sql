-- Migration 060: High-Throughput Waiting Room & Allocation Query Performance Indexes
-- Forward Script

-- 1. Accelerates waiting_room_entries status filtering and FIFO/priority order resolution
CREATE INDEX IF NOT EXISTS idx_wre_cycle_status ON waiting_room_entries (cycle_id, status);
CREATE INDEX IF NOT EXISTS idx_wre_pool_status_priority ON waiting_room_entries (pool_id, status, priority_number);

-- 2. Accelerates active turn lookup and expiry processing
CREATE INDEX IF NOT EXISTS idx_booking_sessions_cycle_status ON booking_sessions (cycle_id, status);

-- 3. Accelerates seat status and room query resolution
CREATE INDEX IF NOT EXISTS idx_seats_status_room ON seats (status, room_id);
