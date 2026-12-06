import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { buildApp } from '../src/app.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';
import { InstitutionalAccountsService } from '../src/auth/institutionalAccountsService.js';
import { testEmailOutbox } from '../src/auth/service.js';

describe('DORMEX 2.0 — Institutional Accounts, Role Restrictions & Priority Assignment', () => {
  let fastifyApp: any;
  let app: any;
  let db: DatabaseService;

  const year1StudentAProfileId = 'sp_prio_y1_a';
  const year1StudentBProfileId = 'sp_prio_y1_b';
  const year2StudentProfileId = 'sp_prio_y2_a';
  const otherCollegeProfileId = 'sp_prio_other_col';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    resetDatabaseInstance();
    db = getDatabaseService(true);
    await runMigrations(db);
    await seedDatabase(db);
    fastifyApp = await buildApp(db);
    await fastifyApp.ready();
    app = fastifyApp.server;
    testEmailOutbox.clear();

    // Ensure a test second institution exists for multi-cohort isolation test
    await db.query(
      `INSERT INTO colleges (id, code, name, domain, city, state, is_active)
       VALUES ('col_other_inst', 'OTHER', 'Other Engineering College', 'other.edu.in', 'Mysuru', 'Karnataka', TRUE)
       ON CONFLICT (id) DO NOTHING`
    );

    // Ensure WARDEN test user exists
    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
       VALUES ('usr_warden_prio', 'WRD101', 'warden.prio@sit.ac.in', 'Building Warden', 'hash', TRUE, 'col_sit_tumakuru')
       ON CONFLICT (id) DO NOTHING`
    );
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
       VALUES ('ur_warden_prio', 'usr_warden_prio', 'role_warden', 'BUILDING', 'bld_bvb')
       ON CONFLICT (id) DO NOTHING`
    );

    // Seed two Year 1 verified students with Priority Pending (assigned_priority = NULL)
    const fixtures = [
      {
        uid: 'usr_prio_y1_a',
        spid: year1StudentAProfileId,
        usn: '1SI25CS301',
        name: 'Admitted Student One',
        email: '1si25cs301@sit.ac.in',
        year: 1,
        collegeRefId: 'col_sit_tumakuru',
      },
      {
        uid: 'usr_prio_y1_b',
        spid: year1StudentBProfileId,
        usn: '1SI25CS302',
        name: 'Admitted Student Two',
        email: '1si25cs302@sit.ac.in',
        year: 1,
        collegeRefId: 'col_sit_tumakuru',
      },
      {
        uid: 'usr_prio_y2_a',
        spid: year2StudentProfileId,
        usn: '1SI23CS303',
        name: 'Senior Year Three Student',
        email: '1si23cs303@sit.ac.in',
        year: 3,
        collegeRefId: 'col_sit_tumakuru',
      },
      {
        uid: 'usr_prio_other_col',
        spid: otherCollegeProfileId,
        usn: '2OT25CS001',
        name: 'Other Institution Student',
        email: '2ot25cs001@other.edu.in',
        year: 1,
        collegeRefId: 'col_other_inst',
      },
    ];

    for (const f of fixtures) {
      await db.query(
        `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id, activated_at)
         VALUES ($1, $2, $3, $4, 'hash_active', TRUE, $5, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO NOTHING`,
        [f.uid, f.usn, f.email, f.name, f.collegeRefId]
      );
      await db.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
         VALUES ($1, $2, 'role_student', 'STUDENT', $2)
         ON CONFLICT (id) DO NOTHING`,
        [`ur_${f.uid}`, f.uid]
      );
      await db.query(
        `INSERT INTO students (
          usn, user_id, full_name, email, college_ref_id, branch, admission_year, academic_year, current_semester,
          gender, onboarding_status, account_status, eligibility_status
        ) VALUES ($1, $2, $3, $4, $5, 'CS', 2025, $6, $7, 'MALE', 'COMPLETE', 'ACTIVE', 'ELIGIBLE')
        ON CONFLICT (usn) DO NOTHING`,
        [f.usn, f.uid, f.name, f.email, f.collegeRefId, f.year, f.year * 2 - 1]
      );
      await db.query(
        `INSERT INTO student_profiles (
          id, user_id, college_id, college_ref_id, full_name, academic_year, department, gender, quota_category,
          eligibility_status, fee_status, profile_submitted, profile_status, assigned_priority, priority_assignment_source
        ) VALUES ($1, $2, $3, $4, $5, $6, 'CS', 'MALE', 'GENERAL', 'ELIGIBLE', 'VERIFIED', TRUE, 'COMPLETE', NULL, 'MANUAL')
        ON CONFLICT (id) DO NOTHING`,
        [f.spid, f.uid, f.usn, f.collegeRefId, f.name, f.year]
      );
      await db.query(
        `INSERT INTO terms_acknowledgements (id, student_id, terms_document_id, terms_version)
         VALUES ($1, $2, 'terms_v1', 1)
         ON CONFLICT DO NOTHING`,
        [`tack_${f.spid}`, f.spid]
      );
    }

    // Create Year 1 cycle & pool for priority ordering test
    await db.query(
      `INSERT INTO allocation_cycles (id, name, academic_year, status, turn_duration_seconds)
       VALUES ('cyc_y1_prio_test', 'Year 1 Priority Test Cycle', 1, 'ACTIVE', 300)
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'`
    );
    await db.query(
      `INSERT INTO allocation_pools (id, cycle_id, name, academic_year, quota_category, is_active)
       VALUES ('pool_y1_prio_test', 'cyc_y1_prio_test', 'Year 1 General Pool', 1, 'GENERAL', TRUE)
       ON CONFLICT (id) DO NOTHING`
    );
  }, 45000);

  afterAll(async () => {
    if (fastifyApp) {
      await fastifyApp.close();
    }
  });

  describe('Part A — Institutional Accounts Provisioning, Confidentiality & Update Without Breaking Ownership', () => {
    it('provisions HOSTEL_OFFICE (OFF001) and CHIEF_WARDEN (-CADMIN) without hardcoded passwords and preserves IDs on update', async () => {
      const accountsService = new InstitutionalAccountsService(db);
      // Reconcile OFF001 (updating existing seeded OFF001 display name cleanly) and new -CADMIN account
      const initialOutcomes = await accountsService.reconcileAccounts(
        [
          {
            loginIdentifier: 'OFF001',
            displayName: 'Sugam Raunyar',
            contactEmail: 'office-synth-initial@example.org',
            role: 'HOSTEL_OFFICE',
          },
          {
            loginIdentifier: '-CADMIN',
            displayName: 'Usha',
            contactEmail: 'cadmin-synth-initial@example.org',
            role: 'CHIEF_WARDEN',
          },
        ],
        'usr_super_admin',
        { sendActivationEmails: true, appBaseUrl: 'http://localhost:5173' }
      );

      expect(initialOutcomes).toHaveLength(2);
      const officeOutcome = initialOutcomes.find((o) => o.loginIdentifier === 'OFF001')!;
      const cadminOutcome = initialOutcomes.find((o) => o.loginIdentifier === '-CADMIN')!;

      expect(officeOutcome.userId).toBe('usr_office'); // Preserved existing seeded ID
      expect(officeOutcome.action).toBe('UPDATED_PRESERVING_OWNERSHIP');
      expect(cadminOutcome.action).toBe('CREATED_PENDING_ACTIVATION');
      expect(cadminOutcome.activationRequired).toBe(true);

      // Verify -CADMIN was created in pending-activation locked state (never hardcoded password)
      const cadminDb = await db.query(
        `SELECT id, college_id, email, full_name, password_hash, is_active FROM users WHERE id = $1`,
        [cadminOutcome.userId]
      );
      expect(cadminDb.rows[0].college_id).toBe('-CADMIN');
      expect(cadminDb.rows[0].is_active).toBe(false);
      expect(cadminDb.rows[0].password_hash).toMatch(/^LOCKED_ACTIVATION_PENDING\$/);

      // Update -CADMIN login identifier, display name, and email later while preserving original users.id ownership
      const updateOutcomes = await accountsService.reconcileAccounts(
        [
          {
            loginIdentifier: '-CADMIN-REV2',
            displayName: 'Usha S.',
            contactEmail: 'cadmin-synth-initial@example.org',
            role: 'CHIEF_WARDEN',
          },
        ],
        'usr_super_admin'
      );
      expect(updateOutcomes[0].userId).toBe(cadminOutcome.userId);
      expect(updateOutcomes[0].action).toBe('UPDATED_PRESERVING_OWNERSHIP');

      // Audit logs never contain raw password or staff email PII
      const audRes = await db.query(
        `SELECT action, after_state FROM audit_logs WHERE target_id = $1`,
        [cadminOutcome.userId]
      );
      expect(audRes.rows.length).toBeGreaterThanOrEqual(2);
      const auditText = JSON.stringify(audRes.rows);
      expect(auditText).not.toContain('cadmin-synth-initial@example.org');
      expect(auditText).not.toContain('LOCKED_ACTIVATION_PENDING');

      // Executive API (authenticated as single Platform Executive) can update staff login identifier cleanly via PUT /api/executive/staff/:id
      const execLoginRes = await request(app)
        .post('/api/executive/auth/login')
        .send({
          username: process.env.EXECUTIVE_USERNAME || 'executive',
          password: process.env.EXECUTIVE_PASSWORD || 'DormexExec#2026',
        });
      expect(execLoginRes.status).toBe(200);
      const execToken = execLoginRes.body.token;

      const execUpdate = await request(app)
        .put(`/api/executive/staff/${cadminOutcome.userId}`)
        .set('Authorization', `Bearer ${execToken}`)
        .send({ collegeId: '-CADMIN', fullName: 'Usha' });
      expect(execUpdate.status, JSON.stringify(execUpdate.body)).toBe(200);
      expect(execUpdate.body.staff.id).toBe(cadminOutcome.userId);
      expect(execUpdate.body.staff.college_id).toBe('-CADMIN');
    });
  });

  describe('Part B — Priority Assignment, Mandatory Reason, Role Restrictions & Cohort Integrity', () => {
    it('9. blocks Priority Pending students from joining allocation queue and exposes PRIORITY_PENDING read-only status', async () => {
      const profileRes = await request(app)
        .get(`/api/students/${year1StudentAProfileId}`)
        .set('x-user-id', 'usr_prio_y1_a');
      expect(profileRes.status, JSON.stringify(profileRes.body)).toBe(200);
      expect(profileRes.body.assigned_priority).toBeNull();
      expect(profileRes.body.priority_status).toBe('PRIORITY_PENDING');

      const joinRes = await request(app)
        .post('/api/allocation-cycles/cyc_y1_prio_test/join')
        .set('x-user-id', 'usr_prio_y1_a')
        .send({ studentProfileId: year1StudentAProfileId });
      expect(joinRes.status, JSON.stringify(joinRes.body)).toBe(400);
      expect(joinRes.body.error).toContain('PRIORITY_PENDING');
    });

    it('5 & 6. rejects priority assignment/edit with HTTP 403 for STUDENT, CHIEF_WARDEN, WARDEN, and SUPER_ADMIN', async () => {
      const unauthorizedActors = [
        'usr_prio_y1_a', // STUDENT
        'usr_admin', // CHIEF_WARDEN
        'usr_warden_prio', // WARDEN
        'usr_super_admin', // SUPER_ADMIN
      ];

      for (const actorId of unauthorizedActors) {
        const res1 = await request(app)
          .put(`/api/students/${year1StudentAProfileId}/priority`)
          .set('x-user-id', actorId)
          .send({ priority: 1, reason: 'Unauthorized attempt' });
        expect(res1.status, `${actorId}: ${JSON.stringify(res1.body)}`).toBe(403);

        const res2 = await request(app)
          .put('/api/institutional-students/1SI25CS301/year-priority')
          .set('x-user-id', actorId)
          .send({ academicYear: 1, assignedPriority: 1 });
        expect(res2.status).toBe(403);
      }
    });

    it('1, 2 & 3. Hostel Office assigns initial priority, requires mandatory reason for updates, and validates positive integers', async () => {
      // Invalid priority values rejected
      for (const invalidPrio of [0, -2, 1.5, 'abc']) {
        const badRes = await request(app)
          .put(`/api/students/${year1StudentAProfileId}/priority`)
          .set('x-user-id', 'usr_office')
          .send({ priority: invalidPrio });
        expect(badRes.status).toBe(400);
      }

      // 1. Initial assignment (no reason strictly required, defaults cleanly, status = PRIORITY_ASSIGNED)
      const assignRes = await request(app)
        .put(`/api/students/${year1StudentAProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 10 });
      expect(assignRes.status).toBe(200);
      expect(assignRes.body.previousPriority).toBeNull();
      expect(assignRes.body.newPriority).toBe(10);
      expect(assignRes.body.priorityStatus).toBe('PRIORITY_ASSIGNED');

      // 3. Updating existing priority WITHOUT reason fails with REASON_REQUIRED
      const noReasonRes = await request(app)
        .put(`/api/students/${year1StudentAProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 2 });
      expect(noReasonRes.status).toBe(400);
      expect(noReasonRes.body.error).toContain('REASON_REQUIRED');

      // 2. Updating existing priority WITH valid reason succeeds and becomes PRIORITY_UPDATED
      const updateRes = await request(app)
        .put(`/api/students/${year1StudentAProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 2, reason: 'Corrected priority after fee receipt timestamp reconciliation' });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.previousPriority).toBe(10);
      expect(updateRes.body.newPriority).toBe(2);
      expect(updateRes.body.priorityStatus).toBe('PRIORITY_UPDATED');

      // 11. Priority audit history exposes old/new values, reason, timestamp and never leaks staff contact email
      const histRes = await request(app)
        .get(`/api/students/${year1StudentAProfileId}/priority-history`)
        .set('x-user-id', 'usr_prio_y1_a');
      expect(histRes.status, JSON.stringify(histRes.body)).toBe(200);
      expect(histRes.body.priorityStatus).toBe('PRIORITY_UPDATED');
      expect(histRes.body.entries.length).toBeGreaterThanOrEqual(2);
      const historyJson = JSON.stringify(histRes.body);
      expect(historyJson).toContain('PRIORITY_ASSIGNED');
      expect(historyJson).toContain('PRIORITY_UPDATED');
      expect(historyJson).toContain('Corrected priority after fee receipt timestamp reconciliation');
      expect(historyJson).not.toContain('office-synth-initial@example.org');
    });

    it('4. Admission registration accepts optional verified priority OR leaves Priority Pending (never derives from USN)', async () => {
      // With explicit priority number
      const withPrio = await request(app)
        .post('/api/institutional-students')
        .set('x-user-id', 'usr_office')
        .send({
          usn: '1si25ec401',
          full_name: 'Admitted Student With Priority',
          academic_year: 1,
          current_semester: 1,
          assigned_priority: 5,
          priority_reason: 'Admission merit quota priority #5',
        });
      expect(withPrio.status).toBe(201);
      expect(withPrio.body.student.usn).toBe('1SI25EC401');
      expect(withPrio.body.student.email).toBe('1si25ec401@sit.ac.in');
      expect(withPrio.body.assignedPriority).toBe(5);
      expect(withPrio.body.priorityStatus).toBe('PRIORITY_ASSIGNED');

      // Duplicate priority during new admission in same cohort is rejected
      const dupAdmission = await request(app)
        .post('/api/institutional-students')
        .set('x-user-id', 'usr_office')
        .send({
          usn: '1SI25EC402',
          full_name: 'Duplicate Admission Priority',
          academic_year: 1,
          current_semester: 1,
          assigned_priority: 5,
        });
      expect(dupAdmission.status).toBe(400);
      expect(dupAdmission.body.error).toContain('PRIORITY_CONFLICT');

      // Omitting priority leaves Priority Pending
      const withoutPrio = await request(app)
        .post('/api/institutional-students')
        .set('x-user-id', 'usr_office')
        .send({
          usn: '1SI25EC403',
          full_name: 'Admitted Pending Priority',
          academic_year: 1,
          current_semester: 1,
        });
      expect(withoutPrio.status).toBe(201);
      expect(withoutPrio.body.assignedPriority).toBeNull();
      expect(withoutPrio.body.priorityStatus).toBe('PRIORITY_PENDING');
    });

    it('7 & 8. enforces cohort-scoped uniqueness (blocks same cohort, permits cross-year/cross-college) and blocks cross-cohort roommate matching', async () => {
      // Student B in same cohort (Year 1, col_sit_tumakuru) cannot claim priority #2 owned by Student A
      const conflictRes = await request(app)
        .put(`/api/students/${year1StudentBProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 2 });
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.error).toContain('PRIORITY_CONFLICT');

      // Assigning priority #1 to Student B succeeds
      const okB = await request(app)
        .put(`/api/students/${year1StudentBProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 1 });
      expect(okB.status).toBe(200);

      // Different academic year (Year 2) CAN also hold priority #1
      const okY2 = await request(app)
        .put(`/api/students/${year2StudentProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 1 });
      expect(okY2.status).toBe(200);

      // Different college CAN also hold priority #1 in Year 1
      const okOtherCol = await request(app)
        .put(`/api/students/${otherCollegeProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 1 });
      expect(okOtherCol.status, JSON.stringify(okOtherCol.body)).toBe(200);

      // Update Year 2 student to priority #88 so it is unique to Year 2; Year 1 roommate invite for [88] must NOT cross cohorts!
      const okY2_88 = await request(app)
        .put(`/api/students/${year2StudentProfileId}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 88, reason: 'Cohort isolation check' });
      expect(okY2_88.status).toBe(200);

      const crossCohortRm = await request(app)
        .post('/api/roommate-groups')
        .set('x-user-id', 'usr_prio_y1_a')
        .send({
          cycleId: 'cyc_y1_prio_test',
          leaderStudentId: year1StudentAProfileId,
          roomId: 'rm_bvb_212',
          peerPriorityNumbers: [88],
        });
      expect(crossCohortRm.status).toBe(400);
      expect(crossCohortRm.body.error).toContain('INVALID_PRIORITY');
    });

    it('10. advances allocation turns strictly in persisted Hostel Office priority order (#1 before #2)', async () => {
      // Both Student B (#1) and Student A (#2) join the Year 1 allocation cycle
      // Join #2 first, then #1, proving queue order is strictly by persisted priority, NOT join arrival order (FIFO)
      const joinA = await request(app)
        .post('/api/allocation-cycles/cyc_y1_prio_test/join')
        .set('x-user-id', 'usr_prio_y1_a')
        .send({ studentProfileId: year1StudentAProfileId });
      expect(joinA.status, JSON.stringify(joinA.body)).toBe(200);
      expect(joinA.body.priorityNumber).toBe(2);

      const joinB = await request(app)
        .post('/api/allocation-cycles/cyc_y1_prio_test/join')
        .set('x-user-id', 'usr_prio_y1_b')
        .send({ studentProfileId: year1StudentBProfileId });
      expect(joinB.status).toBe(200);
      expect(joinB.body.priorityNumber).toBe(1);

      const advRes = await request(app)
        .post('/api/allocation-pools/pool_y1_prio_test/advance')
        .set('x-user-id', 'usr_office');
      expect(advRes.status).toBe(200);
      expect(advRes.body.session).toBeDefined();
      expect(advRes.body.session.studentId).toBe(year1StudentBProfileId);

      const activeTurnRes = await request(app)
        .get('/api/allocation-cycles/cyc_y1_prio_test/active-turn?poolId=pool_y1_prio_test')
        .set('x-user-id', 'usr_prio_y1_b');
      expect(activeTurnRes.status).toBe(200);
      expect(activeTurnRes.body.hasActiveTurn).toBe(true);
      expect(activeTurnRes.body.candidate.studentId).toBe(year1StudentBProfileId);
      expect(activeTurnRes.body.candidate.priorityNumber).toBe(1);
    });

    it('11b. handles concurrent priority updates cleanly without assigning identical priority to two cohort students', async () => {
      // Create two additional Year 1 Priority Pending students for concurrency race test
      await request(app).post('/api/institutional-students').set('x-user-id', 'usr_office').send({
        usn: '1SI25CS410',
        full_name: 'Race Student Alpha',
        academic_year: 1,
        current_semester: 1,
      });
      await request(app).post('/api/institutional-students').set('x-user-id', 'usr_office').send({
        usn: '1SI25CS411',
        full_name: 'Race Student Beta',
        academic_year: 1,
        current_semester: 1,
      });

      const spAlphaRes = await db.query(`SELECT id FROM student_profiles WHERE college_id = '1SI25CS410'`);
      const spBetaRes = await db.query(`SELECT id FROM student_profiles WHERE college_id = '1SI25CS411'`);
      const spAlpha = spAlphaRes.rows[0].id;
      const spBeta = spBetaRes.rows[0].id;

      const [r1, r2] = await Promise.all([
        request(app)
          .put(`/api/students/${spAlpha}/priority`)
          .set('x-user-id', 'usr_office')
          .send({ priority: 99 }),
        request(app)
          .put(`/api/students/${spBeta}/priority`)
          .set('x-user-id', 'usr_office')
          .send({ priority: 99 }),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const checkRows = await db.query(
        `SELECT COUNT(*) AS cnt FROM student_profiles WHERE academic_year = 1 AND assigned_priority = 99`
      );
      expect(Number(checkRows.rows[0].cnt)).toBe(1);
    });
  });
});
