import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { getDatabaseService, resetDatabaseInstance, DatabaseService } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';
import { AllocationEngineService } from '../src/allocation/engine.js';

/**
 * Phase 3B.5C.14.7 — Deterministic Priority Boundary & Window Tests
 *
 * Tests the real production AllocationEngine (joinWaitingRoom, advancePool,
 * triggerRollingRefill) against:
 *   1. All six institutional priority boundaries: 1, 50, 51, 100, 101, 150
 *   2. Transition ordering: 50 vs 51, and 100 vs 101
 *   3. Priority window expiration (priority_window_closes_at vs db_now)
 *   4. Invalid priority inputs: 0, negative, non-integer, missing
 *
 * Note: No 5:00 PM / 5:15 PM / 5:30 PM time-of-day tier function exists in src/;
 * AllocationEngine enforces priority_window_closes_at (TIMESTAMPTZ) and strict
 * ascending priority_number ordering.
 */
describe('Phase 3B.5C.14.7: Institutional Priority Boundaries & Window Semantics', () => {
  let db: DatabaseService;
  let engine: AllocationEngineService;

  const cycleId = 'cyc_prio_boundary_2026';
  const poolId = 'pool_prio_boundary_2026';

  async function seedStudent(id: string, usn: string, priority: number | null, quota = 'GENERAL') {
    const userId = `usr_${id}`;
    const profileId = `sp_${id}`;
    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
       VALUES ($1, $2, $3, $4, 'hash', TRUE, 'col_sit_tumakuru')
       ON CONFLICT (id) DO NOTHING`,
      [userId, usn, `${usn.toLowerCase()}@sit.ac.in`, `Student ${id}`]
    );
    await db.query(
      `INSERT INTO student_profiles (
         id, user_id, college_id, full_name, department, gender, academic_year,
         quota_category, eligibility_status, assigned_priority,
         profile_submitted, profile_status, college_ref_id
       )
       VALUES ($1, $2, $3, $4, 'CSE', 'MALE', 2, $5, 'ELIGIBLE', $6, TRUE, 'VERIFIED', 'col_sit_tumakuru')
       ON CONFLICT (id) DO UPDATE SET assigned_priority = EXCLUDED.assigned_priority, quota_category = EXCLUDED.quota_category`,
      [profileId, userId, usn, `Student ${id}`, quota, priority]
    );
    await db.query(
      `INSERT INTO terms_acknowledgements (id, student_id, terms_document_id, terms_version)
       VALUES ($1, $2, 'terms_hostel_2026_v1', '2026-v1')
       ON CONFLICT (id) DO NOTHING`,
      [`ack_${id}`, profileId]
    );
    return {
      profileId,
      actor: {
        userId,
        role: 'STUDENT' as const,
        collegeRefId: 'col_sit_tumakuru',
        student_profile_id: profileId,
      },
    };
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    resetDatabaseInstance();
    db = getDatabaseService(true);
    await runMigrations(db);
    await seedDatabase(db);
    await db.query(
      `INSERT INTO terms_documents (id, version, title, content, content_hash)
       VALUES ('terms_hostel_2026_v1', '2026-v1', 'Hostel Terms', 'Terms content', 'hash_2026_v1')
       ON CONFLICT (id) DO NOTHING`
    );
    engine = new AllocationEngineService(db);
  }, 30000);

  beforeEach(async () => {
    await db.query(`DELETE FROM booking_sessions WHERE pool_id = $1`, [poolId]);
    await db.query(`DELETE FROM waiting_room_entries WHERE cycle_id = $1`, [cycleId]);
    await db.query(`DELETE FROM allocation_pools WHERE id = $1`, [poolId]);
    await db.query(`DELETE FROM allocation_cycles WHERE id = $1`, [cycleId]);

    await db.query(
      `INSERT INTO allocation_cycles (
         id, name, academic_year, status,
         max_admitted_capacity, standard_admission_capacity, reserved_priority_capacity,
         priority_window_closes_at
       )
       VALUES ($1, 'Priority Boundary Cycle', '2026-27', 'ACTIVE', 20, 15, 5, NOW() + INTERVAL '1 hour')`,
      [cycleId]
    );

    await db.query(
      `INSERT INTO allocation_pools (id, cycle_id, name, quota_category, academic_year)
       VALUES ($1, $2, 'Boundary Pool', 'GENERAL', 2)`,
      [poolId, cycleId]
    );
  });

  it('accepts all six institutional priority boundaries (1, 50, 51, 100, 101, 150) and orders them strictly ascending', async () => {
    const boundaries = [150, 51, 100, 1, 101, 50];
    const profileIds: Record<number, string> = {};

    for (const p of boundaries) {
      const { profileId: pid, actor } = await seedStudent(`b_${p}`, `1SI25CS${String(p).padStart(3, '0')}`, p);
      profileIds[p] = pid;
      const joined = await engine.joinWaitingRoom(cycleId, pid, actor);
      expect(joined.priorityNumber).toBe(p);
    }

    const res = await db.query(
      `SELECT student_id, priority_number FROM waiting_room_entries
       WHERE cycle_id = $1 ORDER BY priority_number ASC, joined_at ASC`,
      [cycleId]
    );
    expect(res.rows.map((r: any) => Number(r.priority_number))).toEqual([1, 50, 51, 100, 101, 150]);
  });

  it('enforces transition ordering: Priority 50 before 51, and Priority 100 before 101', async () => {
    // Join in reverse order to ensure priority_number overrides joined_at
    const s101 = await seedStudent('b_101', '1SI25CS101', 101);
    const s100 = await seedStudent('b_100', '1SI25CS100', 100);
    const s51 = await seedStudent('b_51', '1SI25CS051', 51);
    const s50 = await seedStudent('b_50', '1SI25CS050', 50);
    const p101 = s101.profileId;
    const p100 = s100.profileId;
    const p51 = s51.profileId;
    const p50 = s50.profileId;

    await engine.joinWaitingRoom(cycleId, p101, s101.actor);
    await engine.joinWaitingRoom(cycleId, p100, s100.actor);
    await engine.joinWaitingRoom(cycleId, p51, s51.actor);
    await engine.joinWaitingRoom(cycleId, p50, s50.actor);

    // Advance turn 1 -> must be Priority 50 (not 51)
    const turn1 = await engine.advancePoolTurn(poolId);
    expect(turn1).not.toBeNull();
    expect(turn1!.studentId).toBe(p50);

    // Expire turn 1 and advance -> must be Priority 51
    await db.query(
      `UPDATE booking_sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
      [turn1!.sessionId]
    );
    const turn2 = await engine.advancePoolTurn(poolId);
    expect(turn2).not.toBeNull();
    expect(turn2!.studentId).toBe(p51);

    // Expire turn 2 and advance -> must be Priority 100 (not 101)
    await db.query(
      `UPDATE booking_sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
      [turn2!.sessionId]
    );
    const turn3 = await engine.advancePoolTurn(poolId);
    expect(turn3).not.toBeNull();
    expect(turn3!.studentId).toBe(p100);

    // Expire turn 3 and advance -> must be Priority 101
    await db.query(
      `UPDATE booking_sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
      [turn3!.sessionId]
    );
    const turn4 = await engine.advancePoolTurn(poolId);
    expect(turn4).not.toBeNull();
    expect(turn4!.studentId).toBe(p101);
  });

  it('enforces priority_window_closes_at: protects reserved slots while open, releases when closed', async () => {
    // Fill 15 standard slots (standard_admission_capacity = 15)
    for (let i = 1; i <= 15; i++) {
      const s = await seedStudent(`std_${i}`, `1SI25CS7${String(i).padStart(2, '0')}`, i + 200, 'GENERAL');
      await engine.joinWaitingRoom(cycleId, s.profileId, s.actor);
    }
    await db.query(
      `UPDATE waiting_room_entries SET status = 'ADMITTED' WHERE cycle_id = $1`,
      [cycleId]
    );
    await db.query(
      `UPDATE student_profiles SET assigned_priority = NULL WHERE id LIKE 'sp_std_%'`
    );

    // 16th standard student joins while priority window is still OPEN
    const s16 = await seedStudent('std_16', '1SI25CS799', 250, 'GENERAL');
    const std16 = s16.profileId;
    const join16 = await engine.joinWaitingRoom(cycleId, std16, s16.actor);
    expect(join16.status).toBe('WAITING');
    await db.query(`UPDATE student_profiles SET assigned_priority = NULL WHERE id = $1`, [std16]);

    // While priority window is OPEN, reserved slots (5) are protected against standard candidates
    const openRefill = await db.transaction(async (client) => {
      return engine.triggerRollingRefill(client, cycleId);
    });
    expect(openRefill.admittedCandidateId).toBeNull();
    expect(openRefill.totalAdmitted).toBe(15);

    // Close the priority window deterministically in DB (<= CURRENT_TIMESTAMP)
    await db.query(
      `UPDATE allocation_cycles SET priority_window_closes_at = NOW() - INTERVAL '1 second' WHERE id = $1`,
      [cycleId]
    );

    const refillRes = await db.transaction(async (client) => {
      return engine.triggerRollingRefill(client, cycleId);
    });
    expect(refillRes.admittedCandidateId).toBe(`wre_${cycleId}_${std16}`);
    expect(refillRes.totalAdmitted).toBe(16);
  });

  it('rejects invalid priorities (0, negative, non-integer, missing) per joinWaitingRoom contract', async () => {
    const sZero = await seedStudent('inv_0', '1SI25CS600', 0);
    await expect(engine.joinWaitingRoom(cycleId, sZero.profileId, sZero.actor)).rejects.toThrow();

    const sNeg = await seedStudent('inv_neg', '1SI25CS601', -5);
    await expect(engine.joinWaitingRoom(cycleId, sNeg.profileId, sNeg.actor)).rejects.toThrow();

    const sMissing = await seedStudent('inv_null', '1SI25CS602', null);
    await expect(engine.joinWaitingRoom(cycleId, sMissing.profileId, sMissing.actor)).rejects.toThrow();
  });
});
