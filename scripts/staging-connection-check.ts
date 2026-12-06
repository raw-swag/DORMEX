/**
 * DORMEX Phase 3B.3: Real Staging Connection Verification
 *
 * Strictly read-only verification of both Neon staging connections:
 *   1. STAGING_RUNTIME_DATABASE_URL (pooled, dormex_staging_runtime)
 *   2. STAGING_MIGRATION_DATABASE_URL (direct, neondb_owner)
 *
 * Never reads .env, never falls back to DATABASE_URL, and never prints secrets.
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

const KNOWN_PROD_HOSTS = new Set([
  'dpg-dbnjeqrl550s73fcr1lg-a',
  'dpg-dbnjeqrl550s73fcr1lg-a.oregon-postgres.render.com',
]);

function sanitizeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_URL]');
}

function validateEndpoint(rawUrl: string | undefined, label: 'runtime' | 'migration', expectedHost: string, expectedDb: string) {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error(`Missing ${label} connection URL`);
  }
  const parsed = new URL(rawUrl.trim());
  const host = parsed.hostname.toLowerCase();
  const normalizedHost = host.replace(/-pooler\./, '.');
  const dbName = parsed.pathname.replace(/^\/+/, '');
  const user = decodeURIComponent(parsed.username);
  const sslMode = parsed.searchParams.get('sslmode') || '';
  const isPooled = host.includes('-pooler.');

  if (KNOWN_PROD_HOSTS.has(host) || dbName === 'dormex_production') {
    throw new Error(`CRITICAL: ${label} URL targets known production host or database`);
  }
  if (dbName !== expectedDb) {
    throw new Error(`${label} database '${dbName}' does not match EXPECTED_DATABASE_NAME '${expectedDb}'`);
  }
  if (normalizedHost !== expectedHost) {
    throw new Error(`${label} normalized endpoint '${normalizedHost}' does not match EXPECTED_DATABASE_HOST '${expectedHost}'`);
  }
  if (!['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error(`${label} URL must require SSL (sslmode=require|verify-ca|verify-full)`);
  }
  if (label === 'runtime') {
    if (user !== 'dormex_staging_runtime' && user !== 'dormex_staging_runtime_v2') {
      throw new Error(`Runtime user must be 'dormex_staging_runtime' or 'dormex_staging_runtime_v2' (got '${user}')`);
    }
    if (!isPooled) {
      throw new Error('Runtime URL must use a pooled (-pooler.) endpoint');
    }
  } else {
    if (user !== 'neondb_owner') {
      throw new Error(`Migration user must be 'neondb_owner' (got '${user}')`);
    }
    if (isPooled) {
      throw new Error('Migration URL must use a direct (non-pooler) endpoint');
    }
  }

  return { host, normalizedHost, dbName, user, sslMode, isPooled };
}

async function main() {
  const envPath = path.resolve(process.cwd(), '.env.staging.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.staging.local not found');
  }

  const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
  const expectedDb = (parsedEnv.EXPECTED_DATABASE_NAME || '').trim();
  const expectedHost = (parsedEnv.EXPECTED_DATABASE_HOST || '').trim().toLowerCase();

  if (expectedDb !== 'dormex_staging') {
    throw new Error(`EXPECTED_DATABASE_NAME must be 'dormex_staging' (got '${expectedDb}')`);
  }
  if (!expectedHost) {
    throw new Error('EXPECTED_DATABASE_HOST is required');
  }

  const runtimeUrl = parsedEnv.STAGING_RUNTIME_DATABASE_URL;
  const migrationUrl = parsedEnv.STAGING_MIGRATION_DATABASE_URL;

  const runtimeMeta = validateEndpoint(runtimeUrl, 'runtime', expectedHost, expectedDb);
  const migrationMeta = validateEndpoint(migrationUrl, 'migration', expectedHost, expectedDb);

  if (runtimeMeta.normalizedHost !== migrationMeta.normalizedHost) {
    throw new Error(`Endpoint mismatch: runtime=${runtimeMeta.normalizedHost} vs migration=${migrationMeta.normalizedHost}`);
  }

  // 1. Verify Runtime Connection
  let runtimeClient: Client | null = null;
  try {
    runtimeClient = new Client({
      connectionString: runtimeUrl,
      ssl: { rejectUnauthorized: true },
      connectionTimeoutMillis: 25000,
    });
    await runtimeClient.connect();

    const idRes = await runtimeClient.query('SELECT current_database() AS db, current_user AS usr, version() AS ver');
    const sslRes = await runtimeClient.query('SELECT ssl, version AS ssl_version FROM pg_stat_ssl WHERE pid = pg_backend_pid()');
    const privRes = await runtimeClient.query(`
      SELECT
        has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
        has_schema_privilege(current_user, 'public', 'USAGE') AS has_usage,
        has_schema_privilege(current_user, 'public', 'CREATE') AS has_create,
        COALESCE(
          (SELECT pg_has_role(current_user, 'neon_superuser', 'MEMBER') FROM pg_roles WHERE rolname = 'neon_superuser'),
          false
        ) AS is_neon_superuser
    `);

    const id = idRes.rows[0];
    const ssl = sslRes.rows[0];
    const priv = privRes.rows[0];

    if (id.db !== 'dormex_staging') throw new Error(`Runtime current_database()=${id.db}`);
    if (id.usr !== 'dormex_staging_runtime' && id.usr !== 'dormex_staging_runtime_v2') throw new Error(`Runtime current_user=${id.usr}`);
    if (!priv.can_connect) throw new Error('Runtime missing database CONNECT privilege');
    if (!priv.has_usage) throw new Error('Runtime missing public schema USAGE privilege');
    if (priv.has_create) throw new Error('Runtime unexpectedly has public schema CREATE privilege');
    if (priv.is_neon_superuser) throw new Error('Runtime unexpectedly has neon_superuser membership');

    console.log(JSON.stringify({
      role: 'runtime',
      status: 'VERIFIED',
      database: id.db,
      user: id.usr,
      pooled: runtimeMeta.isPooled,
      normalizedEndpoint: runtimeMeta.normalizedHost,
      ssl: ssl.ssl,
      sslVersion: ssl.ssl_version,
      pgVersion: id.ver,
      privileges: {
        connect: priv.can_connect,
        publicUsage: priv.has_usage,
        publicCreate: priv.has_create,
        neonSuperuser: priv.is_neon_superuser,
      },
    }));
  } finally {
    if (runtimeClient) {
      await runtimeClient.end().catch(() => {});
    }
  }

  // 2. Verify Migration Connection
  let migrationClient: Client | null = null;
  try {
    migrationClient = new Client({
      connectionString: migrationUrl,
      ssl: { rejectUnauthorized: true },
      connectionTimeoutMillis: 25000,
    });
    await migrationClient.connect();

    const idRes = await migrationClient.query('SELECT current_database() AS db, current_user AS usr, version() AS ver');
    const sslRes = await migrationClient.query('SELECT ssl, version AS ssl_version FROM pg_stat_ssl WHERE pid = pg_backend_pid()');

    const id = idRes.rows[0];
    const ssl = sslRes.rows[0];

    if (id.db !== 'dormex_staging') throw new Error(`Migration current_database()=${id.db}`);
    if (id.usr !== 'neondb_owner') throw new Error(`Migration current_user=${id.usr}`);

    console.log(JSON.stringify({
      role: 'migration',
      status: 'VERIFIED',
      database: id.db,
      user: id.usr,
      direct: !migrationMeta.isPooled,
      normalizedEndpoint: migrationMeta.normalizedHost,
      ssl: ssl.ssl,
      sslVersion: ssl.ssl_version,
      pgVersion: id.ver,
    }));
  } finally {
    if (migrationClient) {
      await migrationClient.end().catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error('CONNECTION VERIFICATION FAILED:', sanitizeError(err));
  process.exit(1);
});
