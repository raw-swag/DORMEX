import { describe, it, expect } from 'vitest';
import { loadServerConfig, normalizeNeonHostname } from '../src/config/index.js';

function makeStagingEnv(dbUrl: string, overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    DORMEX_APP_ENV: 'staging',
    NODE_ENV: 'production',
    DATABASE_URL: dbUrl,
    EXPECTED_DATABASE_NAME: 'dormex_staging',
    EXPECTED_DATABASE_HOST: 'ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech',
    JWT_SECRET: 'a'.repeat(64),
    COOKIE_SECRET: 'b'.repeat(64),
    ...overrides,
  };
}

describe('Neon Pooler Identity Normalization & Security', () => {
  it('1. Direct staging hostname matches expected staging identity', () => {
    const cfg = loadServerConfig(
      makeStagingEnv('postgresql://neondb_owner:secret@ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech/dormex_staging?sslmode=require')
    );
    expect(cfg.isStaging).toBe(true);
    expect(cfg.database.expectedDbName).toBe('dormex_staging');
  });

  it('2. Pooled staging hostname matches expected staging identity', () => {
    const cfg = loadServerConfig(
      makeStagingEnv('postgresql://dormex_staging_runtime_v2:secret@ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech/dormex_staging?sslmode=require')
    );
    expect(cfg.isStaging).toBe(true);
    expect(cfg.database.expectedDbHost).toBe('ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech');
  });

  it('3. Incorrect Neon endpoint is rejected', () => {
    expect(() =>
      loadServerConfig(
        makeStagingEnv('postgresql://user:pass@ep-other-endpoint-pooler.c-5.ap-southeast-1.aws.neon.tech/dormex_staging?sslmode=require')
      )
    ).toThrow(/DATABASE_IDENTITY_MISMATCH/);
  });

  it('4. Production endpoint is rejected', () => {
    expect(() =>
      loadServerConfig(
        makeStagingEnv('postgresql://user:pass@dpg-dbnjeqrl550s73fcr1lg-a.oregon-postgres.render.com/dormex_staging?sslmode=require')
      )
    ).toThrow(/DATABASE_IDENTITY_VIOLATION|DATABASE_IDENTITY_MISMATCH/);
  });

  it('5. Incorrect database name is rejected', () => {
    expect(() =>
      loadServerConfig(
        makeStagingEnv('postgresql://user:pass@ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech/wrong_db?sslmode=require')
      )
    ).toThrow(/DATABASE_IDENTITY_MISMATCH/);
  });

  it('6. Malformed connection URLs are rejected', () => {
    expect(() => loadServerConfig(makeStagingEnv('not-a-valid-url'))).toThrow(/FATAL_DATABASE_CONFIG/);
  });

  it('7. Arbitrary hostname suffixes are not accepted', () => {
    expect(normalizeNeonHostname('ep-foo-pooler.evil.com')).toBe('ep-foo-pooler.evil.com');
    expect(() =>
      loadServerConfig(
        makeStagingEnv('postgresql://user:pass@ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech.evil.com/dormex_staging?sslmode=require')
      )
    ).toThrow(/DATABASE_IDENTITY_MISMATCH/);
  });

  it('8. Credentials, ports, and query parameters do not affect endpoint identity', () => {
    const cfg = loadServerConfig(
      makeStagingEnv('postgresql://user%40name:p%40ss%3Aword@ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech:5432/dormex_staging?sslmode=verify-full&connect_timeout=10')
    );
    expect(cfg.isStaging).toBe(true);
  });
});
