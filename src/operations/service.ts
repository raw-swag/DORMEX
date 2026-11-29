import { DatabaseService } from '../db/index.js';
import { AuthActor, can } from '../auth/policy.js';

export class OperationsService {
  constructor(private db: DatabaseService) {}

  /**
   * Submit Public or Private Complaint
   */
  async submitComplaint(
    input: {
      type: 'PUBLIC' | 'PRIVATE';
      building_id: string;
      room_id?: string;
      title: string;
      description: string;
    },
    actor: AuthActor
  ): Promise<{ complaintId: string }> {
    if (!can(actor, 'complaint.create')) {
      throw new Error('FORBIDDEN: Insufficient permissions to create complaint');
    }

    // Roommate verification for private room complaints: Author must be an active resident of the specified room
    if (input.type === 'PRIVATE' && actor.role === 'STUDENT') {
      if (!input.room_id) {
        throw new Error('MANDATORY_FIELD: room_id is required for private room complaints');
      }
      const occRes = await this.db.query(
        `SELECT a.id 
         FROM allocations a
         JOIN seats s ON a.seat_id = s.id
         JOIN student_profiles sp ON a.student_id = sp.id
         WHERE s.room_id = $1 AND a.status = 'CURRENT' AND (sp.user_id = $2 OR sp.id = $3)`,
        [input.room_id, actor.id, actor.student_profile_id || '']
      );
      if (occRes.rows.length === 0) {
        throw new Error('FORBIDDEN: Private room complaints can only be filed by verified room residents');
      }
    }

    const complaintId = `cmp_${Date.now()}_${Math.random().toString(36).substring(7)}`;

    await this.db.query(
      `INSERT INTO complaints (id, type, building_id, room_id, author_id, title, description, status, college_ref_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN', $8)`,
      [
        complaintId,
        input.type,
        input.building_id,
        input.room_id || null,
        actor.id,
        input.title,
        input.description,
        actor.college_ref_id || 'col_sit_tumakuru',
      ]
    );

    if (input.type === 'PUBLIC') {
      const notifId = `notif_cmp_${complaintId}`;
      const msg = input.description.length > 120 ? input.description.substring(0, 117) + '...' : input.description;
      await this.db.query(
        `INSERT INTO notifications (id, category, priority, title, message, target_audience, building_id, reference_id, reference_type, author_id, author_name)
         VALUES ($1, 'COMPLAINT', 'NORMAL', $2, $3, 'ALL', $4, $5, 'COMPLAINT', $6, $7)`,
        [
          notifId,
          `New Public Complaint: ${input.title}`,
          msg,
          input.building_id,
          complaintId,
          actor.id,
          actor.college_id || 'Resident',
        ]
      );
    }

    return { complaintId };
  }

  /**
   * Vote on a public hostel complaint (Peer voter identity is strictly hidden)
   */
  async voteComplaint(complaintId: string, actor: AuthActor): Promise<void> {
    if (!can(actor, 'complaint.vote')) {
      throw new Error('FORBIDDEN: Insufficient permissions to vote on complaint');
    }

    // Check complaint is PUBLIC
    const cRes = await this.db.query(`SELECT type FROM complaints WHERE id = $1`, [complaintId]);
    if (cRes.rows.length === 0 || cRes.rows[0].type !== 'PUBLIC') {
      throw new Error('INVALID_TARGET: Can only vote on public complaints');
    }

    const voteId = `vte_${complaintId}_${actor.id}`;
    await this.db.query(
      `INSERT INTO complaint_votes (id, complaint_id, user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (complaint_id, user_id) DO NOTHING`,
      [voteId, complaintId, actor.id]
    );
  }

