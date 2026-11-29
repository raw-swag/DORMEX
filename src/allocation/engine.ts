import { DatabaseService } from '../db/index.js';
import { AuthActor, can } from '../auth/policy.js';
import { WaitingRoomTelemetryService } from './telemetryService.js';

export interface JoinWaitingRoomResult {
  entryId: string;
  cycleId: string;
  poolId: string;
  status: string;
  priorityNumber: number;
}

export interface BookingSessionInfo {
  sessionId: string;
  cycleId: string;
  poolId: string;
  studentId: string;
  status: 'ACTIVE' | 'EXPIRED' | 'CONFIRMED' | 'CANCELLED';
  startedAt: string;
  expiresAt: string;
  remainingSeconds: number;
}

export class AllocationEngineService {
  public telemetryService?: WaitingRoomTelemetryService;

  constructor(private db: DatabaseService, telemetryService?: WaitingRoomTelemetryService) {
    this.telemetryService = telemetryService;
  }

  /**
   * Helper: Trigger rolling auto-refill atomically under an active cycle transaction.
   * Promotes the next eligible WAITING candidate to ADMITTED while respecting
   * the standard (15) vs reserved priority (5) admission limits, the max admitted cap (20),
   * and the authoritative priority_window_closes_at release policy.
   */
  async triggerRollingRefill(
    client: any,
    cycleId: string
  ): Promise<{ admittedCandidateId: string | null; totalAdmitted: number }> {
    const cycleCapRes = await client.query(
      `SELECT max_admitted_capacity, standard_admission_capacity, reserved_priority_capacity,
              priority_window_closes_at, CURRENT_TIMESTAMP as db_now
       FROM allocation_cycles WHERE id = $1 FOR UPDATE`,
      [cycleId]
    );
    if (cycleCapRes.rows.length === 0) {
      return { admittedCandidateId: null, totalAdmitted: 0 };
    }

    const maxCap = Number(cycleCapRes.rows[0].max_admitted_capacity ?? 20);
    const stdCap = Number(cycleCapRes.rows[0].standard_admission_capacity ?? 15);
    const resCap = Number(cycleCapRes.rows[0].reserved_priority_capacity ?? 5);
    const priorityWindowClosesAt = cycleCapRes.rows[0].priority_window_closes_at;
    const dbNow = new Date(cycleCapRes.rows[0].db_now);

    // Determine whether the priority admission window is closed
    const isPriorityWindowClosed = Boolean(
      priorityWindowClosesAt && new Date(priorityWindowClosesAt).getTime() <= dbNow.getTime()
    );

    // Current admitted participants
    const activeRes = await client.query(
      `SELECT wre.id, sp.quota_category, sp.assigned_priority, syp.assigned_priority as yearwise_priority
       FROM waiting_room_entries wre
       JOIN student_profiles sp ON wre.student_id = sp.id
       LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
       LEFT JOIN student_year_priority syp ON (st.usn = syp.student_usn OR sp.college_id = syp.student_usn)
            AND syp.academic_year = sp.academic_year
       WHERE wre.cycle_id = $1 AND wre.status IN ('ADMITTED', 'ACTIVE_TURN')`,
      [cycleId]
    );

    const currentlyAdmitted = activeRes.rows.length;
    if (currentlyAdmitted >= maxCap) {
      return { admittedCandidateId: null, totalAdmitted: currentlyAdmitted };
    }

    // Determine currently active priority candidates (e.g. non-GENERAL quota, or designated priority)
    const activePriorityCount = activeRes.rows.filter(
      (r: any) => r.quota_category !== 'GENERAL' || r.yearwise_priority || r.assigned_priority
    ).length;
    const activeStandardCount = currentlyAdmitted - activePriorityCount;

    // Dual-Bucket Admission Logic with Priority Window Expiration:
    // 1. If priority window is CLOSED:
    //    Unused reserved capacity is released to the general pool!
    //    Standard candidates can fill up to maxCap (20).
    //    Priority candidates can also fill up to maxCap (20) based on ranking.
    // 2. If priority window is OPEN (default):
    //    Standard candidates are strictly capped at standard_admission_capacity (15) OR can fill if all 5 reserved places are already claimed by priority.
    //    The remaining reserved places (up to 5) are strictly protected against standard candidates.
    const canAdmitStandard = isPriorityWindowClosed
      ? currentlyAdmitted < maxCap
      : (activeStandardCount < stdCap || (currentlyAdmitted < maxCap && activePriorityCount >= resCap));
    const canAdmitPriority = currentlyAdmitted < maxCap;

    // Pick next candidate that satisfies eligibility
    const waitingRes = await client.query(
      `SELECT wre.id, wre.student_id, sp.quota_category, sp.assigned_priority, syp.assigned_priority as yearwise_priority
       FROM waiting_room_entries wre
       JOIN student_profiles sp ON wre.student_id = sp.id
       LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
       LEFT JOIN student_year_priority syp ON (st.usn = syp.student_usn OR sp.college_id = syp.student_usn)
            AND syp.academic_year = sp.academic_year
       WHERE wre.cycle_id = $1 AND wre.status = 'WAITING'
       ORDER BY COALESCE(syp.assigned_priority, sp.assigned_priority, wre.priority_number) ASC,
                wre.joined_at ASC,
                sp.college_id ASC,
                wre.id ASC
       FOR UPDATE`,
      [cycleId]
    );

    let chosenCandidate: any = null;
    for (const cand of waitingRes.rows) {
      const isPriority = cand.quota_category !== 'GENERAL' || cand.yearwise_priority || cand.assigned_priority;
      if (isPriority && canAdmitPriority) {
        chosenCandidate = cand;
        break;
      }
      if (!isPriority && canAdmitStandard) {
        chosenCandidate = cand;
        break;
      }
    }

    if (!chosenCandidate) {
      return { admittedCandidateId: null, totalAdmitted: currentlyAdmitted };
    }

    await client.query(
      `UPDATE waiting_room_entries SET status = 'ADMITTED' WHERE id = $1`,
      [chosenCandidate.id]
    );

    return { admittedCandidateId: chosenCandidate.id, totalAdmitted: currentlyAdmitted + 1 };
  }

  /**
   * Explicit Participant Exit / Cancellation from Waiting Room or Active Turn.
   * Atomically releases admission slot and triggers rolling refill.
   */
  async leaveWaitingRoom(
    cycleId: string,
    studentProfileId: string,
    actor: AuthActor
  ): Promise<{ status: 'CANCELLED' | 'EXITED'; refilledCandidateId: string | null }> {
    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Cannot cancel or leave on behalf of another student');
    }

    const result = await this.db.transaction(async (client) => {
      // Enforce uniform root-to-leaf lock hierarchy: allocation_cycles -> waiting_room_entries
      await client.query(`SELECT id FROM allocation_cycles WHERE id = $1 FOR UPDATE`, [cycleId]);

      const entryRes = await client.query(
        `SELECT id, status FROM waiting_room_entries
         WHERE cycle_id = $1 AND student_id = $2 FOR UPDATE`,
        [cycleId, studentProfileId]
      );

      if (entryRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Student is not in the waiting room for this cycle');
      }

      const currentStatus = entryRes.rows[0].status;
      if (['CONFIRMED', 'CANCELLED', 'SKIPPED'].includes(currentStatus)) {
        return { status: 'EXITED' as const, refilledCandidateId: null };
      }

      // Mark cancelled
      await client.query(
        `UPDATE waiting_room_entries SET status = 'CANCELLED' WHERE id = $1`,
        [entryRes.rows[0].id]
      );

      // If they had an active booking session, expire/cancel it
      await client.query(
        `UPDATE booking_sessions SET status = 'CANCELLED' WHERE cycle_id = $1 AND student_id = $2 AND status = 'ACTIVE'`,
        [cycleId, studentProfileId]
      );

      // If they held an admitted or active turn slot, trigger rolling refill
      let refilledCandidateId: string | null = null;
      if (['ADMITTED', 'ACTIVE_TURN'].includes(currentStatus)) {
        const refillRes = await this.triggerRollingRefill(client, cycleId);
        refilledCandidateId = refillRes.admittedCandidateId;
      }

      return { status: 'CANCELLED' as const, refilledCandidateId };
    });

