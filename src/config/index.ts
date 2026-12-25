/**
 * DORMEX Server & Environment Configuration Module
 * 
 * Centralized, type-safe, validated runtime configuration.
 * Parses and validates environment variables once at startup.
 * Strictly prevents secret leakage in error messages and logs.
 */

export type AppEnvironment = 'development' | 'test' | 'staging' | 'production';

export interface DatabaseConfig {
  url?: string;
  isSsl: boolean;
  rejectUnauthorized: boolean;
  maxConnections: number;
  idleTimeoutMs: number;
  connectionTimeoutMs: number;
  isRenderInternal: boolean;
  expectedDbName?: string;
  expectedDbHost?: string;
  autoMigrate: boolean;
  autoSeed: boolean;
}

export interface AuthConfig {
  jwtSecret: string;
  cookieSecret?: string;
  initialAdminEmail?: string;
  initialAdminPassword?: string;
  initialAdminHash?: string;
}

export interface ServerConfig {
  env: AppEnvironment;
  appEnv: AppEnvironment;
  isProduction: boolean;
  isStaging: boolean;
  isTest: boolean;
  isDevelopment: boolean;
  port: number;
  host: string;
  corsAllowedOrigins: string[];
  database: DatabaseConfig;
  auth: AuthConfig;
  smtp: {
    isConfigured: boolean;
    host?: string;
    port: number;
    user?: string;
    from: string;
  };
  email: {
    isResendConfigured: boolean;
    recipientAllowlist: string[];
    isRestricted: boolean;
  };
  demo: {
    allowDemoSeed: boolean;
  };
}

/**
 * Standard default origins for CORS.
 */
export const PRODUCTION_DEFAULT_ALLOWED_ORIGINS = [
  'https://dormex-sit.vercel.app',
  'https://dormex-api.onrender.com',
  'https://dormex-api-s4qq.onrender.com',
];

export const STAGING_DEFAULT_ALLOWED_ORIGINS = [
  'https://dormex-staging.vercel.app',
  'https://dormex-pgdlbba1c-saugat-rauniyars-projects.vercel.app',
  'https://dormex-api-staging.onrender.com',
];

export const DEVELOPMENT_LOCAL_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
];

export const DEFAULT_ALLOWED_ORIGINS = [
  ...PRODUCTION_DEFAULT_ALLOWED_ORIGINS,
  ...STAGING_DEFAULT_ALLOWED_ORIGINS,
  ...DEVELOPMENT_LOCAL_ORIGINS,
];

export const VALID_APP_ENVIRONMENTS: AppEnvironment[] = ['development', 'test', 'staging', 'production'];

/**
 * Normalizes a Neon compute endpoint hostname by stripping the `-pooler` suffix
 * on `.neon.tech` hosts so pooled and direct endpoints resolve to the same identity.
 */
export function normalizeNeonHostname(hostname: string): string {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  return clean.replace(/^([^.]+)-pooler\.(.+\.neon\.tech)$/, '$1.$2');
}

/**
 * Validates and loads application configuration from process.env.
 * Throws explicit, safe errors with zero secret disclosure if mandatory production configuration is missing.
 */
