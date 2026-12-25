import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { AllocationEngineService } from '../src/allocation/engine.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';

describe('Allocation cycle waiting-room threshold configuration', () => {
  let app: any;
  let db: DatabaseService;
  let engine: AllocationEngineService;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DORMEX_APP_ENV = 'test';
    resetDatabaseInstance();
    db = getDatabaseService(true);
    await runMigrations(db);
    await seedDatabase(db);
    app = await buildApp(db);
    engine = new AllocationEngineService(db);

    await db.query(`
      INSERT INTO colleges (id, code, name, domain, city, state, is_active)
      VALUES ('col_threshold_test', 'THRESHOLD', 'Threshold Test Institution', 'threshold.test', 'Tumakuru', 'Karnataka', TRUE)
      ON CONFLICT (id) DO NOTHING
    `);

    await db.query(`
      INSERT INTO allocation_cycles (id, name, academic_year, status, waiting_room_threshold, college_ref_id)
      VALUES ('cyc_threshold_test', 'Threshold Configuration Test', 1, 'DRAFT', 45, 'col_threshold_test')
      ON CONFLICT (id) DO UPDATE SET status = 'DRAFT', waiting_room_threshold = 45, config_frozen_at = NULL
    `);
    await db.query(`
      INSERT INTO allocation_pools (id, cycle_id, name, quota_category, academic_year, is_active)
      VALUES
        ('pool_threshold_general', 'cyc_threshold_test', 'Threshold General', 'GENERAL', 1, TRUE),
        ('pool_threshold_merit', 'cyc_threshold_test', 'Threshold Merit', 'MERIT', 1, TRUE)
      ON CONFLICT (id) DO UPDATE SET is_active = TRUE
    `);

    const students = [
      { suffix: 'g1', usn: '1SI25TH001', quota: 'GENERAL', priority: 1 },
      { suffix: 'g2', usn: '1SI25TH002', quota: 'GENERAL', priority: 2 },
      { suffix: 'm1', usn: '1SI25TH003', quota: 'MERIT', priority: 1 },
      { suffix: 'm2', usn: '1SI25TH004', quota: 'MERIT', priority: 2 },
      { suffix: 'm3', usn: '1SI25TH005', quota: 'MERIT', priority: 3 },
    ];
    for (const student of students) {
      const userId = `usr_threshold_${student.suffix}`;
      await db.query(
        `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
         VALUES ($1, $2, $3, $4, 'test-hash', TRUE, 'col_threshold_test')
         ON CONFLICT (id) DO NOTHING`,
        [userId, student.usn, `${student.usn.toLowerCase()}@sit.ac.in`, `Threshold ${student.suffix}`]
      );
      await db.query(
        `INSERT INTO student_profiles (
          id, user_id, college_id, college_ref_id, full_name, academic_year, department, gender,
          quota_category, eligibility_status, fee_status, profile_submitted, profile_status, assigned_priority
        ) VALUES ($1, $2, $3, 'col_threshold_test', $4, 1, 'TH', 'OTHER', $5, 'ELIGIBLE', 'VERIFIED', TRUE, 'COMPLETE', $6)
        ON CONFLICT (id) DO NOTHING`,
        [`sp_threshold_${student.suffix}`, userId, student.usn, `Threshold ${student.suffix}`, student.quota, student.priority]
      );
      await db.query(
        `INSERT INTO terms_acknowledgements (id, student_id, terms_document_id, terms_version)
         SELECT $1, $2, id, version FROM terms_documents WHERE is_published = TRUE
         ON CONFLICT (student_id, terms_version) DO NOTHING`,
        [`ack_threshold_${student.suffix}`, `sp_threshold_${student.suffix}`]
      );
    }
    await db.query(
      `INSERT INTO students (usn, user_id, full_name, email, admission_year, branch, academic_year, account_status)
       VALUES ('1SI25TH002', 'usr_threshold_g2', 'Threshold g2', '1si25th002@sit.ac.in', 2025, 'TH', 1, 'ACTIVE')
       ON CONFLICT (usn) DO UPDATE SET account_status = 'ACTIVE'`
    );
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    if (db) await db.close();
    resetDatabaseInstance();
  });

  it('accepts an in-range threshold, rejects invalid values and bounds it by the smallest active pool roster', async () => {
    const valid = await app.inject({
      method: 'PUT',
      url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' },
      payload: { waitingRoomThreshold: 2 },
    });
    expect(valid.statusCode, JSON.stringify(valid.json())).toBe(200);
    expect(valid.json().waitingRoomThreshold).toBe(2);

    for (const invalid of [0, -1, 1.5, '2']) {
      const response = await app.inject({
        method: 'PUT',
        url: '/api/allocation-cycles/cyc_threshold_test/status',
        headers: { 'x-user-id': 'usr_office' },
        payload: { waitingRoomThreshold: invalid },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe('INVALID_WAITING_ROOM_THRESHOLD: Must be a positive whole number');
    }

    const overSmallestPool = await app.inject({
      method: 'PUT',
      url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' },
      payload: { waitingRoomThreshold: 3 },
    });
    expect(overSmallestPool.statusCode).toBe(400);
    expect(overSmallestPool.json().maximum).toBe(2);

    const saved = await db.query(`SELECT status, waiting_room_threshold FROM allocation_cycles WHERE id = 'cyc_threshold_test'`);
    expect(saved.rows[0].status).toBe('DRAFT');
    expect(Number(saved.rows[0].waiting_room_threshold)).toBe(2);

    await db.query(`UPDATE allocation_cycles SET status = 'READY' WHERE id = 'cyc_threshold_test'`);
    const lockedCycleUpdate = await app.inject({
      method: 'PUT',
      url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' },
      payload: { waitingRoomThreshold: 1 },
    });
    expect(lockedCycleUpdate.statusCode).toBe(409);
    expect(lockedCycleUpdate.json().error).toBe('CYCLE_THRESHOLD_LOCKED: Threshold can only be changed before the allocation cycle starts');
    await db.query(`UPDATE allocation_cycles SET status = 'DRAFT' WHERE id = 'cyc_threshold_test'`);

    await db.query(
      `INSERT INTO allocation_pools (id, cycle_id, name, quota_category, academic_year, is_active)
       VALUES ('pool_threshold_empty', 'cyc_threshold_test', 'Empty Threshold Pool', 'PWD', 1, TRUE)`
    );
    const emptyPoolRoster = await app.inject({
      method: 'PUT',
      url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' },
      payload: { waitingRoomThreshold: 1 },
    });
    expect(emptyPoolRoster.statusCode).toBe(400);
    expect(emptyPoolRoster.json().error).toBe('WAITING_ROOM_THRESHOLD_EXCEEDS_POOL_ROSTER');
    expect(emptyPoolRoster.json().maximum).toBe(0);

    await db.query(`UPDATE allocation_pools SET is_active = FALSE WHERE cycle_id = 'cyc_threshold_test'`);
    const noActivePools = await app.inject({
      method: 'PUT',
      url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' },
      payload: { waitingRoomThreshold: 1 },
    });
    expect(noActivePools.statusCode).toBe(400);
    expect(noActivePools.json().error).toBe('NO_ACTIVE_ALLOCATION_POOLS: Configure at least one active pool before setting the threshold');
    await db.query(`UPDATE allocation_pools SET is_active = TRUE WHERE id IN ('pool_threshold_general', 'pool_threshold_merit')`);
  });

  it('holds a pool below threshold, releases each pool only when that pool reaches threshold, and never bypasses the gate', async () => {
    await db.query(`UPDATE allocation_cycles SET status = 'ACTIVE', waiting_room_threshold = 2 WHERE id = 'cyc_threshold_test'`);
    await db.query(
      `INSERT INTO waiting_room_entries (id, cycle_id, pool_id, student_id, priority_number)
       VALUES ('wre_threshold_g1', 'cyc_threshold_test', 'pool_threshold_general', 'sp_threshold_g1', 1),
              ('wre_threshold_m1', 'cyc_threshold_test', 'pool_threshold_merit', 'sp_threshold_m1', 1),
              ('wre_threshold_m2', 'cyc_threshold_test', 'pool_threshold_merit', 'sp_threshold_m2', 2)
       ON CONFLICT (id) DO NOTHING`
    );

    const belowThreshold = await engine.advancePoolTurn('pool_threshold_general');
    expect(belowThreshold).toBeNull();
    const noUnexpectedSession = await db.query(
      `SELECT id FROM booking_sessions WHERE pool_id = 'pool_threshold_general' AND status = 'ACTIVE'`
    );
    expect(noUnexpectedSession.rows).toHaveLength(0);

    const atThresholdOtherPool = await engine.advancePoolTurn('pool_threshold_merit');
    expect(atThresholdOtherPool?.poolId).toBe('pool_threshold_merit');
    expect(atThresholdOtherPool?.studentId).toBe('sp_threshold_m1');
    const stillBlocked = await engine.advancePoolTurn('pool_threshold_general');
    expect(stillBlocked).toBeNull();

    await db.query(
      `INSERT INTO waiting_room_entries (id, cycle_id, pool_id, student_id, priority_number)
       VALUES ('wre_threshold_g2', 'cyc_threshold_test', 'pool_threshold_general', 'sp_threshold_g2', 2)`
    );
    const atThresholdGeneral = await engine.advancePoolTurn('pool_threshold_general');
    expect(atThresholdGeneral?.poolId).toBe('pool_threshold_general');
    expect(atThresholdGeneral?.studentId).toBe('sp_threshold_g1');
  });

  it('bounds thresholds by queue-entry eligible students, including account, profile, terms and priority gates', async () => {
    await db.query(`UPDATE allocation_cycles SET status = 'DRAFT', config_frozen_at = NULL WHERE id = 'cyc_threshold_test'`);
    await db.query(`UPDATE student_profiles SET eligibility_status = 'PENDING' WHERE id = 'sp_threshold_g2'`);
    const pendingEligibility = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { waitingRoomThreshold: 2 },
    });
    expect(pendingEligibility.statusCode).toBe(400);
    expect(pendingEligibility.json().maximum).toBe(1);

    await db.query(`UPDATE student_profiles SET eligibility_status = 'ELIGIBLE', profile_status = 'INCOMPLETE' WHERE id = 'sp_threshold_g2'`);
    const incompleteProfile = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { waitingRoomThreshold: 2 },
    });
    expect(incompleteProfile.statusCode).toBe(400);
    expect(incompleteProfile.json().maximum).toBe(1);

    await db.query(`UPDATE student_profiles SET profile_status = 'COMPLETE', assigned_priority = NULL WHERE id = 'sp_threshold_g2'`);
    const missingPriority = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { waitingRoomThreshold: 2 },
    });
    expect(missingPriority.statusCode).toBe(400);
    expect(missingPriority.json().maximum).toBe(1);

    await db.query(
      `INSERT INTO student_year_priority (id, student_usn, academic_year, assigned_priority)
       VALUES ('syp_threshold_g2', '1SI25TH002', 1, 2) ON CONFLICT (id) DO UPDATE SET assigned_priority = 2`
    );
    const yearwisePriority = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { waitingRoomThreshold: 2 },
    });
    expect(yearwisePriority.statusCode).toBe(200);

    await db.query(`UPDATE users SET is_active = FALSE WHERE id = 'usr_threshold_g2'`);
    const inactiveAccount = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { waitingRoomThreshold: 2 },
    });
    expect(inactiveAccount.statusCode).toBe(400);
    expect(inactiveAccount.json().maximum).toBe(1);

    await db.query(`UPDATE users SET is_active = TRUE WHERE id = 'usr_threshold_g2'`);
    await db.query(`UPDATE students SET account_status = 'INACTIVE' WHERE usn = '1SI25TH002'`);
    const inactiveInstitutionalAccount = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { waitingRoomThreshold: 2 },
    });
    expect(inactiveInstitutionalAccount.statusCode).toBe(400);
    expect(inactiveInstitutionalAccount.json().maximum).toBe(1);
    await db.query(`UPDATE students SET account_status = 'ACTIVE' WHERE usn = '1SI25TH002'`);
    await db.query(`DELETE FROM terms_acknowledgements WHERE student_id = 'sp_threshold_g2'`);
    const unacceptedTerms = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { waitingRoomThreshold: 2 },
    });
    expect(unacceptedTerms.statusCode).toBe(400);
    expect(unacceptedTerms.json().maximum).toBe(1);

    const unreachableOnStart = await app.inject({
      method: 'PUT', url: '/api/allocation-cycles/cyc_threshold_test/status',
      headers: { 'x-user-id': 'usr_office' }, payload: { status: 'READY' },
    });
    expect(unreachableOnStart.statusCode).toBe(400);
    expect(unreachableOnStart.json().maximum).toBe(1);
  });
});
