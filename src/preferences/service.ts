import { DatabaseService } from '../db/index.js';
import { AuthActor, can } from '../auth/policy.js';
import { AllocationEngineService } from '../allocation/engine.js';
import { defaultEmailService } from '../auth/emailService.js';

export class PreferencesService {
  private allocationEngine: AllocationEngineService;

  constructor(private db: DatabaseService, allocationEngine?: AllocationEngineService) {
    this.allocationEngine = allocationEngine ?? new AllocationEngineService(this.db);
  }

  /**
   * Wishlist remaining seats in the student's confirmed room.
   * A wishlist is purely a preference; it NEVER reserves or locks seats.
   */
  async addWishlist(
    cycleId: string,
    studentProfileId: string,
    seatId: string,
    actor: AuthActor
  ): Promise<void> {
    if (!can(actor, 'wishlist.manage', { resource_type: 'STUDENT', student_id: studentProfileId })) {
      throw new Error('FORBIDDEN: Insufficient permissions for wishlist');
    }

    // 1. Verify student holds a current confirmed allocation in this cycle
    const allocRes = await this.db.query(
      `SELECT a.seat_id, s.room_id
       FROM allocations a
       JOIN seats s ON a.seat_id = s.id
       WHERE a.cycle_id = $1 AND a.student_id = $2 AND a.status = 'CURRENT'`,
      [cycleId, studentProfileId]
    );

    if (allocRes.rows.length === 0) {
      throw new Error('PRECONDITION_FAILED: Must have a confirmed seat before wishlisting remaining seats in your room');
    }

    const currentRoomId = allocRes.rows[0].room_id;

    // 2. Verify target seat belongs to the SAME room
    const targetSeatRes = await this.db.query(
      `SELECT room_id FROM seats WHERE id = $1`,
      [seatId]
    );

    if (targetSeatRes.rows.length === 0 || targetSeatRes.rows[0].room_id !== currentRoomId) {
      throw new Error('INVALID_ROOM: You can only wishlist remaining seats in your own room');
    }

    // 3. Insert preference
    const prefId = `pref_${cycleId}_${studentProfileId}_${seatId}`;
    await this.db.query(
      `INSERT INTO seat_preferences (id, student_id, cycle_id, room_id, seat_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (student_id, cycle_id, seat_id) DO NOTHING`,
      [prefId, studentProfileId, cycleId, currentRoomId, seatId]
    );
  }

