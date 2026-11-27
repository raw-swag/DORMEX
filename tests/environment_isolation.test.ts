import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resolveApiUrl, getApiBaseUrl } from '../src/client/api/apiUrl.js';
import { loadServerConfig } from '../src/config/index.js';
import { ResendEmailProvider } from '../src/auth/emailService.js';

describe('DORMEX — Application Environment Separation & Isolation Suite', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('1. Frontend API URL Resolution (VITE_API_BASE_URL)', () => {
    it('resolves relative path in development or when VITE_API_BASE_URL is unset', () => {
      // In default test/dev environment without VITE_API_BASE_URL
      const url = resolveApiUrl('/api/auth/login');
      expect(url).toBe('/api/auth/login');

      const pathWithoutSlash = resolveApiUrl('api/students');
      expect(pathWithoutSlash).toBe('/api/students');
    });

    it('preserves existing absolute URLs without modification', () => {
      expect(resolveApiUrl('https://example.com/api/test')).toBe('https://example.com/api/test');
      expect(resolveApiUrl('http://localhost:3000/readyz')).toBe('http://localhost:3000/readyz');
    });

    it('correctly uses VITE_API_BASE_URL when present (Staging/Production decoupling)', () => {
      process.env.VITE_API_BASE_URL = 'https://dormex-api-staging.onrender.com';
      expect(getApiBaseUrl()).toBe('https://dormex-api-staging.onrender.com');
      expect(resolveApiUrl('/api/auth/login')).toBe('https://dormex-api-staging.onrender.com/api/auth/login');
      expect(resolveApiUrl('api/allocation-cycles')).toBe('https://dormex-api-staging.onrender.com/api/allocation-cycles');
    });

    it('strips trailing slashes from VITE_API_BASE_URL cleanly', () => {
      process.env.VITE_API_BASE_URL = 'https://dormex-api-staging.onrender.com///';
      expect(getApiBaseUrl()).toBe('https://dormex-api-staging.onrender.com');
      expect(resolveApiUrl('/api/me')).toBe('https://dormex-api-staging.onrender.com/api/me');
    });

    it('fails closed when staging is missing VITE_API_BASE_URL', () => {
      process.env.VITE_APP_ENV = 'staging';
      delete process.env.VITE_API_BASE_URL;

      expect(() => {
        getApiBaseUrl();
      }).toThrow(/Staging frontend requires an explicit VITE_API_BASE_URL/);
    });

    it('rejects staging VITE_API_BASE_URL pointing to the production Render backend', () => {
      process.env.VITE_APP_ENV = 'staging';
      process.env.VITE_API_BASE_URL = 'https://dormex-api-s4qq.onrender.com';

      expect(() => {
        getApiBaseUrl();
      }).toThrow(/Staging frontend cannot target production backend 'dormex-api-s4qq\.onrender\.com'/);
    });

    it('rejects staging VITE_API_BASE_URL pointing to production domain aliases', () => {
      process.env.VITE_APP_ENV = 'staging';
      process.env.VITE_API_BASE_URL = 'https://dormex.sit.ac.in';

      expect(() => {
        getApiBaseUrl();
      }).toThrow(/Staging frontend cannot target production backend 'dormex\.sit\.ac.in'/);
    });

    it('allows production VITE_API_BASE_URL or relative resolution without throwing', () => {
      process.env.VITE_APP_ENV = 'production';
      delete process.env.VITE_API_BASE_URL;
      expect(resolveApiUrl('/api/auth/me')).toBe('/api/auth/me');

      process.env.VITE_API_BASE_URL = 'https://dormex-api-s4qq.onrender.com';
      expect(resolveApiUrl('/api/auth/me')).toBe('https://dormex-api-s4qq.onrender.com/api/auth/me');
    });
  });

  describe('2. Backend Environment Identity & Migration Safeguards', () => {
    it('disables autoMigrate and autoSeed by default in production and staging', () => {
      const prodConfig = loadServerConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_prod',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      expect(prodConfig.isProduction).toBe(true);
      expect(prodConfig.database.autoMigrate).toBe(false);
      expect(prodConfig.database.autoSeed).toBe(false);
      expect(prodConfig.demo.allowDemoSeed).toBe(false);

      const stagingConfig = loadServerConfig({
        DORMEX_APP_ENV: 'staging',
        DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_staging',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      expect(stagingConfig.isStaging).toBe(true);
      expect(stagingConfig.database.autoMigrate).toBe(false);
      expect(stagingConfig.database.autoSeed).toBe(false);
      expect(stagingConfig.demo.allowDemoSeed).toBe(false);
    });

    it('enables autoMigrate in development or test by default, or with explicit AUTO_MIGRATE=true', () => {
      const devConfig = loadServerConfig({
        NODE_ENV: 'development',
      });
      expect(devConfig.database.autoMigrate).toBe(true);

      const prodExplicit = loadServerConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_prod',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
        AUTO_MIGRATE: 'true',
      });
      expect(prodExplicit.database.autoMigrate).toBe(true);
    });

    it('rejects invalid or unknown runtime environments', () => {
      expect(() => {
        loadServerConfig({
          NODE_ENV: 'invalid_env' as any,
        });
      }).toThrow(/FATAL_CONFIG_ERROR: Invalid runtime environment/);

      expect(() => {
        loadServerConfig({
          NODE_ENV: 'development',
          DORMEX_APP_ENV: 'bad_environment' as any,
        });
      }).toThrow(/FATAL_CONFIG_ERROR: Invalid DORMEX_APP_ENV/);
    });

    it('rejects production and staging configurations without mandatory 32-character secrets', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_staging',
          JWT_SECRET: 'short',
        });
      }).toThrow(/requires an externally supplied JWT_SECRET with at least 32 characters/);

      expect(() => {
        loadServerConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_prod',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'short',
        });
      }).toThrow(/requires an externally supplied COOKIE_SECRET with at least 32 characters/);
    });
  });

  describe('3. Database Identity Safeguards & Cross-Environment Collision Protection', () => {
    it('fails closed when connected database name does not match EXPECTED_DATABASE_NAME', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_qa',
          EXPECTED_DATABASE_NAME: 'dormex_staging',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/DATABASE_IDENTITY_MISMATCH: Connected database name 'dormex_qa' does not match EXPECTED_DATABASE_NAME 'dormex_staging'/);
    });

    it('passes when connected database name matches EXPECTED_DATABASE_NAME', () => {
      const config = loadServerConfig({
        DORMEX_APP_ENV: 'staging',
        DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_staging',
        EXPECTED_DATABASE_NAME: 'dormex_staging',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });
      expect(config.database.expectedDbName).toBe('dormex_staging');
    });

    it('strictly forbids a staging environment from targeting the production Render database host', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://postgres:pass@dpg-dbnjeqrl550s73fcr1lg-a.oregon-postgres.render.com/dormex',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/DATABASE_IDENTITY_VIOLATION: Staging environment cannot use production Render internal database/);
    });
  });

  describe('4. CORS Environment Isolation', () => {
    it('isolates production CORS from staging CORS origins', () => {
      const prodConfig = loadServerConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_prod',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      expect(prodConfig.corsAllowedOrigins).toContain('https://dormex-sit.vercel.app');
      expect(prodConfig.corsAllowedOrigins).not.toContain('https://dormex-staging.vercel.app');
      expect(prodConfig.corsAllowedOrigins).not.toContain('http://localhost:3000');

      const stagingConfig = loadServerConfig({
        DORMEX_APP_ENV: 'staging',
        DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/dormex_staging',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      expect(stagingConfig.corsAllowedOrigins).toContain('https://dormex-staging.vercel.app');
      expect(stagingConfig.corsAllowedOrigins).not.toContain('https://dormex-sit.vercel.app');
    });
  });

  describe('5. Staging Email Recipient Restriction', () => {
    it('blocks email delivery in restricted staging environment for non-allowlisted recipients', async () => {
      const stagingProvider = new ResendEmailProvider(
        're_test_key_123',
        'DORMEX Staging <onboarding@resend.dev>',
        ['authorized-tester@sit.ac.in'],
        true // isRestricted
      );

      // 1. Attempt delivery to real student email -> rejected without sending
      const blockedResult = await stagingProvider.sendEmail({
        to: '1si25cs217@sit.ac.in',
        subject: 'Your OTP',
        html: '<p>code</p>',
        text: 'code',
      });

      expect(blockedResult.success).toBe(false);
      expect(blockedResult.error).toContain('RECIPIENT_RESTRICTED');

      // 2. Mock global fetch to verify allowlisted recipient passes policy check
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'msg_resend_allowed_123' }),
      });
      global.fetch = mockFetch;

      const allowedResult = await stagingProvider.sendEmail({
        to: 'authorized-tester@sit.ac.in',
        subject: 'Your Staging OTP',
        html: '<p>code</p>',
        text: 'code',
      });

      expect(allowedResult.success).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('blocks all emails in staging if allowlist is empty (disabled by default)', async () => {
      const stagingProvider = new ResendEmailProvider(
        're_test_key_123',
        'DORMEX Staging <onboarding@resend.dev>',
        [], // empty allowlist
        true // isRestricted
      );

      const res = await stagingProvider.sendEmail({
        to: 'anyone@sit.ac.in',
        subject: 'Test',
        html: 'test',
        text: 'test',
      });

      expect(res.success).toBe(false);
      expect(res.error).toContain('blocked because staging allowlist is empty');
    });

    it('supports domain wildcard allowlist in staging (e.g. @sit.ac.in)', async () => {
      const stagingProvider = new ResendEmailProvider(
        're_test_key_123',
        'DORMEX Staging <onboarding@resend.dev>',
        ['@sit.ac.in'],
        true
      );

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'msg_resend_allowed_456' }),
      });
      global.fetch = mockFetch;

      const studentRes = await stagingProvider.sendEmail({
        to: '1si25cs217@sit.ac.in',
        subject: 'Test SIT',
        html: 'test',
        text: 'test',
      });
      expect(studentRes.success).toBe(true);

      const nonSitRes = await stagingProvider.sendEmail({
        to: 'student@gmail.com',
        subject: 'Test Gmail',
        html: 'test',
        text: 'test',
      });
      expect(nonSitRes.success).toBe(false);
      expect(nonSitRes.error).toContain('RECIPIENT_RESTRICTED');
    });
  });

  describe('6. Adversarial Security Verification Suite', () => {
    it('detects two database instances with identical database names but different hosts', () => {
      // Instance 1: staging DB on neon branch staging-01
      // Instance 2: production DB on neon branch prod-01
      // Both share db name 'dormex_db'
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://user:pass@ep-prod-01.us-east-2.aws.neon.tech/dormex_db?sslmode=require',
          EXPECTED_DATABASE_NAME: 'dormex_db',
          EXPECTED_DATABASE_HOST: 'ep-staging-01.us-east-2.aws.neon.tech',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/DATABASE_IDENTITY_MISMATCH: Connected database host 'ep-prod-01\.us-east-2\.aws\.neon\.tech' does not match EXPECTED_DATABASE_HOST 'ep-staging-01\.us-east-2\.aws\.neon\.tech'/);
    });

    it('fails closed when staging is pointed at production DB name even if host is disguised', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://user:pass@custom-proxy-host.com/dormex_production?sslmode=require',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/DATABASE_IDENTITY_VIOLATION: Staging environment cannot use production Render internal database or production database name/);
    });

    it('fails closed when DATABASE_URL is malformed', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'not-a-valid-url',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/FATAL_DATABASE_CONFIG: Malformed DATABASE_URL connection string/);
    });

    it('fails closed when DORMEX_APP_ENV is an unknown value (cannot bypass validation)', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'hacked_env',
          DATABASE_URL: 'postgresql://user:pass@localhost:5432/dormex',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/FATAL_CONFIG_ERROR: Invalid DORMEX_APP_ENV 'hacked_env'/);
    });

    it('strictly forbids demo seeding in production even if AUTO_SEED=true and SEED_DEMO_DATA=true', () => {
      const prodConfig = loadServerConfig({
        NODE_ENV: 'production',
        AUTO_SEED: 'true',
        SEED_DEMO_DATA: 'true',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/dormex_prod',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      // allowDemoSeed remains false unconditionally
      expect(prodConfig.demo.allowDemoSeed).toBe(false);
    });

    it('strictly forbids demo seeding in staging even if AUTO_SEED=true and SEED_DEMO_DATA=true', () => {
      const stagingConfig = loadServerConfig({
        DORMEX_APP_ENV: 'staging',
        AUTO_SEED: 'true',
        SEED_DEMO_DATA: 'true',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/dormex_staging',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      // allowDemoSeed remains false unconditionally in staging
      expect(stagingConfig.demo.allowDemoSeed).toBe(false);
    });

    it('rejects unallowed CORS origin in production and staging', () => {
      const prodConfig = loadServerConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/dormex_prod',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      expect(prodConfig.corsAllowedOrigins.includes('https://evil-attacker.com')).toBe(false);
      expect(prodConfig.corsAllowedOrigins.includes('https://dormex-staging.vercel.app')).toBe(false);
    });

    it('fails closed in staging when database identity configuration is completely missing or ambiguous', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://user:pass@some-random-host.com/some_db',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/Staging environment requires explicit database identity verification/);
    });

    it('fails closed when staging is supplied with production expected identity', () => {
      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://user:pass@ep-staging-01.aws.neon.tech/dormex_staging',
          EXPECTED_DATABASE_NAME: 'dormex_production',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/Staging cannot configure EXPECTED_DATABASE_NAME to 'dormex_production'/);

      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://user:pass@ep-staging-01.aws.neon.tech/dormex_staging',
          EXPECTED_DATABASE_NAME: 'dormex_staging',
          EXPECTED_DATABASE_HOST: 'dpg-dbnjeqrl550s73fcr1lg-a',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/Staging cannot configure EXPECTED_DATABASE_HOST to production Render database host/);
    });

    it('validates Neon compute endpoint identifier when configured without conflating with project/branch ID', () => {
      const config = loadServerConfig({
        DORMEX_APP_ENV: 'staging',
        DATABASE_URL: 'postgresql://neondb_owner:pass@ep-spring-grass-123456.us-east-2.aws.neon.tech/dormex_staging?sslmode=require',
        EXPECTED_DATABASE_NAME: 'dormex_staging',
        EXPECTED_NEON_COMPUTE_ENDPOINT: 'ep-spring-grass-123456',
        JWT_SECRET: 'a'.repeat(32),
        COOKIE_SECRET: 'b'.repeat(32),
      });

      expect(config.database.expectedDbName).toBe('dormex_staging');

      expect(() => {
        loadServerConfig({
          DORMEX_APP_ENV: 'staging',
          DATABASE_URL: 'postgresql://neondb_owner:pass@ep-different-compute-789.us-east-2.aws.neon.tech/dormex_staging?sslmode=require',
          EXPECTED_DATABASE_NAME: 'dormex_staging',
          EXPECTED_NEON_COMPUTE_ENDPOINT: 'ep-spring-grass-123456',
          JWT_SECRET: 'a'.repeat(32),
          COOKIE_SECRET: 'b'.repeat(32),
        });
      }).toThrow(/Connected compute endpoint 'ep-different-compute-789' does not match EXPECTED_NEON_COMPUTE_ENDPOINT 'ep-spring-grass-123456'/);
    });

    it('fails closed when deployed cloud frontend has missing VITE_APP_ENV', () => {
      process.env.VERCEL = '1';
      delete process.env.VITE_APP_ENV;
      delete process.env.DORMEX_APP_ENV;

      expect(() => {
        getApiBaseUrl();
      }).toThrow(/Deployed cloud frontend requires an explicit VITE_APP_ENV/);
    });

    it('fails closed when deployed cloud frontend has invalid VITE_APP_ENV', () => {
      process.env.VERCEL = '1';
      process.env.VITE_APP_ENV = 'unknown_env';

      expect(() => {
        getApiBaseUrl();
      }).toThrow(/Invalid VITE_APP_ENV 'unknown_env' in deployed build/);
    });

    it('detects deployed build via compile-time constant __DORMEX_IS_CLOUD_DEPLOYED__', () => {
      // In tests, assign to global scope
      (globalThis as any).__DORMEX_IS_CLOUD_DEPLOYED__ = true;
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      delete process.env.VITE_VERCEL;
      delete process.env.VITE_APP_ENV;

      try {
        expect(() => {
          getApiBaseUrl();
        }).toThrow(/Deployed cloud frontend requires an explicit VITE_APP_ENV/);
      } finally {
        delete (globalThis as any).__DORMEX_IS_CLOUD_DEPLOYED__;
      }
    });

    it('verifies that the compiled client bundle contains no unexpanded __DORMEX_IS_CLOUD_DEPLOYED__ or leaked secrets', async () => {
      const fs = await import('fs');
      const path = await import('path');
      const distAssetsDir = path.resolve('dist/client/assets');
      
      if (fs.existsSync(distAssetsDir)) {
        const files = fs.readdirSync(distAssetsDir);
        const jsFiles = files.filter(f => f.endsWith('.js'));
        expect(jsFiles.length).toBeGreaterThan(0);

        for (const file of jsFiles) {
          const content = fs.readFileSync(path.join(distAssetsDir, file), 'utf-8');
          // Compile-time define replaces the identifier directly with true or false
          expect(content.includes('__DORMEX_IS_CLOUD_DEPLOYED__')).toBe(false);
          expect(content.includes('process.env.DATABASE_URL')).toBe(false);
          expect(content.includes('process.env.JWT_SECRET')).toBe(false);
        }
      }
    });

    it('allows local development when not in a deployed cloud environment', () => {
      delete process.env.VERCEL;
      delete process.env.VITE_VERCEL;
      delete process.env.VITE_IS_DEPLOYED;
      delete process.env.VITE_APP_ENV;
      delete process.env.VITE_API_BASE_URL;

      expect(getApiBaseUrl()).toBe('');
      expect(resolveApiUrl('/api/auth/me')).toBe('/api/auth/me');
    });
  });
});