  /**
   * List complaints (Enforces object authorization and privacy)
   */
  async listComplaints(actor: AuthActor, buildingId?: string) {
    if (actor.role === 'STUDENT') {
      // Students see all PUBLIC complaints (with vote counts, without voter identities or author USN)
      // and their own PRIVATE complaints, strictly scoped to their institution.
      const tenantFilter = actor.college_ref_id
        ? actor.college_ref_id === 'col_sit_tumakuru'
          ? ` AND (c.college_ref_id = $2 OR c.college_ref_id IS NULL)`
          : ` AND c.college_ref_id = $2`
        : '';
      return this.db.query(
        `SELECT c.id, c.type, c.building_id, c.room_id, c.title, c.description, c.status, c.created_at,
                COUNT(cv.id) as vote_count
         FROM complaints c
         LEFT JOIN complaint_votes cv ON c.id = cv.complaint_id
         WHERE (c.type = 'PUBLIC' OR (c.type = 'PRIVATE' AND c.author_id = $1))${tenantFilter}
         GROUP BY c.id, c.type, c.building_id, c.room_id, c.title, c.description, c.status, c.created_at
         ORDER BY c.created_at DESC`,
        actor.college_ref_id ? [actor.id, actor.college_ref_id] : [actor.id]
      );
    }

    // Staff view with building & institution scope checks
    const params: any[] = [];
    const whereClauses: string[] = [];
    let sql = `
      SELECT c.id, c.type, c.building_id, c.room_id, c.author_id, c.title, c.description, c.status, 
             c.assigned_to, c.resolution_notes, c.created_at, c.updated_at,
             u.full_name as author_name, 
             u.college_id as author_college_id,
             r.room_number,
             COUNT(cv.id) as vote_count 
      FROM complaints c 
      LEFT JOIN complaint_votes cv ON c.id = cv.complaint_id 
      LEFT JOIN users u ON c.author_id = u.id
      LEFT JOIN rooms r ON c.room_id = r.id
    `;

    if (actor.college_ref_id) {
      params.push(actor.college_ref_id);
      if (actor.college_ref_id === 'col_sit_tumakuru') {
        whereClauses.push(`(c.college_ref_id = $${params.length} OR c.college_ref_id IS NULL)`);
      } else {
        whereClauses.push(`c.college_ref_id = $${params.length}`);
      }
    }

    if (['WARDEN', 'DEPUTY_WARDEN'].includes(actor.role) && actor.scope_type === 'BUILDING' && actor.scope_id) {
      params.push(actor.scope_id);
      whereClauses.push(`c.building_id = $${params.length}`);
    } else if (buildingId) {
      params.push(buildingId);
      whereClauses.push(`c.building_id = $${params.length}`);
    }

    if (whereClauses.length > 0) {
      sql += ` WHERE ` + whereClauses.join(' AND ') + ' ';
    }

    sql += ` GROUP BY c.id, c.type, c.building_id, c.room_id, c.author_id, c.title, c.description, c.status, c.assigned_to, c.resolution_notes, c.created_at, c.updated_at, u.full_name, u.college_id, r.room_number ORDER BY c.created_at DESC`;

    return this.db.query(sql, params);
  }