  /**
   * Invite-based recommendation (replaces target-by-priority to protect student privacy).
   * Generates a single-hop invite code without exposing recipient priority or identity.
   */
  async createInvite(
    cycleId: string,
    fromStudentId: string,
    seatId: string,
    actor: AuthActor
  ): Promise<{ inviteCode: string; expiresAt: string }> {
    if (!can(actor, 'recommendation.manage', { resource_type: 'STUDENT', student_id: fromStudentId })) {
      throw new Error('FORBIDDEN: Insufficient permissions to create recommendation invite');
    }

    const inviteCode = `INV-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const inviteId = `inv_${Date.now()}_${inviteCode}`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    await this.db.query(
      `INSERT INTO invites (id, invite_code, cycle_id, from_student_id, seat_id, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'PENDING', $6)`,
      [inviteId, inviteCode, cycleId, fromStudentId, seatId, expiresAt]
    );

    return { inviteCode, expiresAt };
  }

  async respondToInvite(
    inviteCode: string,
    toStudentId: string,
    accept: boolean,
    actor: AuthActor
  ): Promise<{ status: string }> {
    if (!can(actor, 'recommendation.manage', { resource_type: 'STUDENT', student_id: toStudentId })) {
      throw new Error('FORBIDDEN: Insufficient permissions to respond to invite');
    }

    // Lock and inspect invite
    const res = await this.db.query(
      `SELECT * FROM invites WHERE invite_code = $1`,
      [inviteCode]
    );

    if (res.rows.length === 0) {
      throw new Error('NOT_FOUND: Invite not found');
    }

    const invite = res.rows[0];

    // Cannot respond to own created invite
    if (invite.from_student_id === toStudentId) {
      throw new Error('FORBIDDEN: Cannot accept or reject your own recommendation invite');
    }

    // Check expiry
    if (new Date(invite.expires_at).getTime() <= Date.now()) {
      if (invite.status === 'PENDING') {
        await this.db.query(`UPDATE invites SET status = 'EXPIRED' WHERE id = $1`, [invite.id]);
      }
      throw new Error('INVITE_EXPIRED: The recommendation invite has expired');
    }

    // Check state idempotency: if already responded with same decision, return existing status
    const newStatus = accept ? 'ACCEPTED' : 'REJECTED';
    if (invite.status === newStatus && invite.to_student_id === toStudentId) {
      return { status: newStatus };
    }

    if (invite.status !== 'PENDING') {
      throw new Error(`INVITE_UNAVAILABLE: Invite is no longer pending (${invite.status})`);
    }

    await this.db.query(
      `UPDATE invites SET status = $1, to_student_id = $2 WHERE id = $3`,
      [newStatus, toStudentId, invite.id]
    );

    return { status: newStatus };
  }

  /**
   * ROOMMATE GROUP COORDINATION (Section 8 of specifications)
   * A student enters 1 or 2 intended roommates' priority numbers for a specific room.
   * Resolves priority numbers securely without leaking private profiles.
   * Invitations require explicit recipient acceptance.
   * Creates orange-intent warning state without hard-reserving seats.
   */
  async createRoommateGroup(
    cycleId: string,
    leaderStudentId: string,
    roomId: string,
    peerPriorityNumbers: number[],
    actor: AuthActor
  ): Promise<{ groupId: string; invitedCount: number }> {
    if (!can(actor, 'roommate.manage', { resource_type: 'STUDENT', student_id: leaderStudentId })) {
      throw new Error('FORBIDDEN: Insufficient permissions to create roommate group');
    }

    const txOut = await this.db.transaction(async (client) => {
      const uniquePeerPriorities = [...new Set(peerPriorityNumbers.filter((n) => Number.isInteger(n) && n > 0))];
      if (uniquePeerPriorities.length === 0) {
        throw new Error('INVALID_INPUT: At least one valid peer priority number is required');
      }

      // 1. Verify room exists, is active/unblocked, and check capacity
      const roomRes = await client.query(
        `SELECT r.capacity, r.is_blocked, r.room_number, b.is_active as building_active
         FROM rooms r
         JOIN floors f ON r.floor_id = f.id
         JOIN buildings b ON f.building_id = b.id
         WHERE r.id = $1`,
        [roomId]
      );
      if (roomRes.rows.length === 0) throw new Error('NOT_FOUND: Room not found');
      const roomInfo = roomRes.rows[0];
      if (!roomInfo.building_active || roomInfo.is_blocked) {
        throw new Error('ROOM_BLOCKED: Selected room is blocked or inactive');
      }
      const capacity = Number(roomInfo.capacity);
      if (capacity < 2) {
        throw new Error(`ROOM_CAPACITY_INVALID: Room ${roomInfo.room_number} must support at least two occupants for roommate invitations`);
      }

      // Group size cannot exceed room capacity
      const totalRequested = 1 + uniquePeerPriorities.length;
      if (totalRequested > capacity) {
        throw new Error(`EXCEEDS_CAPACITY: Room capacity is ${capacity}, cannot invite ${uniquePeerPriorities.length} roommates`);
      }

      // 2. Fetch leader's priority and details
      const leaderRes = await client.query(
        `SELECT sp.id, sp.user_id, sp.full_name, sp.assigned_priority, sp.eligibility_status, sp.fee_status, r.room_number
         FROM student_profiles sp
         JOIN rooms r ON r.id = $2
         WHERE sp.id = $1`,
        [leaderStudentId, roomId]
      );
      if (leaderRes.rows.length === 0) throw new Error('NOT_FOUND: Leader student profile or room not found');
      const leader = leaderRes.rows[0];
      const leaderPriority = leader.assigned_priority || 999;
      const leaderName = leader.full_name || 'A student';
      const roomNumber = leader.room_number || '';

      // Ensure leader does not already hold an allocation in a different room
      const leaderAllocRes = await client.query(
        `SELECT a.id, s.room_id FROM allocations a
         JOIN seats s ON a.seat_id = s.id
         WHERE a.cycle_id = $1 AND a.student_id = $2 AND a.status = 'CURRENT'`,
        [cycleId, leaderStudentId]
      );
      if (leaderAllocRes.rows.length > 0 && leaderAllocRes.rows[0].room_id !== roomId) {
        throw new Error('ALLOCATION_ALREADY_EXISTS: You already hold a confirmed seat in another room');
      }

      // 3. Resolve target students by priority number securely, scoped to cycle academic year & tenant
      const cycleMetaRes = await client.query(
        `SELECT academic_year, college_ref_id FROM allocation_cycles WHERE id = $1`,
        [cycleId]
      );
      const cycleAcademicYear: number | null = cycleMetaRes.rows[0]?.academic_year ?? null;
      const cycleCollegeRefId: string | null = cycleMetaRes.rows[0]?.college_ref_id ?? null;

      const invitedStudentIds: { id: string; userId: string; priority: number }[] = [];
      for (const pNum of uniquePeerPriorities) {
        if (pNum === leaderPriority) continue; // cannot invite self

        const params: any[] = [pNum];
        const filters = [
          `(sp.assigned_priority = $1 OR syp.assigned_priority = $1)`,
          `sp.eligibility_status = 'ELIGIBLE'`,
        ];
        if (cycleAcademicYear !== null) {
          params.push(cycleAcademicYear);
          filters.push(`sp.academic_year = $${params.length}`);
        }
        if (cycleCollegeRefId) {
          params.push(cycleCollegeRefId);
          if (cycleCollegeRefId === 'col_sit_tumakuru') {
            filters.push(`(u.college_ref_id IS NULL OR u.college_ref_id = $${params.length})`);
          } else {
            filters.push(`u.college_ref_id = $${params.length}`);
          }
        }

        const targetRes = await client.query(
          `SELECT sp.id, sp.user_id, COALESCE(syp.assigned_priority, sp.assigned_priority) as assigned_priority
           FROM student_profiles sp
           JOIN users u ON sp.user_id = u.id
           LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
           LEFT JOIN student_year_priority syp ON (st.usn = syp.student_usn OR sp.college_id = syp.student_usn)
                AND syp.academic_year = sp.academic_year
           WHERE ${filters.join(' AND ')}`,
          params
        );

        if (targetRes.rows.length === 0) {
          throw new Error(`INVALID_PRIORITY: Priority #${pNum} is not an eligible registered participant`);
        }
        const peer = targetRes.rows[0];

