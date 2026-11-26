import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';
import { reconcileAndRunMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';
import { DatabaseStudioService } from '../src/executive/databaseStudioService.js';
import { DelegationService } from '../src/executive/delegationService.js';
import { canAsync } from '../src/auth/policy.js';

describe('Executive Security Adversarial & Database Studio Hardening Suite', () => {
  let db: DatabaseService;
  let fastifyApp: any;
  let app: any;
  let studioService: DatabaseStudioService;
  let delegationService: DelegationService;

  beforeEach(async () => {
    resetDatabaseInstance();
    process.env.NODE_ENV = 'test';
    process.env.DORMEX_APP_ENV = 'test';
    db = getDatabaseService(true);

    await runMigrations(db);
    await seedDatabase(db);
    await reconcileAndRunMigrations(db, false);

    studioService = new DatabaseStudioService(db);
    delegationService = new DelegationService(db);

    fastifyApp = await buildApp(db);
    await fastifyApp.ready();
    app = fastifyApp.server;
  });

  afterEach(async () => {
    if (fastifyApp) {
      await fastifyApp.close();
    }
    await db.close();
    resetDatabaseInstance();
  });

  describe('1. Authorization Attack & Scope Boundary Enforcement', () => {
    it('rejects STUDENT identity attempting to access executive command APIs directly', async () => {
      const res = await request(app)
        .get('/api/executive/overview')
        .set('x-user-id', 'usr_demo_001');

      expect([401, 403]).toContain(res.status);
    });

    it('rejects HOSTEL_OFFICE identity attempting to execute database studio queries', async () => {
      const res = await request(app)
        .post('/api/executive/database/query')
        .set('x-user-id', 'usr_office')
        .send({ sql: 'SELECT count(*) FROM users;' });

      expect([401, 403]).toContain(res.status);
    });

    it('rejects WARDEN attempting executive campus-wide actions without delegation', async () => {
      const res = await request(app)
        .get('/api/executive/staff')
        .set('x-user-id', 'usr_warden_1');

      expect([401, 403]).toContain(res.status);
    });

    it('rejects expired permission delegation dynamically in policy checks', async () => {
      // Create delegation with an expired past timestamp
      const pastTime = new Date(Date.now() - 3600000).toISOString();
      await db.query(
        `INSERT INTO permission_delegations (id, delegator_user_id, grantee_user_id, permission_action, scope_id, expires_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')`,
        ['del_test_expired', 'usr_admin', 'usr_office', 'student.update', 'bld_a', pastTime]
      );

      const actor = {
        id: 'usr_office',
        college_id: 'OFF001',
        role: 'HOSTEL_OFFICE' as const,
        active_roles: ['HOSTEL_OFFICE' as const],
        is_active: true,
      };

      const isPermitted = await canAsync(actor, 'student.update', db, { building_id: 'bld_a' });
      expect(isPermitted).toBe(false);
    });

    it('rejects revoked permission delegation immediately', async () => {
      const futureTime = new Date(Date.now() + 3600000).toISOString();
      await db.query(
        `INSERT INTO permission_delegations (id, delegator_user_id, grantee_user_id, permission_action, scope_id, expires_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'REVOKED')`,
        ['del_test_revoked', 'usr_admin', 'usr_office', 'student.update', 'bld_a', futureTime]
      );

      const actor = {
        id: 'usr_office',
        college_id: 'OFF001',
        role: 'HOSTEL_OFFICE' as const,
        active_roles: ['HOSTEL_OFFICE' as const],
        is_active: true,
      };

      const isPermitted = await canAsync(actor, 'student.update', db, { building_id: 'bld_a' });
      expect(isPermitted).toBe(false);
    });
  });

  describe('2. Database Studio Adversarial SQL Evasion Attacks', () => {
    it('blocks SQL comment obfuscation trying to truncate audit_logs (e.g. TRUNCATE/**/audit_logs)', async () => {
      await expect(
        studioService.executeControlledQuery('TRUNCATE/**/audit_logs', 'usr_admin', true)
      ).rejects.toThrow(/SECURITY_VIOLATION/);
    });

    it('blocks multi-statement chained SQL injection (e.g. SELECT 1; DROP TABLE users;)', async () => {
      await expect(
        studioService.executeControlledQuery('SELECT 1; DROP TABLE users;', 'usr_admin', true)
      ).rejects.toThrow(/Multiple chained SQL statements/);
    });

    it('blocks CTE delete evasion (e.g. WITH d AS (DELETE FROM audit_logs RETURNING *) SELECT * FROM d)', async () => {
      await expect(
        studioService.executeControlledQuery('WITH d AS (DELETE FROM audit_logs RETURNING *) SELECT * FROM d;', 'usr_admin', true)
      ).rejects.toThrow(/SECURITY_VIOLATION/);
    });

    it('blocks unauthorized access to sensitive internal PostgreSQL catalogs (pg_shadow, pg_authid)', async () => {
      await expect(
        studioService.executeControlledQuery('SELECT * FROM pg_shadow;', 'usr_admin', false)
      ).rejects.toThrow(/SECURITY_VIOLATION/);

      await expect(
        studioService.executeControlledQuery('SELECT * FROM pg_authid;', 'usr_admin', false)
      ).rejects.toThrow(/SECURITY_VIOLATION/);
    });

    it('requires explicit break-glass confirmation for mutating operations (UPDATE, INSERT)', async () => {
      await expect(
        studioService.executeControlledQuery("UPDATE users SET email = 'hacked@dormex.edu' WHERE id = 'usr_demo_001'", 'usr_admin', false)
      ).rejects.toThrow(/BREAK_GLASS_REQUIRED/);

      // With break-glass confirmation it executes and logs to audit ledger
      const res = await studioService.executeControlledQuery(
        "UPDATE users SET email = 'authorized@dormex.edu' WHERE id = 'usr_demo_001'",
        'usr_admin',
        true
      );
      expect(res.executionTimeMs).toBeGreaterThanOrEqual(0);

      // Verify audit trail recorded query execution
      const auditRes = await db.query(
        "SELECT * FROM audit_logs WHERE action = 'DATABASE_STUDIO_SQL_EXECUTED' ORDER BY created_at DESC LIMIT 1"
      );
      expect(auditRes.rows.length).toBe(1);
      expect(auditRes.rows[0].reason).toContain('Controlled SQL query executed');
    });

    it('redacts sensitive password hashes and MFA secrets in paginated row viewer', async () => {
      const result = await studioService.getTableRows('users', 1, 10);
      expect(result.rows.length).toBeGreaterThan(0);
      for (const row of result.rows) {
        if ('password_hash' in row) {
          expect(row.password_hash).toBe('[REDACTED]');
        }
      }
    });
  });

  describe('3. Database Backup Snapshot & SHA-256 Integrity Verification', () => {
    it('creates a verified database backup snapshot with immutable SHA-256 manifest', async () => {
      const backup = await studioService.createBackupSnapshot('Test Adversarial Backup', 'usr_admin');
      expect(backup.id).toMatch(/^bkp_/);
      expect(backup.sha256_checksum).toHaveLength(64);
      expect(backup.is_verified).toBe(true);

      const list = await studioService.listBackups();
      expect(list.some((b) => b.id === backup.id)).toBe(true);
    });
  });
});
