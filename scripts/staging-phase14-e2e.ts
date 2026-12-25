/**
 * DORMEX Phase 3B.5C.14: Allocation Turn Enforcement, Eligibility & Fee Verification E2E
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

  const emailProvider = {
    name: 'STAGING_E2E_IN_MEMORY',
    async sendEmail() {
      return { success: true, messageId: `e2e_${Date.now()}`, provider: 'STAGING_E2E_IN_MEMORY' };
    },
  };

  const app = await buildApp(undefined, { emailProvider });
  const db = await getDatabaseService();
  const authService = new AuthService(db);

  const runId = `14_${Date.now()}`;
  const results: Record<string, any> = {
    runId,
    timestamp: new Date().toISOString(),
    environment: {},
    turnEnforcement: {},
    eligibilityWorkflow: {},
    feeWorkflow: {},
    dbIntegrity: {},
  };

  try {
    const envCheck = await db.query(`
      SELECT current_database() AS db,
             current_user AS usr,
             has_schema_privilege(current_user, 'public', 'CREATE') AS can_ddl
    `);
    results.environment = envCheck.rows[0];
    if (envCheck.rows[0].db !== 'dormex_staging' || envCheck.rows[0].usr !== 'dormex_staging_runtime_v2' || envCheck.rows[0].can_ddl !== false) {
      throw new Error(`SAFETY_ABORT: Unexpected environment: ${JSON.stringify(envCheck.rows[0])}`);
    }

    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
    const collegeRes = await db.query(`SELECT id FROM colleges LIMIT 1`);
    const collegeId = collegeRes.rows[0]?.id || null;

    // Create synthetic HOSTEL_OFFICE staff user
    const staffPass = `StaffPass!${runId}`;
    const staffHash = authService.hashPassword(staffPass);
    const staffId = `usr_e2e_office_${runId}`;
    const staffCid = `OFF_E2E_${runId.slice(-6)}`;
    await db.query(
      `INSERT INTO users (id, college_id, email, password_hash, full_name, is_active, activated_at, must_change_password, college_ref_id)
       VALUES ($1, $2, $3, $4, 'E2E Hostel Office', true, NOW(), false, $5)`,
      [staffId, staffCid, `office_${runId}@sit.ac.in`, staffHash, collegeId]
    );
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id, scope_type)
       SELECT $1, $2, id, 'SYSTEM' FROM roles WHERE name = 'HOSTEL_OFFICE' ON CONFLICT DO NOTHING`,
      [`ur_e2e_off_${runId}`, staffId]
    );

    const b64u = (v: any) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const hdr = b64u({ alg: 'HS256', typ: 'JWT' });
    const pld = b64u({
      sub: staffId,
      role: 'HOSTEL_OFFICE',
      sessionVersion: 1,
      mfaVerified: true,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const sig = crypto.createHmac('sha256', process.env.JWT_SECRET!).update(`${hdr}.${pld}`).digest('base64url');
    const staffToken = `${hdr}.${pld}.${sig}`;
    const staffHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` };

    // Create 2 synthetic students
    const stuPass = `StuPass!${runId}`;
    const stuHash = authService.hashPassword(stuPass);
    const suffix3 = String(Date.now()).slice(-3);
    const basePrio = 9400 + Number(suffix3);

    const mkStudent = async (tag: string, usn: string, prio: number) => {
      const uid = `usr_e2e_${tag}_${runId}`;
      const pid = `prof_e2e_${tag}_${runId}`;
      await db.query(
        `INSERT INTO users (id, college_id, email, password_hash, full_name, is_active, activated_at, must_change_password, college_ref_id)
         VALUES ($1, $2, $3, $4, $5, true, NOW(), false, $6)`,
        [uid, usn, `${usn.toLowerCase()}@sit.ac.in`, stuHash, `E2E ${tag}`, collegeId]
      );
      await db.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type)
         SELECT $1, $2, id, 'STUDENT' FROM roles WHERE name = 'STUDENT' ON CONFLICT DO NOTHING`,
        [`ur_e2e_${tag}_${runId}`, uid]
      );
      await db.query(
        `INSERT INTO student_profiles (
           id, user_id, college_id, full_name, gender, department, academic_year, quota_category, assigned_priority,
           eligibility_status, fee_status, profile_status, college_ref_id
         ) VALUES ($1, $2, $3, $4, 'MALE', 'CSE', 1, 'GENERAL', $5, 'PENDING', 'UNPAID', 'VERIFIED', $6)`,
        [pid, uid, usn, `E2E ${tag}`, prio, collegeId]
      );
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: usn, password: stuPass }),
      });
      const loginBody: any = await loginRes.json();
      return { uid, pid, usn, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginBody.token}` } };
    };

    const stu1 = await mkStudent('s1', `1SI25CS${suffix3}4`, basePrio + 1);
    const stu2 = await mkStudent('s2', `1SI25CS${suffix3}5`, basePrio + 2);

    // 1. Eligibility Workflow
    const selfApproveRes = await fetch(`${baseUrl}/api/students/${stu1.pid}/eligibility`, {
      method: 'PUT',
      headers: stu1.headers,
      body: JSON.stringify({ status: 'ELIGIBLE' }),
    });
    const officeApproveRes = await fetch(`${baseUrl}/api/students/${stu1.pid}/eligibility`, {
      method: 'PUT',
      headers: staffHeaders,
      body: JSON.stringify({ status: 'ELIGIBLE' }),
    });
    const officeRejectRes = await fetch(`${baseUrl}/api/students/${stu2.pid}/eligibility`, {
      method: 'PUT',
      headers: staffHeaders,
      body: JSON.stringify({ status: 'INELIGIBLE' }),
    });

    results.eligibilityWorkflow = {
      selfApprove: { status: selfApproveRes.status, body: await selfApproveRes.json() },
      officeApprove: { status: officeApproveRes.status, body: await officeApproveRes.json() },
      officeReject: { status: officeRejectRes.status, body: await officeRejectRes.json() },
    };

    // 2. Fee Verification Workflow
    const selfFeeRes = await fetch(`${baseUrl}/api/students/${stu1.pid}/verify-fee`, {
      method: 'PUT',
      headers: stu1.headers,
      body: JSON.stringify({ paymentReference: `PAY-SELF-${runId}` }),
    });
    const officeFeeRes = await fetch(`${baseUrl}/api/students/${stu1.pid}/verify-fee`, {
      method: 'PUT',
      headers: staffHeaders,
      body: JSON.stringify({ status: 'VERIFIED' }),
    });
    const stu1Db = await db.query(`SELECT eligibility_status, fee_status FROM student_profiles WHERE id = $1`, [stu1.pid]);

    results.feeWorkflow = {
      selfVerify: { status: selfFeeRes.status, body: await selfFeeRes.json() },
      officeVerify: { status: officeFeeRes.status, body: await officeFeeRes.json() },
      dbStateAfter: stu1Db.rows[0],
    };

    // 3. Valid Booking Session Turn Enforcement (stu2 tries to confirm using stu1's ACTIVE session)
    const cycRes = await db.query(`SELECT id FROM allocation_cycles WHERE status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1`);
    const cycleId = cycRes.rows[0]?.id;
    const poolRes = await db.query(`SELECT id FROM allocation_pools WHERE cycle_id = $1 LIMIT 1`, [cycleId]);
    const poolId = poolRes.rows[0]?.id;
    const seatRes = await db.query(`SELECT id FROM seats WHERE status = 'ACTIVE' LIMIT 1`);
    const seatId = seatRes.rows[0]?.id;

    if (cycleId && poolId && seatId) {
      await db.query(`UPDATE booking_sessions SET status = 'COMPLETED' WHERE pool_id = $1 AND status = 'ACTIVE'`, [poolId]);
      const sessId = `sess_e2e_turn_${runId}`;
      await db.query(
        `INSERT INTO booking_sessions (id, cycle_id, pool_id, student_id, status, started_at, expires_at)
         VALUES ($1, $2, $3, $4, 'ACTIVE', NOW(), NOW() + INTERVAL '5 minutes')
         ON CONFLICT DO NOTHING`,
        [sessId, cycleId, poolId, stu1.pid]
      );
      const wrongTurnRes = await fetch(`${baseUrl}/api/booking-sessions/${sessId}/confirm-seat`, {
        method: 'POST',
        headers: stu2.headers,
        body: JSON.stringify({ seatId, idempotencyKey: `idem_wrong_${runId}` }),
      });
      const validOwnerRes = await fetch(`${baseUrl}/api/booking-sessions/${sessId}/confirm-seat`, {
        method: 'POST',
        headers: stu1.headers,
        body: JSON.stringify({ seatId, idempotencyKey: `idem_owner_${runId}` }),
      });
      const dupOwnerRes = await fetch(`${baseUrl}/api/booking-sessions/${sessId}/confirm-seat`, {
        method: 'POST',
        headers: stu1.headers,
        body: JSON.stringify({ seatId, idempotencyKey: `idem_dup_${runId}` }),
      });
      const allocCheck = await db.query(
        `SELECT id, student_id, seat_id, status FROM allocations WHERE student_id = $1 AND cycle_id = $2`,
        [stu1.pid, cycleId]
      );
      results.turnEnforcement = {
        sessionId: sessId,
        nonOwnerStatus: wrongTurnRes.status,
        nonOwnerBody: await wrongTurnRes.json(),
        validOwnerStatus: validOwnerRes.status,
        validOwnerBody: await validOwnerRes.json(),
        duplicateStatus: dupOwnerRes.status,
        duplicateBody: await dupOwnerRes.json(),
        allocationRows: allocCheck.rows,
      };
    }

    // 4. DB Integrity
    const dupSeatAlloc = await db.query(`SELECT COUNT(*)::int AS cnt FROM (SELECT seat_id FROM allocations WHERE status = 'CURRENT' GROUP BY seat_id HAVING COUNT(*) > 1) t`);
    const migrationCount = await db.query(`SELECT COUNT(*)::int AS cnt FROM schema_migrations`);
    results.dbIntegrity = {
      duplicateSeatAllocations: dupSeatAlloc.rows[0].cnt,
      migrationCount: migrationCount.rows[0].cnt,
      canDdl: envCheck.rows[0].can_ddl,
    };

    console.log(JSON.stringify(results, null, 2));
  } finally {
    await app.close();
    await db.close();
  }
}

main().catch((err) => {
  console.error('STAGING_PHASE14_E2E_FAILED:', err);
  process.exit(1);
});