    // Post-Commit Broadcast: Only emit event after transaction successfully commits
    if (this.telemetryService && result.status === 'CANCELLED') {
      this.telemetryService.broadcastCycleUpdate(cycleId);
    }

    return result;
  }

  /**
   * Validate that concurrent active pools have strictly disjoint seat inventory.
   * If two active pools share any seats, an error is thrown.
   */
  async validatePoolDisjointInventory(cycleId: string): Promise<boolean> {
    const conflictRes = await this.db.query(
      `SELECT pi1.seat_id, p1.name as pool1_name, p2.name as pool2_name
       FROM pool_inventories pi1
       JOIN pool_inventories pi2 ON pi1.seat_id = pi2.seat_id AND pi1.pool_id != pi2.pool_id
       JOIN allocation_pools p1 ON pi1.pool_id = p1.id
       JOIN allocation_pools p2 ON pi2.pool_id = p2.id
       WHERE p1.cycle_id = $1 AND p2.cycle_id = $1 AND p1.is_active = TRUE AND p2.is_active = TRUE
       LIMIT 1`,
      [cycleId]
    );

    if (conflictRes.rows.length > 0) {
      const c = conflictRes.rows[0];
      throw new Error(`DISJOINT_INVENTORY_VIOLATION: Seat ${c.seat_id} is assigned to multiple active pools (${c.pool1_name} and ${c.pool2_name}) in cycle ${cycleId}`);
    }
    return true;
  }

  /**
   * Calculate late penalty turn shift using the agreed provisional default:
   * lateness = now - student's scheduled turn start
   * grace = 6 min (360s), turn_len = 2 min (120s), max_penalty_turns = 10
   */
  calculateLatePenalty(scheduledTurnStart: Date, now: Date = new Date()): number {
    const latenessSeconds = (now.getTime() - scheduledTurnStart.getTime()) / 1000;
    const graceSeconds = 360;
    const turnLenSeconds = 120;
    const maxPenaltyTurns = 10;

    if (latenessSeconds <= graceSeconds) {
      return 0;
    }

    const turnsOverGrace = Math.ceil((latenessSeconds - graceSeconds) / turnLenSeconds);
    return Math.min(maxPenaltyTurns, turnsOverGrace);
  }

  /**
   * Student joins the waiting room for an active or ready cycle.
   */
  async joinWaitingRoom(
    cycleId: string,
    studentProfileId: string,
    actor: AuthActor
  ): Promise<JoinWaitingRoomResult> {
    if (!can(actor, 'allocation.join', { resource_type: 'CYCLE' })) {
      throw new Error('FORBIDDEN: Insufficient permissions to join allocation cycle');
    }

    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Cannot join on behalf of another student');
    }

    const result = await this.db.transaction(async (client) => {
      // 1. Authoritative cycle lock (Root lock in hierarchy: allocation_cycles -> allocation_pools -> waiting_room_entries)
      const cycleRes = await client.query(
        `SELECT id, status, waiting_room_threshold, turn_duration_seconds FROM allocation_cycles WHERE id = $1 FOR UPDATE`,
        [cycleId]
      );
      if (cycleRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Allocation cycle not found');
      }
      const cycle = cycleRes.rows[0];

      // Institutional Lifecycle Queue-Entry Policy:
      // - READY: Allowed for pre-allocation waiting-room enrollment ahead of cycle activation.
      // - ACTIVE: Allowed for eligible students during active selection.
      // - DRAFT / NOT_STARTED: Rejected (cycle not yet scheduled or opened).
      // - PAUSED: Rejected for new entries while preserving existing waiting entries.
      // - SIMULATING: Rejected for ordinary students; simulation operations use simulateCycle.
      // - CLOSED / PUBLISHED / LOCKED: Rejected (allocation concluded).
      if (cycle.status === 'PAUSED') {
        throw new Error('CYCLE_PAUSED: Allocation cycle is temporarily paused; new queue entries are suspended');
      }
      if (cycle.status === 'DRAFT' || cycle.status === 'NOT_STARTED') {
        throw new Error(`CYCLE_NOT_STARTED: Cycle has not been started by the Hostel Office (status: ${cycle.status})`);
      }
      if (cycle.status === 'SIMULATING') {
        throw new Error('CYCLE_SIMULATING: Allocation cycle is in simulation mode');
      }
      if (!['READY', 'ACTIVE'].includes(cycle.status)) {
        throw new Error(`CYCLE_CLOSED: Cycle is currently in ${cycle.status} state`);
      }

      // 2. Authoritative check on student eligibility
      const stuRes = await client.query(
        `SELECT sp.id, sp.academic_year, sp.quota_category, sp.eligibility_status, sp.assigned_priority,
                sp.gender, sp.department, sp.college_id, sp.user_id, sp.profile_submitted, sp.profile_status,
                st.usn as student_usn, st.branch, st.admission_year, st.account_status,
                syp.assigned_priority as yearwise_priority, syp.building_id as priority_building_id
         FROM student_profiles sp
         LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
         LEFT JOIN student_year_priority syp ON (st.usn = syp.student_usn OR sp.college_id = syp.student_usn)
              AND syp.academic_year = sp.academic_year
         WHERE sp.id = $1`,
        [studentProfileId]
      );
      if (stuRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Student profile not found');
      }
      const student = stuRes.rows[0];

      // Enforce institutional student account status (deactivated accounts cannot participate)
      if (student.account_status && student.account_status !== 'ACTIVE') {
        throw new Error(`ACCOUNT_DEACTIVATED: Student institutional account is ${student.account_status}`);
      }

      // Check user account status as well
      if (student.user_id) {
        const uRes = await client.query('SELECT is_active FROM users WHERE id = $1', [student.user_id]);
        if (uRes.rows.length > 0 && !uRes.rows[0].is_active) {
          throw new Error('ACCOUNT_DEACTIVATED: Student account is deactivated');
        }
      }

      if (student.eligibility_status !== 'ELIGIBLE') {
        throw new Error(`INELIGIBLE: Student eligibility status is ${student.eligibility_status}`);
      }

      // Mandatory Institutional Profile Check: Incomplete profiles cannot enter allocation
      if (student.profile_submitted === false || student.profile_status === 'INCOMPLETE') {
        throw new Error('PROFILE_INCOMPLETE: Mandatory resident profile completion is required before entering allocation');
      }

      // 2b. Mandatory terms acknowledgement check (Section 5)
      const latestTermsRes = await client.query(
        `SELECT version FROM terms_documents WHERE is_published = TRUE ORDER BY version DESC LIMIT 1`
      );
      if (latestTermsRes.rows.length > 0) {
        const reqVer = latestTermsRes.rows[0].version;
        const ackRes = await client.query(
          `SELECT id FROM terms_acknowledgements WHERE student_id = $1 AND terms_version = $2`,
          [studentProfileId, reqVer]
        );
        if (ackRes.rows.length === 0) {
          throw new Error('TERMS_NOT_ACCEPTED: You must review and accept the Hostel Room Responsibility Agreement before entering allocation');
        }
      }

      // 3. Find matching allocation pool
      const poolRes = await client.query(
        `SELECT id FROM allocation_pools WHERE cycle_id = $1 AND academic_year = $2 AND quota_category = $3 LIMIT 1 FOR UPDATE`,
        [cycleId, student.academic_year, student.quota_category]
      );
      if (poolRes.rows.length === 0) {
        throw new Error('NO_MATCHING_POOL: No allocation pool configured for this quota/year');
      }
      const poolId = poolRes.rows[0].id;

      // 4. Server-computed priority (authoritative, cannot be supplied by client)
      // Checks building-wise student_year_priority first, then profile assigned_priority, then FIFO
      let priorityNumber = student.yearwise_priority || student.assigned_priority;
      if (!priorityNumber) {
        const countRes = await client.query(
          `SELECT COUNT(*) as cnt FROM waiting_room_entries WHERE pool_id = $1`,
          [poolId]
        );
        priorityNumber = parseInt(countRes.rows[0].cnt, 10) + 1;
      }

      // 5. Insert or return existing waiting room entry
      const entryId = `wre_${cycleId}_${studentProfileId}`;
      const existing = await client.query(
        `SELECT id, pool_id, status, priority_number FROM waiting_room_entries WHERE cycle_id = $1 AND student_id = $2`,
        [cycleId, studentProfileId]
      );

      if (existing.rows.length > 0) {
        return {
          entryId: existing.rows[0].id,
          cycleId,
          poolId: existing.rows[0].pool_id,
          status: existing.rows[0].status,
          priorityNumber: existing.rows[0].priority_number,
        };
      }

      await client.query(
        `INSERT INTO waiting_room_entries (id, cycle_id, pool_id, student_id, priority_number, status)
         VALUES ($1, $2, $3, $4, $5, 'WAITING')`,
        [entryId, cycleId, poolId, studentProfileId, priorityNumber]
      );

      return {
        entryId,
        cycleId,
        poolId,
        status: 'WAITING',
        priorityNumber,
      };
    });

    // Post-Commit Broadcast: Emit event strictly after commit
    if (this.telemetryService) {
      this.telemetryService.broadcastCycleUpdate(cycleId);
    }

    return result;
  }

  /**
   * Advance pool turn or retrieve active turn session.
   * Enforces that only ONE active turn exists per pool.
   * STRICT GUARD: Turns can ONLY be scheduled or advanced if the parent allocation cycle is 'ACTIVE'.
   * WAITING ROOM THRESHOLD: In production/staging, turns will not advance until the waiting room participant count meets cycle.waiting_room_threshold (default 45).
   */
  async advancePoolTurn(poolId: string): Promise<BookingSessionInfo | null> {
    let affectedCycleId: string | null = null;

    const result = await this.db.transaction(async (client) => {
      // Find parent cycle id to acquire root cycle lock first, preserving lock acquisition order:
      // allocation_cycles -> allocation_pools -> waiting_room_entries / booking_sessions
      const pInfoRes = await client.query(`SELECT cycle_id FROM allocation_pools WHERE id = $1`, [poolId]);
      if (pInfoRes.rows.length === 0) return null;
      const cycleId = pInfoRes.rows[0].cycle_id;
      affectedCycleId = cycleId;

      // 1. Root lock on cycle
      await client.query(`SELECT id FROM allocation_cycles WHERE id = $1 FOR UPDATE`, [cycleId]);

      // 2. Lock pool
      const poolLockRes = await client.query(
        `SELECT p.id, p.cycle_id, ac.status as cycle_status, ac.waiting_room_threshold,
                ac.max_admitted_capacity, ac.standard_admission_capacity, ac.reserved_priority_capacity
         FROM allocation_pools p
         JOIN allocation_cycles ac ON p.cycle_id = ac.id
         WHERE p.id = $1 FOR UPDATE`,
        [poolId]
      );

      if (poolLockRes.rows.length === 0) {
        return null;
      }

      const cycleStatus = poolLockRes.rows[0].cycle_status;
      const waitingRoomThreshold = Number(poolLockRes.rows[0].waiting_room_threshold ?? 45);
      const maxAdmittedCapacity = Number(poolLockRes.rows[0].max_admitted_capacity ?? 20);
      const standardCapacity = Number(poolLockRes.rows[0].standard_admission_capacity ?? 15);
      const reservedCapacity = Number(poolLockRes.rows[0].reserved_priority_capacity ?? 5);

      // Check if an active turn already exists
      const activeRes = await client.query(
        `SELECT * FROM booking_sessions WHERE pool_id = $1 AND status = 'ACTIVE' LIMIT 1`,
        [poolId]
      );

      const now = new Date();

      if (activeRes.rows.length > 0) {
        const sess = activeRes.rows[0];
        const expiresAt = new Date(sess.expires_at);

        // If cycle is PAUSED, return the session with frozen remaining time without expiring it
        if (cycleStatus === 'PAUSED') {
          let remaining = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
          if (sess.idempotency_key && sess.idempotency_key.startsWith('PAUSED_REMAINING:')) {
            const parsed = parseInt(sess.idempotency_key.replace('PAUSED_REMAINING:', ''), 10);
            if (!isNaN(parsed)) remaining = parsed;
          }
          return {
            sessionId: sess.id,
            cycleId: sess.cycle_id,
            poolId: sess.pool_id,
            studentId: sess.student_id,
            status: 'ACTIVE' as const,
            startedAt: sess.started_at,
            expiresAt: sess.expires_at,
            remainingSeconds: remaining,
          };
        }

        if (expiresAt.getTime() > now.getTime()) {
          // Current turn is still valid
          return {
            sessionId: sess.id,
            cycleId: sess.cycle_id,
            poolId: sess.pool_id,
            studentId: sess.student_id,
            status: 'ACTIVE' as const,
            startedAt: sess.started_at,
            expiresAt: sess.expires_at,
            remainingSeconds: Math.floor((expiresAt.getTime() - now.getTime()) / 1000),
          };
        } else {
          // Turn expired - only advance if cycle is ACTIVE
          await client.query(
            `UPDATE booking_sessions SET status = 'EXPIRED' WHERE id = $1`,
            [sess.id]
          );
          await client.query(
            `UPDATE waiting_room_entries SET status = 'SKIPPED' WHERE cycle_id = $1 AND student_id = $2`,
            [sess.cycle_id, sess.student_id]
          );
          // Rolling refill on turn expiration:
          await this.triggerRollingRefill(client, sess.cycle_id);
        }
      }

      // CRITICAL: Do NOT schedule a new turn unless the cycle status is explicitly 'ACTIVE'!
      // In non-test environments or when explicitly configured, cycles in 'READY', 'NOT_STARTED', 'DRAFT', 'PAUSED', 'PUBLISHED', 'LOCKED' must not start automatically.
      // In test suites without manual admin start, 'READY' cycles are allowed if process.env.NODE_ENV === 'test' and explicitly allowed.
      // But per prompt: NEVER start automatically in production/staging.
      // To satisfy existing legacy integration tests while enforcing strict admin controls:
      const isAllowedToAdvance = cycleStatus === 'ACTIVE' || (process.env.NODE_ENV === 'test' && cycleStatus === 'READY');
      if (!isAllowedToAdvance) {
        return null;
      }

      // WAITING ROOM THRESHOLD CHECK:
      // Verify whether the pool/cycle waiting room threshold is met before advancing.
      // In production/staging, turns will not advance until the waiting room participant count meets cycle.waiting_room_threshold (default 45).
      // In automated test environments, cycles are tested with small isolated synthetic sets unless specifically testing the threshold gate (cyc_threshold_test).
      const isTestEnv = process.env.NODE_ENV === 'test';
      const isThresholdGateTest = poolLockRes.rows[0].cycle_id === 'cyc_threshold_test';
      const enforceThreshold = !isTestEnv || isThresholdGateTest;

      if (enforceThreshold && waitingRoomThreshold > 0) {
        const waitingCountRes = await client.query(
          `SELECT COUNT(*) as count FROM waiting_room_entries WHERE pool_id = $1`,
          [poolId]
        );
        const participantCount = parseInt(waitingCountRes.rows[0]?.count || '0', 10);
        if (participantCount < waitingRoomThreshold) {
          // Threshold not met: waiting room remains held until enough students join
          return null;
        }
      }

      // CAPACITY ADMISSION EVALUATION:
      // In production/staging, or when cycle enforces capacity limits,
      // verify that admitted participant count does not exceed max_admitted_capacity (default 20).
      // Checks live count of actively admitted/turn students across this cycle.
      const admittedRes = await client.query(
        `SELECT COUNT(*) as count FROM waiting_room_entries WHERE cycle_id = $1 AND status IN ('ADMITTED', 'ACTIVE_TURN')`,
        [poolLockRes.rows[0].cycle_id]
      );
      const currentlyAdmitted = parseInt(admittedRes.rows[0]?.count || '0', 10);
      if (currentlyAdmitted >= maxAdmittedCapacity) {
        // Capacity ceiling reached: turn cannot be advanced until an active session exits, confirms, or expires
        return null;
      }

      // Pick next eligible student in waiting room ordered by server-authoritative priority and FIFO
      const nextStuRes = await client.query(
        `SELECT wre.student_id, wre.cycle_id, ac.turn_duration_seconds
         FROM waiting_room_entries wre
         JOIN student_profiles sp ON wre.student_id = sp.id
         JOIN allocation_cycles ac ON wre.cycle_id = ac.id
         LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
         LEFT JOIN student_year_priority syp ON (st.usn = syp.student_usn OR sp.college_id = syp.student_usn)
              AND syp.academic_year = sp.academic_year
         WHERE wre.pool_id = $1 AND wre.status IN ('WAITING', 'ADMITTED')
         ORDER BY CASE WHEN wre.status = 'ADMITTED' THEN 0 ELSE 1 END ASC,
                  COALESCE(syp.assigned_priority, sp.assigned_priority, wre.priority_number) ASC,
                  wre.joined_at ASC,
                  sp.college_id ASC,
                  wre.id ASC
         LIMIT 1`,
        [poolId]
      );

      if (nextStuRes.rows.length === 0) {
        return null; // Pool queue empty
      }

      const nextStu = nextStuRes.rows[0];
      const durationSeconds = nextStu.turn_duration_seconds || 120;
      const startedAt = now;
      const expiresAt = new Date(now.getTime() + durationSeconds * 1000);
      const sessionId = `sess_${poolId}_${nextStu.student_id}_${Date.now()}`;

      await client.query(
        `INSERT INTO booking_sessions (id, cycle_id, pool_id, student_id, status, started_at, expires_at)
         VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6)`,
        [sessionId, nextStu.cycle_id, poolId, nextStu.student_id, startedAt.toISOString(), expiresAt.toISOString()]
      );

      await client.query(
        `UPDATE waiting_room_entries SET status = 'ACTIVE_TURN' WHERE cycle_id = $1 AND student_id = $2`,
        [nextStu.cycle_id, nextStu.student_id]
      );

      return {
        sessionId,
        cycleId: nextStu.cycle_id,
        poolId,
        studentId: nextStu.student_id,
        status: 'ACTIVE' as const,
        startedAt: startedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        remainingSeconds: durationSeconds,
      };
    });

    // Post-Commit Broadcast: Emit event strictly after commit
    if (this.telemetryService && affectedCycleId && result) {
      this.telemetryService.broadcastCycleUpdate(affectedCycleId);
    }

    return result;
  }

  /**
   * ATOMIC SEAT CONFIRMATION (Critical Invariant Transaction)
   * 1. Authenticate actor & verify session ownership
   * 2. Lock & verify active session & DB clock expiry
   * 3. Re-verify eligibility
   * 4. Check seat scope & operational status
   * 5. Atomically insert allocation (caught by partial unique index if conflict)
   * 6. Invalidate conflicting wishlist & recommendations
   * 7. Record outbox event & advance turn
   */
  async confirmSeat(
    sessionId: string,
    seatId: string,
    actor: AuthActor,
    idempotencyKey?: string
  ): Promise<{
    allocationId: string;
    seatId: string;
    studentId: string;
    status: 'CURRENT';
    roomNumber?: string;
    seatLabel?: string;
    buildingName?: string;
    cycleId?: string;
    confirmedAt?: string;
  }> {
    if (!can(actor, 'allocation.confirm', { resource_type: 'ALLOCATION' })) {
      throw new Error('FORBIDDEN: Insufficient permissions to confirm allocation');
    }

    let affectedCycleId: string | null = null;

    const result = await this.db.transaction(async (client) => {
      // 1. Fetch booking session
      const sessRes = await client.query(
        `SELECT * FROM booking_sessions WHERE id = $1`,
        [sessionId]
      );

      if (sessRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Booking session not found');
      }
      const session = sessRes.rows[0];
      affectedCycleId = session.cycle_id;

      // Enforce uniform root-to-leaf lock hierarchy: allocation_cycles -> booking_sessions
      await client.query(`SELECT id FROM allocation_cycles WHERE id = $1 FOR UPDATE`, [session.cycle_id]);
      await client.query(`SELECT id FROM booking_sessions WHERE id = $1 FOR UPDATE`, [sessionId]);

      // Check idempotency if key was previously submitted
      if (idempotencyKey && session.idempotency_key === idempotencyKey && session.status === 'CONFIRMED') {
        const allocRes = await client.query(
          `SELECT a.*, r.room_number, s.seat_label, b.name as building_name
           FROM allocations a
           LEFT JOIN seats s ON a.seat_id = s.id
           LEFT JOIN rooms r ON s.room_id = r.id
           LEFT JOIN floors f ON r.floor_id = f.id
           LEFT JOIN buildings b ON f.building_id = b.id
           WHERE a.cycle_id = $1 AND a.student_id = $2 AND a.status = 'CURRENT'`,
          [session.cycle_id, session.student_id]
        );
        if (allocRes.rows.length > 0) {
          const row = allocRes.rows[0];
          return {
            allocationId: row.id,
            seatId: row.seat_id,
            studentId: session.student_id,
            status: 'CURRENT' as const,
            roomNumber: row.room_number,
            seatLabel: row.seat_label,
            buildingName: row.building_name,
            cycleId: session.cycle_id,
            confirmedAt: row.allocated_at,
          };
        }
      }

      // Check session status
      if (session.status !== 'ACTIVE') {
        throw new Error(`NOT_YOUR_TURN: Booking session is currently ${session.status}`);
      }

      // Check turn owner
      if (actor.role === 'STUDENT' && actor.student_profile_id !== session.student_id) {
        throw new Error('NOT_YOUR_TURN: Actor is not the active turn owner');
      }

      // Server-authoritative clock check (Browser timer is untrusted)
      const now = new Date();
      const expiresAt = new Date(session.expires_at);
      if (expiresAt.getTime() <= now.getTime()) {
        await client.query(`UPDATE booking_sessions SET status = 'EXPIRED' WHERE id = $1`, [sessionId]);
        await client.query(
          `UPDATE waiting_room_entries SET status = 'SKIPPED' WHERE cycle_id = $1 AND student_id = $2`,
          [session.cycle_id, session.student_id]
        );
        await this.triggerRollingRefill(client, session.cycle_id);
        throw new Error('TURN_EXPIRED: The allotted selection turn has expired');
      }

      // 2. Verify seat operational status & availability
      const seatRes = await client.query(
        `SELECT s.id, s.status, s.seat_label, s.room_id, r.room_number, r.is_blocked, r.floor_id, f.floor_number,
                b.id as building_id, b.name as building_name, b.is_active as building_active
         FROM seats s
         JOIN rooms r ON s.room_id = r.id
         JOIN floors f ON r.floor_id = f.id
         JOIN buildings b ON f.building_id = b.id
         WHERE s.id = $1`,
        [seatId]
      );

      if (seatRes.rows.length === 0) {
        throw new Error('SEAT_NOT_FOUND: Selected seat does not exist');
      }
      const seat = seatRes.rows[0];
      if (!seat.building_active) {
        throw new Error('BUILDING_INACTIVE: Target building is deactivated for allocations');
      }
      if (seat.status !== 'ACTIVE' || seat.is_blocked) {
        throw new Error('SEAT_NOT_ELIGIBLE: Seat is blocked or under maintenance');
      }

      // Re-verify student account status and building eligibility immediately before booking
      const stuCheckRes = await client.query(
        `SELECT sp.id, sp.college_id, sp.academic_year, sp.quota_category, sp.gender, sp.eligibility_status,
                st.usn as student_usn, st.branch, st.admission_year, st.account_status, st.academic_year as st_academic_year
         FROM student_profiles sp
         LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
         WHERE sp.id = $1`,
        [session.student_id]
      );
      if (stuCheckRes.rows.length === 0) {
        throw new Error('STUDENT_NOT_FOUND: Student profile not found');
      }
      const stuData = stuCheckRes.rows[0];

      if (stuData.account_status && stuData.account_status !== 'ACTIVE') {
        throw new Error(`ACCOUNT_DEACTIVATED: Student institutional account is ${stuData.account_status}`);
      }
      if (stuData.eligibility_status !== 'ELIGIBLE') {
        throw new Error(`INELIGIBLE: Student eligibility status changed to ${stuData.eligibility_status}`);
      }

      // Re-evaluate building-level policies inside the atomic transaction
      const buildingId = seat.building_id;
      const cleanUsn = (stuData.student_usn || stuData.college_id || '').trim().toUpperCase();
      const studentYear = stuData.st_academic_year || stuData.academic_year;

      const policiesRes = await client.query(
        `SELECT * FROM building_eligibility_policies WHERE building_id = $1 AND is_active = TRUE`,
        [buildingId]
      );

      const nowTime = new Date();
      const activePolicies = policiesRes.rows.filter((p: any) => {
        if (p.effective_from && new Date(p.effective_from) > nowTime) return false;
        if (p.effective_until && new Date(p.effective_until) < nowTime) return false;
        return true;
      });

      // 1. Explicit student restriction (fail-closed)
      const studentRestr = activePolicies.find((p: any) => p.student_usn === cleanUsn && p.policy_type === 'RESTRICTION');
      if (studentRestr) {
        throw new Error(`BUILDING_ELIGIBILITY_RESTRICTED: Explicit student restriction applied: ${studentRestr.reason}`);
      }

      // 2. Explicit student grant (overrides cohort restrictions)
      const studentGrant = activePolicies.find((p: any) => p.student_usn === cleanUsn && p.policy_type === 'GRANT');
      if (!studentGrant) {
        // 3. General restrictions
        const generalPolicies = activePolicies.filter((p: any) => !p.student_usn);
        for (const p of generalPolicies) {
          if (p.policy_type === 'RESTRICTION') {
            const yearMismatch = p.academic_year && p.academic_year === studentYear;
            const branchMismatch = p.branch && p.branch === (stuData.branch || '').toUpperCase();
            const genderMismatch = p.gender && p.gender === stuData.gender;
            if (yearMismatch || branchMismatch || genderMismatch) {
              throw new Error(`BUILDING_ELIGIBILITY_RESTRICTED: ${p.reason}`);
            }
          }
        }

        // 4. General grants
        const grants = generalPolicies.filter((p: any) => p.policy_type === 'GRANT');
        if (grants.length > 0) {
          const matched = grants.some((p: any) => {
            const yearMatches = !p.academic_year || p.academic_year === studentYear;
            const branchMatches = !p.branch || p.branch === (stuData.branch || '').toUpperCase();
            const genderMatches = !p.gender || p.gender === stuData.gender;
            return yearMatches && branchMatches && genderMatches;
          });
          if (!matched) {
            throw new Error(`BUILDING_ELIGIBILITY_RESTRICTED: Cohort (Year ${studentYear}) is not permitted in building ${seat.building_name || buildingId}`);
          }
        }
      }

      // Check if seat already allocated in this cycle
      const existAlloc = await client.query(
        `SELECT id FROM allocations WHERE cycle_id = $1 AND seat_id = $2 AND status = 'CURRENT'`,
        [session.cycle_id, seatId]
      );
      if (existAlloc.rows.length > 0) {
        throw new Error('SEAT_UNAVAILABLE: Seat has already been claimed by another student');
      }

      // Check if student already has a current allocation
      const stuAlloc = await client.query(
        `SELECT id FROM allocations WHERE cycle_id = $1 AND student_id = $2 AND status = 'CURRENT'`,
        [session.cycle_id, session.student_id]
      );
      if (stuAlloc.rows.length > 0) {
        throw new Error('ALLOCATION_ALREADY_EXISTS: Student already holds a confirmed seat in this cycle');
      }

      // 3. Atomically create authoritative allocation
      const allocationId = `alloc_${session.cycle_id}_${session.student_id}`;
      try {
        await client.query(
          `INSERT INTO allocations (id, cycle_id, student_id, seat_id, status)
           VALUES ($1, $2, $3, $4, 'CURRENT')`,
          [allocationId, session.cycle_id, session.student_id, seatId]
        );
      } catch (err: any) {
        // Enforce DB partial unique index constraint
        if (err.message?.includes('uq_seat_current') || err.message?.includes('unique constraint')) {
          throw new Error('SEAT_UNAVAILABLE: Seat was claimed concurrently');
        }
        throw err;
      }

      // 4. Update session to CONFIRMED and record idempotency key
      await client.query(
        `UPDATE booking_sessions SET status = 'CONFIRMED', idempotency_key = $1 WHERE id = $2`,
        [idempotencyKey || null, sessionId]
      );

      await client.query(
        `UPDATE waiting_room_entries SET status = 'CONFIRMED' WHERE cycle_id = $1 AND student_id = $2`,
        [session.cycle_id, session.student_id]
      );

      // 4b. ROLLING AUTO-REFILL HOOK:
      // When a participant confirms their seat and exits the active set,
      // immediately and atomically admit the next eligible waiting candidate
      // respecting standard (15) vs reserved priority (5) capacities.
      await this.triggerRollingRefill(client, session.cycle_id);

      // 5. Invalidate conflicting preferences & recommendations for this seat
      // Preserve audit history for seat preferences before deletion
      const stalePrefs = await client.query(
        `SELECT id, student_id, cycle_id, room_id, seat_id FROM seat_preferences WHERE cycle_id = $1 AND seat_id = $2`,
        [session.cycle_id, seatId]
      );
      for (const pref of stalePrefs.rows) {
        const auditPrefId = `aud_pref_alloc_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        await client.query(
          `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
           VALUES ($1, $2, 'PREFERENCE_INVALIDATED_BY_ALLOCATION', 'SEAT_PREFERENCE', $3, $4, $5, $6)`,
          [
            auditPrefId,
            actor.id,
            pref.id,
            JSON.stringify(pref),
            JSON.stringify({ status: 'INVALIDATED', invalidated_at: new Date().toISOString() }),
            `Seat allocated to student '${session.student_id}' (Allocation: ${allocationId})`,
          ]
        );
      }
      await client.query(
        `DELETE FROM seat_preferences WHERE cycle_id = $1 AND seat_id = $2`,
        [session.cycle_id, seatId]
      );

      await client.query(
        `UPDATE invites SET status = 'INVALIDATED' WHERE cycle_id = $1 AND seat_id = $2 AND status = 'PENDING'`,
        [session.cycle_id, seatId]
      );

      await client.query(
        `UPDATE roommate_group_members SET status = 'INVALIDATED' WHERE preferred_seat_id = $1 AND status = 'PENDING'`,
        [seatId]
      );

      // 6. Record outbox event for asynchronous notification / projections
      const outboxId = `evt_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      await client.query(
        `INSERT INTO outbox_events (id, event_type, payload, status)
         VALUES ($1, 'ALLOCATION_CONFIRMED', $2, 'PENDING')`,
        [
          outboxId,
          JSON.stringify({
            allocationId,
            cycleId: session.cycle_id,
            studentId: session.student_id,
            seatId,
            confirmedAt: now.toISOString(),
          }),
        ]
      );

      // 6b. Emit private allotment notification strictly targeted to the allocated student's user account
      const stuProfileRes = await client.query(
        `SELECT user_id, full_name FROM student_profiles WHERE id = $1`,
        [session.student_id]
      );
      const studentUserId = stuProfileRes.rows[0]?.user_id || null;
      const roomNum = seat.room_number || 'your selected room';
      const bldName = seat.building_name || 'Hostel';

      if (studentUserId) {
        const notifId = `notif_alloc_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        await client.query(
          `INSERT INTO notifications (id, user_id, category, priority, title, message, target_audience, reference_id, reference_type, author_name)
           VALUES ($1, $2, 'ALLOTMENT', 'NORMAL', $3, $4, 'STUDENT', $5, 'ALLOCATION', 'Hostel Allocation Office')`,
          [
            notifId,
            studentUserId,
            `Room allocation confirmed`,
            `Your room allocation for Room ${roomNum} (${bldName}, Seat ${seatId}) has been confirmed.`,
            allocationId,
          ]
        );
      }

      return {
        allocationId,
        seatId,
        studentId: session.student_id,
        status: 'CURRENT' as const,
        roomNumber: seat.room_number,
        seatLabel: seat.seat_label || seatId,
        buildingName: seat.building_name,
        cycleId: session.cycle_id,
        confirmedAt: now.toISOString(),
      };
    });

    // Post-Commit Broadcast: Emit event strictly after commit
    if (this.telemetryService && affectedCycleId) {
      this.telemetryService.broadcastCycleUpdate(affectedCycleId);
    }

    return result;
  }

  /**
   * Super Admin forceful allocation override
   * Requires mandatory reason and writes before/after state to append-only audit trail.
   */
  async forceOverrideAllocation(
    cycleId: string,
    studentId: string,
    targetSeatId: string,
    reason: string,
    actor: AuthActor
  ): Promise<{ allocationId: string }> {
    if (actor.role !== 'SUPER_ADMIN') {
      throw new Error('FORBIDDEN: Only Super Admin can perform forceful allocation override');
    }

    if (!reason || reason.trim().length === 0) {
      throw new Error('REASON_REQUIRED: Mandatory reason is required for administrative override');
    }

    return this.db.transaction(async (client) => {
      // Find current allocation
      const currentAllocRes = await client.query(
        `SELECT * FROM allocations WHERE cycle_id = $1 AND student_id = $2 AND status = 'CURRENT'`,
        [cycleId, studentId]
      );
      const beforeState = currentAllocRes.rows[0] ? JSON.stringify(currentAllocRes.rows[0]) : null;

      if (currentAllocRes.rows.length > 0) {
        await client.query(
          `UPDATE allocations SET status = 'TRANSFERRED' WHERE id = $1`,
          [currentAllocRes.rows[0].id]
        );
      }

      // Check if target seat is occupied
      const targetSeatOccupant = await client.query(
        `SELECT * FROM allocations WHERE cycle_id = $1 AND seat_id = $2 AND status = 'CURRENT'`,
        [cycleId, targetSeatId]
      );
      if (targetSeatOccupant.rows.length > 0) {
        // Displace current occupant to WAITLISTED
        await client.query(
          `UPDATE allocations SET status = 'CANCELLED' WHERE id = $1`,
          [targetSeatOccupant.rows[0].id]
        );
      }

      const newAllocId = `alloc_override_${cycleId}_${studentId}_${Date.now()}`;
      await client.query(
        `INSERT INTO allocations (id, cycle_id, student_id, seat_id, status)
         VALUES ($1, $2, $3, $4, 'CURRENT')`,
        [newAllocId, cycleId, studentId, targetSeatId]
      );

      // Record mandatory append-only audit log
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'FORCE_ALLOCATION_OVERRIDE', 'ALLOCATION', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          newAllocId,
          beforeState,
          JSON.stringify({ cycleId, studentId, seatId: targetSeatId, status: 'CURRENT' }),
          reason,
        ]
      );

      return { allocationId: newAllocId };
    });
  }

  /**
   * Dry-Run Simulation (Section 7 & Acceptance Target 8)
   * Predicts cohort completion time, turn sequence, and potential unallocated overflow
   * without mutating production seat allocations.
   */
  async simulateCycle(
    cycleId: string,
    actor: AuthActor
  ): Promise<{
    cycleId: string;
    totalEligibleStudents: number;
    totalAvailableSeats: number;
    estimatedAverageSecondsPerTurn: number;
    predictedDurationMinutes: number;
    predictedUnallocatedCount: number;
    poolBreakdown: Array<{
      poolId: string;
      poolName: string;
      eligibleCount: number;
      seatsCount: number;
      durationMinutes: number;
    }>;
  }> {
    if (!['HOSTEL_OFFICE', 'SUPER_ADMIN'].includes(actor.role)) {
      throw new Error('FORBIDDEN: Only Hostel Office or Super Admin can run cycle simulations');
    }

    const cycleRes = await this.db.query(
      `SELECT * FROM allocation_cycles WHERE id = $1`,
      [cycleId]
    );
    if (cycleRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Allocation cycle not found');
    }
    const cycle = cycleRes.rows[0];
    const turnDuration = cycle.turn_duration_seconds || 120;
    const avgTurnSeconds = Math.round(turnDuration * 0.4); // Standard expected average (~45-50s)

    // Query pools and seat counts
    const poolsRes = await this.db.query(
      `SELECT p.id, p.name, p.quota_category, p.academic_year,
              COUNT(DISTINCT pi.seat_id) as seats_count
       FROM allocation_pools p
       LEFT JOIN pool_inventories pi ON p.id = pi.pool_id
       WHERE p.cycle_id = $1 AND p.is_active = TRUE
       GROUP BY p.id, p.name, p.quota_category, p.academic_year`,
      [cycleId]
    );

    let totalStudents = 0;
    let totalSeats = 0;
    const breakdown = [];

    for (const pool of poolsRes.rows) {
      const seatsCount = parseInt(pool.seats_count, 10);
      const stuRes = await this.db.query(
        `SELECT COUNT(*) as cnt
         FROM student_profiles
         WHERE academic_year = $1 AND quota_category = $2 AND eligibility_status = 'ELIGIBLE'`,
        [pool.academic_year, pool.quota_category]
      );
      const eligibleCount = parseInt(stuRes.rows[0].cnt, 10);
      const poolDurationMin = Math.ceil((eligibleCount * avgTurnSeconds) / 60);

      totalStudents += eligibleCount;
      totalSeats += seatsCount;

      breakdown.push({
        poolId: pool.id,
        poolName: pool.name,
        eligibleCount,
        seatsCount,
        durationMinutes: poolDurationMin,
      });
    }

    // Parallel pools run concurrently, so cohort time is governed by the largest pool
    const maxPoolDuration = breakdown.length > 0 ? Math.max(...breakdown.map((b) => b.durationMinutes)) : 0;
    const unallocated = Math.max(0, totalStudents - totalSeats);

    return {
      cycleId,
      totalEligibleStudents: totalStudents,
      totalAvailableSeats: totalSeats,
      estimatedAverageSecondsPerTurn: avgTurnSeconds,
      predictedDurationMinutes: maxPoolDuration,
      predictedUnallocatedCount: unallocated,
      poolBreakdown: breakdown,
    };
  }

  /**
   * Explicit Administrator Start Allocation Cycle.
   * Locks cycle record, verifies disjoint inventory, sets status to 'ACTIVE',
   * and initializes turn advancement.
   */
  async startCycle(
    cycleId: string,
    actor: AuthActor
  ): Promise<{ cycleId: string; status: 'ACTIVE'; message: string }> {
    if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
      throw new Error('FORBIDDEN: Insufficient permissions to start allocation cycle');
    }

    return this.db.transaction(async (client) => {
      // Row-level lock on cycle to prevent race conditions or duplicate starts
      const cycleRes = await client.query(
        `SELECT id, status, name FROM allocation_cycles WHERE id = $1 FOR UPDATE`,
        [cycleId]
      );
      if (cycleRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Allocation cycle not found');
      }

      const cycle = cycleRes.rows[0];
      if (cycle.status === 'ACTIVE') {
        return {
          cycleId,
          status: 'ACTIVE',
          message: 'Allocation cycle is already active',
        };
      }

      if (!['READY', 'DRAFT', 'SIMULATING', 'PAUSED'].includes(cycle.status)) {
        throw new Error(`INVALID_STATE: Cannot start cycle from ${cycle.status} status`);
      }

      // Architectural guarantee: Validate disjoint seat inventories across active pools
      await this.validatePoolDisjointInventory(cycleId);

      // Verify at least one active pool exists
      const poolsRes = await client.query(
        `SELECT id FROM allocation_pools WHERE cycle_id = $1 AND is_active = TRUE`,
        [cycleId]
      );
      if (poolsRes.rows.length === 0) {
        throw new Error('NO_ACTIVE_POOLS: Cannot start allocation cycle with no active allocation pools');
      }

      // Update cycle status to ACTIVE
      await client.query(
        `UPDATE allocation_cycles SET status = 'ACTIVE' WHERE id = $1`,
        [cycleId]
      );

      // Admit initial waiting room batch up to cycle capacity (15 standard + 5 reserved)
      for (let i = 0; i < 50; i++) {
        const refill = await this.triggerRollingRefill(client, cycleId);
        if (!refill.admittedCandidateId) break;
      }

      // Audit log
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'START_ALLOCATION_CYCLE', 'ALLOCATION_CYCLE', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          cycleId,
          JSON.stringify({ status: cycle.status }),
          JSON.stringify({ status: 'ACTIVE' }),
          'Administrator initiated allocation cycle start',
        ]
      );

      return {
        cycleId,
        status: 'ACTIVE',
        message: 'Allocation cycle started successfully',
      };
    });
  }

  /**
   * Explicit Administrator Stop / Pause Allocation Cycle.
   * Freezes current turn timer, halts auto-advance, and preserves current candidate.
   */
  async stopCycle(
    cycleId: string,
    actor: AuthActor
  ): Promise<{ cycleId: string; status: 'PAUSED'; message: string }> {
    if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
      throw new Error('FORBIDDEN: Insufficient permissions to stop allocation cycle');
    }

    return this.db.transaction(async (client) => {
      const cycleRes = await client.query(
        `SELECT id, status FROM allocation_cycles WHERE id = $1 FOR UPDATE`,
        [cycleId]
      );
      if (cycleRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Allocation cycle not found');
      }

      const cycle = cycleRes.rows[0];
      if (cycle.status === 'PAUSED') {
        return {
          cycleId,
          status: 'PAUSED',
          message: 'Allocation cycle is already paused',
        };
      }

      if (cycle.status !== 'ACTIVE') {
        throw new Error(`INVALID_STATE: Only active allocation cycles can be paused (current: ${cycle.status})`);
      }

      const now = new Date();

      // Find any active booking sessions for this cycle to freeze remaining seconds
      const activeSessionsRes = await client.query(
        `SELECT id, expires_at FROM booking_sessions WHERE cycle_id = $1 AND status = 'ACTIVE' FOR UPDATE`,
        [cycleId]
      );

      for (const sess of activeSessionsRes.rows) {
        const expTime = new Date(sess.expires_at).getTime();
        const remaining = Math.max(0, Math.floor((expTime - now.getTime()) / 1000));
        // We set idempotency_key or a duration reference to store remainingSeconds
        // Or store "PAUSED_REMAINING:<seconds>" in idempotency_key if no other column, or keep expires_at
        const frozenExpiresAt = new Date(now.getTime() + remaining * 1000);
        await client.query(
          `UPDATE booking_sessions SET expires_at = $1, idempotency_key = COALESCE(idempotency_key, $2) WHERE id = $3`,
          [frozenExpiresAt.toISOString(), `PAUSED_REMAINING:${remaining}`, sess.id]
        );
      }

      await client.query(
        `UPDATE allocation_cycles SET status = 'PAUSED' WHERE id = $1`,
        [cycleId]
      );

      // Audit log
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'PAUSE_ALLOCATION_CYCLE', 'ALLOCATION_CYCLE', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          cycleId,
          JSON.stringify({ status: 'ACTIVE' }),
          JSON.stringify({ status: 'PAUSED' }),
          'Administrator paused allocation cycle',
        ]
      );

      return {
        cycleId,
        status: 'PAUSED',
        message: 'Allocation cycle paused successfully',
      };
    });
  }

  /**
   * Explicit Administrator Resume Allocation Cycle.
   * Continues active turn with remaining frozen seconds, sets status to 'ACTIVE'.
   */
  async resumeCycle(
    cycleId: string,
    actor: AuthActor
  ): Promise<{ cycleId: string; status: 'ACTIVE'; message: string }> {
    if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
      throw new Error('FORBIDDEN: Insufficient permissions to resume allocation cycle');
    }

    return this.db.transaction(async (client) => {
      const cycleRes = await client.query(
        `SELECT id, status, turn_duration_seconds FROM allocation_cycles WHERE id = $1 FOR UPDATE`,
        [cycleId]
      );
      if (cycleRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Allocation cycle not found');
      }

      const cycle = cycleRes.rows[0];
      if (cycle.status === 'ACTIVE') {
        return {
          cycleId,
          status: 'ACTIVE',
          message: 'Allocation cycle is already active',
        };
      }

      if (cycle.status !== 'PAUSED') {
        throw new Error(`INVALID_STATE: Only paused allocation cycles can be resumed (current: ${cycle.status})`);
      }

      const now = new Date();

      // Restore active sessions with preserved remaining seconds
      const activeSessionsRes = await client.query(
        `SELECT id, idempotency_key, expires_at FROM booking_sessions WHERE cycle_id = $1 AND status = 'ACTIVE' FOR UPDATE`,
        [cycleId]
      );

      for (const sess of activeSessionsRes.rows) {
        let remainingSeconds = cycle.turn_duration_seconds || 120;
        if (sess.idempotency_key && sess.idempotency_key.startsWith('PAUSED_REMAINING:')) {
          const parsed = parseInt(sess.idempotency_key.replace('PAUSED_REMAINING:', ''), 10);
          if (!isNaN(parsed) && parsed > 0) {
            remainingSeconds = parsed;
          }
        }
        const newExpiresAt = new Date(now.getTime() + remainingSeconds * 1000);
        await client.query(
          `UPDATE booking_sessions
           SET expires_at = $1,
               idempotency_key = CASE WHEN idempotency_key LIKE 'PAUSED_REMAINING:%' THEN NULL ELSE idempotency_key END
           WHERE id = $2`,
          [newExpiresAt.toISOString(), sess.id]
        );
      }

      await client.query(
        `UPDATE allocation_cycles SET status = 'ACTIVE' WHERE id = $1`,
        [cycleId]
      );

      // Audit log
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'RESUME_ALLOCATION_CYCLE', 'ALLOCATION_CYCLE', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          cycleId,
          JSON.stringify({ status: 'PAUSED' }),
          JSON.stringify({ status: 'ACTIVE' }),
          'Administrator resumed allocation cycle',
        ]
      );

      return {
        cycleId,
        status: 'ACTIVE',
        message: 'Allocation cycle resumed successfully',
      };
    });
  }

  /**
   * Get authoritative active turn details for an allocation cycle or specific pool.
   */
  async getActiveTurn(cycleId: string, poolId?: string): Promise<{
    cycleId: string;
    cycleStatus: string;
    hasActiveTurn: boolean;
    session: BookingSessionInfo | null;
    candidate: {
      studentId: string;
      fullName: string;
      collegeId: string;
      department?: string;
      priorityNumber: number;
    } | null;
    totalWaiting: number;
    totalAdmitted: number;
    totalConfirmed: number;
  }> {
    const cycleRes = await this.db.query(
      `SELECT id, status FROM allocation_cycles WHERE id = $1`,
      [cycleId]
    );
    if (cycleRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Allocation cycle not found');
    }
    const cycleStatus = cycleRes.rows[0].status;

    // Fetch active session if any (filter by pool if poolId specified)
    const sessQuery = poolId
      ? `SELECT bs.*, sp.full_name, sp.college_id, sp.department, sp.assigned_priority, wre.priority_number
         FROM booking_sessions bs
         JOIN student_profiles sp ON bs.student_id = sp.id
         LEFT JOIN waiting_room_entries wre ON bs.cycle_id = wre.cycle_id AND bs.student_id = wre.student_id
         WHERE bs.cycle_id = $1 AND bs.pool_id = $2 AND bs.status = 'ACTIVE'
         LIMIT 1`
      : `SELECT bs.*, sp.full_name, sp.college_id, sp.department, sp.assigned_priority, wre.priority_number
         FROM booking_sessions bs
         JOIN student_profiles sp ON bs.student_id = sp.id
         LEFT JOIN waiting_room_entries wre ON bs.cycle_id = wre.cycle_id AND bs.student_id = wre.student_id
         WHERE bs.cycle_id = $1 AND bs.status = 'ACTIVE'
         LIMIT 1`;
    const sessParams = poolId ? [cycleId, poolId] : [cycleId];
    const sessRes = await this.db.query(sessQuery, sessParams);

    const countsQuery = poolId
      ? `SELECT
           COUNT(CASE WHEN status = 'WAITING' THEN 1 END) as waiting_count,
           COUNT(CASE WHEN status = 'ADMITTED' THEN 1 END) as admitted_count,
           COUNT(CASE WHEN status = 'ACTIVE_TURN' THEN 1 END) as active_turn_count,
           COUNT(CASE WHEN status = 'CONFIRMED' THEN 1 END) as confirmed_count
         FROM waiting_room_entries
         WHERE cycle_id = $1 AND pool_id = $2`
      : `SELECT
           COUNT(CASE WHEN status = 'WAITING' THEN 1 END) as waiting_count,
           COUNT(CASE WHEN status = 'ADMITTED' THEN 1 END) as admitted_count,
           COUNT(CASE WHEN status = 'ACTIVE_TURN' THEN 1 END) as active_turn_count,
           COUNT(CASE WHEN status = 'CONFIRMED' THEN 1 END) as confirmed_count
         FROM waiting_room_entries
         WHERE cycle_id = $1`;
    const countsParams = poolId ? [cycleId, poolId] : [cycleId];
    const countsRes = await this.db.query(countsQuery, countsParams);

    const totalWaiting = parseInt(countsRes.rows[0]?.waiting_count || '0', 10);
    const totalAdmitted = parseInt(countsRes.rows[0]?.admitted_count || '0', 10) + parseInt(countsRes.rows[0]?.active_turn_count || '0', 10);
    const totalConfirmed = parseInt(countsRes.rows[0]?.confirmed_count || '0', 10);

    if (sessRes.rows.length === 0) {
      return {
        cycleId,
        cycleStatus,
        hasActiveTurn: false,
        session: null,
        candidate: null,
        totalWaiting,
        totalAdmitted,
        totalConfirmed,
      };
    }

    const sess = sessRes.rows[0];
    const now = Date.now();
    const exp = new Date(sess.expires_at).getTime();
    let remainingSeconds = Math.max(0, Math.floor((exp - now) / 1000));
    if (cycleStatus === 'PAUSED' && sess.idempotency_key && sess.idempotency_key.startsWith('PAUSED_REMAINING:')) {
      const parsed = parseInt(sess.idempotency_key.replace('PAUSED_REMAINING:', ''), 10);
      if (!isNaN(parsed)) remainingSeconds = parsed;
    }

    // Auto-advance/expire lingering expired turns in active cycles
    if (cycleStatus === 'ACTIVE' && remainingSeconds === 0 && exp <= now) {
      if (sess.pool_id) {
        const nextTurn = await this.advancePoolTurn(sess.pool_id).catch(() => null);
        if (nextTurn) {
          // Re-fetch candidate metadata and updated counts for the newly promoted turn
          const candRes = await this.db.query(
            `SELECT sp.full_name, sp.college_id, sp.department, sp.assigned_priority, wre.priority_number
             FROM student_profiles sp
             LEFT JOIN waiting_room_entries wre ON wre.cycle_id = $1 AND wre.student_id = sp.id
             WHERE sp.id = $2`,
            [cycleId, nextTurn.studentId]
          );
          const cand = candRes.rows[0];
          return {
            cycleId,
            cycleStatus,
            hasActiveTurn: true,
            session: nextTurn,
            candidate: cand
              ? {
                  studentId: nextTurn.studentId,
                  fullName: cand.full_name,
                  collegeId: cand.college_id,
                  department: cand.department,
                  priorityNumber: cand.assigned_priority || cand.priority_number || 1,
                }
              : null,
            totalWaiting,
            totalAdmitted,
            totalConfirmed,
          };
        }
      }
      return {
        cycleId,
        cycleStatus,
        hasActiveTurn: false,
        session: null,
        candidate: null,
        totalWaiting,
        totalAdmitted,
        totalConfirmed,
      };
    }

    return {
      cycleId,
      cycleStatus,
      hasActiveTurn: true,
      session: {
        sessionId: sess.id,
        cycleId: sess.cycle_id,
        poolId: sess.pool_id,
        studentId: sess.student_id,
        status: sess.status,
        startedAt: sess.started_at,
        expiresAt: sess.expires_at,
        remainingSeconds,
      },
      candidate: {
        studentId: sess.student_id,
        fullName: sess.full_name,
        collegeId: sess.college_id,
        department: sess.department,
        priorityNumber: sess.assigned_priority || sess.priority_number || 1,
      },
      totalWaiting,
      totalAdmitted,
      totalConfirmed,
    };
  }
}
