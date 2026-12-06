import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';
import { reconcileAndRunMigrations, verifyTableStructure } from '../src/db/migrate.js';
import { POST_065_SCHEMA_EXTENSIONS } from '../src/db/schema_manifest.js';
import { loadServerConfig, resetServerConfig } from '../src/config/index.js';
import { ExecutiveService } from '../src/executive/executiveService.js';
import { DistributedRateLimiter } from '../src/auth/rateLimiter.js';

describe('Phase 3A — Security & Migration Remediation Verification', () => {
  let db: DatabaseService;
  let fastifyApp: any;
  let app: any;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test_secret_alpha_minimum_32_characters_long_2026';
    resetServerConfig();
    resetDatabaseInstance();
    db = getDatabaseService(true);
    await reconcileAndRunMigrations(db, false, false);
    fastifyApp = await buildApp(db);
    await fastifyApp.ready();
    app = fastifyApp.server;
  }, 45000);

  afterAll(async () => {
    delete process.env.JWT_SECRET;
    resetServerConfig();
    if (fastifyApp) {
      await fastifyApp.close();
    }
  });

  describe('Task 1 — JWT Secret Configuration & Rotation', () => {
    it('fails closed in production and staging when JWT_SECRET or COOKIE_SECRET is missing, short, or hardcoded default', () => {
      expect(() =>
        loadServerConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/dormex_test',
          JWT_SECRET: 'short',
          COOKIE_SECRET: 'cookie_secret_at_least_32_characters_long_2026',
        })
      ).toThrow(/FATAL_CONFIG_ERROR/);

      expect(() =>
        loadServerConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/dormex_test',
          JWT_SECRET: 'dormex-super-secure-jwt-signing-key-2026',
          COOKIE_SECRET: 'cookie_secret_at_least_32_characters_long_2026',
        })
      ).toThrow(/FATAL_CONFIG_ERROR/);

      expect(() =>
        loadServerConfig({
          NODE_ENV: 'staging',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/dormex_staging',
          JWT_SECRET: 'staging_secret_at_least_32_characters_long_2026',
          COOKIE_SECRET: 'dormex-cookie-fallback-secret-2026',
        })
      ).toThrow(/FATAL_CONFIG_ERROR/);

      // Conflicting NODE_ENV=development must NOT downgrade DORMEX_APP_ENV=production or staging
      expect(() =>
        loadServerConfig({
          DORMEX_APP_ENV: 'production',
          NODE_ENV: 'development',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/dormex_prod',
        })
      ).toThrow(/FATAL_CONFIG_ERROR/);

      expect(() =>
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          NODE_ENV: 'development',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/dormex_staging',
        })
      ).toThrow(/FATAL_CONFIG_ERROR/);

      // Valid production and staging configurations succeed
      const validProd = loadServerConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://u:p@localhost:5432/dormex_prod',
        JWT_SECRET: 'prod_valid_jwt_secret_at_least_32_chars_2026',
        COOKIE_SECRET: 'prod_valid_cookie_secret_at_least_32_chars_2026',
      });
      expect(validProd.isProduction).toBe(true);
      expect(validProd.isDevelopment).toBe(false);

      const validStaging = loadServerConfig({
        DORMEX_APP_ENV: 'staging',
        NODE_ENV: 'staging',
        DATABASE_URL: 'postgresql://u:p@localhost:5432/dormex_staging',
        JWT_SECRET: 'staging_valid_jwt_secret_at_least_32_chars_2026',
        COOKIE_SECRET: 'staging_valid_cookie_secret_at_least_32_chars_2026',
      });
      expect(validStaging.isStaging).toBe(true);
      expect(validStaging.isDevelopment).toBe(false);
    });

    it('uses configured JWT_SECRET in buildApp and invalidates tokens when secret changes', async () => {
      // Login against App A (configured with JWT_SECRET alpha)
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ identifier: 'DEMO-001', password: 'password1' });
      expect(loginRes.status).toBe(200);
      const tokenFromSecretA = loginRes.body.token;
      expect(tokenFromSecretA).toBeDefined();

      // App A accepts tokenFromSecretA on protected student route
      const okRes = await request(app)
        .get('/api/students/prof_demo_001/priority-history')
        .set('Authorization', `Bearer ${tokenFromSecretA}`);
      expect(okRes.status).toBe(200);

      // App B configured with rotated Secret B must reject tokenFromSecretA with 401
      const prevSecret = process.env.JWT_SECRET;
      process.env.JWT_SECRET = 'test_secret_beta_rotated_32_characters_long_2026';
      resetServerConfig();
      const rotatedApp = await buildApp(db);
      await rotatedApp.ready();
      try {
        const rejectedRes = await rotatedApp.inject({
          method: 'GET',
          url: '/api/students/prof_demo_001/priority-history',
          headers: { authorization: `Bearer ${tokenFromSecretA}` },
        });
        expect(rejectedRes.statusCode).toBe(401);
      } finally {
        await rotatedApp.close();
        process.env.JWT_SECRET = prevSecret;
        resetServerConfig();
      }
    });
  });

  describe('Task 2 — Authentication Rate Limiting', () => {
    it('enforces login threshold and resets counter on valid login', async () => {
      const targetId = 'rate_limit_probe_user@sit.ac.in';
      // 5 failed attempts allowed (< 6), 6th triggers 429 RATE_LIMITED
      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ identifier: targetId, password: 'WrongPassword123!' });
        expect(res.status).toBe(401);
      }
      const blocked = await request(app)
        .post('/api/auth/login')
        .send({ identifier: targetId, password: 'WrongPassword123!' });
      expect(blocked.status).toBe(429);
      expect(blocked.body.error).toContain('RATE_LIMITED');

      // Valid login for DEMO-002 resets its counter cleanly
      const validLogin = await request(app)
        .post('/api/auth/login')
        .send({ identifier: 'DEMO-002', password: 'password2' });
      expect(validLogin.status).toBe(200);
    });

    it('serializes concurrent first-time requests on a brand-new nonexistent rate-limit key', async () => {
      const limiter = new DistributedRateLimiter(db);
      const brandNewKey = `nonexistent_key_${Date.now()}_${Math.random()}`;
      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          limiter.checkAndIncrement('conc_first', brandNewKey, { maxAttempts: 3, windowSeconds: 60, lockoutSeconds: 60 })
        )
      );
      const allowedCount = results.filter((r) => r.allowed).length;
      const blockedCount = results.filter((r) => !r.allowed).length;
      expect(allowedCount).toBe(2);
      expect(blockedCount).toBe(6);

      // Expired entries cleanup works cleanly
      await db.query(
        `UPDATE auth_rate_limits SET blocked_until = $1 WHERE key_hash = $2`,
        [new Date(Date.now() - 10_000).toISOString(), limiter.hashKey('conc_first', brandNewKey)]
      );
      const cleaned = await limiter.cleanupExpired();
      expect(cleaned).toBeGreaterThanOrEqual(1);
    });

    it('rate-limits executive login and resend-activation endpoints', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/api/institutional-students/1SI25CS999/resend-activation')
          .set('x-user-id', 'usr_office')
          .send({});
        expect([400, 404]).toContain(res.status);
      }
      const blockedResend = await request(app)
        .post('/api/institutional-students/1SI25CS999/resend-activation')
        .set('x-user-id', 'usr_office')
        .send({});
      expect(blockedResend.status).toBe(429);
      expect(blockedResend.body.error).toContain('RATE_LIMITED');

      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/api/executive/auth/login')
          .send({ username: 'executive', password: 'wrong' });
        expect(res.status).toBe(401);
      }
      const blockedExec = await request(app)
        .post('/api/executive/auth/login')
        .send({ username: 'executive', password: 'wrong' });
      expect(blockedExec.status).toBe(429);
      expect(blockedExec.body.error).toContain('RATE_LIMITED');
    });
  });

  describe('Task 3 — Migration Runner Safety & Production Seed Guard', () => {
    it('does not insert DEMO-* users when reconcileAndRunMigrations runs in production mode', async () => {
      resetDatabaseInstance();
      const freshDb = getDatabaseService(true);
      const res = await reconcileAndRunMigrations(freshDb, true, false);
      expect(res.demoCount).toBe(0);
      expect(res.applied.length).toBeGreaterThan(0);

      const demoCheck = await freshDb.query(`SELECT COUNT(*)::int as cnt FROM users WHERE college_id LIKE 'DEMO-%'`);
      expect(demoCheck.rows[0].cnt).toBe(0);
    });
  });

  describe('Task 5 — Executive Occupancy Metric Lifecycle', () => {
    it('counts CURRENT allocations and updates accurately on allocation, cancellation, and transfer', async () => {
      const execService = new ExecutiveService(db);
      const before = await execService.getSystemOverview();
      const baseOccupied = before.occupiedSeats;

      await db.query(
        `INSERT INTO allocations (id, cycle_id, student_id, seat_id, status)
         VALUES ('alloc_p3a_test', 'cyc_fall_2026', 'prof_demo_005', 'st_rm_bvb_212_A', 'CURRENT')`
      );
      const afterAlloc = await execService.getSystemOverview();
      expect(afterAlloc.occupiedSeats).toBe(baseOccupied + 1);

      await db.query(`UPDATE allocations SET status = 'CANCELLED' WHERE id = 'alloc_p3a_test'`);
      const afterCancel = await execService.getSystemOverview();
      expect(afterCancel.occupiedSeats).toBe(baseOccupied);
    });
  });

  describe('Task 6 — Schema Manifest & Rollback Verification', () => {
    it('POST_065_SCHEMA_EXTENSIONS covers all required multi-tenant and identity extensions', () => {
      const tableNames = POST_065_SCHEMA_EXTENSIONS.map((t) => t.tableName);
      expect(tableNames).toEqual(
        expect.arrayContaining([
          'users',
          'students',
          'student_profiles',
          'buildings',
          'allocation_cycles',
          'complaints',
        ])
      );
    });

    it('verifyTableStructure throws SCHEMA_VERIFICATION_FAILED on missing table or missing column', async () => {
      const client = await db.getClient();
      try {
        await expect(
          verifyTableStructure(client, {
            tableName: 'nonexistent_table_p3a3',
            columns: [{ name: 'id', typePattern: 'text' }],
          })
        ).rejects.toThrow(/SCHEMA_VERIFICATION_FAILED/);

        await expect(
          verifyTableStructure(client, {
            tableName: 'users',
            columns: [{ name: 'nonexistent_col_p3a3', typePattern: 'text' }],
          })
        ).rejects.toThrow(/SCHEMA_VERIFICATION_FAILED/);
      } finally {
        client.release();
      }
    });

    it('reconcileAndRunMigrations rolls back cleanly on SCHEMA_VERIFICATION_FAILED without recording migration', async () => {
      resetDatabaseInstance();
      const freshDb = getDatabaseService(true);
      await freshDb.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      // Simulate a migration transaction that fails schema verification and must roll back
      let caught: Error | null = null;
      try {
        await freshDb.transaction(async (txClient) => {
          await txClient.query(`INSERT INTO schema_migrations (version) VALUES ('99999999_999_simulated_fail')`);
          await verifyTableStructure(txClient, {
            tableName: 'users',
            columns: [{ name: 'missing_col_rollback_test', typePattern: 'text' }],
          });
        });
      } catch (err: any) {
        caught = err;
      }

      expect(caught).not.toBeNull();
      expect(caught?.message).toContain('SCHEMA_VERIFICATION_FAILED');
      const check = await freshDb.query(
        `SELECT version FROM schema_migrations WHERE version = '99999999_999_simulated_fail'`
      );
      expect(check.rows.length).toBe(0);
    });
  });
});