        // Prevent duplicate active invitation to the same peer for the same cycle & room
        const dupRes = await client.query(
          `SELECT rg.id FROM roommate_groups rg
           JOIN roommate_group_members rgm ON rg.id = rgm.group_id
           WHERE rg.cycle_id = $1 AND rg.leader_student_id = $2 AND rg.preferred_room_id = $3
             AND rg.status = 'ACTIVE' AND rgm.student_id = $4 AND rgm.status IN ('PENDING', 'ACCEPTED')`,
          [cycleId, leaderStudentId, roomId, peer.id]
        );
        if (dupRes.rows.length > 0) {
          throw new Error(`DUPLICATE_INVITATION: An active roommate invitation for Priority #${pNum} in Room ${roomNumber} already exists`);
        }

        invitedStudentIds.push({ id: peer.id, userId: peer.user_id, priority: pNum });
      }

      if (invitedStudentIds.length === 0) {
        throw new Error('INVALID_INPUT: Please enter at least one peer priority number different from your own');
      }

      // 4. Create Roommate Group record
      const groupId = `rmg_${cycleId}_${leaderStudentId}_${Date.now()}`;
      await client.query(
        `INSERT INTO roommate_groups (id, cycle_id, leader_student_id, preferred_room_id, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE')`,
        [groupId, cycleId, leaderStudentId, roomId]
      );

      // 5. Add leader as confirmed/accepted member
      const leaderMemberId = `rmm_${groupId}_${leaderStudentId}`;
      await client.query(
        `INSERT INTO roommate_group_members (id, group_id, student_id, priority_number, status, responded_at)
         VALUES ($1, $2, $3, $4, 'ACCEPTED', CURRENT_TIMESTAMP)`,
        [leaderMemberId, groupId, leaderStudentId, leaderPriority]
      );

      // 6. Add peer members with PENDING status and emit isolated private notification to each invitee
      for (const peer of invitedStudentIds) {
        const memId = `rmm_${groupId}_${peer.id}`;
        await client.query(
          `INSERT INTO roommate_group_members (id, group_id, student_id, priority_number, status)
           VALUES ($1, $2, $3, $4, 'PENDING')
           ON CONFLICT (group_id, student_id) DO UPDATE SET status = 'PENDING'`,
          [memId, groupId, peer.id, peer.priority]
        );

        if (peer.userId) {
          const notifId = `notif_rm_inv_${groupId}_${peer.id}`;
          const msg = roomNumber 
            ? `${leaderName} from Room ${roomNumber} wants you to be their roommate.`
            : `${leaderName} has invited you to become their roommate.`;

          await client.query(
            `INSERT INTO notifications (id, user_id, category, priority, title, message, target_audience, reference_id, reference_type, author_name)
             VALUES ($1, $2, 'NOTICE', 'NORMAL', $3, $4, 'STUDENT', $5, 'ROOMMATE_INVITE', $6)
             ON CONFLICT (id) DO NOTHING`,
            [
              notifId,
              peer.userId,
              `New roommate invitation`,
              msg,
              groupId,
              leaderName,
            ]
          );
        }
      }

      return { groupId, invitedCount: invitedStudentIds.length };
    });

    if (process.env.NODE_ENV !== 'test' && process.env.VITEST !== 'true') {
      try {
        const metaRes = await this.db.query(
          `SELECT rgm.student_id, u.id as user_id, u.college_id, u.email, sp.full_name as invitee_name,
                  lsp.full_name as leader_name, r.room_number, b.name as building_name
           FROM roommate_group_members rgm
           JOIN roommate_groups rg ON rgm.group_id = rg.id
           JOIN rooms r ON rg.preferred_room_id = r.id
           JOIN floors f ON r.floor_id = f.id
           JOIN buildings b ON f.building_id = b.id
           JOIN student_profiles lsp ON rg.leader_student_id = lsp.id
           JOIN student_profiles sp ON rgm.student_id = sp.id
           JOIN users u ON sp.user_id = u.id
           WHERE rgm.group_id = $1 AND rgm.student_id != rg.leader_student_id`,
          [txOut.groupId]
        );
        for (const row of metaRes.rows) {
          if (!row.email) continue;
          const delivery = await defaultEmailService.sendRoommateInvitationEmail(row.email, {
            inviteeName: row.invitee_name || row.college_id,
            leaderName: row.leader_name || 'A student',
            roomNumber: row.room_number,
            buildingName: row.building_name,
          });
          await this.db.query(
            `INSERT INTO email_delivery_logs (
              id, recipient_user_id, recipient_email, student_usn, purpose,
              provider, status, provider_message_id, error_message
            ) VALUES ($1, $2, $3, $4, 'ROOMMATE_INVITATION', $5, $6, $7, $8)`,
            [
              `eml_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
              row.user_id,
              row.email,
              row.college_id,
              delivery.provider,
              delivery.success ? 'SENT' : 'FAILED',
              delivery.messageId || null,
              delivery.error || null,
            ]
          ).catch(() => {});
        }
      } catch {}
    }

    return txOut;
  }

  /**
   * Recipient responds to roommate group invitation.
   * Accepting executes the complete transactional roommate allocation workflow
   * via AllocationEngineService (validation, priority/turn check, dual bed allocation,
   * membership/group updates, occupancy, and audit history).
   */
  async respondToRoommateInvite(
    groupId: string,
    studentProfileId: string,
    accept: boolean,
    actor: AuthActor
  ): Promise<any> {
    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Cannot respond on behalf of another student');
    }
    if (!can(actor, 'roommate.manage', { resource_type: 'STUDENT', student_id: studentProfileId })) {
      throw new Error('FORBIDDEN: Insufficient permissions to respond to roommate invitation');
    }

    if (accept) {
      const acceptedRes = await this.allocationEngine.confirmRoommateGroupAllocation(groupId, studentProfileId, actor);
      if (process.env.NODE_ENV !== 'test' && process.env.VITEST !== 'true') {
        try {
          const leaderEmailRes = await this.db.query(
            `SELECT u.id as user_id, u.college_id, u.email, sp.full_name as leader_name
             FROM roommate_groups rg
             JOIN student_profiles sp ON rg.leader_student_id = sp.id
             JOIN users u ON sp.user_id = u.id
             WHERE rg.id = $1`,
            [groupId]
          );
          const lRow = leaderEmailRes.rows[0];
          const inviteeName = acceptedRes.groupMembers?.find((m: any) => m.studentId === studentProfileId)?.fullName || 'Your roommate';
          if (lRow?.email) {
            await defaultEmailService.sendRoommateResponseEmail(lRow.email, {
              leaderName: lRow.leader_name || lRow.college_id,
              inviteeName,
              accepted: true,
              roomNumber: acceptedRes.roomNumber || '',
              seatLabel: acceptedRes.inviteeAllocation?.seatLabel,
            }).catch(() => {});
          }
        } catch {}
      }
      return acceptedRes;
    }

    const res = await this.db.query(
      `UPDATE roommate_group_members SET status = 'DECLINED', responded_at = CURRENT_TIMESTAMP
       WHERE group_id = $1 AND student_id = $2 AND status = 'PENDING'
       RETURNING id`,
      [groupId, studentProfileId]
    );

    if (res.rows.length === 0) {
      const existsRes = await this.db.query(
        `SELECT status FROM roommate_group_members WHERE group_id = $1 AND student_id = $2`,
        [groupId, studentProfileId]
      );
      if (existsRes.rows.length > 0) {
        throw new Error(`INVITE_NOT_PENDING: Roommate invitation is already ${existsRes.rows[0].status}`);
      }
      throw new Error('NOT_FOUND: Pending invitation for this group was not found');
    }

    // Retrieve canonical invitation and room context
    const groupContextRes = await this.db.query(
      `SELECT rg.id as group_id, rg.cycle_id, rg.leader_student_id, rg.preferred_room_id, r.room_number,
              r.floor_id, f.floor_number, b.id as building_id, b.name as building_name,
              sp.full_name as leader_name, sp.user_id as leader_user_id
       FROM roommate_groups rg
       JOIN rooms r ON rg.preferred_room_id = r.id
       JOIN floors f ON r.floor_id = f.id
       JOIN buildings b ON f.building_id = b.id
       JOIN student_profiles sp ON rg.leader_student_id = sp.id
       WHERE rg.id = $1`,
      [groupId]
    );

    let groupMembers: Array<{ studentId: string; fullName: string; priorityNumber: number; status: string }> = [];
    if (groupContextRes.rows.length > 0) {
      const memRes = await this.db.query(
        `SELECT rgm.student_id, rgm.priority_number, rgm.status, sp.full_name
         FROM roommate_group_members rgm
         JOIN student_profiles sp ON rgm.student_id = sp.id
         WHERE rgm.group_id = $1
         ORDER BY rgm.priority_number ASC`,
        [groupId]
      );
      groupMembers = memRes.rows.map(m => ({
        studentId: m.student_id,
        fullName: m.full_name,
        priorityNumber: m.priority_number,
        status: m.status,
      }));
    }

    const groupInfo = groupContextRes.rows[0];

    // Emit private response notification strictly back to the leader
    if (groupInfo && groupInfo.leader_user_id) {
      const responderRes = await this.db.query(
        `SELECT full_name FROM student_profiles WHERE id = $1`,
        [studentProfileId]
      );
      const responderName = responderRes.rows[0]?.full_name || 'A student';
      const notifId = `notif_rm_resp_${groupId}_${studentProfileId}`;

      await this.db.query(
        `INSERT INTO notifications (id, user_id, category, priority, title, message, target_audience, reference_id, reference_type, author_name)
         VALUES ($1, $2, 'NOTICE', 'NORMAL', $3, $4, 'STUDENT', $5, 'ROOMMATE_RESPONSE', $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          notifId,
          groupInfo.leader_user_id,
          `Roommate invitation declined`,
          `${responderName} has declined your roommate invitation.`,
          groupId,
          responderName,
        ]
      );
    }

    return {
      status: 'DECLINED',
      groupId,
      cycleId: groupInfo?.cycle_id,
      preferredRoomId: groupInfo?.preferred_room_id,
      roomNumber: groupInfo?.room_number,
      buildingId: groupInfo?.building_id,
      buildingName: groupInfo?.building_name,
      floorId: groupInfo?.floor_id,
      floorNumber: groupInfo?.floor_number,
      leaderName: groupInfo?.leader_name,
      groupMembers,
    };
  }

  /**
   * Get all active roommate-intent seats on a given floor/cycle.
   * If a roommate group has preferred room R, unallocated seats in room R with accepted group intent
   * are flagged as orange-state intent.
   */
  async getRoommateIntentSeats(floorId: string, cycleId: string): Promise<Record<string, { groupId: string; roomNumber: string; isIntent: boolean }>> {
    const res = await this.db.query(
      `SELECT s.id as seat_id, r.room_number, rg.id as group_id
       FROM seats s
       JOIN rooms r ON s.room_id = r.id
       JOIN roommate_groups rg ON rg.preferred_room_id = r.id AND rg.cycle_id = $1 AND rg.status = 'ACTIVE'
       JOIN roommate_group_members rgm ON rgm.group_id = rg.id AND rgm.status = 'ACCEPTED'
       LEFT JOIN allocations a ON s.id = a.seat_id AND a.status = 'CURRENT'
       WHERE r.floor_id = $2 AND a.id IS NULL AND s.status = 'ACTIVE'`,
      [cycleId, floorId]
    );

    const intentMap: Record<string, { groupId: string; roomNumber: string; isIntent: boolean }> = {};
    for (const row of res.rows) {
      intentMap[row.seat_id] = {
        groupId: row.group_id,
        roomNumber: row.room_number,
        isIntent: true,
      };
    }
    return intentMap;
  }

  /**
   * Get student's roommate invitations (incoming & outgoing)
   */
  async getStudentRoommateGroups(studentProfileId: string, cycleId: string) {
    const incomingRes = await this.db.query(
      `SELECT rg.id as group_id, rg.cycle_id, rg.preferred_room_id, r.room_number, r.capacity as room_capacity,
              sp.full_name as leader_name, sp.college_id as leader_college_id,
              rg.status as group_status, rgm.status as my_status, rgm.priority_number,
              rgm.preferred_seat_id, s.seat_label as assigned_seat_label,
              r.floor_id, f.floor_number, b.id as building_id, b.name as building_name
       FROM roommate_group_members rgm
       JOIN roommate_groups rg ON rgm.group_id = rg.id
       JOIN student_profiles sp ON rg.leader_student_id = sp.id
       JOIN rooms r ON rg.preferred_room_id = r.id
       JOIN floors f ON r.floor_id = f.id
       JOIN buildings b ON f.building_id = b.id
       LEFT JOIN allocations a ON rgm.student_id = a.student_id AND a.cycle_id = rg.cycle_id AND a.status = 'CURRENT'
       LEFT JOIN seats s ON COALESCE(a.seat_id, rgm.preferred_seat_id) = s.id
       WHERE rgm.student_id = $1 AND rg.cycle_id = $2 AND rg.leader_student_id != $1
       ORDER BY rg.created_at DESC`,
      [studentProfileId, cycleId]
    );

    const outgoingRes = await this.db.query(
      `SELECT rg.id as group_id, rg.cycle_id, rg.preferred_room_id, r.room_number, r.capacity as room_capacity,
              rg.status as group_status, r.floor_id, f.floor_number, b.id as building_id, b.name as building_name
       FROM roommate_groups rg
       JOIN rooms r ON rg.preferred_room_id = r.id
       JOIN floors f ON r.floor_id = f.id
       JOIN buildings b ON f.building_id = b.id
       WHERE rg.leader_student_id = $1 AND rg.cycle_id = $2
       ORDER BY rg.created_at DESC`,
      [studentProfileId, cycleId]
    );

    let outgoingMembers: any[] = [];
    if (outgoingRes.rows.length > 0) {
      const gId = outgoingRes.rows[0].group_id;
      const memRes = await this.db.query(
        `SELECT rgm.student_id, rgm.priority_number, rgm.status, rgm.preferred_seat_id,
                sp.full_name, sp.college_id, s.seat_label as assigned_seat_label
         FROM roommate_group_members rgm
         JOIN student_profiles sp ON rgm.student_id = sp.id
         LEFT JOIN allocations a ON rgm.student_id = a.student_id AND a.cycle_id = $2 AND a.status = 'CURRENT'
         LEFT JOIN seats s ON COALESCE(a.seat_id, rgm.preferred_seat_id) = s.id
         WHERE rgm.group_id = $1
         ORDER BY rgm.priority_number ASC`,
        [gId, cycleId]
      );
      outgoingMembers = memRes.rows;
    }

    return {
      incoming: incomingRes.rows,
      outgoing: outgoingRes.rows[0] ? { ...outgoingRes.rows[0], members: outgoingMembers } : null,
    };
  }
}
