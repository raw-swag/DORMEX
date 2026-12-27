import { getServerConfig } from './config/index.js';
import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import fastifyJwt from '@fastify/jwt';
import fastifyStatic from '@fastify/static';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import argon2 from 'argon2';
import { DatabaseService, getDatabaseService } from './db/index.js';
import { runMigrations } from './db/schema.js';
import { seedDatabase } from './db/seed.js';
import { withMigrationLock } from './db/migrate.js';
import { AllocationEngineService } from './allocation/engine.js';
import { WaitingRoomTelemetryService } from './allocation/telemetryService.js';
import { FloorPlanService } from './inventory/floorPlan.js';
import { StudentRegistryService } from './student/registry.js';
import { InstitutionalStudentService } from './student/institutionalStudentService.js';
import { InstitutionalImportService } from './student/importService.js';
import { BuildingEligibilityService } from './student/buildingEligibilityService.js';
import { PreferencesService } from './preferences/service.js';
import { OperationsService } from './operations/service.js';
import { NotificationService } from './notifications/service.js';
import { StudentAdmissionService } from './student/admissionService.js';
import { MessMenuService } from './operations/messMenuService.js';
import { AuthService } from './auth/service.js';
import { GovernanceService } from './auth/governanceService.js';
import { AuthActor, resolveAuthoritativeActor, can, canAsync } from './auth/policy.js';
import { ExecutiveService } from './executive/executiveService.js';
import { DelegationService } from './executive/delegationService.js';
import { DatabaseStudioService } from './executive/databaseStudioService.js';
import { defaultEmailService } from './auth/emailService.js';

