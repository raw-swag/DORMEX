import { DatabaseService } from './index.js';

export const SCHEMA_SQL = `
-- Extensions & Clean Schema
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    college_id TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    session_version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    description TEXT
);

CREATE TABLE IF NOT EXISTS permissions (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    module TEXT NOT NULL,
    description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    scope_type TEXT NOT NULL DEFAULT 'SYSTEM', -- 'SYSTEM', 'BUILDING', 'STUDENT'
    scope_id TEXT, -- e.g. building_id or NULL
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS student_profiles (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    college_id TEXT UNIQUE NOT NULL,
    college_ref_id TEXT DEFAULT 'col_sit_tumakuru',
    full_name TEXT NOT NULL,
    admission_batch_year TEXT, -- Institutional admission cohort/batch year (e.g. '2026', '2027', or NULL if unlinked/unverified)
    academic_year INT NOT NULL, -- 1, 2, 3, 4 (Current study year)
    department TEXT NOT NULL,
    gender TEXT NOT NULL,
    quota_category TEXT NOT NULL, -- 'GENERAL', 'MERIT', 'SPORTS', 'PWD', 'NRI'
    eligibility_status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'ELIGIBLE', 'INELIGIBLE', 'FEE_PENDING'
    assigned_priority INT, -- Staff assigned priority rank (1 = highest priority)
    proctor_user_id TEXT REFERENCES users(id),
    proctor_name TEXT,
    proctor_department TEXT,
    parent_name TEXT,
    parent_relationship TEXT,
    parent_phone TEXT,
    parent_email TEXT,
    local_guardian_name TEXT,
    local_guardian_relationship TEXT,
    local_guardian_phone TEXT,
    local_guardian_email TEXT,
    local_guardian_address TEXT,
    fee_status TEXT NOT NULL DEFAULT 'UNPAID', -- 'UNPAID', 'SUBMITTED', 'VERIFIED', 'REJECTED'
    fee_receipt_ref TEXT,
    fee_payment_timestamp TIMESTAMP WITH TIME ZONE,
    fee_verified_by TEXT REFERENCES users(id),
    fee_verified_at TIMESTAMP WITH TIME ZONE,
    priority_assignment_source TEXT DEFAULT 'MANUAL', -- 'AUTOMATIC_FEE', 'MANUAL', 'OVERRIDE'
    priority_override_reason TEXT,
    profile_submitted BOOLEAN NOT NULL DEFAULT FALSE,
    profile_submitted_at TIMESTAMP WITH TIME ZONE,
    profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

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

CREATE TABLE IF NOT EXISTS buildings (
    id TEXT PRIMARY KEY,
    college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    gender_designation TEXT NOT NULL, -- 'MALE', 'FEMALE', 'COED'
    total_floors INT NOT NULL DEFAULT 4,
    lifecycle_status TEXT NOT NULL DEFAULT 'PROPOSED', -- 'PROPOSED', 'APPROVED', 'ACTIVE', 'INACTIVE'
    proposed_by TEXT REFERENCES users(id),
    proposed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    reviewed_by TEXT REFERENCES users(id),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    review_notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS floors (
    id TEXT PRIMARY KEY,
    building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    floor_number INT NOT NULL,
    label TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(building_id, floor_number)
);

CREATE TABLE IF NOT EXISTS floor_maps (
    id TEXT PRIMARY KEY,
    floor_id TEXT NOT NULL REFERENCES floors(id) ON DELETE CASCADE,
    version INT NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'DRAFT', -- 'DRAFT', 'PUBLISHED'
    geometry_json TEXT NOT NULL, -- structured JSON
    created_by TEXT REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    floor_id TEXT NOT NULL REFERENCES floors(id) ON DELETE CASCADE,
    room_number TEXT NOT NULL,
    capacity INT NOT NULL DEFAULT 2,
    room_type TEXT NOT NULL DEFAULT 'DOUBLE', -- 'SINGLE', 'DOUBLE', 'TRIPLE', 'SUITE'
    eligible_academic_years TEXT NOT NULL DEFAULT 'ALL', -- 'ALL' or comma-separated '1,2'
    is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(floor_id, room_number)
);

CREATE TABLE IF NOT EXISTS seats (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    seat_label TEXT NOT NULL, -- 'A', 'B', 'C'
    status TEXT NOT NULL DEFAULT 'ACTIVE', -- 'ACTIVE', 'BLOCKED', 'MAINTENANCE'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(room_id, seat_label)
);

CREATE TABLE IF NOT EXISTS allocation_cycles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    academic_year INT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT', -- 'DRAFT', 'SIMULATING', 'READY', 'PUBLISHED', 'LOCKED', 'PAUSED', 'CLOSED'
    turn_duration_seconds INT NOT NULL DEFAULT 120, -- 2 minutes
    waiting_room_threshold INT NOT NULL DEFAULT 45, -- Legacy threshold retained for backward-compatibility
    max_admitted_capacity INT NOT NULL DEFAULT 20,
    standard_admission_capacity INT NOT NULL DEFAULT 15,
    reserved_priority_capacity INT NOT NULL DEFAULT 5,
    priority_window_closes_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    late_grace_seconds INT NOT NULL DEFAULT 360, -- 6 minutes
    max_penalty_turns INT NOT NULL DEFAULT 10,
    peer_room_view_mode TEXT NOT NULL DEFAULT 'OFF', -- 'OFF', 'AFTER_OWN_CONFIRM', 'LIVE'
    room_change_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    room_change_window_hours INT NOT NULL DEFAULT 48,
    results_published_at TIMESTAMP WITH TIME ZONE,
    config_frozen_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_waiting_room_capacity_sum CHECK (
        max_admitted_capacity > 0 AND
        standard_admission_capacity >= 0 AND
        reserved_priority_capacity >= 0 AND
        standard_admission_capacity + reserved_priority_capacity <= max_admitted_capacity
    )
);

CREATE TABLE IF NOT EXISTS allocation_pools (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    quota_category TEXT NOT NULL,
    academic_year INT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pool_inventories (
    id TEXT PRIMARY KEY,
    pool_id TEXT NOT NULL REFERENCES allocation_pools(id) ON DELETE CASCADE,
    seat_id TEXT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
    UNIQUE(pool_id, seat_id)
);

CREATE TABLE IF NOT EXISTS waiting_room_entries (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE CASCADE,
    pool_id TEXT NOT NULL REFERENCES allocation_pools(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    priority_number INT NOT NULL,
    status TEXT NOT NULL DEFAULT 'WAITING', -- 'WAITING', 'ACTIVE_TURN', 'CONFIRMED', 'SKIPPED', 'WAITLISTED'
    scheduled_turn_start TIMESTAMP WITH TIME ZONE,
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(cycle_id, student_id)
);

CREATE TABLE IF NOT EXISTS booking_sessions (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE CASCADE,
    pool_id TEXT NOT NULL REFERENCES allocation_pools(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'ACTIVE', -- 'PENDING', 'ACTIVE', 'CONFIRMED', 'EXPIRED', 'CANCELLED'
    started_at TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    idempotency_key TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS allocations (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE RESTRICT,
    student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
    seat_id TEXT NOT NULL REFERENCES seats(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'CURRENT', -- 'CURRENT', 'CANCELLED', 'TRANSFERRED'
    allocated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Partial Unique Constraints for Invariant Enforcement:
-- At most one CURRENT allocation per seat per cycle
CREATE UNIQUE INDEX IF NOT EXISTS uq_seat_current ON allocations (cycle_id, seat_id) WHERE status = 'CURRENT';
-- At most one CURRENT allocation per student per cycle
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_current ON allocations (cycle_id, student_id) WHERE status = 'CURRENT';
-- At most one active turn per pool
CREATE UNIQUE INDEX IF NOT EXISTS uq_pool_one_turn ON booking_sessions (pool_id) WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS seat_preferences (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE CASCADE,
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    seat_id TEXT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(student_id, cycle_id, seat_id)
);

CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    invite_code TEXT UNIQUE NOT NULL,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE CASCADE,
    from_student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    to_student_id TEXT REFERENCES student_profiles(id) ON DELETE CASCADE,
    seat_id TEXT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'ACCEPTED', 'REJECTED', 'INVALIDATED', 'DECLINED_BY_SELECTION'
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Terms Documents & Versioned Acknowledgements
CREATE TABLE IF NOT EXISTS terms_documents (
    id TEXT PRIMARY KEY,
    version INT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    published_by TEXT REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS terms_acknowledgements (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    terms_document_id TEXT NOT NULL REFERENCES terms_documents(id) ON DELETE CASCADE,
    terms_version INT NOT NULL,
    accepted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    ip_address TEXT,
    UNIQUE(student_id, terms_version)
);

-- Roommate Groups & Invitations
CREATE TABLE IF NOT EXISTS roommate_groups (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE CASCADE,
    leader_student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    preferred_room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'ACTIVE', -- 'ACTIVE', 'CONFIRMED', 'DISBANDED', 'INVALIDATED'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS roommate_group_members (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES roommate_groups(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    priority_number INT NOT NULL,
    preferred_seat_id TEXT REFERENCES seats(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'ACCEPTED', 'DECLINED', 'INVALIDATED'
    invited_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    responded_at TIMESTAMP WITH TIME ZONE,
    UNIQUE(group_id, student_id)
);

CREATE TABLE IF NOT EXISTS complaints (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL, -- 'PUBLIC', 'PRIVATE'
    building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN', -- 'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'
    assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS complaint_votes (
    id TEXT PRIMARY KEY,
    complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(complaint_id, user_id)
);

CREATE TABLE IF NOT EXISTS room_change_requests (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES allocation_cycles(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    current_allocation_id TEXT NOT NULL REFERENCES allocations(id) ON DELETE CASCADE,
    target_room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    target_seat_id TEXT REFERENCES seats(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'APPROVED', 'REJECTED'
    reviewer_user_id TEXT REFERENCES users(id),
    review_notes TEXT,
    is_in_person BOOLEAN NOT NULL DEFAULT FALSE,
    recorded_by TEXT REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    before_state TEXT,
    after_state TEXT,
    reason TEXT,
    correlation_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS outbox_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'PROCESSED', 'FAILED'
    retry_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT, -- NULL for broadcast to all users, or specific user_id
    category TEXT NOT NULL, -- 'NOTICE', 'COMPLAINT', 'ALLOTMENT', 'SYSTEM'
    priority TEXT NOT NULL DEFAULT 'NORMAL', -- 'NORMAL', 'URGENT', 'HIGH'
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    target_audience TEXT NOT NULL DEFAULT 'ALL', -- 'ALL', 'STUDENTS', 'ADMIN', 'BVB_BLOCK'
    building_id TEXT,
    reference_id TEXT,
    reference_type TEXT,
    author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    author_name TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_notification_reads (
    id TEXT PRIMARY KEY,
    notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(notification_id, user_id)
);

-- Phase 16: Student Admissions & Weekly Mess Menu Schema
CREATE TABLE IF NOT EXISTS student_admissions (
    id TEXT PRIMARY KEY,
    academic_year_code TEXT NOT NULL, -- e.g. '2026-2027'
    college_id TEXT UNIQUE NOT NULL, -- USN e.g. '1SI26CS001'
    full_name TEXT NOT NULL,
    department TEXT NOT NULL,
    semester INT NOT NULL DEFAULT 1,
    official_priority INT, -- Office-assigned priority rank
    admission_status TEXT NOT NULL DEFAULT 'REGISTERED', -- 'REGISTERED', 'DOCS_PENDING', 'PROCTOR_ASSIGNED', 'COMPLETED'
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    parent_name TEXT,
    parent_relationship TEXT,
    parent_phone TEXT,
    parent_email TEXT,
    parent_address TEXT,
    proctor_user_id TEXT REFERENCES users(id),
    proctor_name TEXT,
    proctor_department TEXT,
    hostel_building_id TEXT REFERENCES buildings(id),
    registered_by TEXT REFERENCES users(id),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_admissions_batch_official_priority 
ON student_admissions (academic_year_code, official_priority) 
WHERE official_priority IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_profiles_pool_priority
ON student_profiles (college_ref_id, academic_year, quota_category, assigned_priority)
WHERE assigned_priority IS NOT NULL;

CREATE TABLE IF NOT EXISTS mess_menus (
    id TEXT PRIMARY KEY,
    week_start_date DATE NOT NULL,
    week_end_date DATE NOT NULL,
    mess_scope TEXT NOT NULL DEFAULT 'CAMPUS_CENTRAL',
    image_url TEXT NOT NULL, -- Static relative path /uploads/mess/... or data-uri
    original_filename TEXT NOT NULL,
    content_type TEXT NOT NULL,
    file_size_bytes INT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'DRAFT', -- 'DRAFT', 'PUBLISHED', 'ARCHIVED'
    published_at TIMESTAMP WITH TIME ZONE,
    uploaded_by TEXT REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'PASSWORD_RESET' CHECK (purpose IN ('ACTIVATION', 'PASSWORD_RESET', 'ADMIN_RECOVERY')),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    requested_ip TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reset_token_hash ON password_reset_tokens (token_hash);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_lookup ON password_reset_tokens (token_hash, purpose, used_at, expires_at);

CREATE TABLE IF NOT EXISTS user_mfa_settings (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    encrypted_secret TEXT NOT NULL,
    secret_iv TEXT NOT NULL,
    secret_tag TEXT NOT NULL,
    key_version INT NOT NULL DEFAULT 1,
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    enrolled_at TIMESTAMP WITH TIME ZONE,
    last_verified_step BIGINT NOT NULL DEFAULT 0,
    recovery_code_hashes TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_mfa_settings_user ON user_mfa_settings(user_id);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
    key_hash TEXT PRIMARY KEY,
    attempts INT NOT NULL DEFAULT 1,
    window_start_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    blocked_until TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_blocked ON auth_rate_limits(blocked_until);

CREATE TABLE IF NOT EXISTS email_otps (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_id TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'LOGIN_MFA',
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

-- Exactly Two Predefined Registration Slots for Hardware-Bound Demo Devices
CREATE TABLE IF NOT EXISTS device_registration_slots (
    slot_id TEXT PRIMARY KEY CHECK (slot_id IN ('SLOT_01', 'SLOT_02', 'SLOT_03')),
    device_label TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('WINDOWS', 'ANDROID')),
    credential_id TEXT UNIQUE,
    public_key TEXT,
    counter BIGINT NOT NULL DEFAULT 0,
    aaguid TEXT,
    backup_eligible BOOLEAN DEFAULT FALSE,
    backup_state BOOLEAN DEFAULT FALSE,
    transports TEXT,
    registered_at TIMESTAMP WITH TIME ZONE,
    last_authenticated_at TIMESTAMP WITH TIME ZONE,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    registered_by TEXT REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_slots_active_cred 
    ON device_registration_slots (credential_id) 
    WHERE credential_id IS NOT NULL AND is_revoked = FALSE;

-- ============================================================================
-- INSTITUTIONAL GOVERNANCE & HIERARCHY SCHEMA (Stage 1)
-- ============================================================================

-- 1. Institutional Governance Singleton Table
CREATE TABLE IF NOT EXISTS institutional_governance (
    singleton_id INT PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
    chief_warden_user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    transition_reason TEXT NOT NULL
);

-- 2. Warden Appointments Table
CREATE TABLE IF NOT EXISTS warden_appointments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
    appointed_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    appointment_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (appointment_status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
    effective_from TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revocation_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_warden_appt_composite UNIQUE (id, building_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_warden_user
    ON warden_appointments (user_id)
    WHERE appointment_status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_building_warden
    ON warden_appointments (building_id)
    WHERE appointment_status = 'ACTIVE';

-- 3. Deputy Appointments Table
CREATE TABLE IF NOT EXISTS deputy_appointments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
    supervisor_warden_appt_id TEXT NOT NULL,
    appointed_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    appointment_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (appointment_status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
    effective_from TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revocation_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_deputy_supervisor_composite
        FOREIGN KEY (supervisor_warden_appt_id, building_id)
        REFERENCES warden_appointments(id, building_id)
        ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_deputy_user
    ON deputy_appointments (user_id)
    WHERE appointment_status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS uq_single_active_deputy_per_warden
    ON deputy_appointments (supervisor_warden_appt_id)
    WHERE appointment_status = 'ACTIVE';

-- 4. Governance Actions & Action Events Ledger
CREATE TABLE IF NOT EXISTS governance_actions (
    id TEXT PRIMARY KEY,
    action_type TEXT NOT NULL, -- 'APPOINT_WARDEN', 'REVOKE_WARDEN', 'APPOINT_DEPUTY', 'REVOKE_DEPUTY', 'TRANSFER_SUPER_ADMIN', 'SUBMIT_ACTION', 'APPROVE_ACTION', 'REJECT_ACTION', etc.
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    target_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
    building_id TEXT REFERENCES buildings(id) ON DELETE RESTRICT,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'COMPLETED', -- 'SUBMITTED', 'APPROVED', 'REJECTED', 'COMPLETED'
    reviewed_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    review_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);


-- Real Institutional Student Population (USN Primary Key)
CREATE TABLE IF NOT EXISTS students (
    usn TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    admission_year INT NOT NULL,
    branch TEXT NOT NULL,
    academic_year INT NOT NULL DEFAULT 1,
    current_semester INT NOT NULL DEFAULT 1,
    gender TEXT NOT NULL DEFAULT 'MALE',
    account_status TEXT NOT NULL DEFAULT 'ACTIVE',
    eligibility_status TEXT NOT NULL DEFAULT 'PENDING',
    onboarding_status TEXT NOT NULL DEFAULT 'INCOMPLETE',
    previous_usn TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Historical / Temporary USN Aliases (e.g. 4SI -> 1SI reassignment)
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

-- Yearwise Priority Management by Academic Year, Building & Semester
CREATE TABLE IF NOT EXISTS student_year_priority (
    id TEXT PRIMARY KEY,
    student_usn TEXT NOT NULL REFERENCES students(usn) ON DELETE CASCADE,
    academic_year INT NOT NULL,
    building_id TEXT REFERENCES buildings(id) ON DELETE SET NULL,
    semester INT,
    assigned_priority INT NOT NULL,
    priority_source TEXT NOT NULL DEFAULT 'MANUAL',
    override_reason TEXT,
    assigned_by TEXT REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Configurable Building Eligibility Policies & Student Exceptions
CREATE TABLE IF NOT EXISTS building_eligibility_policies (
    id TEXT PRIMARY KEY,
    building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    academic_year INT,
    admission_year INT,
    branch TEXT,
    gender TEXT,
    quota_category TEXT,
    student_usn TEXT REFERENCES students(usn) ON DELETE CASCADE,
    policy_type TEXT NOT NULL DEFAULT 'GRANT',
    reason TEXT NOT NULL,
    issued_by TEXT REFERENCES users(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    effective_from TIMESTAMP WITH TIME ZONE,
    effective_until TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_year_priority_slot
    ON student_year_priority (academic_year, building_id, assigned_priority)
    WHERE building_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_year_priority_student
    ON student_year_priority (student_usn, academic_year);

CREATE TABLE IF NOT EXISTS governance_action_events (
    id TEXT PRIMARY KEY,
    action_id TEXT NOT NULL REFERENCES governance_actions(id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- High-performance foreign key & query acceleration indexes:
CREATE INDEX IF NOT EXISTS idx_colleges_code ON colleges(code);
CREATE INDEX IF NOT EXISTS idx_colleges_active ON colleges(is_active);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_floors_building_id ON floors(building_id);
CREATE INDEX IF NOT EXISTS idx_rooms_floor_id ON rooms(floor_id);
CREATE INDEX IF NOT EXISTS idx_seats_room_id ON seats(room_id);
CREATE INDEX IF NOT EXISTS idx_allocations_seat_status ON allocations(seat_id, status);
CREATE INDEX IF NOT EXISTS idx_floor_maps_floor_status_version ON floor_maps(floor_id, status, version DESC);
CREATE INDEX IF NOT EXISTS idx_wre_cycle_status ON waiting_room_entries (cycle_id, status);
CREATE INDEX IF NOT EXISTS idx_wre_pool_status_priority ON waiting_room_entries (pool_id, status, priority_number);
CREATE INDEX IF NOT EXISTS idx_booking_sessions_cycle_status ON booking_sessions (cycle_id, status);
CREATE INDEX IF NOT EXISTS idx_seats_status_room ON seats (status, room_id);




`;

