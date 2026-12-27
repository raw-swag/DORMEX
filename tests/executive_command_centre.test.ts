import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';
import { reconcileAndRunMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';
import { can, canAsync, AuthActor } from '../src/auth/policy.js';
import { defaultEmailService, StandardSmtpEmailProvider, TestEmailProvider } from '../src/auth/emailService.js';

describe('Executive Command Centre & Governance Integrity Suite', () => {
  let db: DatabaseService;
  let fastifyApp: any;
  let app: any;
  let execToken: string;

  beforeEach(async () => {
    resetDatabaseInstance();
    process.env.NODE_ENV = 'test';
    process.env.DORMEX_APP_ENV = 'test';
    db = getDatabaseService(true);

    await runMigrations(db);
    await seedDatabase(db);
    await reconcileAndRunMigrations(db, false);

    fastifyApp = await buildApp(db);
    await fastifyApp.ready();
    app = fastifyApp.server;

    const execRes = await request(app)
      .post('/api/executive/auth/login')
      .send({
        username: process.env.EXECUTIVE_USERNAME || 'executive',
        password: process.env.EXECUTIVE_PASSWORD || 'DormexExec#2026',
      });
    execToken = execRes.body.token;
  });

  afterEach(async () => {
    if (fastifyApp) {
      await fastifyApp.close();
    }
    await db.close();
    resetDatabaseInstance();
  });

  describe('1. Route Guards & Access Control', () => {
    it('strictly forbids STUDENT from accessing /api/executive endpoints', async () => {
      const res = await request(app)
        .get('/api/executive/overview')
        .set('x-user-id', 'usr_demo_001');

      expect([401, 403]).toContain(res.status);
    });

    it('strictly forbids HOSTEL_OFFICE from accessing /api/executive endpoints without delegation', async () => {
      const res = await request(app)
        .get('/api/executive/overview')
        .set('x-user-id', 'usr_office');

      expect([401, 403]).toContain(res.status);
    });

    it('forbids non-executive staff (WARDEN) and allows system SUPER_ADMIN and Platform Executive to retrieve overview metrics', async () => {
      const deniedRes = await request(app)
        .get('/api/executive/overview')
        .set('x-user-id', 'usr_warden_1');
      expect([401, 403]).toContain(deniedRes.status);

      const superAdminRes = await request(app)
        .get('/api/executive/overview')
        .set('x-user-id', 'usr_admin');
      expect(superAdminRes.status).toBe(200);
      expect(superAdminRes.body.success).toBe(true);

      const res = await request(app)
        .get('/api/executive/overview')
        .set('Authorization', `Bearer ${execToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.metrics).toBeDefined();
      expect(typeof res.body.metrics.totalStudents).toBe('number');
      expect(typeof res.body.metrics.occupancyRatePercent).toBe('number');
    });
  });

  describe('2. Staff Management & Session Revocation', () => {
    it('lists institutional staff and enforces session version bumping', async () => {
      const listRes = await request(app)
        .get('/api/executive/staff')
        .set('Authorization', `Bearer ${execToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.staff.length).toBeGreaterThan(0);

      // Force session bump on a staff member (e.g. usr_office)
      const bumpRes = await request(app)
        .post('/api/executive/staff/usr_office/revoke-sessions')
        .set('Authorization', `Bearer ${execToken}`)
        .send({ reason: 'Security check' });

      expect(bumpRes.status).toBe(200);
      expect(bumpRes.body.success).toBe(true);

      // Verify user session_version incremented in database
      const userRes = await db.query(`SELECT session_version FROM users WHERE id = 'usr_office'`);
      expect(userRes.rows[0].session_version).toBeGreaterThan(1);
    });
  });

  describe('2b. Safe Email Provider Diagnostics', () => {
    it('reports the selected SMTP provider and readiness without returning credential values', async () => {
      defaultEmailService.setActiveProvider(new StandardSmtpEmailProvider(
        'smtp.institution.example',
        587,
        'mailer@institution.example',
        'not-a-real-secret',
        'DORMEX <mailer@institution.example>',
      ));
      try {
        const res = await request(app)
          .get('/api/executive/diagnostics')
          .set('Authorization', `Bearer ${execToken}`);

        expect(res.status).toBe(200);
        expect(res.body.diagnostics.emailProvider).toBe('SMTP_GATEWAY');
        expect(res.body.diagnostics.emailProviderConfigured).toBe(true);
        expect(JSON.stringify(res.body)).not.toContain('not-a-real-secret');
      } finally {
        defaultEmailService.setActiveProvider(new TestEmailProvider());
      }
    });
  });

  describe('3. Granular Time-Bound Permission Delegations', () => {
    it('allows Chief Warden to grant and revoke delegations with automatic policy evaluation', async () => {
      const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

      // Grant delegation to usr_office for inventory.manage
      const grantRes = await request(app)
        .post('/api/executive/delegations')
        .set('Authorization', `Bearer ${execToken}`)
        .send({
          granteeUserId: 'usr_office',
          permissionAction: 'inventory.manage',
          expiresAt: tomorrow,
          delegationNotes: 'Temporary inventory audit authorization',
        });

      expect(grantRes.status).toBe(200);
      expect(grantRes.body.success).toBe(true);
      const delegationId = grantRes.body.delegation.id;

      // Verify delegation is active in policy evaluation
      const officeActor: AuthActor = {
        id: 'usr_office',
        college_id: 'OFF001',
        role: 'HOSTEL_OFFICE',
        scope_type: 'SYSTEM',
      };

      const hasPerm = await canAsync(officeActor, 'inventory.manage', db);
      expect(hasPerm).toBe(true);

      // Revoke delegation
      const revokeRes = await request(app)
        .post(`/api/executive/delegations/${delegationId}/revoke`)
        .set('Authorization', `Bearer ${execToken}`)
        .send({ revocationReason: 'Audit concluded' });

      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.delegation.status).toBe('REVOKED');
    });

    it('rejects delegation of non-delegable governance actions', async () => {
      const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

      const grantRes = await request(app)
        .post('/api/executive/delegations')
        .set('Authorization', `Bearer ${execToken}`)
        .send({
          granteeUserId: 'usr_office',
          permissionAction: 'governance.manage',
          expiresAt: tomorrow,
        });

      expect(grantRes.status).toBe(400);
      expect(grantRes.body.error).toContain('DISALLOWED_DELEGATION');
    });
  });

  describe('4. Database Studio & Snapshot Operations', () => {
    it('introspects database tables and paginates table rows safely', async () => {
      const tablesRes = await request(app)
        .get('/api/executive/database/tables')
        .set('Authorization', `Bearer ${execToken}`);

      expect(tablesRes.status).toBe(200);
      expect(tablesRes.body.tables.length).toBeGreaterThan(0);
      expect(tablesRes.body.tables.some((t: any) => t.tableName === 'users')).toBe(true);

      const rowsRes = await request(app)
        .get('/api/executive/database/tables/users/rows?pageSize=5')
        .set('Authorization', `Bearer ${execToken}`);

      expect(rowsRes.status).toBe(200);
      expect(rowsRes.body.rows.length).toBeLessThanOrEqual(5);
      // Verify password hashes are redacted
      expect(rowsRes.body.rows[0].password_hash).toBe('[REDACTED]');
    });

    it('creates an atomic database backup snapshot with SHA-256 manifest', async () => {
      const backupRes = await request(app)
        .post('/api/executive/database/backups')
        .set('Authorization', `Bearer ${execToken}`)
        .send({ label: 'Test Institutional Backup' });

      expect(backupRes.status).toBe(200);
      expect(backupRes.body.backup.backup_label).toBe('Test Institutional Backup');
      expect(backupRes.body.backup.sha256_checksum).toBeDefined();
      expect(backupRes.body.backup.is_verified).toBe(true);
    });

    it('blocks destructive SQL commands against audit logs in query console', async () => {
      const queryRes = await request(app)
        .post('/api/executive/database/query')
        .set('Authorization', `Bearer ${execToken}`)
        .send({
          sql: 'TRUNCATE audit_logs',
          breakGlassConfirmed: true,
        });

      expect(queryRes.status).toBe(400);
      expect(queryRes.body.error).toContain('SECURITY_VIOLATION');
    });
  });

  describe('5. Emergency Operations & Kill Switch', () => {
    it('activates emergency kill switch pausing active cycles campus-wide', async () => {
      // Create an active cycle first
      await db.query(
        `INSERT INTO allocation_cycles (id, name, academic_year, status)
         VALUES ('cyc_test_active', 'Active Test Cycle', 2, 'ACTIVE')
         ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'`
      );

      const pauseRes = await request(app)
        .post('/api/executive/emergency/pause-cycles')
        .set('Authorization', `Bearer ${execToken}`)
        .send({ reason: 'Adversarial anomaly detected' });

      expect(pauseRes.status).toBe(200);
      expect(pauseRes.body.affectedCount).toBeGreaterThanOrEqual(1);

      // Verify cycle was actually paused in database
      const checkRes = await db.query(`SELECT status FROM allocation_cycles WHERE id = 'cyc_test_active'`);
      expect(checkRes.rows[0].status).toBe('PAUSED');
    });
  });
});
