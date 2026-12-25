/**
 * DORMEX Phase 3B.5C.13: Real Staging Allocation Engine & Concurrency Validation
 *
 * Executes against dormex_staging (dormex_staging_runtime_v2, pooled) using an
 * isolated synthetic allocation cycle, room, contested seat, and synthetic students.
 * Never modifies existing real student records or existing allocation cycles.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

const envPath = path.resolve(process.cwd(), '.env.staging.local');
const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

process.env.DORMEX_APP_ENV = 'staging';
process.env.NODE_ENV = 'production';
process.env.EXPECTED_DATABASE_NAME = parsedEnv.EXPECTED_DATABASE_NAME || 'dormex_staging';
process.env.EXPECTED_DATABASE_HOST = parsedEnv.EXPECTED_DATABASE_HOST || '';
process.env.DATABASE_URL = parsedEnv.STAGING_RUNTIME_DATABASE_URL || '';
process.env.JWT_SECRET = parsedEnv.JWT_SECRET || '';
process.env.COOKIE_SECRET = parsedEnv.COOKIE_SECRET || '';
process.env.STAGING_EMAIL_ALLOWLIST = parsedEnv.STAGING_EMAIL_ALLOWLIST || '';
process.env.PG_CONNECTION_TIMEOUT_MS = '30000';

async function main() {
  const { buildApp } = await import('../src/app.js');
  const { getDatabaseService } = await import('../src/db/index.js');
  const { AuthService } = await import('../src/auth/service.js');

  const outbox: Array<{ to: string; subject: string; text?: string }> = [];
  const emailProvider = {
    name: 'STAGING_E2E_IN_MEMORY',
    async sendEmail(payload: any) {
      outbox.push(payload);
      return { success: true, messageId: `e2e_${Date.now()}`, provider: 'STAGING_E2E_IN_MEMORY' };
    },
  };

  const app = await buildApp(undefined, { emailProvider });
  const db = await getDatabaseService();
  const authService = new AuthService(db);

  const runId = `13_${Date.now()}`;
  const results: Record<string, any> = {
    runId,
    timestamp: new Date().toISOString(),
    environment: {},
    manifest: {},
    workflowTests: {},
    concurrencyTest: {},
    dbIntegrity: {},
  };

  try {
    // 1. Mandatory Environment & Safety Checks
    const envCheck = await db.query(`
      SELECT current_database() AS db,
             current_user AS usr,
             has_schema_privilege(current_user, 'public', 'CREATE') AS can_ddl
    `);
    const envRow = envCheck.rows[0];
    results.environment = {
      database: envRow.db,
      user: envRow.usr,
      canDdl: envRow.can_ddl,
    };
    if (envRow.db !== 'dormex_staging' || envRow.usr !== 'dormex_staging_runtime_v2' || envRow.can_ddl !== false) {
      throw new Error(`SAFETY_ABORT: Unexpected environment: ${JSON.stringify(envRow)}`);
    }

    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    // Find an existing college_ref_id to attach isolated synthetic building/cycle
    const collegeRes = await db.query(`SELECT id FROM colleges LIMIT 1`);
    const collegeId = collegeRes.rows[0]?.id || null;

    // Create isolated synthetic building, floor, room, and contested seat
    const bldId = `bld_e2e_${runId}`;
    const flrId = `flr_e2e_${runId}`;
    const rmId = `rm_e2e_${runId}`;
    const seatContestedId = `seat_e2e_c_${runId}`;
    const seatSecondId = `seat_e2e_s_${runId}`;
    const cycleId = `cyc_e2e_${runId}`;
    const poolId = `pool_e2e_${runId}`;

    await db.query(
      `INSERT INTO buildings (id, name, code, gender_designation, is_active, college_ref_id)
       VALUES ($1, $2, $3, 'BOYS', true, $4)`,
      [bldId, `E2E Synthetic Block ${runId}`, `E2E${runId.slice(-4)}`, collegeId]
    );
    await db.query(
      `INSERT INTO floors (id, building_id, floor_number, label)
       VALUES ($1, $2, 1, 'Floor 1')`,
      [flrId, bldId]
    );
    await db.query(
      `INSERT INTO rooms (id, floor_id, room_number, capacity)
       VALUES ($1, $2, '101', 2)`,
      [rmId, flrId]
    );
    await db.query(
      `INSERT INTO seats (id, room_id, seat_label, status)
       VALUES ($1, $2, 'A', 'ACTIVE'), ($3, $2, 'B', 'ACTIVE')`,
      [seatContestedId, rmId, seatSecondId]
    );

    await db.query(
      `INSERT INTO allocation_cycles (
         id, name, academic_year, status,
         max_admitted_capacity, standard_admission_capacity, reserved_priority_capacity,
         priority_window_closes_at, college_ref_id
       ) VALUES ($1, $2, 1, 'ACTIVE', 20, 15, 5, NOW() + INTERVAL '2 hours', $3)`,
      [cycleId, `E2E Synthetic Cycle ${runId}`, collegeId]
    );
    const poolBId = `pool_e2e_b_${runId}`;
    await db.query(
      `INSERT INTO allocation_pools (id, cycle_id, name, academic_year, quota_category)
       VALUES ($1, $2, 'E2E Pool A', 1, 'GENERAL'),
              ($3, $2, 'E2E Pool B', 1, 'MANAGEMENT')`,
      [poolId, cycleId, poolBId]
    );

    // Create 3 synthetic students:
    // - stuA: eligible, priority 10
    // - stuB: eligible, priority 11
    // - stuIneligible: INELIGIBLE, priority 12
    const stuPass = `E2ePass!${runId}`;
    const stuHash = authService.hashPassword(stuPass);

    const createSyntheticStudent = async (suffix: string, usn: string, priority: number, eligibility: string, quota = 'GENERAL') => {
      const userId = `usr_e2e_${suffix}_${runId}`;
      const profId = `prof_e2e_${suffix}_${runId}`;
      await db.query(
        `INSERT INTO users (id, college_id, email, password_hash, full_name, is_active, activated_at, must_change_password, college_ref_id)
         VALUES ($1, $2, $3, $4, $5, true, NOW(), false, $6)`,
        [userId, usn, `${usn.toLowerCase()}@sit.ac.in`, stuHash, `E2E Student ${suffix}`, collegeId]
      );
      await db.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type)
         SELECT $1, $2, id, 'STUDENT' FROM roles WHERE name = 'STUDENT' ON CONFLICT DO NOTHING`,
        [`ur_e2e_${suffix}_${runId}`, userId]
      );
      await db.query(
        `INSERT INTO student_profiles (
           id, user_id, college_id, full_name, gender, department, academic_year, quota_category, assigned_priority,
           eligibility_status, fee_status, profile_status, college_ref_id
         ) VALUES ($1, $2, $3, $4, 'MALE', 'CSE', 1, $5, $6, $7, 'PAID', 'VERIFIED', $8)`,
        [profId, userId, usn, `E2E Student ${suffix}`, quota, priority, eligibility, collegeId]
      );
      await db.query(
        `INSERT INTO terms_acknowledgements (id, student_id, terms_document_id, terms_version)
         VALUES ($1, $2, 'terms_v1', 1) ON CONFLICT DO NOTHING`,
        [`ack_e2e_${suffix}_${runId}`, profId]
      );
      return { userId, profId, usn };
    };

    const suffix3 = String(Date.now()).slice(-3);
    const basePrio = 9000 + Number(suffix3);
    const stuA = await createSyntheticStudent('a', `1SI25CS${suffix3}1`, basePrio + 1, 'ELIGIBLE', 'GENERAL');
    const stuB = await createSyntheticStudent('b', `1SI25CS${suffix3}2`, basePrio + 2, 'ELIGIBLE', 'MANAGEMENT');
    const stuIneligible = await createSyntheticStudent('c', `1SI25CS${suffix3}3`, basePrio + 3, 'INELIGIBLE', 'GENERAL');

    results.manifest = {
      collegeId,
      buildingId: bldId,
      floorId: flrId,
      roomId: rmId,
      seatContestedId,
      seatSecondId,
      cycleId,
      poolId,
      students: { stuA, stuB, stuIneligible },
    };

    // Login helper
    const loginStudent = async (usn: string) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: usn, password: stuPass }),
      });
      const body: any = await res.json();
      return { status: res.status, token: body.token };
    };

    const authA = await loginStudent(stuA.usn);
    const authB = await loginStudent(stuB.usn);
    const authIneligible = await loginStudent(stuIneligible.usn);

    const headersA = { 'Content-Type': 'application/json', Authorization: `Bearer ${authA.token}` };
    const headersB = { 'Content-Type': 'application/json', Authorization: `Bearer ${authB.token}` };
    const headersIneligible = { 'Content-Type': 'application/json', Authorization: `Bearer ${authIneligible.token}` };

    // Workflow Test 1: Retrieve allocation-cycle information
    const cyclesRes = await fetch(`${baseUrl}/api/allocation-cycles`, { headers: headersA });
    results.workflowTests.getCycles = { status: cyclesRes.status, ok: cyclesRes.ok };

    // Workflow Test 2: Attempt join with INELIGIBLE student
    const ineligibleJoinRes = await fetch(`${baseUrl}/api/allocation-cycles/${cycleId}/join`, {
      method: 'POST',
      headers: headersIneligible,
      body: JSON.stringify({ studentProfileId: stuIneligible.profId }),
    });
    results.workflowTests.ineligibleJoin = {
      status: ineligibleJoinRes.status,
      body: await ineligibleJoinRes.json(),
    };

    // Workflow Test 3: Direct API request bypassing turn (confirmSeat without active session)
    const fakeSessId = `sess_fake_${runId}`;
    const bypassRes = await fetch(`${baseUrl}/api/booking-sessions/${fakeSessId}/confirm-seat`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({ seatId: seatContestedId, idempotencyKey: `idem_bypass_${runId}` }),
    });
    results.workflowTests.bypassTurn = {
      status: bypassRes.status,
      body: await bypassRes.json(),
    };

    // Setup ACTIVE booking sessions for stuA and stuB to test genuine concurrent contested-seat race
    const sessAId = `sess_e2e_a_${runId}`;
    const sessBId = `sess_e2e_b_${runId}`;
    await db.query(
      `INSERT INTO booking_sessions (id, cycle_id, pool_id, student_id, status, started_at, expires_at)
       VALUES ($1, $2, $3, $4, 'ACTIVE', NOW(), NOW() + INTERVAL '10 minutes'),
              ($5, $2, $6, $7, 'ACTIVE', NOW(), NOW() + INTERVAL '10 minutes')`,
      [sessAId, cycleId, poolId, stuA.profId, sessBId, poolBId, stuB.profId]
    );

    const beforeDb = await db.query(
      `SELECT id, status FROM seats WHERE id = $1`,
      [seatContestedId]
    );

    // CRITICAL: Genuine Concurrent Allocation Test via Promise.all
    const t0 = Date.now();
    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/booking-sessions/${sessAId}/confirm-seat`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({ seatId: seatContestedId, idempotencyKey: `idem_a_${runId}` }),
      }).then(async (r) => ({ status: r.status, atMs: Date.now() - t0, body: await r.json() })),
      fetch(`${baseUrl}/api/booking-sessions/${sessBId}/confirm-seat`, {
        method: 'POST',
        headers: headersB,
        body: JSON.stringify({ seatId: seatContestedId, idempotencyKey: `idem_b_${runId}` }),
      }).then(async (r) => ({ status: r.status, atMs: Date.now() - t0, body: await r.json() })),
    ]);

    const afterAlloc = await db.query(
      `SELECT id, student_id, seat_id, status FROM allocations WHERE seat_id = $1`,
      [seatContestedId]
    );
    const afterRoom = await db.query(
      `SELECT r.capacity,
              (SELECT COUNT(*)::int FROM seats s WHERE s.room_id = r.id AND s.status = 'OCCUPIED') AS occupied_seats
       FROM rooms r WHERE r.id = $1`,
      [rmId]
    );
    const afterSeat = await db.query(
      `SELECT id, status FROM seats WHERE id = $1`,
      [seatContestedId]
    );
    const auditRes = await db.query(
      `SELECT action, target_id FROM audit_logs WHERE target_id IN ($1, $2) ORDER BY created_at DESC LIMIT 10`,
      [seatContestedId, afterAlloc.rows[0]?.id || 'none']
    );

    results.concurrencyTest = {
      beforeSeat: beforeDb.rows[0],
      requestA: { studentId: stuA.profId, ...resA },
      requestB: { studentId: stuB.profId, ...resB },
      afterAllocations: afterAlloc.rows,
      afterRoom: afterRoom.rows[0],
      afterSeat: afterSeat.rows[0],
      auditLogs: auditRes.rows,
    };

    // Database Integrity Verification
    const dupSeatAlloc = await db.query(
      `SELECT seat_id, COUNT(*)::int AS cnt FROM allocations WHERE status = 'CURRENT' GROUP BY seat_id HAVING COUNT(*) > 1`
    );
    const dupStudentAlloc = await db.query(
      `SELECT student_id, cycle_id, COUNT(*)::int AS cnt FROM allocations WHERE status = 'CURRENT' GROUP BY student_id, cycle_id HAVING COUNT(*) > 1`
    );
    const overCapRooms = await db.query(
      `SELECT r.id, r.capacity,
              (SELECT COUNT(*)::int FROM seats s WHERE s.room_id = r.id AND s.status = 'OCCUPIED') AS occupied_seats
       FROM rooms r
       WHERE (SELECT COUNT(*)::int FROM seats s WHERE s.room_id = r.id AND s.status = 'OCCUPIED') > r.capacity`
    );
    const migrationCount = await db.query(`SELECT COUNT(*)::int AS cnt FROM schema_migrations`);

    results.dbIntegrity = {
      duplicateSeatAllocations: dupSeatAlloc.rows.length,
      duplicateStudentAllocations: dupStudentAlloc.rows.length,
      overCapacityRooms: overCapRooms.rows.length,
      migrationCount: migrationCount.rows[0].cnt,
    };

    console.log(JSON.stringify(results, null, 2));
  } finally {
    await app.close();
    await db.close();
  }
}

main().catch((err) => {
  console.error('STAGING_ALLOCATION_E2E_FAILED:', err);
  process.exit(1);
});