export async function runMigrations(db: DatabaseService): Promise<void> {

  // Step 1: Migration fix for admission priority index - drop legacy global unique index if present
  try {
    await db.query(`DROP INDEX IF EXISTS uq_admissions_official_priority`);
  } catch (err) {
    // Ignore if not exists or in-memory adapter doesn't complain
  }

  // Step 2: Ensure student_profiles has admission_batch_year column and update cohort index
  try {
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS admission_batch_year TEXT`);
    
    // Backfill admission_batch_year strictly from defensible sources:
    // 1. Authoritative verified admission record (college_id is UNIQUE on student_admissions)
    // 2. Strict institutional SIT USN pattern: 1si<2-digit year><2-char dept><3-digit sequence> -> '20' || YY
    // Profiles with non-matching/unverified USNs (e.g. DEMO-001) remain NULL without silent fabrication.
    await db.query(`
      UPDATE student_profiles
      SET admission_batch_year = SUBSTRING(sa.academic_year_code FROM 1 FOR 4)
      FROM student_admissions sa
      WHERE student_profiles.college_id = sa.college_id
        AND student_profiles.admission_batch_year IS NULL;
    `);

    // 2. Strict institutional SIT USN pattern: 1si<2-digit year><2-char dept><3-digit sequence> -> '20' || YY
    // Checks standard POSIX regex pattern '^1SI[0-9]{2}[A-Z]{2}[0-9]{3}$'
    try {
      await db.query(`
        UPDATE student_profiles
        SET admission_batch_year = '20' || SUBSTRING(college_id FROM 4 FOR 2)
        WHERE admission_batch_year IS NULL 
          AND college_id ~* '^1SI[0-9]{2}[A-Z]{2}[0-9]{3}$';
      `);
    } catch {
      // In-memory test engine fallback via registered regexp_like function
      await db.query(`
        UPDATE student_profiles
        SET admission_batch_year = '20' || SUBSTRING(college_id FROM 4 FOR 2)
        WHERE admission_batch_year IS NULL 
          AND regexp_like(college_id, '^1SI[0-9]{2}[A-Z]{2}[0-9]{3}$');
      `);
    }

    await db.query(`DROP INDEX IF EXISTS uq_student_profiles_cohort_priority`);
    await db.query(`DROP INDEX IF EXISTS uq_student_profiles_pool_priority`);
  } catch (err) {
    // Ignore if already applied
  }

  // Ensure users session_version exists
  try {
    await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INT NOT NULL DEFAULT 1`);
  } catch (err) {
    // Ignore if already present
  }

  // Ensure password_reset_tokens purpose column and index exist
  try {
    await db.query(`ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'PASSWORD_RESET' CHECK (purpose IN ('ACTIVATION', 'PASSWORD_RESET', 'ADMIN_RECOVERY'))`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_lookup ON password_reset_tokens (token_hash, purpose, used_at, expires_at)`);
  } catch (err) {
    // Ignore if already present
  }

  // Ensure building lifecycle_status column exists
  try {
    await db.query(`ALTER TABLE buildings ADD COLUMN IF NOT EXISTS lifecycle_status TEXT NOT NULL DEFAULT 'PROPOSED'`);
    await db.query(`ALTER TABLE buildings ADD COLUMN IF NOT EXISTS proposed_by TEXT REFERENCES users(id)`);
    await db.query(`ALTER TABLE buildings ADD COLUMN IF NOT EXISTS proposed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP`);
    await db.query(`ALTER TABLE buildings ADD COLUMN IF NOT EXISTS reviewed_by TEXT REFERENCES users(id)`);
    await db.query(`ALTER TABLE buildings ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP WITH TIME ZONE`);
    await db.query(`ALTER TABLE buildings ADD COLUMN IF NOT EXISTS review_notes TEXT`);
  } catch (err) {
    // Ignore if already present
  }

  // Ensure governance_actions status and review columns exist
  try {
    await db.query(`ALTER TABLE governance_actions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'COMPLETED'`);
    await db.query(`ALTER TABLE governance_actions ADD COLUMN IF NOT EXISTS reviewed_by TEXT REFERENCES users(id) ON DELETE RESTRICT`);
    await db.query(`ALTER TABLE governance_actions ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP WITH TIME ZONE`);
    await db.query(`ALTER TABLE governance_actions ADD COLUMN IF NOT EXISTS review_notes TEXT`);
  } catch (err) {
    // Ignore if already present
  }

  // Ensure allocation_cycles waiting room capacity & priority window columns exist (Migration 057 & 058)
  try {
    await db.query(`ALTER TABLE allocation_cycles ADD COLUMN IF NOT EXISTS max_admitted_capacity INT NOT NULL DEFAULT 20`);
    await db.query(`ALTER TABLE allocation_cycles ADD COLUMN IF NOT EXISTS standard_admission_capacity INT NOT NULL DEFAULT 15`);
    await db.query(`ALTER TABLE allocation_cycles ADD COLUMN IF NOT EXISTS reserved_priority_capacity INT NOT NULL DEFAULT 5`);
    await db.query(`ALTER TABLE allocation_cycles ADD COLUMN IF NOT EXISTS priority_window_closes_at TIMESTAMP WITH TIME ZONE DEFAULT NULL`);
  } catch (err) {
    // Ignore if already present
  }

  // Ensure Migration 062 student onboarding & identity columns exist on existing databases
  try {
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE'`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS date_of_birth DATE`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS student_phone TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS permanent_address TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS city TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS state TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS pincode TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMP WITH TIME ZONE`);
    await db.query(`ALTER TABLE students ADD COLUMN IF NOT EXISTS onboarding_status TEXT NOT NULL DEFAULT 'INCOMPLETE'`);
    await db.query(`ALTER TABLE students ADD COLUMN IF NOT EXISTS previous_usn TEXT`);
  } catch (err) {
    // Ignore if already present or table not yet created
  }

  // Ensure colleges table exists and buildings has college_ref_id
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS colleges (
          id TEXT PRIMARY KEY,
          code TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          domain TEXT,
          city TEXT NOT NULL,
          state TEXT NOT NULL,
          chief_warden_user_id TEXT,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_colleges_code ON colleges (code)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_colleges_active ON colleges (is_active)`);
  } catch (err) {
    // Ignore if already present
  }

  const statements = SCHEMA_SQL
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0);

  for (const statement of statements) {
    try {
      await db.query(statement);
    } catch (err: any) {
      // Ignore existing index / table warnings or pg-mem re-run limitations if idempotent
      const msg = err.message || '';
      if (!msg.includes('already exists') && !msg.includes('Not supported')) {
        throw err;
      }
    }
  }

  // Ensure multi-tenant college_ref_id columns exist after base tables are created
  for (const tbl of ['buildings', 'users', 'students', 'allocation_cycles', 'complaints']) {
    try {
      await db.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL`);
    } catch {}
    try {
      await db.query(`UPDATE ${tbl} SET college_ref_id = 'col_sit_tumakuru' WHERE college_ref_id IS NULL AND EXISTS (SELECT 1 FROM colleges WHERE id = 'col_sit_tumakuru')`);
    } catch {}
  }

  // Migration 065 parity: Institutional student import batches, email delivery logs & activation columns
  const m065Statements = [
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMP WITH TIME ZONE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS correction_reason TEXT`,
    `ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS college_ref_id TEXT DEFAULT 'col_sit_tumakuru'`,
    `UPDATE student_profiles SET college_ref_id = 'col_sit_tumakuru' WHERE college_ref_id IS NULL`,
    `DROP INDEX IF EXISTS uq_student_profiles_pool_priority`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_student_profiles_pool_priority ON student_profiles (college_ref_id, academic_year, quota_category, assigned_priority) WHERE assigned_priority IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS student_import_batches (
      id TEXT PRIMARY KEY,
      source_filename TEXT NOT NULL,
      file_sha256 TEXT,
      college_ref_id TEXT REFERENCES colleges(id) ON DELETE SET NULL,
      total_rows INT NOT NULL DEFAULT 0,
      regular_2025_count INT NOT NULL DEFAULT 0,
      excluded_count INT NOT NULL DEFAULT 0,
      review_required_count INT NOT NULL DEFAULT 0,
      valid_count INT NOT NULL DEFAULT 0,
      duplicate_count INT NOT NULL DEFAULT 0,
      invalid_count INT NOT NULL DEFAULT 0,
      imported_count INT NOT NULL DEFAULT 0,
      skipped_existing_count INT NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PREVIEW' CHECK (status IN ('PREVIEW', 'APPROVED', 'COMPLETED', 'PARTIAL')),
      summary_json TEXT,
      uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      approved_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS student_import_rows (
      id TEXT PRIMARY KEY,
      batch_id TEXT NOT NULL REFERENCES student_import_batches(id) ON DELETE CASCADE,
      source_row INT,
      usn TEXT,
      full_name TEXT,
      generated_email TEXT,
      department_code TEXT,
      department_name TEXT,
      admission_year INT,
      academic_year INT,
      current_semester INT,
      verification_status TEXT NOT NULL,
      import_eligible BOOLEAN NOT NULL DEFAULT FALSE,
      validation_errors TEXT,
      imported_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_student_import_rows_batch ON student_import_rows (batch_id)`,
    `CREATE INDEX IF NOT EXISTS idx_student_import_rows_usn ON student_import_rows (usn)`,
    `CREATE TABLE IF NOT EXISTS email_delivery_logs (
      id TEXT PRIMARY KEY,
      recipient_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      recipient_email TEXT NOT NULL,
      student_usn TEXT,
      purpose TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('SENT', 'FAILED', 'PENDING')),
      provider_message_id TEXT,
      error_message TEXT,
      attempt_count INT NOT NULL DEFAULT 1,
      import_batch_id TEXT REFERENCES student_import_batches(id) ON DELETE SET NULL,
      sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_usn ON email_delivery_logs (student_usn)`,
    `CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_batch ON email_delivery_logs (import_batch_id)`,
    `CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status ON email_delivery_logs (status)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_users_college_id_lower ON users (LOWER(college_id))`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (LOWER(email)) WHERE email IS NOT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_students_usn_lower ON students (LOWER(usn))`,
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_students_email_lower ON students (LOWER(email))`,
  ];
  for (const stmt of m065Statements) {
    try {
      await db.query(stmt);
    } catch {
      // Gracefully ignore expression-index unsupported errors under pg-mem
    }
  }

  // Ensure exactly two predefined slots exist in device_registration_slots
  try {
    await db.query(`
      INSERT INTO device_registration_slots (slot_id, device_label, platform)
      VALUES 
        ('SLOT_01', 'Windows Laptop (Chrome/Edge)', 'WINDOWS'),
        ('SLOT_02', 'Android Phone (Chrome/Edge)', 'ANDROID'),
        ('SLOT_03', 'Windows Laptop 2 (Chrome/Edge)', 'WINDOWS')
      ON CONFLICT (slot_id) DO NOTHING;
    `);
  } catch (err) {
    // Ignore if table not yet created
  }

  // Real PostgreSQL-only triggers: Install audit immutability functions & triggers
  try {
    await db.query(`
      CREATE OR REPLACE FUNCTION trg_prevent_audit_tampering()
      RETURNS TRIGGER AS $$
      BEGIN
          RAISE EXCEPTION 'TAMPER_PROTECTION_VIOLATION: Modifications or deletions of immutable audit ledger entries are strictly forbidden.';
      END;
      $$ LANGUAGE plpgsql;
    `);

    await db.query(`DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;`);
    await db.query(`
      CREATE TRIGGER trg_audit_logs_immutable
          BEFORE UPDATE OR DELETE ON audit_logs
          FOR EACH ROW
          EXECUTE FUNCTION trg_prevent_audit_tampering();
    `);
    await db.query(`DROP TRIGGER IF EXISTS trg_audit_logs_truncate ON audit_logs;`);
    await db.query(`
      CREATE TRIGGER trg_audit_logs_truncate
          BEFORE TRUNCATE ON audit_logs
          FOR EACH STATEMENT
          EXECUTE FUNCTION trg_prevent_audit_tampering();
    `);

    await db.query(`DROP TRIGGER IF EXISTS trg_gov_action_events_immutable ON governance_action_events;`);
    await db.query(`
      CREATE TRIGGER trg_gov_action_events_immutable
          BEFORE UPDATE OR DELETE ON governance_action_events
          FOR EACH ROW
          EXECUTE FUNCTION trg_prevent_audit_tampering();
    `);
    await db.query(`DROP TRIGGER IF EXISTS trg_gov_action_events_truncate ON governance_action_events;`);
    await db.query(`
      CREATE TRIGGER trg_gov_action_events_truncate
          BEFORE TRUNCATE ON governance_action_events
          FOR EACH STATEMENT
          EXECUTE FUNCTION trg_prevent_audit_tampering();
    `);
  } catch (err: any) {
    // Gracefully ignore on pg-mem if PL/pgSQL function or trigger parsing is unsupported
    const msg = err.message || '';
    if (!msg.includes('Not supported') && !msg.includes('syntax') && !msg.includes('lexer')) {
      throw err;
    }
  }
}