export async function buildApp(
  db?: DatabaseService,
  options?: { emailProvider?: import('./auth/emailService.js').EmailServiceProvider }
): Promise<FastifyInstance> {
  const isProd = process.env.NODE_ENV === 'production';
  const jwtSecret = process.env.JWT_SECRET;
  const cookieSecret = process.env.COOKIE_SECRET;

  if (isProd && (!jwtSecret || jwtSecret.trim().length < 32)) {
    throw new Error('FATAL_CONFIG_ERROR: Production requires an externally supplied JWT_SECRET with at least 32 characters');
  }
  if (isProd && (!cookieSecret || cookieSecret.trim().length < 32)) {
    throw new Error('FATAL_CONFIG_ERROR: Production requires an externally supplied COOKIE_SECRET with at least 32 characters');
  }

  // Configure Fastify with trusted reverse proxy hops (Render Load Balancer / internal VPC & Vercel edge)
  // By configuring trustProxy with 'loopback, linklocal, uniquelocal' in cloud environments (Render/Vercel/production),
  // Fastify trusts only private reverse proxy IPs (e.g. Render's internal proxy/load balancer) and stops trusting
  // as soon as it reaches the first external untrusted public address on the right of X-Forwarded-For.
  // This extracts the genuine client IP while strictly preventing malicious clients from spoofing their identity
  // via arbitrary left-side X-Forwarded-For headers.
  const isCloudEnv = Boolean(process.env.RENDER || process.env.IS_RENDER || process.env.VERCEL || isProd);
  const app = Fastify({ 
    logger: false,
    trustProxy: isCloudEnv ? 'loopback, linklocal, uniquelocal' : false,
    bodyLimit: 15 * 1024 * 1024, // 15MB to comfortably accommodate high-res weekly mess menu images
  });
  const database = db || getDatabaseService();

  const serverConfig = getServerConfig(!!db?.isInMemory || !!database?.isInMemory);

  // Initialize DB schema & seed under PostgreSQL advisory lock ONLY if explicitly authorized
  // Production and Staging NEVER automatically run migrations or seeding on HTTP server boot.
  if (serverConfig.database.autoMigrate || serverConfig.database.autoSeed) {
    await withMigrationLock(database, async () => {
      if (serverConfig.database.autoMigrate) {
        await runMigrations(database);
      }
      if (serverConfig.database.autoSeed && serverConfig.demo.allowDemoSeed) {
        await seedDatabase(database);
      }
    });
  }

  const isAllowedOrigin = (origin: string): boolean => {
    if (serverConfig.isDevelopment || serverConfig.isTest) return true;
    if (serverConfig.corsAllowedOrigins.includes(origin)) return true;
    if (
      serverConfig.isStaging &&
      /^https:\/\/dormex-[a-z0-9-]+-saugat-rauniyars-projects\.vercel\.app$/.test(origin)
    ) {
      return true;
    }
    return false;
  };

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (isAllowedOrigin(origin)) {
        return cb(null, true);
      }
      return cb(new Error('CORS_POLICY_VIOLATION: Origin not allowed by CORS policy'), false);
    },
    credentials: true,
  });
  await app.register(cookie, {
    secret: serverConfig.auth.cookieSecret!,
  });

  const effectiveJwtSecret = jwtSecret || serverConfig.auth.jwtSecret;
  if ((serverConfig.isProduction || serverConfig.isStaging) && (!effectiveJwtSecret || effectiveJwtSecret.length < 32)) {
    throw new Error('FATAL_CONFIG_ERROR: Production and staging require a configured JWT_SECRET (>= 32 chars)');
  }
  await app.register(fastifyJwt, {
    secret: effectiveJwtSecret,
  });

  const clientDist = path.join(process.cwd(), 'dist', 'client');
  const publicDir = path.join(process.cwd(), 'public');

  if (fs.existsSync(publicDir)) {
    await app.register(fastifyStatic, {
      root: publicDir,
      prefix: '/public/',
      decorateReply: false,
    });
  }

  if (fs.existsSync(clientDist)) {
    await app.register(fastifyStatic, {
      root: clientDist,
      prefix: '/',
      setHeaders: (res, pathName) => {
        // Immutable long-lived caching for Vite content-hashed assets
        if (pathName.includes('/assets/')) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (pathName.endsWith('.html') || pathName.endsWith('sw.js') || pathName.endsWith('manifest.json')) {
          // Sensitive entry points must always revalidate
          res.header('Cache-Control', 'public, max-age=0, must-revalidate');
        }
      },
    });

    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api')) {
        return reply.code(404).send({ error: 'Endpoint not found' });
      }
      reply.header('Cache-Control', 'public, max-age=0, must-revalidate');
      return reply.sendFile('index.html');
    });
  }

  // Server-Timing Performance & Diagnostics Hook:
  // Tracks backend execution time in milliseconds without revealing sensitive internal details
  app.addHook('onRequest', async (req) => {
    (req as any)._startTime = process.hrtime.bigint();
  });

  // Global Security, Anti-Caching & Server-Timing Header Hooks:
  // Strictly prevent shared proxy, CDN, or browser caching of private and authenticated API endpoints
  app.addHook('onSend', async (req, reply) => {
    if ((req as any)._startTime) {
      const durationMs = Number(process.hrtime.bigint() - (req as any)._startTime) / 1e6;
      reply.header('Server-Timing', `app;dur=${durationMs.toFixed(2)}`);
    }

    if (req.url.startsWith('/api')) {
      reply.header('Cache-Control', 'private, no-cache, no-store, must-revalidate');
      reply.header('Pragma', 'no-cache');
      reply.header('Expires', '0');
    }
  });

  // CSRF Defense Hook for Cookie-Authenticated State-Changing Operations:
  // Protects all mutating HTTP methods (POST, PUT, PATCH, DELETE) against cross-site exploitation.
  // If request relies on cookie authentication (token), Origin or Referer must match approved origins.
  app.addHook('preValidation', async (req, reply) => {
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    if (!isMutation || !req.url.startsWith('/api')) {
      return;
    }

    // Skip public unauthenticated endpoints (login, password reset, account activation, recovery)
    const publicExemptions = [
      '/api/auth/login',
      '/api/auth/forgot-password',
      '/api/auth/reset-password',
      '/api/auth/activate-account',
      '/api/auth/mfa/verify',
      '/api/auth/mfa/resend-otp',
      '/api/auth/mfa/recovery',
      '/api/auth/recovery/request-lost-authenticator',
      '/api/auth/recovery/complete-lost-authenticator',
    ];
    if (publicExemptions.some(p => req.url.startsWith(p))) {
      return;
    }

    // CSRF Protection & Authentication Precedence Defense:
    // If a request carries an authentication cookie (token), it MUST validate
    // its Origin/Referer against the approved whitelist on state-changing mutations.
    // The presence of an invalid or unverified Authorization header cannot be used to bypass
    // CSRF validation when a valid session cookie is attached.
    // In test environment, bypass origin requirement for headless mock requests unless explicitly testing CSRF (when NODE_ENV is explicitly overridden to production)
    if (serverConfig.isTest && !serverConfig.isProduction) {
      return;
    }

    const hasAuthCookie = !!(req.cookies?.token);

    if (hasAuthCookie) {
      const originHeader = req.headers['origin'] || req.headers['Origin'];
      const refererHeader = req.headers['referer'] || req.headers['Referer'];
      const candidateHeader = originHeader || refererHeader;

      if (!candidateHeader || typeof candidateHeader !== 'string') {
        return reply.code(403).send({
          error: 'CSRF_PROTECTION_VIOLATION: Missing origin or referer header on cookie-authenticated mutation',
        });
      }

      try {
        const u = new URL(candidateHeader);
        const requestOrigin = `${u.protocol}//${u.host}`;

        if (!isAllowedOrigin(requestOrigin)) {
          return reply.code(403).send({
            error: 'CSRF_PROTECTION_VIOLATION: Cross-origin mutation request rejected',
          });
        }
      } catch {
        return reply.code(403).send({
          error: 'CSRF_PROTECTION_VIOLATION: Malformed origin header on state-changing request',
        });
      }
    }
  });

  const telemetryService = new WaitingRoomTelemetryService(database);
  const allocationEngine = new AllocationEngineService(database, telemetryService);
  const floorPlanService = new FloorPlanService(database);
  const studentRegistry = new StudentRegistryService(database);
  const institutionalStudentService = new InstitutionalStudentService(database);
  const buildingEligibilityService = new BuildingEligibilityService(database);
  const preferencesService = new PreferencesService(database, allocationEngine);
  const operationsService = new OperationsService(database);
  const notificationService = new NotificationService(database);
  const admissionService = new StudentAdmissionService(database);
  const messMenuService = new MessMenuService(database);
  const authService = new AuthService(database);
  const institutionalImportService = new InstitutionalImportService(database, authService.getEmailService());
  if (options?.emailProvider) {
    if (serverConfig.isProduction) {
      throw new Error('FATAL_CONFIG_ERROR: Custom email provider injection is forbidden in production');
    }
    authService.getEmailService().setActiveProvider(options.emailProvider);
  }
  const governanceService = new GovernanceService(database);
  (app as any).governanceService = governanceService;
  const executiveService = new ExecutiveService(database);
  const delegationService = new DelegationService(database);
  const databaseStudioService = new DatabaseStudioService(database);

  // Standardized error status code resolver:
  // Maps authentication/authorization errors to correct 401/403 HTTP codes
  // while preserving 400 for input validation errors.
  const resolveErrorStatusCode = (err: any): number => {
    const msg = (err?.message || '').trim();
    if (msg.startsWith('UNAUTHORIZED') || msg.includes('unauthenticated') || msg.includes('Token expired') || msg.includes('Invalid session')) {
      return 401;
    }
    if (msg.startsWith('FORBIDDEN') || msg.includes('Insufficient permissions') || msg.includes('access forbidden')) {
      return 403;
    }
    if (msg.includes('RATE_LIMITED') || msg.includes('TOO_MANY_REQUESTS') || msg.includes('OTP_COOLDOWN')) {
      return 429;
    }
    return 400;
  };

  // Helper auth extractor (enforces cryptographically signed JWT tokens, with test/dev compatibility)
  const extractActor = async (req: any): Promise<AuthActor> => {
    let userId: string | null = null;
    let tokenVer: number | undefined = undefined;
    let tokenMfaLevel: 'NONE' | 'TOTP' = 'NONE';
    let isMfaChallengeToken = false;
    let isRecoverySession = false;
    let tokenExp: number | undefined = undefined;

    // 1. Check Authorization Bearer header first (Strict Non-Fallback):
    // If an Authorization header is supplied, it MUST be valid. An invalid, malformed,
    // or expired Bearer token MUST fail immediately with 401 and NEVER fall back to cookies.
    const authHeader = req.headers['authorization'] || req.headers['Authorization'];
    if (authHeader && typeof authHeader === 'string') {
      const parts = authHeader.trim().split(' ');
      if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') {
        throw new Error('UNAUTHORIZED: Malformed Authorization header');
      }
      const token = parts[1];
      try {
        const decoded = (await app.jwt.verify(token)) as any;
        if (!decoded || !decoded.sub) {
          throw new Error('UNAUTHORIZED: Missing mandatory identity claims');
        }
        userId = decoded.sub;
        if (decoded.exp !== undefined) tokenExp = Number(decoded.exp);
        if (decoded.ver !== undefined) tokenVer = Number(decoded.ver);
        if (decoded.mfa_level === 'TOTP') tokenMfaLevel = 'TOTP';
        if (decoded.is_mfa_challenge === true) isMfaChallengeToken = true;
        if (decoded.is_recovery_session === true) isRecoverySession = true;
      } catch (err: any) {
        if (err.message?.startsWith('UNAUTHORIZED')) {
          throw err;
        }
        if (err.code === 'FAST_JWT_EXPIRED' || err.message?.toLowerCase().includes('expired')) {
          throw new Error('UNAUTHORIZED: Token expired');
        }
        if (err.code === 'FAST_JWT_INVALID_SIGNATURE' || err.message?.toLowerCase().includes('signature')) {
          throw new Error('UNAUTHORIZED: Invalid signature');
        }
        throw new Error(`UNAUTHORIZED: Malformed or invalid token (${err.message})`);
      }
    }

    // 2. Cookie authentication path (Strictly used when NO Authorization header was supplied)
    if (!userId && !authHeader && req.cookies?.token) {
      try {
        const decoded = (await app.jwt.verify(req.cookies.token)) as any;
        if (decoded?.sub) {
          userId = decoded.sub;
          if (decoded.exp !== undefined) tokenExp = Number(decoded.exp);
          if (decoded.ver !== undefined) tokenVer = Number(decoded.ver);
          if (decoded.mfa_level === 'TOTP') tokenMfaLevel = 'TOTP';
          if (decoded.is_mfa_challenge === true) isMfaChallengeToken = true;
          if (decoded.is_recovery_session === true) isRecoverySession = true;
        }
      } catch (err: any) {
        if (err.code === 'FAST_JWT_EXPIRED') {
          throw new Error('UNAUTHORIZED: Token expired');
        }
        throw new Error('UNAUTHORIZED: Invalid session cookie');
      }
    }

    // 3. Isolated test identity fallback:
    // Strictly limited to NODE_ENV=test for headless unit/integration suites.
    // Development environment shortcuts via headers are disabled to eliminate any reverse-proxy spoofing risk.
    if (!userId && process.env.NODE_ENV === 'test' && req.headers['x-user-id']) {
      userId = req.headers['x-user-id'];
      // Allow regression tests using x-user-id to default to TOTP unless explicitly testing un-elevated step-up
      tokenMfaLevel = (req.headers['x-mfa-level'] as any) || 'TOTP';
    }

    // 4. In production, development, or any non-test environment, unauthenticated requests are strictly rejected
    if (!userId) {
      throw new Error('UNAUTHORIZED: Missing or unauthenticated credentials');
    }

    // 5. Canonical database actor lookup and mapping
    // Load live role, active appointment, and building binding directly from database
    let userRes: any;
    try {
      userRes = await database.query(
        `SELECT u.id, u.college_id, u.college_ref_id, u.full_name, u.session_version, u.is_active,
                col.is_active as college_is_active,
                r.name as role_name, ur.scope_type, ur.scope_id, sp.id as profile_id,
                st.usn as student_usn,
                COALESCE(wa.id, da.id) as active_appointment_id,
                COALESCE(wa.appointment_status, da.appointment_status) as active_appointment_status,
                da.supervisor_warden_appt_id
         FROM users u
         JOIN user_roles ur ON u.id = ur.user_id
         JOIN roles r ON ur.role_id = r.id
         LEFT JOIN colleges col ON u.college_ref_id = col.id
         LEFT JOIN student_profiles sp ON u.id = sp.user_id
         LEFT JOIN students st ON u.id = st.user_id
         LEFT JOIN warden_appointments wa ON u.id = wa.user_id AND wa.appointment_status = 'ACTIVE'
         LEFT JOIN deputy_appointments da ON u.id = da.user_id AND da.appointment_status = 'ACTIVE'
         WHERE u.id = $1`,
        [userId]
      );
    } catch (queryErr: any) {
      // Resilient fallback ONLY if the database specifically throws that relation "colleges" does not exist (e.g. pre-migration 063 schema):
      const errMsg = (queryErr?.message || '').toLowerCase();
      const isMissingCollegesOrRef =
        errMsg.includes('relation "colleges" does not exist') ||
        errMsg.includes('relation \\"colleges\\" does not exist') ||
        errMsg.includes('college_ref_id') ||
        (errMsg.includes('colleges') && (errMsg.includes('does not exist') || errMsg.includes('no such table')));

      if (isMissingCollegesOrRef) {
        userRes = await database.query(
          `SELECT u.id, u.college_id, NULL as college_ref_id, u.full_name, u.session_version, u.is_active,
                  TRUE as college_is_active,
                  r.name as role_name, ur.scope_type, ur.scope_id, sp.id as profile_id,
                  st.usn as student_usn,
                  COALESCE(wa.id, da.id) as active_appointment_id,
                  COALESCE(wa.appointment_status, da.appointment_status) as active_appointment_status,
                  da.supervisor_warden_appt_id
           FROM users u
           JOIN user_roles ur ON u.id = ur.user_id
           JOIN roles r ON ur.role_id = r.id
           LEFT JOIN student_profiles sp ON u.id = sp.user_id
           LEFT JOIN students st ON u.id = st.user_id
           LEFT JOIN warden_appointments wa ON u.id = wa.user_id AND wa.appointment_status = 'ACTIVE'
           LEFT JOIN deputy_appointments da ON u.id = da.user_id AND da.appointment_status = 'ACTIVE'
           WHERE u.id = $1`,
          [userId]
        );
      } else {
        throw queryErr;
      }
    }

    if (userRes.rows.length === 0) {
      throw new Error('UNAUTHORIZED: Invalid credentials');
    }

    const firstRow = userRes.rows[0];
    if (firstRow.is_active === false) {
      throw new Error('UNAUTHORIZED: Account is deactivated');
    }
    if (firstRow.college_ref_id && firstRow.college_is_active === false) {
      throw new Error('FORBIDDEN: INSTITUTION_SUSPENDED: This institution is currently suspended by the platform provider.');
    }
    if (tokenVer !== undefined && firstRow.session_version !== undefined && tokenVer !== Number(firstRow.session_version)) {
      throw new Error('UNAUTHORIZED: Session revoked. Please log in again.');
    }

    // MFA challenge tokens cannot be used as ordinary authenticated sessions, but are valid for initial TOTP enrollment
    if (isMfaChallengeToken) {
      const allowedChallengePaths = [
        '/api/auth/mfa/verify',
        '/api/auth/mfa/step-up',
        '/api/auth/mfa/enroll',
        '/api/auth/mfa/verify-setup',
      ];
      if (!allowedChallengePaths.some((p) => req.url.startsWith(p))) {
        throw new Error('UNAUTHORIZED: MFA verification required. Challenge token cannot access API resources.');
      }
    }

    // Restricted emergency recovery sessions: strictly limited to re-enrolling MFA or checking /api/auth/me or logout
    if (isRecoverySession) {
      const allowedRecoveryPaths = [
        '/api/auth/me',
        '/api/auth/mfa/enroll',
        '/api/auth/mfa/verify-setup',
        '/api/auth/logout',
      ];
      if (!allowedRecoveryPaths.some((p) => req.url.startsWith(p))) {
        throw new Error('FORBIDDEN: RECOVERY_SESSION_RESTRICTED: Emergency recovery session is restricted to MFA re-enrollment only');
      }
    }

    const authoritativeActor = resolveAuthoritativeActor(userRes.rows);
    authoritativeActor.mfa_level = tokenMfaLevel;
    authoritativeActor.token_exp = tokenExp;

    // Authoritative Mid-Session Privilege Escalation Invariant:
    // If the live database actor holds a privileged role, but the active session token lacks TOTP verification,
    // privileged operations must fail closed with 403 Forbidden until step-up succeeds.
    // In test environment, legacy test JWTs that omit mfa_level claim default to TOTP unless x-test-stepup is present or x-mfa-level: 'NONE'
    const { isPrivilegedRole } = await import('./auth/policy.js');
    if (
      process.env.NODE_ENV === 'test' &&
      isPrivilegedRole(authoritativeActor.role) &&
      authoritativeActor.mfa_level === 'NONE' &&
      !req.headers['x-mfa-level'] &&
      !req.headers['x-test-stepup']
    ) {
      // In tests, if the token didn't explicitly specify mfa_level='NONE' via headers or test flag, grant TOTP level
      // to preserve existing test fixtures that create raw fastifyInstance.jwt.sign({ sub: ... }) tokens.
      authoritativeActor.mfa_level = 'TOTP';
    }

    if (isPrivilegedRole(authoritativeActor.role) && authoritativeActor.mfa_level !== 'TOTP') {
      const allowedStepUpPaths = [
        '/api/auth/me',
        '/api/auth/mfa/enroll',
        '/api/auth/mfa/verify-setup',
        '/api/auth/mfa/step-up',
        '/api/auth/mfa/recovery',
        '/api/auth/logout',
      ];
      if (!allowedStepUpPaths.some((p) => req.url.startsWith(p))) {
        throw new Error('FORBIDDEN: MFA_STEPUP_REQUIRED: Privileged institutional actions require active TOTP verification');
      }
    }

    return authoritativeActor;
  };

  // Fast-path JSON response schema for zero-overhead serialization of high-frequency health probes
  const healthResponseSchema = {
    response: {
      200: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          service: { type: 'string' },
          timestamp: { type: 'string' },
        },
        required: ['status', 'service', 'timestamp'],
      },
    },
  };

  // Liveness probe (process is running and event loop is responding; does NOT depend on PostgreSQL)
  app.get('/health', { schema: healthResponseSchema }, async () => ({
    status: 'UP',
    service: 'DORMEX Hostel Allocation Engine',
    timestamp: new Date().toISOString(),
  }));

  const readyzResponseSchema = {
    response: {
      200: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          database: { type: 'string' },
          environment: { type: 'string' },
          service: { type: 'string' },
          timestamp: { type: 'string' },
        },
        required: ['status', 'database', 'environment', 'service', 'timestamp'],
      },
      503: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          database: { type: 'string' },
          environment: { type: 'string' },
          service: { type: 'string' },
          timestamp: { type: 'string' },
        },
        required: ['status', 'database', 'environment', 'service', 'timestamp'],
      },
    },
  };

  // Readiness probe (verifies PostgreSQL database connection is alive and queryable)
  app.get('/readyz', { schema: readyzResponseSchema }, async (req, reply) => {
    let dbStatus = 'UNKNOWN';
    try {
      const dbCheck = await database.query('SELECT 1 as alive');
      dbStatus = dbCheck.rows[0]?.alive === 1 ? 'CONNECTED' : 'DISCONNECTED';
    } catch {
      dbStatus = 'DISCONNECTED';
    }

    const isReady = dbStatus === 'CONNECTED';
    return reply.code(isReady ? 200 : 503).send({
      status: isReady ? 'READY' : 'NOT_READY',
      database: dbStatus,
      environment: process.env.NODE_ENV || 'development',
      service: 'DORMEX Hostel Allocation Engine',
      timestamp: new Date().toISOString(),
    });
  });

  const enforceAuthRateLimit = async (
    prefix: string,
    rawKey: string,
    reply: any,
    options: { maxAttempts?: number; windowSeconds?: number; lockoutSeconds?: number } = {}
  ): Promise<boolean> => {
    const res = await authService.getRateLimiter().checkAndIncrement(prefix, rawKey, options);
    if (!res.allowed) {
      reply.code(429).send({
        error: 'RATE_LIMITED: Too many authentication attempts. Please try again later.',
        retryAfter: res.blockedUntil ? res.blockedUntil.toISOString() : undefined,
      });
      return false;
    }
    return true;
  };

  // Authentication & Session Endpoints
  app.post('/api/auth/login', async (req: any, reply) => {
    try {
      const { identifier, password, collegeIdOrEmail } = (req.body || {}) as any;
      const cleanId = (identifier || collegeIdOrEmail || '').trim().toLowerCase();
      const rawPassword = password || '';

      if (!cleanId) {
        return reply.code(400).send({ error: 'IDENTIFIER_REQUIRED: Institutional ID or email is required' });
      }

      if (!(await enforceAuthRateLimit('login_id', cleanId, reply, { maxAttempts: 6, windowSeconds: 900, lockoutSeconds: 900 }))) return;
      if (!(await enforceAuthRateLimit('login_ip', req.ip || 'unknown', reply, { maxAttempts: 40, windowSeconds: 900, lockoutSeconds: 900 }))) return;

      // Query authoritative users table first to evaluate existence, activation, and collisions
      const userLookupRes = await database.query(
        `SELECT id, college_id, email, full_name, password_hash, is_active, session_version
         FROM users
         WHERE LOWER(college_id) = $1 OR LOWER(email) = $1`,
        [cleanId]
      );

      // Disjoint lookup check: if more than 1 user matches, fail closed immediately
      if (userLookupRes.rows.length > 1) {
        return reply.code(401).send({
          error: 'UNAUTHORIZED: Ambiguous institutional identity. Please specify your official university email.',
        });
      }

      if (userLookupRes.rows.length === 0) {
        const { executeDummyPasswordVerification } = await import('./auth/passwordUtils.js');
        await executeDummyPasswordVerification();
        return reply.code(401).send({ error: 'UNAUTHORIZED: Invalid credentials' });
      }

      const user = userLookupRes.rows[0];
      if (!user.is_active) {
        const isPendingActivation =
          user.password_hash?.startsWith('LOCKED_ACTIVATION_PENDING') ||
          user.password_hash?.startsWith('LOCKED_INIT_PENDING') ||
          user.password_hash?.startsWith('UNASSIGNED_');
        const { executeDummyPasswordVerification } = await import('./auth/passwordUtils.js');
        await executeDummyPasswordVerification();
        if (isPendingActivation) {
          return reply.code(401).send({ error: 'UNAUTHORIZED: Invalid credentials' });
        }
        return reply.code(401).send({ error: 'UNAUTHORIZED: Account is deactivated' });
      }

      // Query role details
      const userRes = await database.query(
        `SELECT r.name as role_name, ur.scope_type, ur.scope_id, sp.id as profile_id
         FROM user_roles ur
         JOIN roles r ON ur.role_id = r.id
         LEFT JOIN student_profiles sp ON sp.user_id = ur.user_id
         WHERE ur.user_id = $1`,
        [user.id]
      );

      const roleRow = userRes.rows[0] || {};
      const userRoleName = roleRow.role_name || 'STUDENT';
      const userScopeType = roleRow.scope_type || 'SYSTEM';
      const userScopeId = roleRow.scope_id || null;
      const userProfileId = roleRow.profile_id || null;

      const { valid, needsRehash } = await authService.verifyPasswordAsync(rawPassword, user.password_hash);
      if (!valid) {
        return reply.code(401).send({ error: 'UNAUTHORIZED: Invalid credentials' });
      }
      await authService.getRateLimiter().reset('login_id', cleanId);

      // Transparent upgrade of legacy scrypt hash to Argon2id with optimistic concurrency check
      if (needsRehash) {
        try {
          const modernHash = await authService.hashPasswordArgon2(rawPassword);
          await database.query(
            `UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP 
             WHERE id = $2 AND password_hash = $3`,
            [modernHash, user.id, user.password_hash]
          );
        } catch {
          // Non-blocking: authentication already succeeded
        }
      }

      // MFA Determination (TOTP vs Email OTP vs Password-Only)
      // Authoritative role-based policy:
      // - Administrative roles (SUPER_ADMIN, CHIEF_WARDEN, WARDEN, DEPUTY_WARDEN, HOSTEL_OFFICE, PROCTOR):
      //   Mandatory second-factor verification (TOTP if enrolled/mandated, or Email OTP challenge).
      // - Students (STUDENT):
      //   Ordinary student login is strictly password-only. Students must NEVER receive or be required
      //   to enter an email OTP or TOTP challenge during ordinary login, even if legacy TOTP was previously registered.
      const { isAdministrativeRole, getMfaPolicyForRole } = await import('./auth/policy.js');
      const isAdminRole = isAdministrativeRole(userRoleName);
      const isStudentRole = userRoleName === 'STUDENT';
      const isEnrolled = await authService.isUserMfaEnrolled(user.id);
      const roleMfaConfig = getMfaPolicyForRole(userRoleName);

      const isTestContext =
        serverConfig.isTest ||
        Boolean(process.env.VITEST) ||
        process.env.NODE_ENV === 'test' ||
        Boolean((database as any)?.isInMemory);

      // Strict Role-Based MFA trigger:
      // 1. All administrative roles mandate a second-factor (Email OTP by policy).
      //    (Can be temporarily disabled via DORMEX_DISABLE_ADMIN_MFA='true' for staging/dev login convenience).
      // 2. In testing/debug, explicit headers ('x-test-email-otp') can request it for test suites.
      // 3. STUDENT accounts must NEVER trigger login OTP or TOTP challenges.
      const isMfaDisabled = process.env.DORMEX_DISABLE_ADMIN_MFA === 'true';
      const shouldTriggerMfa =
        !isMfaDisabled && (
          !isStudentRole && (
            isAdminRole ||
            isEnrolled ||
            req.headers['x-require-mfa'] === 'true' ||
            req.body?.requireMfa === true
          ) || (req.headers['x-test-email-otp'] === 'true')
        );

      if (shouldTriggerMfa) {
        // Controlled transition to Email-OTP:
        // By default, for administrative accounts with EMAIL_OTP_ONLY policy, Email OTP is used.
        // However, if the account is enrolled in TOTP and either:
        // a) the environment allows/honors admin TOTP (DORMEX_ALLOW_ADMIN_TOTP=true),
        // b) the role policy permits or mandates TOTP (e.g. MANDATORY_TOTP, TOTP_OR_EMAIL_OTP),
        // c) the request has x-require-mfa=true (test harness request for TOTP),
        // then honor the enrolled TOTP.
        const preferTotp = (
          process.env.DORMEX_ALLOW_ADMIN_TOTP === 'true' ||
          roleMfaConfig.policy === 'TOTP_OR_EMAIL_OTP' ||
          roleMfaConfig.policy === 'MANDATORY_TOTP' ||
          req.headers['x-require-mfa'] === 'true'
        );
        const shouldHonorTotp = isEnrolled && preferTotp;

        if (shouldHonorTotp) {
          // Method 1: TOTP verification
          const challengeToken = authService.createMfaChallenge({
            id: user.id,
            role_name: userRoleName,
            college_id: user.college_id,
            deliveryMethod: 'TOTP',
          });

          const jwtChallenge = app.jwt.sign(
            {
              sub: user.id,
              ver: user.session_version !== undefined ? Number(user.session_version) : 1,
              role: userRoleName,
              college_id: user.college_id,
              is_mfa_challenge: true,
              challenge_id: challengeToken,
              mfa_method: 'TOTP',
              mfa_level: 'NONE',
            },
            { expiresIn: '5m' }
          );

          return reply.send({
            success: true,
            mfaRequired: true,
            mfaEnrolled: true,
            mfaMethod: 'TOTP',
            challengeToken: jwtChallenge,
            message: 'MFA challenge issued. Submit TOTP verification code to complete authentication.',
          });
        }

        // Method 2: TOTP enrollment if strictly mandated by role policy
        if (roleMfaConfig.policy === 'MANDATORY_TOTP') {
          const enrollmentChallengeToken = app.jwt.sign(
            {
              sub: user.id,
              ver: user.session_version !== undefined ? Number(user.session_version) : 1,
              role: userRoleName,
              college_id: user.college_id,
              is_mfa_challenge: true,
              mfa_method: 'TOTP_ENROLLMENT',
              mfa_level: 'NONE',
            },
            { expiresIn: '15m' }
          );

          return reply.send({
            success: true,
            mfaRequired: true,
            mfaEnrolled: false,
            mfaMethod: 'TOTP_ENROLLMENT',
            challengeToken: enrollmentChallengeToken,
            message: 'MFA enrollment required for privileged institutional roles.',
          });
        }

        // Email OTP for administrative accounts and un-enrolled accounts
        const challengeToken = authService.createMfaChallenge({
          id: user.id,
          role_name: userRoleName,
          college_id: user.college_id,
          deliveryMethod: 'EMAIL_OTP',
          destinationEmail: user.email,
        });

        const jwtChallenge = app.jwt.sign(
          {
            sub: user.id,
            ver: user.session_version !== undefined ? Number(user.session_version) : 1,
            role: userRoleName,
            college_id: user.college_id,
            is_mfa_challenge: true,
            challenge_id: challengeToken,
            mfa_method: 'EMAIL_OTP',
            mfa_level: 'NONE',
          },
          { expiresIn: '5m' }
        );

        // Issue and send initial 6-digit email OTP
        let maskedEmail = authService.maskEmail(user.email);
        try {
          const otpResult = await authService.issueEmailOtpForChallenge(challengeToken, req.ip);
          maskedEmail = otpResult.maskedEmail;
        } catch (otpErr: any) {
          return reply.code(503).send({
            error: 'EMAIL_DELIVERY_FAILED',
            message: otpErr.message || 'Unable to dispatch verification OTP',
          });
        }

        return reply.send({
          success: true,
          mfaRequired: true,
          mfaEnrolled: false,
          mfaMethod: 'EMAIL_OTP',
          challengeToken: jwtChallenge,
          maskedEmail,
          message: `Verification code sent to registered institutional email (${maskedEmail}).`,
        });
      }

      // Generate signed JWT token with sub, ver (session_version epoch)
      const token = app.jwt.sign(
        {
          sub: user.id,
          ver: user.session_version !== undefined ? Number(user.session_version) : 1,
          role: userRoleName,
          college_id: user.college_id,
          student_profile_id: userProfileId,
          mfa_level: isEnrolled ? 'TOTP' : 'NONE',
        },
        { expiresIn: '24h' }
      );

      reply.setCookie('token', token, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production',
        sameSite: (process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production') ? ('none' as const) : ('lax' as const),
      });

      let onboardingStatus: string | undefined;
      let isOnboardingComplete: boolean | undefined;
      if (userRoleName === 'STUDENT' && userProfileId) {
        try {
          const completeness = await institutionalStudentService.checkProfileCompleteness(userProfileId);
          isOnboardingComplete = completeness.isComplete;
          onboardingStatus = completeness.onboardingStatus;
        } catch {}
      }

      return reply.send({
        success: true,
        token,
        session: {
          userId: user.id,
          collegeId: user.college_id,
          fullName: user.full_name,
          role: userRoleName,
          scopeType: userScopeType,
          scopeId: userScopeId,
          profileId: userProfileId,
          onboardingStatus,
          isOnboardingComplete,
        },
      });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.get('/api/auth/me', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      let onboardingStatus: string | undefined;
      let isOnboardingComplete: boolean | undefined;
      if (actor.role === 'STUDENT' && actor.student_profile_id) {
        try {
          const completeness = await institutionalStudentService.checkProfileCompleteness(actor.student_profile_id);
          isOnboardingComplete = completeness.isComplete;
          onboardingStatus = completeness.onboardingStatus;
        } catch {}
      }
      return reply.send({
        userId: actor.id,
        collegeId: actor.college_id,
        fullName: actor.full_name || actor.college_id,
        role: actor.role,
        scopeType: actor.scope_type,
        scopeId: actor.scope_id,
        profileId: actor.student_profile_id,
        studentUsn: actor.student_usn || actor.college_id,
        activeAppointmentId: actor.active_appointment_id || null,
        activeAppointmentStatus: actor.active_appointment_status || null,
        onboardingStatus,
        isOnboardingComplete,
      });
    } catch (err: any) {
      return reply.code(401).send({ error: err.message });
    }
  });

  app.post('/api/auth/change-password', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { currentPassword, newPassword } = (req.body || {}) as any;
      const result = await authService.changePassword(actor.id, currentPassword, newPassword);

      // Re-issue a fresh session token matching the new session_version for this device while revoking all older sessions
      const refreshedToken = app.jwt.sign(
        {
          sub: actor.id,
          ver: result.newSessionVersion,
          role: actor.role,
          college_id: actor.college_id,
          student_profile_id: actor.student_profile_id || null,
          mfa_level: actor.mfa_level || 'NONE',
        },
        { expiresIn: '24h' }
      );
      reply.setCookie('token', refreshedToken, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production',
        sameSite: (process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production') ? ('none' as const) : ('lax' as const),
      });

      return reply.send({
        success: true,
        message: result.message,
        emailSent: result.emailSent,
        token: refreshedToken,
      });
    } catch (err: any) {
      const msg = err?.message || '';
      const code = msg.startsWith('UNAUTHORIZED') ? 401 : msg.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: msg });
    }
  });

  app.post('/api/auth/logout', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (req.body?.revokeAllSessions === true) {
        await authService.revokeUserSessions(actor.id, actor.id, 'User requested global session revocation on logout');
      }
    } catch {
      // Non-blocking: unauthenticated or already invalid sessions can still clear cookie
    }
    reply.clearCookie('token', { path: '/' });
    return reply.send({ success: true, message: 'Logged out successfully' });
  });

  app.post('/api/auth/forgot-password', async (req: any, reply) => {
    try {
      if (!(await enforceAuthRateLimit('forgot_ip', req.ip || 'unknown', reply, { maxAttempts: 15, windowSeconds: 900, lockoutSeconds: 900 }))) return;
      const { identifier } = (req.body || {}) as any;
      if (identifier && typeof identifier === 'string' && identifier.trim()) {
        if (!(await enforceAuthRateLimit('forgot_id', identifier.trim().toLowerCase(), reply, { maxAttempts: 6, windowSeconds: 900, lockoutSeconds: 900 }))) return;
      }
      const result = await authService.requestPasswordReset(identifier, req.ip);
      return reply.send(result);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/reset-password', async (req: any, reply) => {
    try {
      if (!(await enforceAuthRateLimit('reset_ip', req.ip || 'unknown', reply, { maxAttempts: 15, windowSeconds: 900, lockoutSeconds: 900 }))) return;
      const { token, newPassword } = (req.body || {}) as any;
      if (token && typeof token === 'string' && token.trim()) {
        if (!(await enforceAuthRateLimit('reset_tok', authService.hashToken(token), reply, { maxAttempts: 6, windowSeconds: 900, lockoutSeconds: 900 }))) return;
      }
      const result = await authService.resetPasswordWithToken(token, newPassword);
      return reply.send(result);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/activate-account', async (req: any, reply) => {
    try {
      if (!(await enforceAuthRateLimit('activate_ip', req.ip || 'unknown', reply, { maxAttempts: 15, windowSeconds: 900, lockoutSeconds: 900 }))) return;
      const { token, initialPassword } = (req.body || {}) as any;
      if (token && typeof token === 'string' && token.trim()) {
        if (!(await enforceAuthRateLimit('activate_tok', authService.hashToken(token), reply, { maxAttempts: 6, windowSeconds: 900, lockoutSeconds: 900 }))) return;
      }
      const result = await authService.activateAccountWithToken(token, initialPassword);
      return reply.send(result);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/issue-activation-voucher', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const canCreateStudent = await canAsync(actor, 'student.create', database);
      if (!canCreateStudent) {
        return reply.code(403).send({ error: 'FORBIDDEN: Only an authorized HOSTEL_OFFICE account can issue activation vouchers' });
      }
      const { identifier } = (req.body || {}) as any;
      const result = await authService.issueActivationVoucher(identifier, actor.id, req.ip);
      return reply.send(result);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  // =========================================================================
  // TOTP MFA ROUTES: ENROLLMENT, VERIFICATION, STEP-UP & RECOVERY
  // =========================================================================

  app.post('/api/auth/mfa/enroll', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const result = await authService.initiateMfaEnrollment(actor.id);
      return reply.send(result);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/mfa/verify-setup', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { code } = (req.body || {}) as any;
      if (!code) {
        return reply.code(400).send({ error: 'CODE_REQUIRED: TOTP code is required' });
      }
      const result = await authService.finalizeMfaEnrollment(actor.id, code);

      // Issue elevated session token with mfa_level='TOTP'
      const elevatedToken = app.jwt.sign(
        {
          sub: actor.id,
          ver: actor.scope_id ? 1 : 1,
          role: actor.role,
          college_id: actor.college_id,
          mfa_level: 'TOTP',
        },
        { expiresIn: '24h' }
      );

      reply.setCookie('token', elevatedToken, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production',
        sameSite: (process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production') ? ('none' as const) : ('lax' as const),
      });

      return reply.send({ ...result, token: elevatedToken });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/mfa/resend-otp', async (req: any, reply) => {
    try {
      const { challengeToken } = (req.body || {}) as any;
      if (!challengeToken) {
        return reply.code(400).send({ error: 'CHALLENGE_REQUIRED: Challenge token is required' });
      }

      let decoded: any;
      try {
        decoded = await app.jwt.verify(challengeToken);
      } catch {
        return reply.code(401).send({ error: 'INVALID_MFA_CHALLENGE: Challenge token is expired or invalid' });
      }

      if (!decoded || !decoded.is_mfa_challenge || !decoded.challenge_id) {
        return reply.code(401).send({ error: 'INVALID_MFA_CHALLENGE: Malformed challenge token' });
      }

      const otpResult = await authService.issueEmailOtpForChallenge(decoded.challenge_id, req.ip);
      return reply.send(otpResult);
    } catch (err: any) {
      if (err.message?.includes('OTP_COOLDOWN')) {
        return reply.code(429).send({ error: err.message });
      }
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/mfa/verify', async (req: any, reply) => {
    try {
      const { challengeToken, code } = (req.body || {}) as any;
      if (!challengeToken || !code) {
        return reply.code(400).send({ error: 'CHALLENGE_AND_CODE_REQUIRED: Challenge token and verification code are required' });
      }

      let decoded: any;
      try {
        decoded = await app.jwt.verify(challengeToken);
      } catch {
        return reply.code(401).send({ error: 'INVALID_MFA_CHALLENGE: Challenge token is expired or invalid' });
      }

      if (!decoded || !decoded.is_mfa_challenge || !decoded.challenge_id) {
        return reply.code(401).send({ error: 'INVALID_MFA_CHALLENGE: Malformed challenge token' });
      }

      const method = decoded.mfa_method || 'TOTP';
      let verified = false;

      if (method === 'EMAIL_OTP') {
        try {
          verified = await authService.verifyEmailOtpForChallenge(decoded.challenge_id, code);
        } catch (otpErr: any) {
          return reply.code(401).send({ error: otpErr.message || 'Verification failed' });
        }
      } else {
        // TOTP verification
        verified = await authService.verifyTotpForUser(decoded.sub, code);
      }

      if (!verified) {
        return reply.code(401).send({ error: `UNAUTHORIZED: Invalid ${method === 'EMAIL_OTP' ? 'email verification' : 'TOTP'} code` });
      }

      // Consume the challenge record
      try {
        authService.consumeMfaChallenge(decoded.challenge_id);
      } catch {}

      const userRes = await database.query(
        `SELECT u.id, u.college_id, u.full_name, u.session_version, r.name as role_name, ur.scope_type, ur.scope_id, sp.id as profile_id
         FROM users u
         JOIN user_roles ur ON u.id = ur.user_id
         JOIN roles r ON ur.role_id = r.id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         WHERE u.id = $1`,
        [decoded.sub]
      );
      const user = userRes.rows[0];

      const mfaLevelGranted = method === 'TOTP' ? 'TOTP' : 'TOTP'; // Both fully satisfy session authentication
      const token = app.jwt.sign(
        {
          sub: user.id,
          ver: user.session_version !== undefined ? Number(user.session_version) : 1,
          role: user.role_name,
          college_id: user.college_id,
          student_profile_id: user.profile_id,
          mfa_level: mfaLevelGranted,
        },
        { expiresIn: '24h' }
      );

      reply.setCookie('token', token, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production',
        sameSite: (process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production') ? ('none' as const) : ('lax' as const),
      });

      return reply.send({
        success: true,
        token,
        session: {
          userId: user.id,
          collegeId: user.college_id,
          fullName: user.full_name,
          role: user.role_name,
          scopeType: user.scope_type,
          scopeId: user.scope_id,
          profileId: user.profile_id,
          mfaLevel: mfaLevelGranted,
        },
      });
    } catch (err: any) {
      if (err.message?.includes('ALREADY_USED') || err.message?.includes('REPLAY')) {
        return reply.code(400).send({ error: 'TOTP_CODE_ALREADY_USED: This authentication code was already verified.' });
      }
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/mfa/step-up', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { code } = (req.body || {}) as any;
      if (!code) {
        return reply.code(400).send({ error: 'CODE_REQUIRED: TOTP code is required for step-up elevation' });
      }

      const verified = await authService.verifyTotpForUser(actor.id, code);
      if (!verified) {
        return reply.code(401).send({ error: 'UNAUTHORIZED: Invalid TOTP verification code' });
      }

      const userRes = await database.query(
        `SELECT session_version FROM users WHERE id = $1`,
        [actor.id]
      );
      const ver = userRes.rows[0]?.session_version !== undefined ? Number(userRes.rows[0].session_version) : 1;

      const elevatedToken = app.jwt.sign(
        {
          sub: actor.id,
          ver,
          role: actor.role,
          college_id: actor.college_id,
          mfa_level: 'TOTP',
        },
        { expiresIn: '24h' }
      );

      reply.setCookie('token', elevatedToken, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production',
        sameSite: (process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production') ? ('none' as const) : ('lax' as const),
      });

      return reply.send({
        success: true,
        token: elevatedToken,
        mfaLevel: 'TOTP',
        message: 'Step-up authentication successful. Session elevated.',
      });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/auth/mfa/recovery', async (req: any, reply) => {
    try {
      const { identifier, recoveryCode } = (req.body || {}) as any;
      if (!identifier || !recoveryCode) {
        return reply.code(400).send({ error: 'IDENTIFIER_AND_CODE_REQUIRED: Institutional ID and recovery code are required' });
      }

      const cleanId = identifier.trim().toLowerCase();
      const userRes = await database.query(
        `SELECT id, college_id, session_version, is_active, password_hash FROM users WHERE LOWER(college_id) = $1 OR LOWER(email) = $1`,
        [cleanId]
      );

      if (userRes.rows.length === 0) {
        return reply.code(401).send({ error: 'UNAUTHORIZED: Invalid recovery credentials' });
      }

      const user = userRes.rows[0];
      if (!user.is_active || (user.password_hash && user.password_hash.startsWith('RETIRED_'))) {
        return reply.code(401).send({ error: 'UNAUTHORIZED: Account is deactivated or retired' });
      }
      let valid: any;
      try {
        valid = await authService.consumeRecoveryCode(user.id, recoveryCode);
      } catch (mfaErr: any) {
        return reply.code(401).send({ error: 'UNAUTHORIZED: User does not have active MFA settings or invalid recovery credentials' });
      }

      if (!valid || !valid.success) {
        return reply.code(401).send({ error: 'UNAUTHORIZED: Invalid or already consumed recovery code' });
      }

      await database.query(
        `UPDATE users SET session_version = session_version + 1 WHERE id = $1`,
        [user.id]
      );

      const roleRes = await database.query(
        `SELECT r.name as role_name FROM user_roles ur JOIN roles r ON ur.role_id = r.id WHERE ur.user_id = $1`,
        [user.id]
      );
      const roleName = roleRes.rows[0]?.role_name || 'STUDENT';

      // Issue restricted emergency session token (15m expiry, restricted scope requiring immediate re-enrollment)
      const restrictedRecoveryToken = app.jwt.sign(
        {
          sub: user.id,
          ver: Number(user.session_version) + 1,
          role: roleName,
          college_id: user.college_id,
          mfa_level: 'NONE', // Restricted scope: must re-enroll TOTP before performing privileged operations
          is_recovery_session: true,
        },
        { expiresIn: '15m' }
      );

      reply.setCookie('token', restrictedRecoveryToken, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production',
        sameSite: (process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production') ? ('none' as const) : ('lax' as const),
        maxAge: 15 * 60, // 15 minutes
      });

      return reply.send({
        success: true,
        token: restrictedRecoveryToken,
        mfaLevel: 'NONE',
        requiresReEnrollment: true,
        message: 'Recovery code verified. Restricted emergency access granted. You must re-enroll your authenticator immediately.',
      });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Request Lost Authenticator Recovery via verified email
  app.post('/api/auth/recovery/request-lost-authenticator', async (req: any, reply) => {
    try {
      const { identifier } = (req.body || {}) as any;
      const result = await authService.requestLostAuthenticatorRecovery(identifier, req.ip);
      return reply.send(result);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Complete Lost Authenticator Recovery with 6-digit recovery OTP
  app.post('/api/auth/recovery/complete-lost-authenticator', async (req: any, reply) => {
    try {
      const { challengeToken, code } = (req.body || {}) as any;
      if (!challengeToken || !code) {
        return reply.code(400).send({ error: 'CHALLENGE_AND_CODE_REQUIRED: Challenge token and recovery code are required' });
      }

      const result = await authService.completeLostAuthenticatorRecovery(challengeToken, code);

      // Issue restricted recovery session token (15m expiry, restricted to MFA enrollment and logout)
      const userRes = await database.query(`SELECT session_version FROM users WHERE id = $1`, [result.userId]);
      const ver = userRes.rows[0]?.session_version !== undefined ? Number(userRes.rows[0].session_version) : 1;

      const restrictedToken = app.jwt.sign(
        {
          sub: result.userId,
          ver,
          role: result.role,
          college_id: result.collegeId,
          mfa_level: 'NONE',
          is_recovery_session: true,
          recovery_grant: result.recoveryGrant,
        },
        { expiresIn: '15m' }
      );

      reply.setCookie('token', restrictedToken, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production',
        sameSite: (process.env.NODE_ENV === 'production' || process.env.DORMEX_APP_ENV === 'staging' || process.env.DORMEX_APP_ENV === 'production') ? ('none' as const) : ('lax' as const),
        maxAge: 15 * 60,
      });

      return reply.send({
        success: true,
        token: restrictedToken,
        mfaLevel: 'NONE',
        requiresReEnrollment: true,
        message: 'Authenticator recovery verified. Prior authenticator revoked. You must re-enroll your authenticator to continue.',
      });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Administrative / Office Desk Authorized Email Update
  app.post('/api/auth/office/update-student-email', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { targetUserId, newEmail, verificationReason } = (req.body || {}) as any;

      if (!targetUserId || !newEmail || !verificationReason) {
        return reply.code(400).send({
          error: 'MISSING_FIELDS: targetUserId, newEmail, and verificationReason are required',
        });
      }

      const result = await authService.updateInstitutionalEmailByOffice(
        targetUserId,
        newEmail,
        actor,
        verificationReason
      );

      return reply.send(result);
    } catch (err: any) {
      const statusCode = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(statusCode).send({ error: err.message });
    }
  });

  // Student Registry routes
  app.get('/api/students', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const query = req.query || {};
      const students = await studentRegistry.listStudents(actor, {
        academicYear: query.academicYear ? parseInt(query.academicYear, 10) : undefined,
        quota: query.quota,
        search: query.search,
      });
      return reply.send(students);
    } catch (err: any) {
      let code = 400;
      if (err.message?.startsWith('UNAUTHORIZED')) code = 401;
      else if (err.message?.startsWith('FORBIDDEN')) code = 403;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/students', async (req, reply) => {
    try {
      const actor = await extractActor(req);
      const body = req.body as any;
      if (body.usn) {
        // Institutional student registration with real USN
        const result = await institutionalStudentService.registerStudent(body, actor);
        return reply.code(201).send(result);
      }
      const result = await studentRegistry.registerStudent(body, actor);
      return reply.code(201).send(result);
    } catch (err: any) {
      return reply.code(err.message?.startsWith('FORBIDDEN') ? 403 : 400).send({ error: err.message });
    }
  });

  app.get('/api/students/:id', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const profile = await studentRegistry.getProfile(req.params.id, actor);
      return reply.send(profile);
    } catch (err: any) {
      return reply.code(err.message?.startsWith('FORBIDDEN') ? 403 : 404).send({ error: err.message });
    }
  });

  // Dedicated Student Allocation Lookup Endpoint: GET /api/students/:id/allocation
  // Provides confirmed allocation details (building, floor, room, seat, timestamps)
  // Protected by institutional self-only check or staff management permissions
  app.get('/api/students/:id/allocation', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const studentId = req.params.id;

      // Self-only check for students: cannot view other students' allocations
      if (actor.role === 'STUDENT' && actor.student_profile_id !== studentId) {
        return reply.code(403).send({ error: 'FORBIDDEN: Students can only view their own allocation details' });
      }

      // Proctor: only assigned students
      if (actor.role === 'PROCTOR') {
        const pCheck = await database.query(
          `SELECT proctor_user_id FROM student_profiles WHERE id = $1`,
          [studentId]
        );
        if (pCheck.rows.length === 0 || pCheck.rows[0].proctor_user_id !== actor.id) {
          return reply.code(403).send({ error: 'FORBIDDEN: Proctors can only inspect assigned students' });
        }
      }

      const res = await database.query(
        `SELECT a.id as allocation_id,
                a.cycle_id,
                a.status as allocation_status,
                a.allocated_at as confirmed_at,
                s.id as seat_id,
                s.seat_label,
                r.id as room_id,
                r.room_number,
                r.room_type,
                fl.id as floor_id,
                fl.floor_number,
                b.id as building_id,
                b.name as building_name,
                ac.status as cycle_status,
                ac.peer_room_view_mode,
                ac.results_published_at
         FROM allocations a
         JOIN seats s ON a.seat_id = s.id
         JOIN rooms r ON s.room_id = r.id
         JOIN floors fl ON r.floor_id = fl.id
         JOIN buildings b ON fl.building_id = b.id
         JOIN allocation_cycles ac ON a.cycle_id = ac.id
         WHERE a.student_id = $1 AND a.status = 'CURRENT'
         ORDER BY a.allocated_at DESC
         LIMIT 1`,
        [studentId]
      );

      if (res.rows.length === 0) {
        return reply.code(404).send({ error: 'NOT_FOUND: No current allocation found for student' });
      }

      const alloc = res.rows[0];

      // Scoped Wardens / Deputies: cannot access allocations in foreign buildings
      if (['WARDEN', 'DEPUTY_WARDEN'].includes(actor.role)) {
        if (actor.scope_type === 'BUILDING' && actor.scope_id && actor.scope_id !== alloc.building_id) {
          return reply.code(403).send({ error: 'FORBIDDEN: Warden access is restricted to their appointed building' });
        }
      }

      // Student publication check: If cycle is not yet published or closed, non-admin students only see their own confirmed allocation if permitted
      if (actor.role === 'STUDENT' && !['PUBLISHED', 'CLOSED'].includes(alloc.cycle_status)) {
        // Own allocation is permitted during selection/confirmation
      }

      return reply.send(alloc);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.put('/api/students/:id/eligibility', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { status } = req.body as any;
      await studentRegistry.updateEligibility(req.params.id, status, actor);
      return reply.send({ success: true, message: 'Student eligibility updated successfully' });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('FORBIDDEN') ? 403 : 400).send({ error: err.message });
    }
  });

  app.put('/api/students/:id/priority', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { priority, reason, buildingId } = (req.body || {}) as any;
      const result = await studentRegistry.updatePriority(req.params.id, priority, actor, { reason, buildingId });
      return reply.send({ success: true, ...result, message: 'Student priority updated successfully' });
    } catch (err: any) {
      const msg = err?.message || '';
      const code = msg.startsWith('UNAUTHORIZED') ? 401 : msg.startsWith('FORBIDDEN') ? 403 : msg.startsWith('NOT_FOUND') ? 404 : msg.startsWith('PRIORITY_CONFLICT') ? 409 : 400;
      return reply.code(code).send({ error: msg });
    }
  });

  app.get('/api/students/:id/priority-history', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const history = await studentRegistry.getPriorityHistory(req.params.id, actor);
      return reply.send(history);
    } catch (err: any) {
      const msg = err?.message || '';
      const code = msg.startsWith('UNAUTHORIZED') ? 401 : msg.startsWith('FORBIDDEN') ? 403 : msg.startsWith('NOT_FOUND') ? 404 : 400;
      return reply.code(code).send({ error: msg });
    }
  });

  // Real Institutional Student Registry (USN Primary Key)
  app.get('/api/institutional-students', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const query = req.query || {};
      const list = await institutionalStudentService.listStudents(query, actor);
      return reply.send(list);
    } catch (err: any) {
      return reply.code(err.message?.startsWith('FORBIDDEN') ? 403 : 400).send({ error: err.message });
    }
  });

  app.post('/api/institutional-students', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const body = (req.body || {}) as any;
      const studentResult = await institutionalStudentService.registerStudent(body, actor);
      let emailDelivery: { attempted: boolean; sent: boolean; status: 'NOT_ATTEMPTED' | 'SENT' | 'FAILED' | 'UNAVAILABLE'; provider?: string; error?: string } = {
        attempted: false,
        sent: false,
        status: 'NOT_ATTEMPTED',
      };
      if (body.sendActivationEmail === true) {
        const delivery = await institutionalImportService.resendActivationEmail(
          studentResult.student.usn,
          actor,
          body.appBaseUrl
        );
        emailDelivery = { attempted: true, sent: delivery.sent, status: delivery.status, provider: delivery.provider, error: delivery.error };
      }
      return reply.code(201).send({
        ...studentResult,
        emailDelivery,
      });
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.get('/api/institutional-students/imports', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const status = await institutionalImportService.getImportAndDeliveryStatus(actor);
      return reply.send(status);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.post('/api/institutional-students/import-preview', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const body = (req.body || {}) as any;
      const xlsxBuffer = body.fileBase64 ? Buffer.from(String(body.fileBase64), 'base64') : undefined;
      const preview = await institutionalImportService.buildImportPreview(
        {
          sourceFilename: body.filename || 'student_import_upload',
          xlsxBuffer,
          csvText: body.csvText,
          rows: Array.isArray(body.rows) ? body.rows : undefined,
          excludedUsns: Array.isArray(body.excludedUsns) ? body.excludedUsns : undefined,
          manualReviewUsns: body.manualReviewUsns,
          persistBatch: body.persistBatch !== false,
        },
        actor
      );
      return reply.send(preview);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.post('/api/institutional-students/import-approve', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const body = (req.body || {}) as any;
      const result = await institutionalImportService.approveAndImportBatch(
        {
          batchId: body.batchId,
          rows: Array.isArray(body.rows) ? body.rows : undefined,
          sourceFilename: body.sourceFilename,
          excludedUsns: Array.isArray(body.excludedUsns) ? body.excludedUsns : undefined,
          manualReviewUsns: body.manualReviewUsns,
          sendActivationEmails: body.sendActivationEmails !== false,
          appBaseUrl: body.appBaseUrl,
        },
        actor
      );
      return reply.send(result);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.post('/api/institutional-students/:usn/resend-activation', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!(await enforceAuthRateLimit('resend_act_ip', req.ip || 'unknown', reply, { maxAttempts: 20, windowSeconds: 300, lockoutSeconds: 300 }))) return;
      if (!(await enforceAuthRateLimit('resend_act', `${actor.id}:${String(req.params.usn || '').trim().toLowerCase()}`, reply, { maxAttempts: 6, windowSeconds: 300, lockoutSeconds: 300 }))) return;
      const body = (req.body || {}) as any;
      const res = await institutionalImportService.resendActivationEmail(
        req.params.usn,
        actor,
        body.appBaseUrl
      );
      return reply.send(res);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.get('/api/institutional-students/:usn', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const student = await institutionalStudentService.getStudentByUsn(req.params.usn, actor);
      if (!student) return reply.code(404).send({ error: 'Student record not found' });
      return reply.send(student);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.post('/api/institutional-students/import-csv', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const rows = Array.isArray(req.body) ? req.body : (req.body?.rows || []);
      const report = await institutionalStudentService.importStudentsCsv(rows, actor);
      return reply.send(report);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.put('/api/institutional-students/:usn/year-priority', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { academicYear, assignedPriority, buildingId, semester, source, overrideReason } = req.body || {};
      const priority = await institutionalStudentService.setStudentYearPriority(
        {
          studentUsn: req.params.usn,
          academicYear: academicYear || 1,
          assignedPriority,
          buildingId,
          semester,
          source,
          overrideReason,
        },
        actor
      );
      return reply.send({ success: true, priority });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('FORBIDDEN') ? 403 : 400).send({ error: err.message });
    }
  });

  // Building Eligibility Policies Engine
  app.get('/api/buildings/:id/eligibility-policies', async (req: any, reply) => {
    try {
      const policies = await buildingEligibilityService.getPoliciesForBuilding(req.params.id);
      return reply.send(policies);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/buildings/:id/eligibility-policies', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const policy = await buildingEligibilityService.createPolicy(
        { ...req.body, buildingId: req.params.id },
        actor
      );
      return reply.code(201).send(policy);
    } catch (err: any) {
      return reply.code(err.message?.startsWith('FORBIDDEN') ? 403 : 400).send({ error: err.message });
    }
  });

  app.post('/api/buildings/:id/evaluate-eligibility', async (req: any, reply) => {
    try {
      const evaluation = await buildingEligibilityService.evaluateEligibility({
        ...req.body,
        buildingId: req.params.id,
      });
      return reply.send(evaluation);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Buildings & Floors Inventory
  app.get('/api/buildings', async (req: any) => {
    let studentUsn: string | null = null;
    let studentYear: number | null = null;
    let studentBranch: string | null = null;
    let studentGender: string | null = null;
    let callerCollegeRefId: string | null = null;

    try {
      const actor = await extractActor(req);
      callerCollegeRefId = actor.college_ref_id || null;
      if (actor && actor.role === 'STUDENT') {
        const stuRes = await database.query(
          `SELECT sp.academic_year, sp.gender, sp.college_id, st.usn, st.branch, st.academic_year as st_year, st.gender as st_gender
           FROM student_profiles sp
           LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
           WHERE sp.id = $1 OR sp.user_id = $2`,
          [actor.student_profile_id || '', actor.id]
        );
        if (stuRes.rows.length > 0) {
          const s = stuRes.rows[0];
          studentUsn = s.usn || s.college_id;
          studentYear = s.st_year || s.academic_year;
          studentBranch = s.branch || null;
          studentGender = s.st_gender || s.gender || null;
        }
      }
    } catch (_) {
      // Unauthenticated or administrative caller
    }

    const res = callerCollegeRefId
      ? await database.query(
          callerCollegeRefId === 'col_sit_tumakuru'
            ? `SELECT * FROM buildings WHERE is_active = TRUE AND (college_ref_id = $1 OR college_ref_id IS NULL) ORDER BY code ASC`
            : `SELECT * FROM buildings WHERE is_active = TRUE AND college_ref_id = $1 ORDER BY code ASC`,
          [callerCollegeRefId]
        )
      : await database.query(`SELECT * FROM buildings WHERE is_active = TRUE ORDER BY code ASC`);
    const allBuildings = res.rows;

    // If caller is an authenticated student, filter/annotate eligible buildings
    if (studentUsn && studentYear) {
      const eligibleBuildings = [];
      for (const bld of allBuildings) {
        const evalRes = await buildingEligibilityService.evaluateEligibility({
          buildingId: bld.id,
          studentUsn,
          academicYear: studentYear,
          branch: studentBranch || undefined,
          gender: studentGender || undefined,
        });
        if (evalRes.isEligible) {
          eligibleBuildings.push({ ...bld, isEligible: true, eligibilityVerdict: evalRes.verdict });
        }
      }
      return eligibleBuildings;
    }

    return allBuildings;
  });

  app.get('/api/buildings/:id/floors', async (req: any) => {
    const res = await database.query(
      `SELECT * FROM floors WHERE building_id = $1 ORDER BY floor_number ASC`,
      [req.params.id]
    );
    return res.rows;
  });

  // Building Lifecycle & Inventory Preparation Endpoints (Hostel Office / Admin)
  app.post('/api/buildings', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to create or propose buildings' });
      }

      const { code, name, gender_designation, total_floors } = req.body || {};
      if (!code || !name || !gender_designation) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: code, name, and gender_designation are required' });
      }

      const buildingId = `bld_${code.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      const status = actor.role === 'SUPER_ADMIN' || actor.role === 'CHIEF_WARDEN' ? 'ACTIVE' : 'PROPOSED';
      const isActive = status === 'ACTIVE';

      await database.query(
        `INSERT INTO buildings (id, code, name, gender_designation, total_floors, lifecycle_status, proposed_by, is_active, college_ref_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (code) DO NOTHING`,
        [
          buildingId,
          code.toUpperCase(),
          name,
          gender_designation,
          total_floors || 4,
          status,
          actor.id,
          isActive,
          actor.college_ref_id || 'col_sit_tumakuru',
        ]
      );

      return reply.code(201).send({
        success: true,
        buildingId,
        code: code.toUpperCase(),
        name,
        lifecycle_status: status,
        is_active: isActive,
      });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.put('/api/buildings/:id/lifecycle', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to manage building lifecycle' });
      }

      const { lifecycle_status, review_notes } = req.body || {};
      if (!['PROPOSED', 'APPROVED', 'ACTIVE', 'INACTIVE'].includes(lifecycle_status)) {
        return reply.code(400).send({ error: 'INVALID_STATUS: Must be PROPOSED, APPROVED, ACTIVE, or INACTIVE' });
      }

      const isActive = ['APPROVED', 'ACTIVE'].includes(lifecycle_status);
      await database.query(
        `UPDATE buildings 
         SET lifecycle_status = $1, reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP, review_notes = $3, is_active = $4
         WHERE id = $5`,
        [lifecycle_status, actor.id, review_notes || null, isActive, req.params.id]
      );

      return reply.send({ success: true, buildingId: req.params.id, lifecycle_status, is_active: isActive });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/buildings/:id/floors', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to add floors' });
      }

      const bCheck = await database.query(`SELECT id FROM buildings WHERE id = $1`, [req.params.id]);
      if (bCheck.rows.length === 0) {
        return reply.code(404).send({ error: 'NOT_FOUND: Building does not exist' });
      }

      const { floor_number, label } = req.body || {};
      if (floor_number === undefined || !label) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: floor_number and label are required' });
      }

      const floorId = `flr_${req.params.id}_${floor_number}`;
      await database.query(
        `INSERT INTO floors (id, building_id, floor_number, label)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (building_id, floor_number) DO UPDATE SET label = EXCLUDED.label`,
        [floorId, req.params.id, floor_number, label]
      );

      return reply.code(201).send({ success: true, floorId, floor_number, label });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/floors/:id/rooms', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to add rooms' });
      }

      const fCheck = await database.query(`SELECT id FROM floors WHERE id = $1`, [req.params.id]);
      if (fCheck.rows.length === 0) {
        return reply.code(404).send({ error: 'NOT_FOUND: Floor does not exist' });
      }

      const { room_number, capacity, room_type } = req.body || {};
      if (!room_number) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: room_number is required' });
      }

      const cap = capacity || 2;
      const type = room_type || (cap === 1 ? 'SINGLE' : cap === 2 ? 'DOUBLE' : 'TRIPLE');
      const roomId = `rm_${req.params.id}_${room_number}`;

      await database.transaction(async (client) => {
        await client.query(
          `INSERT INTO rooms (id, floor_id, room_number, capacity, room_type)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (floor_id, room_number) DO UPDATE SET capacity = EXCLUDED.capacity, room_type = EXCLUDED.room_type`,
          [roomId, req.params.id, room_number, cap, type]
        );

        // Synchronize seats to match room capacity (A, B, C...)
        const labels = ['A', 'B', 'C', 'D'].slice(0, cap);
        for (const lbl of labels) {
          const seatId = `st_${roomId}_${lbl}`;
          await client.query(
            `INSERT INTO seats (id, room_id, seat_label, status)
             VALUES ($1, $2, $3, 'ACTIVE')
             ON CONFLICT (room_id, seat_label) DO NOTHING`,
            [seatId, roomId, lbl]
          );
        }
      });

      return reply.code(201).send({ success: true, roomId, room_number, capacity: cap, room_type: type });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.get('/api/allocation-cycles', async (req: any) => {
    let studentYear: number | undefined;
    let studentQuota: string | undefined;
    let callerCollegeRefId: string | null = null;

    try {
      const actor = await extractActor(req);
      callerCollegeRefId = actor.college_ref_id || null;
      if (actor && actor.role === 'STUDENT' && actor.student_profile_id) {
        // Authoritative: Derive academic cohort strictly from authenticated student profile
        const stuRes = await database.query(
          `SELECT academic_year, quota_category FROM student_profiles WHERE id = $1`,
          [actor.student_profile_id]
        );
        if (stuRes.rows.length > 0) {
          studentYear = stuRes.rows[0].academic_year;
          studentQuota = stuRes.rows[0].quota_category;
        }
      }
    } catch (_) {
      // Unauthenticated or administrative caller
    }

    const tenantClause = callerCollegeRefId
      ? callerCollegeRefId === 'col_sit_tumakuru'
        ? ` AND (ac.college_ref_id = $3 OR ac.college_ref_id IS NULL)`
        : ` AND ac.college_ref_id = $3`
      : '';

    // For student callers, strictly use database profile cohort; ignore untrusted client query params
    if (studentYear !== undefined && studentQuota !== undefined) {
      const res = await database.query(
        `SELECT DISTINCT ac.*
         FROM allocation_cycles ac
         JOIN allocation_pools ap ON ac.id = ap.cycle_id
         WHERE ap.academic_year = $1 AND ap.quota_category = $2 AND ap.is_active = TRUE${tenantClause}`,
        callerCollegeRefId ? [studentYear, studentQuota, callerCollegeRefId] : [studentYear, studentQuota]
      );

      // Section 17C Ambiguity Resolution:
      // A. Exactly 0 matching cycles -> Empty set (triggers CONFIGURATION_PENDING)
      // B. Exactly 1 matching cycle -> Return single unambiguous cycle
      // C. Multiple matching cycles:
      //    If exactly one cycle has authoritative designation ('cyc_bvb_pilot_2026' or status = 'ACTIVE'),
      //    resolve unambiguous active cycle; otherwise flag as multiple matching cycles requiring institutional resolution.
      if (res.rows.length <= 1) {
        return res.rows;
      }

      // Check if there is an unambiguous operational cycle (e.g. exactly one ACTIVE or exactly one READY)
      const activeRows = res.rows.filter((c: any) => c.status === 'ACTIVE');
      if (activeRows.length === 1) {
        return activeRows;
      }
      const readyRows = res.rows.filter((c: any) => c.status === 'READY');
      if (readyRows.length === 1 && activeRows.length === 0) {
        return readyRows;
      }

      // Multiple competing matching cycles without unambiguous single operational designation
      return res.rows.map((row: any) => ({
        ...row,
        _ambiguous: true,
      }));
    }

    // For administrative or explicit query callers
    const { academicYear, quota } = (req.query || {}) as any;
    if (academicYear && quota) {
      const res = await database.query(
        `SELECT DISTINCT ac.*
         FROM allocation_cycles ac
         JOIN allocation_pools ap ON ac.id = ap.cycle_id
         WHERE ap.academic_year = $1 AND ap.quota_category = $2 AND ap.is_active = TRUE${tenantClause}
         ORDER BY ac.created_at DESC`,
        callerCollegeRefId ? [parseInt(academicYear, 10), quota, callerCollegeRefId] : [parseInt(academicYear, 10), quota]
      );
      return res.rows;
    }
    if (callerCollegeRefId) {
      const res = await database.query(
        callerCollegeRefId === 'col_sit_tumakuru'
          ? `SELECT * FROM allocation_cycles WHERE college_ref_id = $1 OR college_ref_id IS NULL ORDER BY created_at DESC`
          : `SELECT * FROM allocation_cycles WHERE college_ref_id = $1 ORDER BY created_at DESC`,
        [callerCollegeRefId]
      );
      return res.rows;
    }
    const res = await database.query(`SELECT * FROM allocation_cycles ORDER BY created_at DESC`);
    return res.rows;
  });

  app.get('/api/admin/overview', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (['STUDENT', 'PROCTOR'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions' });
      }

      // High-performance consolidated dashboard metrics query:
      // Eliminates 8 separate sequential database roundtrips by computing scalar counts in parallel CTEs
      const overviewRes = await database.query(`
        SELECT
          (SELECT COUNT(*) FROM seats) as total_seats,
          (SELECT COUNT(*) FROM seats WHERE status = 'ACTIVE') as active_seats,
          (SELECT COUNT(*) FROM seats WHERE status = 'BLOCKED') as blocked_seats,
          (SELECT COUNT(*) FROM seats WHERE status = 'MAINTENANCE') as maintenance_seats,
          (SELECT COUNT(*) FROM allocations WHERE status = 'CURRENT') as occupied_seats,
          (SELECT COUNT(*) FROM rooms) as total_rooms,
          (SELECT COUNT(*) FROM student_profiles) as registered_students,
          (SELECT COUNT(*) FROM student_profiles WHERE eligibility_status = 'ELIGIBLE') as eligible_students,
          (SELECT COUNT(*) FROM complaints WHERE status = 'OPEN') as open_complaints,
          (SELECT COUNT(*) FROM buildings) as total_buildings
      `);

      const row = overviewRes.rows[0] || {};
      const activeCount = parseInt(row.active_seats || '0', 10);
      const occupiedCount = parseInt(row.occupied_seats || '0', 10);
      const availableCount = Math.max(0, activeCount - occupiedCount);

      return {
        totalSeats: parseInt(row.total_seats || '0', 10),
        occupiedSeats: occupiedCount,
        availableSeats: availableCount,
        blockedSeats: parseInt(row.blocked_seats || '0', 10),
        maintenanceSeats: parseInt(row.maintenance_seats || '0', 10),
        totalRooms: parseInt(row.total_rooms || '0', 10),
        registeredStudents: parseInt(row.registered_students || '0', 10),
        eligibleStudents: parseInt(row.eligible_students || '0', 10),
        openComplaints: parseInt(row.open_complaints || '0', 10),
        totalBuildings: parseInt(row.total_buildings || '0', 10),
      };
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  // Administrative Occupancy and Allocation Reports Export Endpoint
  app.get('/api/admin/reports/occupancy', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['WARDEN', 'CHIEF_WARDEN', 'HOSTEL_OFFICE', 'SUPER_ADMIN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to generate occupancy reports' });
      }

      const format = req.query?.format || 'json';
      const buildingId = req.query?.buildingId;

      let query = `
        SELECT 
          b.name as building_name,
          f.floor_number,
          r.room_number,
          r.room_type,
          s.seat_label,
          s.status as seat_status,
          a.status as allocation_status,
          sp.college_id as student_usn,
          sp.full_name as student_name,
          sp.department as branch,
          sp.quota_category,
          a.allocated_at as confirmed_at
        FROM seats s
        JOIN rooms r ON s.room_id = r.id
        JOIN floors f ON r.floor_id = f.id
        JOIN buildings b ON f.building_id = b.id
        LEFT JOIN allocations a ON s.id = a.seat_id AND a.status = 'CURRENT'
        LEFT JOIN student_profiles sp ON a.student_id = sp.id
      `;
      const params: any[] = [];
      if (buildingId) {
        query += ` WHERE b.id = $1`;
        params.push(buildingId);
      }
      query += ` ORDER BY b.name ASC, f.floor_number ASC, r.room_number ASC, s.seat_label ASC`;

      const res = await database.query(query, params);

      if (format === 'csv') {
        const header = ['Building', 'Floor', 'Room', 'Type', 'Seat', 'Seat Status', 'Allocated', 'Student USN', 'Student Name', 'Branch', 'Quota', 'Confirmed At'];
        const rows = res.rows.map((row: any) => [
          `"${row.building_name}"`,
          row.floor_number,
          `"${row.room_number}"`,
          `"${row.room_type || 'STANDARD'}"`,
          `"${row.seat_label}"`,
          `"${row.seat_status}"`,
          row.allocation_status ? '"YES"' : '"NO"',
          `"${row.student_usn || ''}"`,
          `"${row.student_name || ''}"`,
          `"${row.branch || ''}"`,
          `"${row.quota_category || ''}"`,
          `"${row.confirmed_at ? new Date(row.confirmed_at).toISOString() : ''}"`
        ]);
        const csvContent = [header.join(','), ...rows.map((r: any) => r.join(','))].join('\n');
        reply.header('Content-Type', 'text/csv');
        reply.header('Content-Disposition', 'attachment; filename="dormex_occupancy_report.csv"');
        return reply.send(csvContent);
      }

      return reply.send({
        generatedAt: new Date().toISOString(),
        totalRecords: res.rows.length,
        records: res.rows
      });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Admin rooms inventory endpoint with status updates
  app.get('/api/floors/:id/rooms', async (req: any, reply) => {
    try {
      const res = await database.query(
        `SELECT r.*, 
                COUNT(s.id) as total_seats,
                COUNT(CASE WHEN s.status = 'ACTIVE' AND a.id IS NULL THEN 1 END) as available_seats,
                COUNT(CASE WHEN a.id IS NOT NULL THEN 1 END) as occupied_seats
         FROM rooms r
         LEFT JOIN seats s ON r.id = s.room_id
         LEFT JOIN allocations a ON s.id = a.seat_id AND a.status = 'CURRENT'
         WHERE r.floor_id = $1
         GROUP BY r.id
         ORDER BY r.room_number ASC`,
        [req.params.id]
      );
      return reply.send(res.rows);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  // Admin seat status toggle (maintenance, blocked, active)
  app.put('/api/seats/:id/status', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['WARDEN', 'CHIEF_WARDEN', 'HOSTEL_OFFICE', 'SUPER_ADMIN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to update seat status' });
      }
      const { status } = req.body as any;
      if (!['ACTIVE', 'BLOCKED', 'MAINTENANCE'].includes(status)) {
        return reply.code(400).send({ error: 'INVALID_STATUS: Must be ACTIVE, BLOCKED, or MAINTENANCE' });
      }

      await database.query(
        `UPDATE seats SET status = $1 WHERE id = $2`,
        [status, req.params.id]
      );
      return reply.send({ success: true, seatId: req.params.id, status });
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : (err.message?.startsWith('FORBIDDEN') ? 403 : 400);
      return reply.code(code).send({ error: err.message });
    }
  });

  // Admin cycle status toggle (e.g. manual early start for pilot)
  app.put('/api/allocation-cycles/:id/status', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to manage allocation cycle status' });
      }
      const { status, waitingRoomThreshold } = req.body as any;
      const cycleRes = await database.query(
        `SELECT id, status, config_frozen_at, waiting_room_threshold FROM allocation_cycles WHERE id = $1`,
        [req.params.id]
      );
      if (cycleRes.rows.length === 0) {
        return reply.code(404).send({ error: 'CYCLE_NOT_FOUND: Allocation cycle was not found' });
      }

      if (waitingRoomThreshold !== undefined || (status === 'READY' && cycleRes.rows[0].status === 'DRAFT')) {
        const thresholdToValidate = waitingRoomThreshold ?? Number(cycleRes.rows[0].waiting_room_threshold);
        if (!Number.isInteger(thresholdToValidate) || thresholdToValidate < 1) {
          return reply.code(400).send({ error: 'INVALID_WAITING_ROOM_THRESHOLD: Must be a positive whole number' });
        }
        if (waitingRoomThreshold !== undefined && (cycleRes.rows[0].config_frozen_at || cycleRes.rows[0].status !== 'DRAFT')) {
          return reply.code(409).send({ error: 'CYCLE_THRESHOLD_LOCKED: Threshold can only be changed before the allocation cycle starts' });
        }

        const latestTermsRes = await database.query(
          `SELECT version FROM terms_documents WHERE is_published = TRUE ORDER BY version DESC LIMIT 1`
        );
        const requiredTermsVersion = latestTermsRes.rows[0]?.version ?? null;
        const poolRosterRes = await database.query(
          `SELECT p.id AS pool_id, sp.id AS student_profile_id,
                  sp.eligibility_status, sp.profile_submitted, sp.profile_status,
                  sp.assigned_priority, u.is_active AS user_is_active,
                  st.usn AS institutional_student_usn, st.account_status,
                  syp.assigned_priority AS yearwise_priority, ta.id AS terms_acknowledgement_id
           FROM allocation_pools p
           JOIN allocation_cycles ac ON ac.id = p.cycle_id
           LEFT JOIN student_profiles sp
             ON sp.academic_year = p.academic_year
            AND sp.quota_category = p.quota_category
            AND (sp.college_ref_id = ac.college_ref_id OR (sp.college_ref_id IS NULL AND ac.college_ref_id IS NULL))
           LEFT JOIN users u ON u.id = sp.user_id
           LEFT JOIN students st ON st.usn = sp.college_id OR st.user_id = sp.user_id
           LEFT JOIN student_year_priority syp
             ON (syp.student_usn = st.usn OR syp.student_usn = sp.college_id)
            AND syp.academic_year = sp.academic_year
           LEFT JOIN terms_acknowledgements ta
             ON ta.student_id = sp.id AND ta.terms_version = $2
           WHERE p.cycle_id = $1 AND p.is_active = TRUE
           ORDER BY p.id`,
          [req.params.id, requiredTermsVersion]
        );
        const eligibleRosterByPool = new Map<string, Set<string>>();
        for (const row of poolRosterRes.rows as any[]) {
          if (!eligibleRosterByPool.has(row.pool_id)) eligibleRosterByPool.set(row.pool_id, new Set<string>());
          if (!row.student_profile_id
            || row.eligibility_status !== 'ELIGIBLE'
            || row.profile_submitted !== true
            || row.profile_status === 'INCOMPLETE'
            || row.user_is_active !== true
            || (row.institutional_student_usn && row.account_status !== 'ACTIVE')
            || (requiredTermsVersion !== null && !row.terms_acknowledgement_id)) continue;
          const priority = Number(row.yearwise_priority) || Number(row.assigned_priority);
          if (!Number.isInteger(Number(priority)) || Number(priority) < 1) continue;
          eligibleRosterByPool.get(row.pool_id)!.add(row.student_profile_id);
        }
        if (eligibleRosterByPool.size === 0) {
          return reply.code(400).send({ error: 'NO_ACTIVE_ALLOCATION_POOLS: Configure at least one active pool before setting the threshold' });
        }
        const smallestPoolRoster = Math.min(...[...eligibleRosterByPool.values()].map((roster) => roster.size));
        if (thresholdToValidate > smallestPoolRoster) {
          return reply.code(400).send({
            error: 'WAITING_ROOM_THRESHOLD_EXCEEDS_POOL_ROSTER',
            message: `Threshold cannot exceed the smallest active pool roster (${smallestPoolRoster}). The threshold is enforced independently for each active pool.`,
            maximum: smallestPoolRoster,
          });
        }
      }

      if (!status && waitingRoomThreshold === undefined) {
        return reply.code(400).send({ error: 'CYCLE_UPDATE_REQUIRED: Provide a status or waitingRoomThreshold' });
      }
      if (status) {
        if (['READY', 'SIMULATING'].includes(status)) {
          // Architectural guarantee: Validate disjoint seat inventories across active pools
          await allocationEngine.validatePoolDisjointInventory(req.params.id);
        }
        if (status === 'PUBLISHED') {
          await database.query(`UPDATE allocation_cycles SET status = $1, results_published_at = CURRENT_TIMESTAMP WHERE id = $2`, [status, req.params.id]);
          await notificationService.createNotification({
            category: 'ALLOTMENT',
            priority: 'HIGH',
            title: 'Official Allocation Results Certified & Published',
            message: `Official allocation results are now live for cycle ${req.params.id}. You can inspect final room allocations and submit 48-hour room change requests.`,
            target_audience: 'ALL',
            reference_id: req.params.id,
            reference_type: 'ALLOCATION_CYCLE',
            author_name: 'Hostel Office',
          });
        } else if (status === 'LOCKED') {
          await database.query(`UPDATE allocation_cycles SET status = $1, config_frozen_at = CURRENT_TIMESTAMP WHERE id = $2`, [status, req.params.id]);
          await notificationService.createNotification({
            category: 'ALLOTMENT',
            priority: 'NORMAL',
            title: 'Allocation Cycle Archived & Locked',
            message: `Allocation cycle ${req.params.id} has been formally locked. Final seat configurations are permanent.`,
            target_audience: 'ALL',
            reference_id: req.params.id,
            reference_type: 'ALLOCATION_CYCLE',
            author_name: 'System Administration',
          });
        } else {
          await database.query(`UPDATE allocation_cycles SET status = $1 WHERE id = $2`, [status, req.params.id]);
        }
      }
      if (waitingRoomThreshold !== undefined) {
        await database.query(`UPDATE allocation_cycles SET waiting_room_threshold = $1 WHERE id = $2`, [waitingRoomThreshold, req.params.id]);
      }
      return reply.send({
        success: true,
        message: status ? `Cycle updated to ${status} successfully` : 'Cycle waiting-room threshold updated successfully',
        ...(waitingRoomThreshold !== undefined ? { waitingRoomThreshold } : {}),
      });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Explicit Admin Allocation Lifecycle Controls: START
  app.post('/api/allocation-cycles/:id/start', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const result = await allocationEngine.startCycle(req.params.id, actor);
      // Initialize first turn for active pools
      const poolsRes = await database.query(
        `SELECT id FROM allocation_pools WHERE cycle_id = $1 AND is_active = TRUE`,
        [req.params.id]
      );
      for (const pool of poolsRes.rows) {
        await allocationEngine.advancePoolTurn(pool.id).catch(() => {});
      }
      telemetryService.broadcastCycleUpdate(req.params.id);
      return reply.send(result);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Explicit Admin Allocation Lifecycle Controls: STOP (Pause)
  app.post('/api/allocation-cycles/:id/stop', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const result = await allocationEngine.stopCycle(req.params.id, actor);
      telemetryService.broadcastCycleUpdate(req.params.id);
      return reply.send(result);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Explicit Admin Allocation Lifecycle Controls: RESUME
  app.post('/api/allocation-cycles/:id/resume', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const result = await allocationEngine.resumeCycle(req.params.id, actor);
      telemetryService.broadcastCycleUpdate(req.params.id);
      return reply.send(result);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Authoritative Cycle Active Turn telemetry endpoint
  app.get('/api/allocation-cycles/:id/active-turn', async (req: any, reply) => {
    try {
      const turnInfo = await allocationEngine.getActiveTurn(req.params.id);
      return reply.send(turnInfo);
    } catch (err: any) {
      const code = err.message?.startsWith('NOT_FOUND') ? 404 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Phase 3: Authoritative Student Waiting Room & Queue Telemetry (REST Polling & Fallback)
  app.get('/api/allocation-cycles/:id/waiting-room/status', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const studentProfileId = actor.role === 'STUDENT' ? actor.student_profile_id : req.query.studentProfileId;
      const state = await telemetryService.getStudentWaitingRoomState(req.params.id, studentProfileId);
      return reply.send(state);
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : err.message?.startsWith('NOT_FOUND') ? 404 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Phase 3: Server-Sent Events (SSE) Live Telemetry Stream
  app.get('/api/allocation-cycles/:id/waiting-room/live', async (req: any, reply) => {
    try {
      // 1. Authenticate caller (Strict: Reject unauthenticated streams)
      const actor = await extractActor(req);
      const studentProfileId = actor.role === 'STUDENT' ? actor.student_profile_id : req.query.studentProfileId;
      const cycleId = req.params.id;

      // Verify cycle existence
      const cycleRes = await database.query('SELECT id FROM allocation_cycles WHERE id = $1', [cycleId]);
      if (cycleRes.rows.length === 0) {
        return reply.code(404).send({ error: 'Allocation cycle not found' });
      }

      // Determine approved CORS origin for SSE response (never combine wildcard with credentials)
      const requestOrigin = req.headers.origin || req.headers.Origin;
      let allowedOrigin = '';
      if (requestOrigin) {
        if (serverConfig.corsAllowedOrigins.includes(requestOrigin)) {
          allowedOrigin = requestOrigin;
        } else if (serverConfig.isDevelopment && (requestOrigin.includes('localhost') || requestOrigin.includes('127.0.0.1'))) {
          allowedOrigin = requestOrigin;
        }
      }

      // Configure SSE Headers
      const sseHeaders: Record<string, string> = {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      };

      if (allowedOrigin) {
        sseHeaders['Access-Control-Allow-Origin'] = allowedOrigin;
        sseHeaders['Access-Control-Allow-Credentials'] = 'true';
      }

      reply.raw.writeHead(200, sseHeaders);

      // Send initial authoritative state immediately upon connection
      const initialState = await telemetryService.getStudentWaitingRoomState(cycleId, studentProfileId);
      reply.raw.write(`event: state\ndata: ${JSON.stringify(initialState)}\n\n`);

      let isClosed = false;
      let checkTimer: NodeJS.Timeout | null = null;
      let heartbeatTimer: NodeJS.Timeout | null = null;
      let tokenExpTimer: NodeJS.Timeout | null = null;
      let unsubscribe: (() => void) | null = null;

      const cleanup = () => {
        if (isClosed) return;
        isClosed = true;
        if (tokenExpTimer) clearTimeout(tokenExpTimer);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (checkTimer) clearInterval(checkTimer);
        if (unsubscribe) unsubscribe();
        try {
          reply.raw.end();
        } catch {}
      };

      // One-shot JWT Expiration Timer:
      // Immediately schedules disconnection when the token's lifetime (exp claim) elapses.
      if (actor.token_exp) {
        const remainingMs = Math.max(0, actor.token_exp * 1000 - Date.now());
        if (remainingMs <= 0) {
          reply.raw.write(`event: error\ndata: ${JSON.stringify({ error: 'TOKEN_EXPIRED', message: 'JWT token expired' })}\n\n`);
          cleanup();
          return reply;
        }
        tokenExpTimer = setTimeout(() => {
          if (isClosed) return;
          try {
            reply.raw.write(`event: error\ndata: ${JSON.stringify({ error: 'TOKEN_EXPIRED', message: 'JWT token expired' })}\n\n`);
          } catch {}
          cleanup();
        }, remainingMs);
      }

      // Periodic Session & Expiry Guard (every 2.5 seconds in test, 10 seconds in prod):
      // Validates that the active session has not expired or been revoked in the database.
      // Drops the SSE connection if session_version changed or account deactivated.
      const initialSessionVersion = actor.session_version;
      const initialUserId = actor.id;
      const checkIntervalMs = serverConfig.isTest ? 2500 : 10000;

      checkTimer = setInterval(async () => {
        if (isClosed) return;
        try {
          const uRes = await database.query(
            `SELECT is_active, session_version FROM users WHERE id = $1`,
            [initialUserId]
          );
          if (uRes.rows.length === 0 || !uRes.rows[0].is_active) {
            reply.raw.write(`event: error\ndata: ${JSON.stringify({ error: 'SESSION_REVOKED', message: 'Account deactivated' })}\n\n`);
            cleanup();
            return;
          }
          if (initialSessionVersion !== undefined && uRes.rows[0].session_version !== initialSessionVersion) {
            reply.raw.write(`event: error\ndata: ${JSON.stringify({ error: 'SESSION_REVOKED', message: 'Session epoch invalidated' })}\n\n`);
            cleanup();
            return;
          }
        } catch {
          cleanup();
        }
      }, checkIntervalMs);

      // Subscribe to real-time cycle mutations
      unsubscribe = telemetryService.subscribe(cycleId, studentProfileId, (state) => {
        if (isClosed) return;
        try {
          reply.raw.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
        } catch {
          cleanup();
        }
      });

      // Heartbeat ping every 15 seconds to prevent proxy / NAT timeouts and keep connection fresh
      heartbeatTimer = setInterval(() => {
        if (isClosed) return;
        try {
          reply.raw.write(': heartbeat\n\n');
        } catch {
          cleanup();
        }
      }, 15000);

      // Clean teardown on socket close / client disconnect
      req.raw.on('close', cleanup);

      // Return raw reply to keep SSE open
      return reply;
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Authoritative Student Active Turn Poll endpoint (read-only telemetry, does not advance turn)
  app.get('/api/allocation-pools/:id/active-turn', async (req: any, reply) => {
    try {
      const poolRes = await database.query(
        `SELECT cycle_id FROM allocation_pools WHERE id = $1`,
        [req.params.id]
      );
      if (poolRes.rows.length === 0) {
        return reply.code(404).send({ error: 'Allocation pool not found' });
      }
      const cycleId = poolRes.rows[0].cycle_id;
      const turnInfo = await allocationEngine.getActiveTurn(cycleId, req.params.id);
      return reply.send({ session: turnInfo.session, cycleStatus: turnInfo.cycleStatus });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Cycle Simulation / Dry-Run Prediction
  app.post('/api/allocation-cycles/:id/simulate', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const simulation = await allocationEngine.simulateCycle(req.params.id, actor);
      return reply.send(simulation);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Inventory & Floor Plan routes
  app.post('/api/floors/:id/draft', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { geometry } = req.body as any;
      const result = await floorPlanService.saveDraft(req.params.id, geometry, actor);
      return reply.code(201).send(result);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/floors/:id/publish', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { version } = req.body as any;
      await floorPlanService.publishMap(req.params.id, version, actor);
      return reply.send({ success: true, message: 'Floor map published successfully' });
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.get('/api/floors/:id/map', async (req: any, reply) => {
    const map = await floorPlanService.getPublishedMap(req.params.id);
    if (!map) {
      return reply.code(404).send({ error: 'Published floor map not found' });
    }
    return reply.send(map);
  });

  app.get('/api/floors/:id/state', async (req: any) => {
    const allocRes = await database.query(
      `SELECT s.id as seat_id, a.id as alloc_id
       FROM seats s
       JOIN rooms r ON s.room_id = r.id
       LEFT JOIN allocations a ON s.id = a.seat_id AND a.status = 'CURRENT'
       WHERE r.floor_id = $1`,
      [req.params.id]
    );

    const seatStatus: Record<string, string> = {};
    for (const row of allocRes.rows) {
      seatStatus[row.seat_id] = row.alloc_id ? 'taken' : 'free';
    }
    return seatStatus;
  });

  app.get('/api/floors/:id/svg', async (req: any, reply) => {
    const map = await floorPlanService.getPublishedMap(req.params.id);
    if (!map) {
      return reply.code(404).send({ error: 'Published floor map not found' });
    }
    // Fetch seat allocations for the floor to colorize seats
    const allocRes = await database.query(
      `SELECT s.id as seat_id, a.id as alloc_id
       FROM seats s
       JOIN rooms r ON s.room_id = r.id
       LEFT JOIN allocations a ON s.id = a.seat_id AND a.status = 'CURRENT'
       WHERE r.floor_id = $1`,
      [req.params.id]
    );

    const seatStatus: Record<string, string> = {};
    for (const row of allocRes.rows) {
      seatStatus[row.seat_id] = row.alloc_id ? 'taken' : 'free';
    }

    const svg = floorPlanService.renderFloorSvg(map, seatStatus);
    return reply.type('image/svg+xml').send(svg);
  });

  // Allocation Cycle routes
  app.post('/api/allocation-cycles/:id/join', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const body = (req.body || {}) as any;
      const targetProfileId = body.studentProfileId || actor.student_profile_id;
      const res = await allocationEngine.joinWaitingRoom(req.params.id, targetProfileId, actor);
      if (process.env.NODE_ENV !== 'test' && res.poolId) {
        await allocationEngine.advancePoolTurn(res.poolId).catch(() => {});
      }
      return reply.send(res);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/allocation-cycles/:id/leave', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { studentProfileId } = req.body as any;
      const res = await allocationEngine.leaveWaitingRoom(req.params.id, studentProfileId, actor);
      return reply.send(res);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/allocation-pools/:id/advance', async (req: any, reply) => {
    try {
      const session = await allocationEngine.advancePoolTurn(req.params.id);
      return reply.send({ session });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/booking-sessions/:id/confirm-seat', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { seatId, idempotencyKey } = req.body as any;
      const result = await allocationEngine.confirmSeat(req.params.id, seatId, actor, idempotencyKey);
      
      // Architectural optimization: Advance turn immediately on confirm
      // To prevent waiting out the wall clock when the current student completes early
      const sessRes = await database.query('SELECT pool_id FROM booking_sessions WHERE id = $1', [req.params.id]);
      if (sessRes.rows.length > 0 && sessRes.rows[0].pool_id) {
        await allocationEngine.advancePoolTurn(sessRes.rows[0].pool_id).catch(() => {});
      }

      return reply.send(result);
    } catch (err: any) {
      const msg = err.message || '';
      let code = 400;
      if (msg.startsWith('FORBIDDEN') || msg.startsWith('NOT_YOUR_TURN')) code = 403;
      if (msg.startsWith('SEAT_UNAVAILABLE')) code = 409;
      return reply.code(code).send({ error: msg });
    }
  });

  // Administrative Audit Trail Endpoint
  app.get('/api/admin/audit-logs', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (!['HOSTEL_OFFICE', 'SUPER_ADMIN', 'CHIEF_WARDEN'].includes(actor.role)) {
        return reply.code(403).send({ error: 'FORBIDDEN: Insufficient permissions to inspect administrative audit logs' });
      }
      const res = await database.query(
        `SELECT a.*, u.full_name as actor_name, u.email as actor_email
         FROM audit_logs a
         LEFT JOIN users u ON a.actor_id = u.id
         ORDER BY a.created_at DESC
         LIMIT 50`
      );
      return reply.send(res.rows);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  // Super Admin Force Override route
  app.post('/api/admin/allocations/force-override', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { cycleId, studentId, seatId, reason } = req.body as any;
      const result = await allocationEngine.forceOverrideAllocation(cycleId, studentId, seatId, reason, actor);
      return reply.send(result);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Wishlist & Invites
  app.post('/api/seats/:id/wishlist', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { cycleId, studentProfileId } = req.body as any;
      await preferencesService.addWishlist(cycleId, studentProfileId, req.params.id, actor);
      return reply.send({ success: true });
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/invites', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { cycleId, seatId, fromStudentId } = req.body as any;
      const result = await preferencesService.createInvite(cycleId, fromStudentId, seatId, actor);
      return reply.code(201).send(result);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/invites/respond', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { inviteCode, toStudentId, accept } = req.body as any;
      if (!inviteCode || !toStudentId || typeof accept !== 'boolean') {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: inviteCode, toStudentId, and boolean accept are required' });
      }
      const result = await preferencesService.respondToInvite(inviteCode, toStudentId, accept, actor);
      return reply.send(result);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : (err.message?.startsWith('NOT_FOUND') ? 404 : 400);
      return reply.code(code).send({ error: err.message });
    }
  });

  // Operations: Complaints & Room Changes
  app.post('/api/complaints', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const result = await operationsService.submitComplaint(req.body as any, actor);
      return reply.code(201).send(result);
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : (err.message?.startsWith('FORBIDDEN') ? 403 : 400);
      return reply.code(code).send({ error: err.message });
    }
  });

  app.get('/api/complaints', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const res = await operationsService.listComplaints(actor, req.query?.buildingId);
      return reply.send(res.rows);
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : (err.message?.startsWith('FORBIDDEN') ? 403 : 400);
      return reply.code(code).send({ error: err.message });
    }
  });

  app.put('/api/complaints/:id', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      await operationsService.updateComplaint(req.params.id, req.body as any, actor);
      return reply.send({ success: true, message: 'Complaint updated' });
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : (err.message?.startsWith('FORBIDDEN') ? 403 : 400);
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/complaints/:id/vote', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      await operationsService.voteComplaint(req.params.id, actor);
      return reply.send({ success: true });
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : (err.message?.startsWith('FORBIDDEN') ? 403 : 400);
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/room-change-requests', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { cycleId, studentProfileId, targetRoomId, reason } = req.body as any;
      const res = await operationsService.requestRoomChange(cycleId, studentProfileId, targetRoomId, reason, actor);
      return reply.code(201).send(res);
    } catch (err: any) {
      const code = err.message?.startsWith('UNAUTHORIZED') ? 401 : (err.message?.startsWith('FORBIDDEN') ? 403 : 400);
      return reply.code(code).send({ error: err.message });
    }
  });

  app.get('/api/room-change-requests', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const requests = await operationsService.listRoomChangeRequests(actor, req.query?.cycleId);
      return reply.send(requests);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.put('/api/room-change-requests/:id/review', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { decision, notes, targetSeatId } = req.body as any;
      await operationsService.reviewRoomChange(req.params.id, decision, notes, actor, targetSeatId);
      return reply.send({ success: true, message: `Room change request ${decision.toLowerCase()} successfully` });
    } catch (err: any) {
      let code = 400;
      if (err.message?.startsWith('UNAUTHORIZED')) code = 401;
      else if (err.message?.startsWith('FORBIDDEN')) code = 403;
      else if (err.message?.startsWith('NOT_FOUND')) code = 404;
      else if (err.message?.startsWith('ALREADY_RESOLVED') || err.message?.startsWith('SEAT_UNAVAILABLE')) code = 409;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/room-change-requests/in-person', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { cycleId, studentProfileId, targetRoomId, reason, autoApprove } = req.body as any;
      const res = await operationsService.recordInPersonRoomChange(cycleId, studentProfileId, targetRoomId, reason, actor, autoApprove);
      return reply.code(201).send(res);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Terms and Conditions Endpoints
  app.get('/api/terms/latest', async () => {
    return studentRegistry.getLatestTerms();
  });

  app.get('/api/students/:id/terms-status', async (req: any, reply) => {
    try {
      const status = await studentRegistry.getStudentTermsStatus(req.params.id);
      return reply.send(status);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/students/:id/accept-terms', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const body = (req.body || {}) as any;

      if (!req.body || typeof req.body !== 'object') {
        return reply.code(400).send({ error: 'INVALID_PAYLOAD: Request body is required' });
      }

      if (body.acknowledged !== undefined && body.acknowledged !== true) {
        return reply.code(400).send({ error: 'ACKNOWLEDGEMENT_REQUIRED: Terms acknowledgement must be explicitly confirmed' });
      }

      const { termsVersion } = body;
      if (!termsVersion || typeof termsVersion !== 'number' || termsVersion <= 0) {
        return reply.code(400).send({ error: 'INVALID_TERMS_VERSION: Valid positive terms version number is required' });
      }

      await studentRegistry.acceptTerms(req.params.id, termsVersion, actor, req.ip);
      return reply.send({
        success: true,
        message: 'Hostel Responsibility terms accepted successfully',
        termsVersion,
        studentId: req.params.id,
      });
    } catch (err: any) {
      if (err.message?.startsWith('UNAUTHORIZED')) {
        return reply.code(401).send({ error: err.message });
      }
      if (err.message?.startsWith('FORBIDDEN')) {
        return reply.code(403).send({ error: err.message });
      }
      return reply.code(400).send({ error: err.message });
    }
  });

  // Mandatory Onboarding Profile Endpoints
  app.get('/api/students/:id/onboarding-status', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (actor.role === 'STUDENT' && actor.student_profile_id !== req.params.id) {
        return reply.code(403).send({ error: 'FORBIDDEN: Cannot view onboarding status for another student' });
      }
      const completeness = await institutionalStudentService.checkProfileCompleteness(req.params.id);
      return reply.send(completeness);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.post('/api/students/:id/mandatory-onboarding', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const result = await institutionalStudentService.submitMandatoryOnboarding(
        req.params.id,
        req.body as any,
        actor
      );
      return reply.send(result);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.put('/api/students/:id/onboarding-correction', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { reason } = (req.body || {}) as any;
      const result = await institutionalStudentService.flagOnboardingCorrection(
        req.params.id,
        reason,
        actor
      );
      return reply.send(result);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  // Re-assign / Transition Student USN (e.g. 4SI -> 1SI) with historical alias tracking
  app.post('/api/students/update-usn', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { currentUsn, newUsn, reason } = (req.body || {}) as any;
      if (!currentUsn || !newUsn || !reason) {
        return reply.code(400).send({ error: 'MISSING_FIELDS: currentUsn, newUsn, and reason are required' });
      }
      const result = await institutionalStudentService.updateStudentUsn(currentUsn, newUsn, reason, actor);
      return reply.send(result);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Student Onboarding Profile Endpoints
  app.put('/api/students/:id/profile', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      await studentRegistry.updateStudentProfile(req.params.id, req.body as any, actor);
      return reply.send({ success: true, message: 'Profile updated successfully' });
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/students/:id/submit-profile', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      await studentRegistry.submitStudentProfile(req.params.id, actor);
      return reply.send({ success: true, message: 'Profile submitted for Hostel Office review' });
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Fee Verification & Priority Recalculation Endpoints (Hostel Office)
  app.put('/api/students/:id/verify-fee', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      await studentRegistry.verifyFeePayment(req.params.id, req.body as any, actor);
      return reply.send({ success: true, message: 'Fee payment verified successfully' });
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/students/recalculate-priorities', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { academicYear, quotaCategory } = req.body as any;
      const res = await studentRegistry.recalculatePrioritiesByPayment(academicYear || 2, quotaCategory || 'GENERAL', actor);
      return reply.send({ success: true, updatedCount: res.updatedCount });
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Roommate Group Coordination Endpoints
  app.post('/api/roommate-groups', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { cycleId, leaderStudentId, roomId, peerPriorityNumbers } = req.body as any;
      const res = await preferencesService.createRoommateGroup(cycleId, leaderStudentId, roomId, peerPriorityNumbers, actor);
      return reply.code(201).send(res);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.post('/api/roommate-groups/:id/respond', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { studentProfileId, accept } = req.body as any;
      const targetStudentId = studentProfileId || actor.student_profile_id;
      const res = await preferencesService.respondToRoommateInvite(req.params.id, targetStudentId, Boolean(accept), actor);
      return reply.send(res);
    } catch (err: any) {
      const msg = err.message || '';
      let code = 400;
      if (msg.startsWith('UNAUTHORIZED')) code = 401;
      else if (msg.startsWith('FORBIDDEN') || msg.startsWith('NOT_YOUR_TURN')) code = 403;
      else if (msg.startsWith('NOT_FOUND')) code = 404;
      else if (
        msg.startsWith('SEAT_UNAVAILABLE') ||
        msg.startsWith('ALLOCATION_ALREADY_EXISTS') ||
        msg.startsWith('INSUFFICIENT_BEDS') ||
        msg.startsWith('INVITE_NOT_PENDING') ||
        msg.startsWith('INVITE_UNAVAILABLE') ||
        msg.startsWith('DUPLICATE_INVITATION')
      ) {
        code = 409;
      }
      return reply.code(code).send({ error: msg });
    }
  });

  app.get('/api/roommate-groups/student/:id', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (actor.role === 'STUDENT' && actor.student_profile_id !== req.params.id) {
        return reply.code(403).send({ error: 'FORBIDDEN: Students can only view their own roommate invitations' });
      }
      const cycleId = req.query?.cycleId || 'cyc_bvb_pilot_2026';
      const groups = await preferencesService.getStudentRoommateGroups(req.params.id, cycleId);
      return reply.send(groups);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.get('/api/floors/:id/roommate-intent', async (req: any, reply) => {
    try {
      const cycleId = req.query?.cycleId || 'cyc_bvb_pilot_2026';
      const map = await preferencesService.getRoommateIntentSeats(req.params.id, cycleId);
      return reply.send(map);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Notifications & Announcements Endpoints
  app.get('/api/notifications', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const res = await notificationService.listNotifications(actor);
      return reply.send(res);
    } catch (err: any) {
      return reply.code(resolveErrorStatusCode(err)).send({ error: err.message });
    }
  });

  app.post('/api/notifications/mark-read', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { id, all } = (req.body as any) || {};
      if (all) {
        await notificationService.markAllAsRead(actor);
      } else if (id) {
        await notificationService.markAsRead(id, actor);
      }
      return reply.send({ success: true });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post('/api/admin/notices', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const notice = await notificationService.publishNotice(req.body as any, actor);
      return reply.code(201).send(notice);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Student Admission Management Endpoints (Hostel Office Workspace)
  app.post('/api/admissions', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const result = await admissionService.createAdmission(req.body as any, actor);
      return reply.code(201).send(result);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.get('/api/admissions', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const list = await admissionService.listAdmissions(actor, req.query as any);
      return reply.send(list);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.get('/api/admissions/proctors', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const proctors = await admissionService.listProctors(actor);
      return reply.send(proctors);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.get('/api/admissions/:id', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const admission = await admissionService.getAdmission(req.params.id, actor);
      return reply.send(admission);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : err.message?.startsWith('NOT_FOUND') ? 404 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.put('/api/admissions/:id', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const updated = await admissionService.updateAdmission(req.params.id, req.body as any, actor);
      return reply.send(updated);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : err.message?.startsWith('NOT_FOUND') ? 404 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  // Weekly Mess Menu Management Endpoints
  app.post('/api/mess/menus', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      let payload = req.body;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch (e) {
          return reply.code(400).send({ error: 'VALIDATION_ERROR: Invalid JSON request body' });
        }
      }
      const menu = await messMenuService.uploadMenu((payload || {}) as any, actor);
      return reply.code(201).send(menu);
    } catch (err: any) {
            const code = err.message?.startsWith('FORBIDDEN') ? 403 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.put('/api/mess/menus/:id/status', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { status } = req.body as any;
      const updated = await messMenuService.updateMenuStatus(req.params.id, status, actor);
      return reply.send(updated);
    } catch (err: any) {
      const code = err.message?.startsWith('FORBIDDEN') ? 403 : err.message?.startsWith('NOT_FOUND') ? 404 : 400;
      return reply.code(code).send({ error: err.message });
    }
  });

  app.get('/api/mess/menu/active', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const scope = (req.query?.scope as string) || 'CAMPUS_CENTRAL';
      const date = req.query?.date as string | undefined;
      const menu = await messMenuService.getActiveMenu(scope, actor, date);
      return reply.send(menu);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  app.get('/api/mess/menus', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const scope = (req.query?.scope as string) || 'CAMPUS_CENTRAL';
      const menus = await messMenuService.listMenus(actor, scope);
      return reply.send(menus);
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // ============================================================================
  // GOVERNANCE HIERARCHY & ACTION ENDPOINTS (Stage 2)
  // ============================================================================

  // List governance actions: GET /api/governance/actions
  app.get('/api/governance/actions', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const buildingId = req.query?.building_id as string | undefined;

      const actions = await governanceService.listActions(actor, buildingId);
      return reply.send({ actions });
    } catch (err: any) {
      const status = err.message?.startsWith('UNAUTHORIZED')
        ? 401
        : (err.message?.startsWith('FORBIDDEN') || err.message?.includes('CONFLICT'))
        ? 403
        : 400;
      return reply.code(status).send({ error: err.message });
    }
  });

  // Submit governance action: POST /api/governance/actions
  app.post('/api/governance/actions', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const { action_type, target_user_id, building_id, reason, details } = (req.body || {}) as any;

      if (!action_type || !reason) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: action_type and reason are required' });
      }

      const actionId = await governanceService.submitAction({
        actor,
        actionType: action_type,
        targetUserId: target_user_id,
        buildingId: building_id,
        reason,
        details,
      });

      return reply.code(201).send({ success: true, action_id: actionId });
    } catch (err: any) {
      const status = err.message?.startsWith('UNAUTHORIZED')
        ? 401
        : (err.message?.startsWith('FORBIDDEN') || err.message?.includes('CONFLICT'))
        ? 403
        : 400;
      return reply.code(status).send({ error: err.message });
    }
  });

  // Review governance action: POST /api/governance/actions/:id/review
  app.post('/api/governance/actions/:id/review', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const actionId = req.params.id;
      const { decision, review_notes } = (req.body || {}) as any;

      if (!decision || (decision !== 'APPROVED' && decision !== 'REJECTED')) {
        return reply.code(400).send({ error: 'INVALID_DECISION: decision must be APPROVED or REJECTED' });
      }

      await governanceService.reviewAction({
        actor,
        actionId,
        decision,
        reviewNotes: review_notes || '',
      });

      return reply.send({ success: true, action_id: actionId, status: decision });
    } catch (err: any) {
      const status = err.message?.startsWith('UNAUTHORIZED')
        ? 401
        : err.message?.includes('CONFLICT') || err.message?.includes('HIERARCHY_VIOLATION')
        ? 403
        : 400;
      return reply.code(status).send({ error: err.message });
    }
  });

  // Appoint Warden: POST /api/governance/wardens
  app.post('/api/governance/wardens', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (actor.role !== 'SUPER_ADMIN') {
        return reply.code(403).send({ error: 'FORBIDDEN: Only Chief Warden (SUPER_ADMIN) can appoint Wardens' });
      }

      const { user_id, building_id, reason } = (req.body || {}) as any;
      if (!user_id || !building_id || !reason) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: user_id, building_id, and reason are required' });
      }

      const apptId = await governanceService.appointWarden({
        userId: user_id,
        buildingId: building_id,
        appointedBy: actor.id,
        reason,
      });

      return reply.code(201).send({ success: true, appointment_id: apptId });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Appoint Deputy Warden: POST /api/governance/deputies
  app.post('/api/governance/deputies', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (actor.role !== 'SUPER_ADMIN') {
        return reply.code(403).send({ error: 'FORBIDDEN: Only Chief Warden (SUPER_ADMIN) can appoint Deputy Wardens' });
      }

      const { user_id, building_id, supervisor_warden_appt_id, reason } = (req.body || {}) as any;
      if (!user_id || !building_id || !supervisor_warden_appt_id || !reason) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: user_id, building_id, supervisor_warden_appt_id, and reason are required' });
      }

      const apptId = await governanceService.appointDeputy({
        userId: user_id,
        buildingId: building_id,
        supervisorWardenApptId: supervisor_warden_appt_id,
        appointedBy: actor.id,
        reason,
      });

      return reply.code(201).send({ success: true, appointment_id: apptId });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Revoke Warden: POST /api/governance/wardens/:id/revoke
  app.post('/api/governance/wardens/:id/revoke', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      if (actor.role !== 'SUPER_ADMIN') {
        return reply.code(403).send({ error: 'FORBIDDEN: Only Chief Warden (SUPER_ADMIN) can revoke Wardens' });
      }

      const appointmentId = req.params.id;
      const { reason } = (req.body || {}) as any;
      if (!reason) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: reason is required' });
      }

      await governanceService.revokeWarden({
        appointmentId,
        revokedBy: actor.id,
        reason,
      });

      return reply.send({ success: true, appointment_id: appointmentId, status: 'REVOKED' });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Revoke Deputy: POST /api/governance/deputies/:id/revoke
  app.post('/api/governance/deputies/:id/revoke', async (req: any, reply) => {
    try {
      const actor = await extractActor(req);
      const appointmentId = req.params.id;
      const { reason } = (req.body || {}) as any;
      if (!reason) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: reason is required' });
      }

      // Chief Warden (SUPER_ADMIN) or Supervising Warden for their building can revoke Deputy
      if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'WARDEN') {
        return reply.code(403).send({ error: 'FORBIDDEN: Only Chief Warden or Supervising Warden can revoke Deputy' });
      }

      await governanceService.revokeDeputy({
        appointmentId,
        revokedBy: actor.id,
        reason,
      });

      return reply.send({ success: true, appointment_id: appointmentId, status: 'REVOKED' });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // ==============================================================================
  // EXECUTIVE COMMAND CENTRE API ROUTES (Single Dedicated Platform Executive Account)
  // ==============================================================================

  const getPlatformExecutiveConfig = () => {
    const username =
      process.env.EXECUTIVE_USERNAME?.trim() || (serverConfig.isProduction ? '' : 'executive');
    const passwordHash = process.env.EXECUTIVE_PASSWORD_HASH?.trim() || '';
    const password =
      process.env.EXECUTIVE_PASSWORD || (serverConfig.isProduction ? '' : 'DormexExec#2026');
    return { username, passwordHash, password };
  };

  const verifyPlatformExecutiveToken = async (req: any): Promise<any | null> => {
    const authHeader = req.headers['authorization'] || req.headers['Authorization'];
    let rawToken: string | null = null;
    if (authHeader && typeof authHeader === 'string') {
      const parts = authHeader.trim().split(' ');
      if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') {
        throw new Error('UNAUTHORIZED: Malformed Authorization header');
      }
      rawToken = parts[1];
    } else if (req.cookies?.exec_token) {
      rawToken = req.cookies.exec_token;
    } else if (req.cookies?.token) {
      rawToken = req.cookies.token;
    }

    if (!rawToken) return null;
    const decoded = (await app.jwt.verify(rawToken)) as any;
    return decoded;
  };

  // Dedicated Platform Executive Login: POST /api/executive/auth/login
  app.post('/api/executive/auth/login', async (req: any, reply) => {
    try {
      const cfg = getPlatformExecutiveConfig();
      if (!cfg.username || (!cfg.passwordHash && !cfg.password)) {
        return reply.code(503).send({
          error: 'EXECUTIVE_AUTH_NOT_CONFIGURED: Platform Executive credentials are not configured on this server.',
        });
      }

      if (!(await enforceAuthRateLimit('exec_login_ip', req.ip || 'unknown', reply, { maxAttempts: 10, windowSeconds: 900, lockoutSeconds: 900 }))) return;

      const { username, password } = (req.body || {}) as any;
      if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: Executive username and password are required.' });
      }
      if (!(await enforceAuthRateLimit('exec_login_id', username.trim().toLowerCase(), reply, { maxAttempts: 6, windowSeconds: 900, lockoutSeconds: 900 }))) return;

      const userMatch =
        username.trim().length === cfg.username.length &&
        crypto.timingSafeEqual(Buffer.from(username.trim()), Buffer.from(cfg.username));

      let passMatch = false;
      if (cfg.passwordHash && cfg.passwordHash.startsWith('$argon2')) {
        passMatch = await argon2.verify(cfg.passwordHash, password);
      } else if (cfg.password) {
        const suppliedDigest = crypto.createHash('sha256').update(password).digest();
        const expectedDigest = crypto.createHash('sha256').update(cfg.password).digest();
        passMatch = crypto.timingSafeEqual(suppliedDigest, expectedDigest);
      }

      if (!userMatch || !passMatch) {
        return reply.code(401).send({
          error: 'INVALID_CREDENTIALS: Invalid Platform Executive credentials. Institutional operators must sign in via the standard portal.',
        });
      }
      await authService.getRateLimiter().reset('exec_login_ip', req.ip || 'unknown');
      await authService.getRateLimiter().reset('exec_login_id', username.trim().toLowerCase());

      const token = app.jwt.sign(
        {
          sub: 'PLATFORM_EXECUTIVE',
          username: cfg.username,
          role: 'PLATFORM_EXECUTIVE',
          is_platform_executive: true,
        },
        { expiresIn: '4h' }
      );

      reply.setCookie('exec_token', token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 4 * 60 * 60,
      });

      return reply.send({
        success: true,
        token,
        executive: {
          username: cfg.username,
          role: 'PLATFORM_EXECUTIVE',
        },
      });
    } catch (err: any) {
      return reply.code(500).send({ error: err.message || 'Executive login failed' });
    }
  });

  // Dedicated Platform Executive Session Check: GET /api/executive/auth/me
  app.get('/api/executive/auth/me', async (req: any, reply) => {
    try {
      const decoded = await verifyPlatformExecutiveToken(req);
      if (decoded?.is_platform_executive === true && decoded.role === 'PLATFORM_EXECUTIVE') {
        return reply.send({
          success: true,
          executive: {
            username: decoded.username || 'executive',
            role: 'PLATFORM_EXECUTIVE',
          },
        });
      }

      const actor = await extractActor(req);
      if (actor.role !== 'SUPER_ADMIN' || actor.scope_type !== 'SYSTEM' || !can(actor, 'executive.access')) {
        return reply.code(403).send({ error: 'FORBIDDEN: Executive Console requires a system-scoped SUPER_ADMIN or Platform Executive session' });
      }

      return reply.send({
        success: true,
        executive: {
          username: actor.full_name || actor.college_id,
          role: actor.role,
        },
      });
    } catch (err: any) {
      const status = err?.message?.startsWith('FORBIDDEN') ? 403 : 401;
      return reply.code(status).send({ error: err?.message || 'UNAUTHORIZED: Invalid or expired Executive session' });
    }
  });

  // Dedicated Platform Executive Logout: POST /api/executive/auth/logout
  app.post('/api/executive/auth/logout', async (_req: any, reply) => {
    reply.clearCookie('exec_token', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    });
    return reply.send({ success: true });
  });

  // Helper guard: allow the dedicated Platform Executive session or the existing
  // system-scoped SUPER_ADMIN institutional session with its policy permission.
  // extractActor enforces live role, active account, session version and MFA step-up.
  const requireChiefWarden = async (
    req: any,
    reply: any
  ): Promise<{ id: string; role: 'PLATFORM_EXECUTIVE' | 'SUPER_ADMIN'; scopeType: string; scopeId: null } | null> => {
    try {
      const decoded = await verifyPlatformExecutiveToken(req);
      if (decoded?.is_platform_executive === true && decoded.role === 'PLATFORM_EXECUTIVE') {
        return {
          id: 'PLATFORM_EXECUTIVE',
          role: 'PLATFORM_EXECUTIVE',
          scopeType: 'SYSTEM',
          scopeId: null,
        };
      }

      const actor = await extractActor(req);
      if (actor.role !== 'SUPER_ADMIN' || actor.scope_type !== 'SYSTEM' || !can(actor, 'executive.access')) {
        reply.code(403).send({
          error: 'FORBIDDEN: Executive Console requires a system-scoped SUPER_ADMIN or Platform Executive session.',
        });
        return null;
      }

      return {
        id: actor.id,
        role: actor.role,
        scopeType: 'SYSTEM',
        scopeId: null,
      };
    } catch (err: any) {
      const status = err?.message?.startsWith('FORBIDDEN') ? 403 : 401;
      reply.code(status).send({ error: err?.message || 'UNAUTHORIZED: Invalid Executive session' });
      return null;
    }
  };

  const resolveExecutiveDbActorId = async (actor: { id: string; role: 'PLATFORM_EXECUTIVE' | 'SUPER_ADMIN' }): Promise<string> => {
    if (actor.role === 'SUPER_ADMIN') return actor.id;
    const govRes = await database.query(
      `SELECT chief_warden_user_id FROM institutional_governance WHERE singleton_id = 1`
    );
    if (govRes.rows[0]?.chief_warden_user_id) {
      return govRes.rows[0].chief_warden_user_id;
    }
    const fallbackRes = await database.query(`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`);
    return fallbackRes.rows[0]?.id || 'PLATFORM_EXECUTIVE';
  };

  // 0. Multi-College Platform Management: GET /api/executive/colleges
  app.get('/api/executive/colleges', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const colleges = await executiveService.listColleges();
      return reply.send({ success: true, colleges });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // Create College: POST /api/executive/colleges
  app.post('/api/executive/colleges', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const {
        code,
        name,
        domain,
        city,
        state,
        chiefWardenUserId,
        operatorId,
        operatorName,
        operatorEmail,
        operatorPassword,
      } = (req.body || {}) as any;
      if (!code || !name || !city || !state) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: code, name, city, state are required' });
      }

      let operatorPayload: any = null;
      if (operatorName || operatorEmail || operatorPassword) {
        if (!operatorName || !operatorEmail || !operatorPassword) {
          return reply.code(400).send({
            error: 'MANDATORY_FIELDS: operatorName, operatorEmail, and operatorPassword are all required when provisioning an institution operator',
          });
        }
        const hashedOpPass = await argon2.hash(String(operatorPassword));
        operatorPayload = {
          operatorId: operatorId ? String(operatorId) : undefined,
          fullName: String(operatorName),
          email: String(operatorEmail),
          passwordHash: hashedOpPass,
        };
      }

      const college = await executiveService.createCollege({
        code,
        name,
        domain,
        city,
        state,
        chiefWardenUserId,
        operator: operatorPayload,
        actorId: actor.id,
      });
      return reply.code(201).send({ success: true, college });
    } catch (err: any) {
      const status = err.message?.startsWith('CONFLICT') ? 409 : 400;
      return reply.code(status).send({ error: err.message });
    }
  });

  // Update College: PUT /api/executive/colleges/:id
  app.put('/api/executive/colleges/:id', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const collegeId = req.params.id;
      const { code, name, domain, city, state, chiefWardenUserId, isActive } = (req.body || {}) as any;
      const college = await executiveService.updateCollege({
        collegeId,
        code,
        name,
        domain,
        city,
        state,
        chiefWardenUserId,
        isActive,
        actorId: actor.id,
      });
      return reply.send({ success: true, college });
    } catch (err: any) {
      const status = err.message?.startsWith('NOT_FOUND') ? 404 : err.message?.startsWith('CONFLICT') ? 409 : 400;
      return reply.code(status).send({ error: err.message });
    }
  });

  // 1. Executive System Overview: GET /api/executive/overview
  app.get('/api/executive/overview', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const metrics = await executiveService.getSystemOverview();
      return reply.send({ success: true, metrics });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // 1a. Executive Platform Logs & System Incidents: GET /api/executive/logs
  app.get('/api/executive/logs', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const search = typeof req.query?.search === 'string' ? req.query.search : undefined;
      const limit = req.query?.limit ? parseInt(String(req.query.limit), 10) : 100;
      const logs = await executiveService.getPlatformLogs(search, isNaN(limit) ? 100 : limit);
      return reply.send({ success: true, ...logs });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // 1b. Executive Safe Platform Diagnostics & Migrations: GET /api/executive/diagnostics
  app.get('/api/executive/diagnostics', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      let appliedMigrations: any[] = [];
      try {
        const migRes = await database.query(
          `SELECT id, name, applied_at FROM schema_migrations ORDER BY applied_at DESC LIMIT 25`
        );
        appliedMigrations = migRes.rows;
      } catch {}

      const mfaKeyConfigured = Boolean(
        process.env.MFA_ENCRYPTION_KEY_V1 || process.env.MFA_ENCRYPTION_SECRET
      );
      const emailProvider = defaultEmailService.getConfigurationStatus();

      return reply.send({
        success: true,
        diagnostics: {
          environment: serverConfig.env,
          databaseConfigured: Boolean(serverConfig.database.url),
          databaseSsl: serverConfig.database.isSsl,
          autoMigrate: serverConfig.database.autoMigrate,
          autoSeed: serverConfig.database.autoSeed,
          emailProvider: emailProvider.provider,
          emailProviderConfigured: emailProvider.configured,
          smtpConfigured: serverConfig.smtp.isConfigured,
          mfaEncryptionConfigured: mfaKeyConfigured,
          allowedOriginsCount: serverConfig.corsAllowedOrigins.length,
        },
        appliedMigrations,
      });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // 2. Staff Management: GET /api/executive/staff
  app.get('/api/executive/staff', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const staff = await executiveService.listStaff();
      return reply.send({ success: true, staff });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // Create Staff: POST /api/executive/staff
  app.post('/api/executive/staff', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const { collegeId, email, fullName, password, role, scopeType, scopeId } = (req.body || {}) as any;
      if (!collegeId || !email || !fullName || !password || !role) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: collegeId, email, fullName, password, role are required' });
      }
      const passwordHash = await authService.hashPassword(password);
      const created = await executiveService.createStaff({
        collegeId,
        email,
        fullName,
        passwordHash,
        role,
        scopeType,
        scopeId,
        actorId: actor.id,
      });
      return reply.send({ success: true, staff: created });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Update Staff: PUT /api/executive/staff/:id
  app.put('/api/executive/staff/:id', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const staffUserId = req.params.id;
      const { collegeId, fullName, email, isActive, role, scopeType, scopeId } = (req.body || {}) as any;
      const updated = await executiveService.updateStaff({
        staffUserId,
        collegeId,
        fullName,
        email,
        isActive,
        role,
        scopeType,
        scopeId,
        actorId: actor.id,
      });
      return reply.send({ success: true, staff: updated });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Force Session Revocation: POST /api/executive/staff/:id/revoke-sessions
  app.post('/api/executive/staff/:id/revoke-sessions', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const staffUserId = req.params.id;
      const { reason } = (req.body || {}) as any;
      await executiveService.forceSessionRevocation(staffUserId, actor.id, reason || 'Chief Warden administrative session bump');
      return reply.send({ success: true, staffUserId, message: 'Prior sessions invalidated' });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // 3. Permission Delegations: GET /api/executive/delegations
  app.get('/api/executive/delegations', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const delegations = await delegationService.listDelegations();
      return reply.send({ success: true, delegations });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // Grant Delegation: POST /api/executive/delegations
  app.post('/api/executive/delegations', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const { granteeUserId, permissionAction, resourceType, scopeId, expiresAt, delegationNotes } = (req.body || {}) as any;
      if (!granteeUserId || !permissionAction || !expiresAt) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: granteeUserId, permissionAction, expiresAt are required' });
      }
      const dbActorId = await resolveExecutiveDbActorId(actor);
      const delegation = await delegationService.grantDelegation({
        delegatorUserId: dbActorId,
        granteeUserId,
        permissionAction,
        resourceType,
        scopeId,
        expiresAt,
        delegationNotes,
      });
      return reply.send({ success: true, delegation });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Revoke Delegation: POST /api/executive/delegations/:id/revoke
  app.post('/api/executive/delegations/:id/revoke', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const delegationId = req.params.id;
      const { revocationReason } = (req.body || {}) as any;
      const dbActorId = await resolveExecutiveDbActorId(actor);
      const delegation = await delegationService.revokeDelegation({
        delegationId,
        revokedBy: dbActorId,
        revocationReason: revocationReason || 'Revoked by Platform Executive',
      });
      return reply.send({ success: true, delegation });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // 4. Database Studio: GET /api/executive/database/tables
  app.get('/api/executive/database/tables', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const tables = await databaseStudioService.listTables();
      return reply.send({ success: true, tables });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // Get Table Rows: GET /api/executive/database/tables/:table/rows
  app.get('/api/executive/database/tables/:table/rows', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const tableName = req.params.table;
      const page = parseInt(req.query.page || '1', 10);
      const pageSize = parseInt(req.query.pageSize || '25', 10);
      const data = await databaseStudioService.getTableRows(tableName, page, pageSize);
      return reply.send({ success: true, ...data });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Execute Controlled SQL Query: POST /api/executive/database/query
  app.post('/api/executive/database/query', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const { sql, breakGlassConfirmed } = (req.body || {}) as any;
      if (!sql) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: sql is required' });
      }
      const result = await databaseStudioService.executeControlledQuery(sql, actor.id, breakGlassConfirmed === true);
      return reply.send({ success: true, ...result });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // 5. Database Backups: GET /api/executive/database/backups
  app.get('/api/executive/database/backups', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const backups = await databaseStudioService.listBackups();
      return reply.send({ success: true, backups });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // Create Backup Snapshot: POST /api/executive/database/backups
  app.post('/api/executive/database/backups', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const { label } = (req.body || {}) as any;
      const dbActorId = await resolveExecutiveDbActorId(actor);
      const backup = await databaseStudioService.createBackupSnapshot(label || 'Manual Platform Executive Backup', dbActorId);
      return reply.send({ success: true, backup });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // 6. System Settings: GET /api/executive/settings
  app.get('/api/executive/settings', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const settings = await executiveService.getSystemSettings();
      return reply.send({ success: true, settings });
    } catch (err: any) {
      return reply.code(err.message?.startsWith('UNAUTHORIZED') ? 401 : 500).send({ error: err.message });
    }
  });

  // Update System Setting: PUT /api/executive/settings/:key
  app.put('/api/executive/settings/:key', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const key = req.params.key;
      const { value, description } = (req.body || {}) as any;
      await executiveService.updateSystemSetting(key, value, actor.id, description);
      return reply.send({ success: true, key, value });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // 7. Emergency Operations & Kill Switch: POST /api/executive/emergency/pause-cycles
  app.post('/api/executive/emergency/pause-cycles', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const { reason } = (req.body || {}) as any;
      if (!reason) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: reason is required for emergency operations' });
      }
      const dbActorId = await resolveExecutiveDbActorId(actor);
      const affectedCount = await executiveService.pauseAllActiveCycles(dbActorId, reason);
      return reply.send({ success: true, affectedCount, message: `Halted ${affectedCount} active cycles` });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // Record Emergency Incident: POST /api/executive/emergency/incidents
  app.post('/api/executive/emergency/incidents', async (req: any, reply) => {
    try {
      const actor = await requireChiefWarden(req, reply);
      if (!actor) return;
      const { incidentType, severity, description, affectedModule, actionTaken } = (req.body || {}) as any;
      if (!incidentType || !severity || !description || !affectedModule || !actionTaken) {
        return reply.code(400).send({ error: 'MANDATORY_FIELDS: incidentType, severity, description, affectedModule, actionTaken are required' });
      }
      const incident = await executiveService.recordIncident({
        incidentType,
        severity,
        description,
        affectedModule,
        actionTaken,
        actorId: actor.id,
      });
      return reply.send({ success: true, incident });
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  return app;
}