  /**
   * Room Change Requests (Backend rejects if room changes are disabled in cycle)
   */
  async requestRoomChange(
    cycleId: string,
    studentProfileId: string,
    targetRoomId: string,
    reason: string,
    actor: AuthActor
  ): Promise<{ requestId: string }> {
    if (!can(actor, 'room_change.request', { resource_type: 'STUDENT', student_id: studentProfileId })) {
      throw new Error('FORBIDDEN: Insufficient permissions to request room change');
    }

    // 1. Check feature flag & 48-hour deadline on cycle
    const cycleRes = await this.db.query(
      `SELECT room_change_enabled, room_change_window_hours, results_published_at FROM allocation_cycles WHERE id = $1`,
      [cycleId]
    );

    if (cycleRes.rows.length === 0 || !cycleRes.rows[0].room_change_enabled) {
      throw new Error('FEATURE_DISABLED: Room change requests are currently disabled for this cycle');
    }

    const cycle = cycleRes.rows[0];
    if (cycle.results_published_at) {
      const pubTime = new Date(cycle.results_published_at).getTime();
      const windowMs = (cycle.room_change_window_hours || 48) * 60 * 60 * 1000;
      if (Date.now() > pubTime + windowMs) {
        throw new Error('DEADLINE_PASSED: The 48-hour room change request window has closed');
      }
    }

    // 2. Fetch current allocation
    const allocRes = await this.db.query(
      `SELECT id FROM allocations WHERE cycle_id = $1 AND student_id = $2 AND status = 'CURRENT'`,
      [cycleId, studentProfileId]
    );

    if (allocRes.rows.length === 0) {
      throw new Error('PRECONDITION_FAILED: Must have an active allocation to request room change');
    }

    const currentAllocId = allocRes.rows[0].id;
    const reqId = `rcr_${cycleId}_${studentProfileId}_${Date.now()}`;

    await this.db.query(
      `INSERT INTO room_change_requests (id, cycle_id, student_id, current_allocation_id, target_room_id, reason, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
      [reqId, cycleId, studentProfileId, currentAllocId, targetRoomId, reason]
    );

    return { requestId: reqId };
  }

  /**
   * List room change requests for Admin/Staff review
   */
  async listRoomChangeRequests(actor: AuthActor, cycleId?: string) {
    if (!can(actor, 'room_change.review') && !can(actor, 'room_change.request')) {
      throw new Error('FORBIDDEN: Insufficient permissions to view room change requests');
    }

    let sql = `
      SELECT rcr.*, 
             sp.full_name as student_name, sp.college_id as usn,
             cur_r.room_number as current_room_number,
             cur_s.seat_label as current_seat_label,
             tar_r.room_number as target_room_number
      FROM room_change_requests rcr
      JOIN student_profiles sp ON rcr.student_id = sp.id
      JOIN allocations cur_a ON rcr.current_allocation_id = cur_a.id
      JOIN seats cur_s ON cur_a.seat_id = cur_s.id
      JOIN rooms cur_r ON cur_s.room_id = cur_r.id
      JOIN rooms tar_r ON rcr.target_room_id = tar_r.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (actor.role === 'STUDENT') {
      sql += ` AND rcr.student_id = $${params.length + 1}`;
      params.push(actor.student_profile_id);
    } else if (cycleId) {
      sql += ` AND rcr.cycle_id = $${params.length + 1}`;
      params.push(cycleId);
    }

    sql += ` ORDER BY rcr.created_at DESC`;
    const res = await this.db.query(sql, params);
    return res.rows;
  }

  /**
   * Admin approves or rejects room change with atomic seat transfer
   */
  async reviewRoomChange(
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    notes: string,
    actor: AuthActor,
    targetSeatId?: string
  ): Promise<void> {
    if (!can(actor, 'room_change.review')) {
      throw new Error('FORBIDDEN: Only authorized staff can review room change requests');
    }

    return this.db.transaction(async (client) => {
      const reqRes = await client.query(
        `SELECT rcr.*, cur_fl.building_id as current_building_id, tar_fl.building_id as target_building_id
         FROM room_change_requests rcr
         JOIN allocations cur_a ON rcr.current_allocation_id = cur_a.id
         JOIN seats cur_s ON cur_a.seat_id = cur_s.id
         JOIN rooms cur_r ON cur_s.room_id = cur_r.id
         JOIN floors cur_fl ON cur_r.floor_id = cur_fl.id
         JOIN rooms tar_r ON rcr.target_room_id = tar_r.id
         JOIN floors tar_fl ON tar_r.floor_id = tar_fl.id
         WHERE rcr.id = $1 FOR UPDATE`,
        [requestId]
      );
      if (reqRes.rows.length === 0) throw new Error('NOT_FOUND: Room change request not found');
      const request = reqRes.rows[0];

      // Enforce Warden & Deputy building scoping on both source and destination:
      // A building-scoped Warden or Deputy has authority ONLY over internal moves within their appointed building.
      // Transfers involving two different buildings (A -> B or B -> A) cross institutional jurisdictional boundaries
      // and strictly require institution-wide authorization (CHIEF_WARDEN, SUPER_ADMIN, or centralized HOSTEL_OFFICE).
      if (['WARDEN', 'DEPUTY_WARDEN'].includes(actor.role) && actor.scope_type === 'BUILDING' && actor.scope_id) {
        if (request.current_building_id !== request.target_building_id) {
          throw new Error('FORBIDDEN: Cross-building transfers require institution-wide authorization');
        }
        if (actor.scope_id !== request.current_building_id) {
          throw new Error('FORBIDDEN: Warden access is restricted to their appointed building');
        }
      }

      if (request.status !== 'PENDING') {
        throw new Error(`ALREADY_RESOLVED: Request is already ${request.status}`);
      }

      if (decision === 'REJECTED') {
        await client.query(
          `UPDATE room_change_requests SET status = 'REJECTED', reviewer_user_id = $1, review_notes = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
          [actor.id, notes, requestId]
        );
        return;
      }

      // APPROVAL: Find an available seat in the target room
      let seatId = targetSeatId || request.target_seat_id;
      if (!seatId) {
        const availRes = await client.query(
          `SELECT s.id FROM seats s
           LEFT JOIN allocations a ON s.id = a.seat_id AND a.status = 'CURRENT'
           WHERE s.room_id = $1 AND s.status = 'ACTIVE' AND a.id IS NULL
           LIMIT 1`,
          [request.target_room_id]
        );
        if (availRes.rows.length === 0) {
          throw new Error('SEAT_UNAVAILABLE: No eligible available seats in target room');
        }
        seatId = availRes.rows[0].id;
      } else {
        // Verify target seat is currently active and free
        const seatCheck = await client.query(
          `SELECT s.id, s.status, a.id as alloc_id FROM seats s
           LEFT JOIN allocations a ON s.id = a.seat_id AND a.status = 'CURRENT'
           WHERE s.id = $1 AND s.room_id = $2`,
          [seatId, request.target_room_id]
        );
        if (seatCheck.rows.length === 0 || seatCheck.rows[0].status !== 'ACTIVE' || seatCheck.rows[0].alloc_id) {
          throw new Error('SEAT_UNAVAILABLE: Specified target seat is occupied or unavailable');
        }
      }

      // ATOMIC MOVE: Transfer previous allocation, insert new allocation
      await client.query(
        `UPDATE allocations SET status = 'TRANSFERRED' WHERE id = $1`,
        [request.current_allocation_id]
      );

      const newAllocId = `alloc_${request.cycle_id}_${request.student_id}_rc_${Date.now()}`;
      await client.query(
        `INSERT INTO allocations (id, cycle_id, student_id, seat_id, status)
         VALUES ($1, $2, $3, $4, 'CURRENT')`,
        [newAllocId, request.cycle_id, request.student_id, seatId]
      );

      // Invalidate conflicting preferences, recommendations, and invites for the newly claimed seat
      // 1. Audit log the seat preference invalidations before removal to preserve audit history and dispute trails
      const stalePrefs = await client.query(
        `SELECT id, student_id, cycle_id, room_id, seat_id FROM seat_preferences WHERE cycle_id = $1 AND seat_id = $2`,
        [request.cycle_id, seatId]
      );
      for (const pref of stalePrefs.rows) {
        const auditPrefId = `aud_pref_inv_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        await client.query(
          `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
           VALUES ($1, $2, 'PREFERENCE_INVALIDATED_BY_TRANSFER', 'SEAT_PREFERENCE', $3, $4, $5, $6)`,
          [
            auditPrefId,
            actor.id,
            pref.id,
            JSON.stringify(pref),
            JSON.stringify({ status: 'INVALIDATED', invalidated_at: new Date().toISOString() }),
            `Seat claimed via room change transfer (Request: ${requestId})`,
          ]
        );
      }
      await client.query(
        `DELETE FROM seat_preferences WHERE cycle_id = $1 AND seat_id = $2`,
        [request.cycle_id, seatId]
      );
      await client.query(
        `UPDATE invites SET status = 'INVALIDATED' WHERE cycle_id = $1 AND seat_id = $2 AND status = 'PENDING'`,
        [request.cycle_id, seatId]
      );
      await client.query(
        `UPDATE roommate_group_members SET status = 'INVALIDATED' WHERE preferred_seat_id = $1 AND status = 'PENDING'`,
        [seatId]
      );

      await client.query(
        `UPDATE room_change_requests SET status = 'APPROVED', target_seat_id = $1, reviewer_user_id = $2, review_notes = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $4`,
        [seatId, actor.id, notes, requestId]
      );

      // Audit log
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'ROOM_CHANGE_APPROVED', 'ALLOCATION', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          request.student_id,
          JSON.stringify({ old_allocation_id: request.current_allocation_id }),
          JSON.stringify({ new_allocation_id: newAllocId, seat_id: seatId, room_id: request.target_room_id }),
          notes || 'Staff approved room change request',
        ]
      );
    });
  }

