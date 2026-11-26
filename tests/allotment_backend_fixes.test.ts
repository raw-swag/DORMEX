import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { AllocationEngineService } from '../src/allocation/engine.js';
import { AuthActor } from '../src/auth/policy.js';

describe('Allotment Backend Fixes & Verification', () => {
  let app: any;
  let db: any;
  let engine: AllocationEngineService;

  beforeAll(async () => {
    resetDatabaseInstance();
    db = getDatabaseService(true);
    const fastifyApp = await buildApp(db);
    await fastifyApp.ready();
    app = fastifyApp.server;
    engine = new AllocationEngineService(db);
  }, 30000);

  it('1. confirmSeat enforces can(actor, "allocation.confirm") policy checks', async () => {
    const unauthorizedActor: AuthActor = {
      id: 'usr_proctor_test',
      role: 'PROCTOR', // PROCTOR does not possess 'allocation.confirm'
      scope_type: 'SYSTEM',
    };

    // Attempting confirm without proper actor permissions must fail fast
    await expect(
      engine.confirmSeat('sess_fake', 'seat_fake', unauthorizedActor)
    ).rejects.toThrow(/FORBIDDEN: Insufficient permissions to confirm allocation/);
  });

  it('2. confirmSeat returns enriched payload (roomNumber, seatLabel, buildingName, confirmedAt)', async () => {
    const cycleId = 'test_allot_enrich_cyc';
    const poolId = 'test_pool_enrich_1';
    const studentId = 'stu_enrich_001';
    const sessionId = 'sess_enrich_001';
    const userId = 'usr_enrich_001';

    // Insert user first to satisfy foreign key
    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active)
       VALUES ($1, '1SI25CS999', 'enrich@test.edu', 'Enrich Student', 'hash', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [userId]
    );

    // Setup cycle & pool
    await db.query(
      `INSERT INTO allocation_cycles (id, name, academic_year, status, turn_duration_seconds)
       VALUES ($1, 'Test Enrich Cycle', 2026, 'ACTIVE', 120)`,
      [cycleId]
    );

    await db.query(
      `INSERT INTO allocation_pools (id, cycle_id, name, quota_category, academic_year, is_active)
       VALUES ($1, $2, 'Enrich Pool', 'GENERAL', 2026, TRUE)`,
      [poolId, cycleId]
    );

    // Pick an existing active seat from seed
    const seatRes = await db.query(
      `SELECT s.id, s.room_id, r.room_number, b.name as building_name
       FROM seats s
       JOIN rooms r ON s.room_id = r.id
       JOIN floors f ON r.floor_id = f.id
       JOIN buildings b ON f.building_id = b.id
       WHERE s.status = 'ACTIVE' AND r.is_blocked = FALSE AND b.is_active = TRUE
       LIMIT 1`
    );
    expect(seatRes.rows.length).toBeGreaterThan(0);
    const targetSeat = seatRes.rows[0];

    // Ensure student profile exists with all mandatory fields
    await db.query(
      `INSERT INTO student_profiles (id, user_id, college_id, full_name, department, gender, quota_category, academic_year, eligibility_status)
       VALUES ($1, $2, '1SI25CS999', 'Enrich Student', 'CSE', 'MALE', 'GENERAL', 2, 'ELIGIBLE')
       ON CONFLICT (id) DO UPDATE SET eligibility_status = 'ELIGIBLE'`,
      [studentId, userId]
    );

    // Create active booking session
    const expiresAt = new Date(Date.now() + 60000).toISOString();
    await db.query(
      `INSERT INTO booking_sessions (id, cycle_id, pool_id, student_id, status, started_at, expires_at)
       VALUES ($1, $2, $3, $4, 'ACTIVE', CURRENT_TIMESTAMP, $5)`,
      [sessionId, cycleId, poolId, studentId, expiresAt]
    );

    await db.query(
      `INSERT INTO waiting_room_entries (id, cycle_id, pool_id, student_id, priority_number, status)
       VALUES ($1, $2, $3, $4, 1, 'ACTIVE_TURN')`,
      [`wre_${cycleId}_${studentId}`, cycleId, poolId, studentId]
    );

    const studentActor: AuthActor = {
      id: userId,
      role: 'STUDENT',
      scope_type: 'STUDENT',
      student_profile_id: studentId,
    };

    const confirmResult = await engine.confirmSeat(sessionId, targetSeat.id, studentActor, 'idem_enrich_123');

    expect(confirmResult.allocationId).toBeDefined();
    expect(confirmResult.seatId).toBe(targetSeat.id);
    expect(confirmResult.studentId).toBe(studentId);
    expect(confirmResult.status).toBe('CURRENT');
    expect(confirmResult.roomNumber).toBe(targetSeat.room_number);
    expect(confirmResult.buildingName).toBe(targetSeat.building_name);
    expect(confirmResult.cycleId).toBe(cycleId);
    expect(confirmResult.confirmedAt).toBeDefined();

    // Verify idempotency return also includes enriched details
    const idemResult = await engine.confirmSeat(sessionId, targetSeat.id, studentActor, 'idem_enrich_123');
    expect(idemResult.allocationId).toBe(confirmResult.allocationId);
    expect(idemResult.roomNumber).toBe(targetSeat.room_number);
    expect(idemResult.buildingName).toBe(targetSeat.building_name);
  });

  it('3. getActiveTurn provides pool-level isolation for parallel pools', async () => {
    const cycleId = 'test_allot_parallel_cyc';
    const poolA = 'test_pool_para_A';
    const poolB = 'test_pool_para_B';
    const studentA = 'stu_para_001';
    const studentB = 'stu_para_002';
    const sessA = 'sess_para_001';
    const sessB = 'sess_para_002';
    const usrA = 'usr_p1';
    const usrB = 'usr_p2';

    // Insert users to satisfy foreign keys
    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active)
       VALUES ($1, '1SI25CS881', 'pa@test.edu', 'Student Para A', 'hash', TRUE),
              ($2, '1SI25CS882', 'pb@test.edu', 'Student Para B', 'hash', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [usrA, usrB]
    );

    await db.query(
      `INSERT INTO allocation_cycles (id, name, academic_year, status, turn_duration_seconds)
       VALUES ($1, 'Parallel Pool Cycle', 2026, 'ACTIVE', 120)`,
      [cycleId]
    );

    await db.query(
      `INSERT INTO allocation_pools (id, cycle_id, name, quota_category, academic_year, is_active)
       VALUES ($1, $2, 'Pool A', 'GENERAL', 2026, TRUE),
              ($3, $2, 'Pool B', 'MERIT', 2026, TRUE)`,
      [poolA, cycleId, poolB]
    );

    await db.query(
      `INSERT INTO student_profiles (id, user_id, college_id, full_name, department, gender, quota_category, academic_year, eligibility_status)
       VALUES ($1, $3, '1SI25CS881', 'Student Para A', 'CSE', 'MALE', 'GENERAL', 2, 'ELIGIBLE'),
              ($2, $4, '1SI25CS882', 'Student Para B', 'ISE', 'FEMALE', 'MERIT', 2, 'ELIGIBLE')
       ON CONFLICT (id) DO UPDATE SET eligibility_status = 'ELIGIBLE'`,
      [studentA, studentB, usrA, usrB]
    );

    const exp = new Date(Date.now() + 60000).toISOString();
    await db.query(
      `INSERT INTO booking_sessions (id, cycle_id, pool_id, student_id, status, started_at, expires_at)
       VALUES ($1, $2, $3, $4, 'ACTIVE', CURRENT_TIMESTAMP, $5),
              ($6, $2, $7, $8, 'ACTIVE', CURRENT_TIMESTAMP, $5)`,
      [sessA, cycleId, poolA, studentA, exp, sessB, poolB, studentB]
    );

    // Query active turn specific to pool A
    const turnA = await engine.getActiveTurn(cycleId, poolA);
    expect(turnA.hasActiveTurn).toBe(true);
    expect(turnA.session?.poolId).toBe(poolA);
    expect(turnA.session?.studentId).toBe(studentA);

    // Query active turn specific to pool B
    const turnB = await engine.getActiveTurn(cycleId, poolB);
    expect(turnB.hasActiveTurn).toBe(true);
    expect(turnB.session?.poolId).toBe(poolB);
    expect(turnB.session?.studentId).toBe(studentB);

    // Test endpoint via request(app)
    const resA = await request(app).get(`/api/allocation-pools/${poolA}/active-turn`);
    expect(resA.status).toBe(200);
    expect(resA.body.session.studentId).toBe(studentA);

    const resB = await request(app).get(`/api/allocation-pools/${poolB}/active-turn`);
    expect(resB.status).toBe(200);
    expect(resB.body.session.studentId).toBe(studentB);
  });
});