export function loadServerConfig(env: NodeJS.ProcessEnv = process.env, allowMemoryDb: boolean = false): ServerConfig {
  const validEnvs = VALID_APP_ENVIRONMENTS;
  // Cross-environment database identity safeguards:
  // If DORMEX_APP_ENV is explicitly specified, enforce valid environment
  const explicitAppEnv = env.DORMEX_APP_ENV?.trim().toLowerCase();
  if (explicitAppEnv && !validEnvs.includes(explicitAppEnv as AppEnvironment)) {
    throw new Error(`FATAL_CONFIG_ERROR: Invalid DORMEX_APP_ENV '${explicitAppEnv}'. Must be one of: ${validEnvs.join(', ')}.`);
  }

  // Detect Render cloud environment automatically (Render sets RENDER=true or IS_RENDER=true)
  const isRenderEnvironment = env.RENDER === 'true' || !!env.IS_RENDER;
  const rawEnv = (env.DORMEX_APP_ENV || env.NODE_ENV || (isRenderEnvironment ? 'production' : 'development')).trim().toLowerCase();
  
  if (!validEnvs.includes(rawEnv as AppEnvironment)) {
    throw new Error(`FATAL_CONFIG_ERROR: Invalid runtime environment '${rawEnv}'. Must be one of: ${validEnvs.join(', ')}.`);
  }

  const appEnv = rawEnv as AppEnvironment;
  const isProduction = appEnv === 'production';
  const isStaging = appEnv === 'staging';
  const isTest = appEnv === 'test';
  const isDevelopment = appEnv === 'development';

  // 1. Port & Host validation
  const port = parseInt(env.PORT || '3000', 10);
  if (isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`FATAL_CONFIG_ERROR: Invalid PORT '${env.PORT}'. Must be an integer between 1 and 65535.`);
  }

  // Host: Render requires binding to 0.0.0.0 in production; local dev defaults to 127.0.0.1
  const host = env.HOST || (isProduction || isRenderEnvironment ? '0.0.0.0' : '127.0.0.1');

  // 2. Database validation
  const dbUrl = env.DATABASE_URL ? env.DATABASE_URL.trim() : undefined;
  // Production MUST strictly fail closed without DATABASE_URL; ALLOW_MEMORY_DB env bypass is forbidden in production.
  if (isProduction && !dbUrl && !allowMemoryDb) {
    throw new Error('FATAL_DATABASE_CONFIG: Production requires an externally supplied DATABASE_URL (PostgreSQL)');
  }
  if (isStaging && !dbUrl && !allowMemoryDb && env.ALLOW_MEMORY_DB !== 'true') {
    throw new Error('FATAL_DATABASE_CONFIG: Staging requires an externally supplied DATABASE_URL (PostgreSQL)');
  }

  // Database Identity & Collision Protection:
  // If an expected database name or host/instance is configured, enforce strict match.
  // NOTE ON NEON ARCHITECTURE:
  // A Neon hostname format is `ep-<endpoint-id>.<region>.aws.neon.tech`.
  // The `ep-...` token identifies a stateless compute endpoint, NOT a persistent project or branch ID.
  // Neon compute endpoints may be replaced, scaled, or assigned without changing the underlying storage branch.
  // Therefore, EXPECTED_DATABASE_HOST strictly validates the authorized compute endpoint hostname,
  // while project and branch identity cannot be verified purely from static hostname inspection.
  // Full project/branch verification requires either:
  // 1. Live database identity marker (e.g. institutional `app_environment_identity` table)
  // 2. Control plane Neon API verification with separate management credentials.
  const expectedDbName = env.EXPECTED_DATABASE_NAME?.trim().toLowerCase();
  const expectedDbHost = env.EXPECTED_DATABASE_HOST?.trim().toLowerCase();
  const expectedComputeEndpoint = env.EXPECTED_NEON_COMPUTE_ENDPOINT?.trim().toLowerCase();
  const expectedMarker = env.EXPECTED_DATABASE_IDENTITY_MARKER?.trim().toLowerCase();

  if (dbUrl) {
    let parsed: URL | null = null;
    try {
      parsed = new URL(dbUrl);
    } catch {
      throw new Error('FATAL_DATABASE_CONFIG: Malformed DATABASE_URL connection string');
    }

    const dbPath = (parsed.pathname || '').replace(/^\/+/, '').toLowerCase();
    const hostLower = parsed.hostname.toLowerCase();

    // Staging hard guard: cannot accidentally point to production Render database host or production DB name
    if (isStaging) {
      if (
        hostLower === 'dpg-dbnjeqrl550s73fcr1lg-a' ||
        hostLower.startsWith('dpg-dbnjeqrl550s73fcr1lg-a') ||
        dbPath === 'dormex_production'
      ) {
        throw new Error('DATABASE_IDENTITY_VIOLATION: Staging environment cannot use production Render internal database or production database name');
      }
    }

    // In staging with a non-localhost remote database URL, database identity configuration cannot be omitted
    const isLocalDatabase = hostLower === 'localhost' || hostLower === '127.0.0.1';
    if (isStaging && !isLocalDatabase && !expectedDbName && !expectedDbHost && !expectedComputeEndpoint) {
      throw new Error(
        'FATAL_DATABASE_CONFIG: Staging environment requires explicit database identity verification. ' +
        'At least one of EXPECTED_DATABASE_NAME, EXPECTED_DATABASE_HOST, or EXPECTED_NEON_COMPUTE_ENDPOINT must be configured.'
      );
    }

    // Reject copying production's expected identity directly into staging
    if (isStaging) {
      if (expectedDbName === 'dormex_production' || expectedDbName === 'production') {
        throw new Error("DATABASE_IDENTITY_VIOLATION: Staging cannot configure EXPECTED_DATABASE_NAME to 'dormex_production' or 'production'");
      }
      if (expectedDbHost && (expectedDbHost === 'dpg-dbnjeqrl550s73fcr1lg-a' || expectedDbHost.startsWith('dpg-dbnjeqrl550s73fcr1lg-a'))) {
        throw new Error('DATABASE_IDENTITY_VIOLATION: Staging cannot configure EXPECTED_DATABASE_HOST to production Render database host');
      }
    }

    // 1. Database name check
    if (expectedDbName) {
      if (dbPath !== expectedDbName) {
        throw new Error(`DATABASE_IDENTITY_MISMATCH: Connected database name '${dbPath}' does not match EXPECTED_DATABASE_NAME '${expectedDbName}'`);
      }
    }

    // 2. Database host / compute endpoint check (prevents two DB instances with identical DB names from colliding)
    if (expectedDbHost) {
      const normalizedActualHost = normalizeNeonHostname(hostLower);
      const normalizedExpectedHost = normalizeNeonHostname(expectedDbHost);
      if (normalizedActualHost !== normalizedExpectedHost) {
        throw new Error(`DATABASE_IDENTITY_MISMATCH: Connected database host '${hostLower}' does not match EXPECTED_DATABASE_HOST '${expectedDbHost}'`);
      }
    }

    // 3. Explicit Neon compute endpoint ID assertion
    // Neon compute endpoints strictly start with `ep-`
    if (expectedComputeEndpoint) {
      const endpointId = hostLower.split('.')[0];
      if (endpointId !== expectedComputeEndpoint && !hostLower.includes(expectedComputeEndpoint)) {
        throw new Error(`DATABASE_IDENTITY_MISMATCH: Connected compute endpoint '${endpointId}' does not match EXPECTED_NEON_COMPUTE_ENDPOINT '${expectedComputeEndpoint}'`);
      }
    }
  }

  // Migration & Seeding controls:
  // Production and staging NEVER auto-migrate or auto-seed on startup by default.
  // Must be explicitly enabled via AUTO_MIGRATE=true or AUTO_SEED=true
  // Even if AUTO_SEED=true is set in production, seedDatabase() will NOT execute demo seeding (allowDemoSeed=false).
  const autoMigrate = env.AUTO_MIGRATE !== undefined
    ? env.AUTO_MIGRATE === 'true'
    : (isDevelopment || isTest); // disabled in production and staging by default

  const autoSeed = env.AUTO_SEED !== undefined
    ? env.AUTO_SEED === 'true'
    : (isDevelopment || isTest); // disabled in production and staging by default

  // Detect SSL requirement: cloud postgres, neon, -pooler, or explicit PG_SSL=true
  const isCloudOrSslUrl = !!dbUrl && (
    dbUrl.includes('sslmode=require') ||
    dbUrl.includes('-pooler') ||
    dbUrl.includes('neon.tech') ||
    dbUrl.includes('.render.com')
  );
  const isSsl = env.PG_SSL === 'true' || isCloudOrSslUrl;

  // PostgreSQL TLS configuration:
  // Render internal managed database endpoints use private internal certificates.
  // To eliminate spoofing or arbitrary "dpg-" hostname bypasses:
  // 1. Explicit internal host binding via RENDER_INTERNAL_DB_HOST or trusted canonical internal host
  // 2. Exact match against the authenticated Render private internal domain structure
  // Any public domain (including dpg-*.com, dpg-*.example.com, or *.render.com) MUST retain strict CA verification.
  let isRenderInternal = false;
  if (dbUrl) {
    try {
      const parsedUrl = new URL(dbUrl);
      let host = parsedUrl.hostname.trim().toLowerCase();
      if (host.endsWith('.')) host = host.slice(0, -1);

      // Endpoint-specific TLS trust:
      // The internal TLS exception is granted EXCLUSIVELY to the explicitly configured internal endpoint.
      // Arbitrary hostnames or suffix patterns (e.g. *.render.internal, *.oregon-postgres.render.internal)
      // are NEVER trusted by default to eliminate lookalike and rogue internal spoofing.
      // Default: the production Render database instance ('dpg-dbnjeqrl550s73fcr1lg-a').
      // Non-production or staging environments must explicitly configure RENDER_INTERNAL_DB_HOST.
      const trustedInternalHost = env.RENDER_INTERNAL_DB_HOST
        ? env.RENDER_INTERNAL_DB_HOST.trim().toLowerCase()
        : 'dpg-dbnjeqrl550s73fcr1lg-a';

      const isExactTrusted = host === trustedInternalHost || host === `${trustedInternalHost}.internal`;
      isRenderInternal = isExactTrusted && !host.endsWith('.render.com');
    } catch {
      isRenderInternal = false;
    }
  }
  const rejectUnauthorized = env.PG_SSL_REJECT_UNAUTHORIZED === 'false' || isRenderInternal
    ? false
    : (env.PG_SSL_REJECT_UNAUTHORIZED === 'true' || true);

  const maxConnections = parseInt(env.PG_MAX_CONNECTIONS || '20', 10);
  const idleTimeoutMs = parseInt(env.PG_IDLE_TIMEOUT_MS || '30000', 10);
  const connectionTimeoutMs = parseInt(env.PG_CONNECTION_TIMEOUT_MS || '5000', 10);

  // 3. Authentication & JWT validation
  const PUBLIC_DEV_JWT_FALLBACK = 'dormex-super-secure-jwt-signing-key-2026';
  const PUBLIC_DEV_COOKIE_FALLBACK = 'dormex-cookie-fallback-secret-2026';

  const rawJwtSecret = env.JWT_SECRET ? env.JWT_SECRET.trim() : '';
  if (isProduction || isStaging) {
    if (rawJwtSecret.length < 32 || rawJwtSecret === PUBLIC_DEV_JWT_FALLBACK) {
      throw new Error(`FATAL_CONFIG_ERROR: ${isProduction ? 'Production' : 'Staging'} requires an externally supplied JWT_SECRET with at least 32 characters (non-default)`);
    }
  }
  const effectiveJwtSecret = rawJwtSecret || PUBLIC_DEV_JWT_FALLBACK;

  const rawCookieSecret = env.COOKIE_SECRET ? env.COOKIE_SECRET.trim() : '';
  if (isProduction || isStaging) {
    if (rawCookieSecret.length < 32 || rawCookieSecret === PUBLIC_DEV_COOKIE_FALLBACK) {
      throw new Error(`FATAL_CONFIG_ERROR: ${isProduction ? 'Production' : 'Staging'} requires an externally supplied COOKIE_SECRET with at least 32 characters (non-default)`);
    }
  }
  const effectiveCookieSecret = rawCookieSecret || PUBLIC_DEV_COOKIE_FALLBACK;

  // 4. CORS Allowed Origins (Production and Staging enforce isolated origins and exclude localhost)
  const configuredOrigins = env.CORS_ALLOWED_ORIGINS || env.FRONTEND_ORIGIN || '';
  const parsedOrigins = configuredOrigins
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);

  let baseOrigins = DEFAULT_ALLOWED_ORIGINS;
  if (isProduction) {
    baseOrigins = PRODUCTION_DEFAULT_ALLOWED_ORIGINS;
  } else if (isStaging) {
    baseOrigins = STAGING_DEFAULT_ALLOWED_ORIGINS;
  }
  const corsAllowedOrigins = Array.from(new Set([...baseOrigins, ...parsedOrigins]));

  // 5. SMTP configuration
  const smtpHost = env.SMTP_HOST ? env.SMTP_HOST.trim() : undefined;
  const smtpUser = env.SMTP_USER ? env.SMTP_USER.trim() : undefined;
  const smtpPass = env.SMTP_PASS ? env.SMTP_PASS.trim() : undefined;
  const smtpPort = parseInt(env.SMTP_PORT || '587', 10);
  const smtpFrom = env.SMTP_FROM || 'DORMEX Hostel Office <hostel-office@college.edu>';
  const smtpConfigured = !!(smtpHost && smtpUser && smtpPass);

  // 6. Resend & Email Isolation Settings
  const resendApiKey = env.RESEND_API_KEY ? env.RESEND_API_KEY.trim() : undefined;
  const recipientAllowlist = (env.STAGING_EMAIL_ALLOWLIST || env.EMAIL_RECIPIENT_ALLOWLIST || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  // In staging, restrict email recipients to explicit allowlist (if configured or enabled)
  const isEmailRestricted = isStaging || env.RESTRICT_EMAIL_DELIVERY === 'true';

  // 7. Demo seeding permissions
  // Production and Staging ALWAYS strictly block synthetic 30-demo-student seeding regardless of SEED_DEMO_DATA
  const allowDemoSeed = !isProduction && !isStaging && (env.SEED_DEMO_DATA === 'true' || isTest || isDevelopment);

  return {
    env: appEnv,
    appEnv,
    isProduction,
    isStaging,
    isTest,
    isDevelopment,
    port,
    host,
    corsAllowedOrigins,
    database: {
      url: dbUrl,
      isSsl,
      rejectUnauthorized,
      maxConnections,
      idleTimeoutMs,
      connectionTimeoutMs,
      isRenderInternal,
      expectedDbName,
      expectedDbHost,
      autoMigrate,
      autoSeed,
    },
    auth: {
      jwtSecret: effectiveJwtSecret,
      cookieSecret: effectiveCookieSecret,
      initialAdminEmail: env.INITIAL_ADMIN_EMAIL,
      initialAdminPassword: env.INITIAL_ADMIN_PASSWORD,
      initialAdminHash: env.INITIAL_ADMIN_HASH,
    },
    smtp: {
      isConfigured: smtpConfigured,
      host: smtpHost,
      port: isNaN(smtpPort) ? 587 : smtpPort,
      user: smtpUser,
      from: smtpFrom,
    },
    email: {
      isResendConfigured: !!(resendApiKey && !resendApiKey.includes('your_')),
      recipientAllowlist,
      isRestricted: isEmailRestricted,
    },
    demo: {
      allowDemoSeed,
    },
  };
}