  /**
   * Admin in-person room change request recording
   */
  async recordInPersonRoomChange(
    cycleId: string,
    studentProfileId: string,
    targetRoomId: string,
    reason: string,
    actor: AuthActor,
    autoApprove?: boolean
  ): Promise<{ requestId: string }> {
    if (!can(actor, 'room_change.review')) {
      throw new Error('FORBIDDEN: Only authorized staff can record in-person room change');
    }

    const allocRes = await this.db.query(
      `SELECT id FROM allocations WHERE cycle_id = $1 AND student_id = $2 AND status = 'CURRENT'`,
      [cycleId, studentProfileId]
    );

    if (allocRes.rows.length === 0) {
      throw new Error('PRECONDITION_FAILED: Student has no active allocation');
    }

    const reqId = `rcr_inp_${cycleId}_${studentProfileId}_${Date.now()}`;
    await this.db.query(
      `INSERT INTO room_change_requests (id, cycle_id, student_id, current_allocation_id, target_room_id, reason, is_in_person, recorded_by, status)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, 'PENDING')`,
      [reqId, cycleId, studentProfileId, allocRes.rows[0].id, targetRoomId, reason, actor.id]
    );

    if (autoApprove) {
      await this.reviewRoomChange(reqId, 'APPROVED', 'In-person immediate administrative transfer', actor);
    }

    return { requestId: reqId };
  }

