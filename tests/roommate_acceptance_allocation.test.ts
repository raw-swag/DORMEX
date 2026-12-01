import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { FastifyInstance } from 'fastify';

describe('Roommate Invitation Acceptance to Transactional Linked Allocation Suite', () => {
  let app: FastifyInstance;
  let db: any;

  beforeAll(async () => {
    resetDatabaseInstance();
    db = getDatabaseService(true);
    app = await buildApp(db);
    await app.ready();
  }, 30000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it('1. Rejects roommate acceptance and rolls back cleanly when no active turn exists (priority enforcement)', async () => {
    // Demo 1 creates roommate group for Room 205 proposing Demo 2 (Rank #2) before cycle/turn starts
    const grpRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_001' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_001',
        roomId: 'rm_bvb_205',
        peerPriorityNumbers: [2],
      },
    });
    expect(grpRes.statusCode).toBe(201);
    const { groupId } = grpRes.json();

    // Invitee attempts to accept without an active turn -> must fail with 403 NOT_YOUR_TURN and roll back
    const failAccept = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_002' },
      payload: { studentProfileId: 'prof_demo_002', accept: true },
    });
    expect(failAccept.statusCode).toBe(403);
    expect(failAccept.json().error).toMatch(/NOT_YOUR_TURN/);

    // Verify full rollback: membership remains PENDING, group remains ACTIVE, no allocations created
    const memCheck = await db.query(
      `SELECT status FROM roommate_group_members WHERE group_id = $1 AND student_id = 'prof_demo_002'`,
      [groupId]
    );
    expect(memCheck.rows[0].status).toBe('PENDING');

    const grpCheck = await db.query(`SELECT status FROM roommate_groups WHERE id = $1`, [groupId]);
    expect(grpCheck.rows[0].status).toBe('ACTIVE');

    const allocCheck = await db.query(
      `SELECT id FROM allocations WHERE cycle_id = 'cyc_bvb_pilot_2026' AND student_id IN ('prof_demo_001', 'prof_demo_002') AND status = 'CURRENT'`
    );
    expect(allocCheck.rows.length).toBe(0);
  });

  it('2. Blocks duplicate pending invitation to the same student in the same room', async () => {
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_001' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_001',
        roomId: 'rm_bvb_205',
        peerPriorityNumbers: [2],
      },
    });
    expect(dupRes.statusCode).toBe(400);
    expect(dupRes.json().error).toMatch(/DUPLICATE_INVITATION/);
  });

  it('3. Complete 3-session workflow: Office starts cycle -> DEMO-001 invites -> DEMO-002 accepts -> both allocated distinct beds', async () => {
    // Device 1: Hostel Office starts allocation cycle
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/allocation-cycles/cyc_bvb_pilot_2026/start',
      headers: { 'x-user-id': 'usr_office' },
    });
    expect(startRes.statusCode).toBe(200);
    expect(startRes.json().status).toBe('ACTIVE');

    // Device 2: DEMO-001 joins queue and gets first-priority active turn
    const join1 = await app.inject({
      method: 'POST',
      url: '/api/allocation-cycles/cyc_bvb_pilot_2026/join',
      headers: { 'x-user-id': 'usr_demo_001' },
      payload: { studentProfileId: 'prof_demo_001' },
    });
    expect(join1.statusCode).toBe(200);
    const poolId = join1.json().poolId;

    const adv1 = await app.inject({
      method: 'POST',
      url: `/api/allocation-pools/${poolId}/advance`,
    });
    expect(adv1.statusCode).toBe(200);
    expect(adv1.json().session?.studentId).toBe('prof_demo_001');

    // Device 3: DEMO-002 sees incoming invitation sent by DEMO-001 in independent session
    const incRes = await app.inject({
      method: 'GET',
      url: '/api/roommate-groups/student/prof_demo_002?cycleId=cyc_bvb_pilot_2026',
      headers: { 'x-user-id': 'usr_demo_002' },
    });
    expect(incRes.statusCode).toBe(200);
    const pendingInvite = incRes.json().incoming.find((g: any) => g.preferred_room_id === 'rm_bvb_205');
    expect(pendingInvite).toBeDefined();
    expect(pendingInvite.my_status).toBe('PENDING');

    // Device 3: DEMO-002 accepts the invitation -> backend atomically allocates both beds
    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${pendingInvite.group_id}/respond`,
      headers: { 'x-user-id': 'usr_demo_002' },
      payload: { studentProfileId: 'prof_demo_002', accept: true },
    });
    expect(acceptRes.statusCode).toBe(200);
    const data = acceptRes.json();
    expect(data.status).toBe('ACCEPTED');
    expect(data.groupStatus).toBe('CONFIRMED');
    expect(data.preferredRoomId).toBe('rm_bvb_205');
    expect(data.roomNumber).toBe('205');
    expect(data.leaderAllocation.studentId).toBe('prof_demo_001');
    expect(data.inviteeAllocation.studentId).toBe('prof_demo_002');
    expect(data.leaderAllocation.seatId).not.toBe(data.inviteeAllocation.seatId);
    expect(data.leaderAllocation.roomId).toBe('rm_bvb_205');
    expect(data.inviteeAllocation.roomId).toBe('rm_bvb_205');

    // Verify floor occupancy reflects both allocated seats as taken
    const floorState = await app.inject({
      method: 'GET',
      url: '/api/floors/flr_bvb_2/state',
    });
    expect(floorState.statusCode).toBe(200);
    expect(floorState.json()[data.leaderAllocation.seatId]).toBe('taken');
    expect(floorState.json()[data.inviteeAllocation.seatId]).toBe('taken');

    // Verify allocation history recorded in audit_logs
    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/admin/audit-logs',
      headers: { 'x-user-id': 'usr_office' },
    });
    expect(auditRes.statusCode).toBe(200);
    const rmAudit = auditRes.json().find(
      (a: any) => a.action === 'ROOMMATE_ALLOCATION_CONFIRMED' && a.target_id === pendingInvite.group_id
    );
    expect(rmAudit).toBeDefined();

    // Verify duplicate acceptance is rejected with 409
    const dupAccept = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${pendingInvite.group_id}/respond`,
      headers: { 'x-user-id': 'usr_demo_002' },
      payload: { studentProfileId: 'prof_demo_002', accept: true },
    });
    expect(dupAccept.statusCode).toBe(409);
    expect(dupAccept.json().error).toMatch(/INVITE_UNAVAILABLE|INVITE_NOT_PENDING/);
  });

  it('4. Persists both allocations across session refresh and surfaces both in Hostel Office registry', async () => {
    const alloc1 = await app.inject({
      method: 'GET',
      url: '/api/students/prof_demo_001/allocation',
      headers: { 'x-user-id': 'usr_demo_001' },
    });
    const alloc2 = await app.inject({
      method: 'GET',
      url: '/api/students/prof_demo_002/allocation',
      headers: { 'x-user-id': 'usr_demo_002' },
    });
    expect(alloc1.statusCode).toBe(200);
    expect(alloc2.statusCode).toBe(200);
    expect(alloc1.json().room_number).toBe('205');
    expect(alloc2.json().room_number).toBe('205');
    expect(alloc1.json().seat_id).not.toBe(alloc2.json().seat_id);

    // Hostel Office / Admin registry shows both assignments
    const registryRes = await app.inject({
      method: 'GET',
      url: '/api/students',
      headers: { 'x-user-id': 'usr_office' },
    });
    expect(registryRes.statusCode).toBe(200);
    const students = registryRes.json();
    const s1 = students.find((s: any) => s.id === 'prof_demo_001');
    const s2 = students.find((s: any) => s.id === 'prof_demo_002');
    expect(s1.allocation_status).toBe('CURRENT');
    expect(s2.allocation_status).toBe('CURRENT');
    expect(s1.allocated_seat_id).toBe(alloc1.json().seat_id);
    expect(s2.allocated_seat_id).toBe(alloc2.json().seat_id);
  });

  it('5. Rejects occupied bed / insufficient available beds and rolls back transaction', async () => {
    // Demo 3 joins and gets active turn in MERIT pool
    const join3 = await app.inject({
      method: 'POST',
      url: '/api/allocation-cycles/cyc_bvb_pilot_2026/join',
      headers: { 'x-user-id': 'usr_demo_003' },
      payload: { studentProfileId: 'prof_demo_003' },
    });
    expect(join3.statusCode).toBe(200);
    const poolId = join3.json().poolId;
    await app.inject({ method: 'POST', url: `/api/allocation-pools/${poolId}/advance` });

    // Demo 3 invites Demo 4 to Room 205 (which already has 2/3 beds taken by Demo 1 & Demo 2 -> only 1 bed left!)
    const grpRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_003' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_003',
        roomId: 'rm_bvb_205',
        peerPriorityNumbers: [4],
      },
    });
    expect(grpRes.statusCode).toBe(201);
    const { groupId } = grpRes.json();

    const failAccept = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_004' },
      payload: { studentProfileId: 'prof_demo_004', accept: true },
    });
    expect(failAccept.statusCode).toBe(409);
    expect(failAccept.json().error).toMatch(/INSUFFICIENT_BEDS/);

    // Verify rollback: neither Demo 3 nor Demo 4 allocated, invite remains PENDING
    const memCheck = await db.query(
      `SELECT status FROM roommate_group_members WHERE group_id = $1 AND student_id = 'prof_demo_004'`,
      [groupId]
    );
    expect(memCheck.rows[0].status).toBe('PENDING');
  });

  it('6. Rejects ineligible / unverified-fee / missing-terms students and rolls back completely', async () => {
    // Create a group from Demo 3 (who has active turn) to Demo 5 (Rank #5) for Room 206
    const grpRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_003' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_003',
        roomId: 'rm_bvb_206',
        peerPriorityNumbers: [5],
      },
    });
    expect(grpRes.statusCode).toBe(201);
    const { groupId } = grpRes.json();

    // Temporarily revoke Demo 5's fee verification
    await db.query(`UPDATE student_profiles SET fee_status = 'SUBMITTED' WHERE id = 'prof_demo_005'`);
    const feeFail = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_005' },
      payload: { studentProfileId: 'prof_demo_005', accept: true },
    });
    expect(feeFail.statusCode).toBe(400);
    expect(feeFail.json().error).toMatch(/FEE_NOT_VERIFIED/);

    // Restore fee status, revoke eligibility -> must fail INELIGIBLE and roll back
    await db.query(`UPDATE student_profiles SET fee_status = 'VERIFIED', eligibility_status = 'INELIGIBLE' WHERE id = 'prof_demo_005'`);
    const eligFail = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_005' },
      payload: { studentProfileId: 'prof_demo_005', accept: true },
    });
    expect(eligFail.statusCode).toBe(400);
    expect(eligFail.json().error).toMatch(/INELIGIBLE/);

    // Verify membership stayed PENDING and neither student allocated
    const memCheck = await db.query(
      `SELECT status FROM roommate_group_members WHERE group_id = $1 AND student_id = 'prof_demo_005'`,
      [groupId]
    );
    expect(memCheck.rows[0].status).toBe('PENDING');
    const allocCheck = await db.query(
      `SELECT id FROM allocations WHERE cycle_id = 'cyc_bvb_pilot_2026' AND student_id IN ('prof_demo_003', 'prof_demo_005') AND status = 'CURRENT'`
    );
    expect(allocCheck.rows.length).toBe(0);

    // Restore Demo 5
    await db.query(`UPDATE student_profiles SET eligibility_status = 'ELIGIBLE' WHERE id = 'prof_demo_005'`);
  });

  it('7. Enforces authorization: prevents cross-student invite acceptance & allows clean decline', async () => {
    const grpRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_003' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_003',
        roomId: 'rm_bvb_207',
        peerPriorityNumbers: [4],
      },
    });
    expect(grpRes.statusCode).toBe(201);
    const { groupId } = grpRes.json();

    // Demo 5 attempts to accept Demo 4's invite -> 403 FORBIDDEN
    const idor1 = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_005' },
      payload: { studentProfileId: 'prof_demo_004', accept: true },
    });
    expect(idor1.statusCode).toBe(403);
    expect(idor1.json().error).toMatch(/FORBIDDEN/);

    // Demo 5 attempts to accept using own profile ID on a group they were not invited to -> 403 FORBIDDEN
    const idor2 = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_005' },
      payload: { studentProfileId: 'prof_demo_005', accept: true },
    });
    expect(idor2.statusCode).toBe(403);
    expect(idor2.json().error).toMatch(/FORBIDDEN/);

    // Demo 4 declines cleanly -> status DECLINED, no allocation created
    const declineRes = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_004' },
      payload: { studentProfileId: 'prof_demo_004', accept: false },
    });
    expect(declineRes.statusCode).toBe(200);
    expect(declineRes.json().status).toBe('DECLINED');
  });

  it('8. Rejects missing terms acknowledgement & single-occupant rooms with complete rollback', async () => {
    // Single-occupant room (rm_bvb_262 capacity = 1) must be rejected
    const singleRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_003' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_003',
        roomId: 'rm_bvb_262',
        peerPriorityNumbers: [4],
      },
    });
    expect(singleRes.statusCode).toBe(400);
    expect(singleRes.json().error).toMatch(/ROOM_CAPACITY_INVALID|EXCEEDS_CAPACITY/);

    // Create invite for Room 208 to Demo 4, then remove Demo 4's terms acknowledgement
    const grpRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_003' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_003',
        roomId: 'rm_bvb_208',
        peerPriorityNumbers: [4],
      },
    });
    expect(grpRes.statusCode).toBe(201);
    const { groupId } = grpRes.json();

    await db.query(`DELETE FROM terms_acknowledgements WHERE student_id = 'prof_demo_004'`);
    const termsFail = await app.inject({
      method: 'POST',
      url: `/api/roommate-groups/${groupId}/respond`,
      headers: { 'x-user-id': 'usr_demo_004' },
      payload: { studentProfileId: 'prof_demo_004', accept: true },
    });
    expect(termsFail.statusCode).toBe(400);
    expect(termsFail.json().error).toMatch(/TERMS_NOT_ACCEPTED/);

    const memCheck = await db.query(
      `SELECT status FROM roommate_group_members WHERE group_id = $1 AND student_id = 'prof_demo_004'`,
      [groupId]
    );
    expect(memCheck.rows[0].status).toBe('PENDING');

    // Re-seed Demo 4 terms acknowledgement for subsequent tests
    await db.query(
      `INSERT INTO terms_acknowledgements (id, student_id, terms_document_id, terms_version, accepted_at)
       VALUES ('ack_demo_004_v1', 'prof_demo_004', 'terms_v1', 1, CURRENT_TIMESTAMP)
       ON CONFLICT (student_id, terms_version) DO NOTHING`
    );
  });

  it('9. Serializes concurrent accept attempts cleanly without duplicate allocation or bed conflict', async () => {
    // Demo 3 (active turn) invites Demo 4 for Room 209
    const grpRes = await app.inject({
      method: 'POST',
      url: '/api/roommate-groups',
      headers: { 'x-user-id': 'usr_demo_003' },
      payload: {
        cycleId: 'cyc_bvb_pilot_2026',
        leaderStudentId: 'prof_demo_003',
        roomId: 'rm_bvb_209',
        peerPriorityNumbers: [4],
      },
    });
    expect(grpRes.statusCode).toBe(201);
    const { groupId } = grpRes.json();

    // Fire two concurrent accept requests
    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/roommate-groups/${groupId}/respond`,
        headers: { 'x-user-id': 'usr_demo_004' },
        payload: { studentProfileId: 'prof_demo_004', accept: true },
      }),
      app.inject({
        method: 'POST',
        url: `/api/roommate-groups/${groupId}/respond`,
        headers: { 'x-user-id': 'usr_demo_004' },
        payload: { studentProfileId: 'prof_demo_004', accept: true },
      }),
    ]);

    const codes = [r1.statusCode, r2.statusCode].sort();
    expect(codes).toEqual([200, 409]);

    const allocs = await db.query(
      `SELECT student_id, seat_id FROM allocations WHERE cycle_id = 'cyc_bvb_pilot_2026' AND student_id IN ('prof_demo_003', 'prof_demo_004') AND status = 'CURRENT'`
    );
    expect(allocs.rows.length).toBe(2);
    expect(allocs.rows[0].seat_id).not.toBe(allocs.rows[1].seat_id);
  });
});