/**
 * Returns safe diagnostic metadata about environment configuration.
 * Reports variable names and validation status, but NEVER values.
 */
export function getSafeConfigDiagnostics(config: ServerConfig): {
  environment: string;
  host: string;
  port: number;
  databaseConfigured: boolean;
  databaseSsl: boolean;
  renderInternalSsl: boolean;
  jwtConfigured: boolean;
  smtpConfigured: boolean;
  allowedOriginsCount: number;
} {
  return {
    environment: config.env,
    host: config.host,
    port: config.port,
    databaseConfigured: !!config.database.url,
    databaseSsl: config.database.isSsl,
    renderInternalSsl: config.database.isRenderInternal,
    jwtConfigured: !!config.auth.jwtSecret,
    smtpConfigured: config.smtp.isConfigured,
    allowedOriginsCount: config.corsAllowedOrigins.length,
  };
}

let cachedConfig: ServerConfig | null = null;

export function getServerConfig(allowMemoryDb: boolean = false): ServerConfig {
  if (!cachedConfig || allowMemoryDb) {
    const cfg = loadServerConfig(process.env, allowMemoryDb);
    if (!allowMemoryDb) cachedConfig = cfg;
    return cfg;
  }
  return cachedConfig;
}

export function resetServerConfig(): void {
  cachedConfig = null;
}