  /**
   * Central Admin Complaint Updates: Assignment & Resolution
   */
  async updateComplaint(
    complaintId: string,
    data: {
      status?: 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
      assignedTo?: string;
      resolutionNotes?: string;
    },
    actor: AuthActor
  ): Promise<void> {
    if (!can(actor, 'complaint.manage')) {
      throw new Error('FORBIDDEN: Insufficient permissions to manage complaint');
    }

    // Scoped Warden & Deputy check: cannot manage complaints outside appointed building
    if (['WARDEN', 'DEPUTY_WARDEN'].includes(actor.role) && actor.scope_type === 'BUILDING' && actor.scope_id) {
      const cmpRes = await this.db.query(`SELECT building_id FROM complaints WHERE id = $1`, [complaintId]);
      if (cmpRes.rows.length === 0 || cmpRes.rows[0].building_id !== actor.scope_id) {
        throw new Error('FORBIDDEN: Warden access is restricted to their appointed building');
      }
    }

    await this.db.query(
      `UPDATE complaints SET
        status = COALESCE($1, status),
        assigned_to = COALESCE($2, assigned_to),
        resolution_notes = COALESCE($3, resolution_notes),
        updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [data.status || null, data.assignedTo || null, data.resolutionNotes || null, complaintId]
    );
  }
}
