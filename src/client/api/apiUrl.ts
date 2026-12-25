/**
 * Centralized API URL resolution for frontend environments.
 * 
 * Supports:
 * - VITE_API_BASE_URL (explicit environment variable for Vercel Staging/Production)
 * - VITE_APP_ENV / DORMEX_APP_ENV (environment indicator: 'development' | 'test' | 'staging' | 'production')
 * - Window/Local fallback in local development or relative proxy mode
 * 
 * Hardened Isolation Rules:
 * 1. A staging build/environment REQUIRES an explicit VITE_API_BASE_URL.
 *    If VITE_APP_ENV === 'staging' and VITE_API_BASE_URL is missing, it throws a fatal configuration error.
 * 2. A staging API URL pointing to the known production Render backends or production domains
 *    is strictly rejected at runtime to prevent accidental cross-environment traffic.
 * 3. In local development or production with unset base URL, requests use relative paths
 *    (e.g. /api/...) proxied by Vite or Vercel rewrites.
 */

declare const __DORMEX_IS_CLOUD_DEPLOYED__: boolean;
declare const __DORMEX_VITE_APP_ENV__: string;
declare const __DORMEX_VITE_API_BASE_URL__: string;

export const KNOWN_PRODUCTION_BACKEND_HOSTS = [
  'dormex-api.onrender.com',
  'dormex-api-s4qq.onrender.com',
  'dormex.sit.ac.in',
  'dormex-api.sit.ac.in',
];

export const VALID_FRONTEND_ENVIRONMENTS = ['development', 'test', 'staging', 'production'];

/**
 * Returns whether the frontend is executing in a cloud/deployed environment (e.g. Vercel).
 * Evaluates the compile-time constant injected by Vite via `define`.
 * In Node test environments where the constant is not defined, falls back to process.env.
 */
export function isDeployedCloudBuild(): boolean {
  if (typeof __DORMEX_IS_CLOUD_DEPLOYED__ !== 'undefined') {
    return __DORMEX_IS_CLOUD_DEPLOYED__ === true;
  }

  // Safe fallback for Node / Vitest testing environment only
  if (typeof process !== 'undefined' && process.env) {
    if (
      process.env.VERCEL === '1' ||
      process.env.VERCEL_ENV ||
      process.env.VITE_VERCEL === '1' ||
      process.env.VITE_VERCEL_ENV ||
      process.env.VITE_IS_DEPLOYED === 'true'
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Returns the effective frontend application environment.
 * Evaluates VITE_APP_ENV (or test process.env).
 * In a deployed cloud environment (Vercel), missing or invalid VITE_APP_ENV strictly fails closed.
 */
export function getAppEnv(): string {
  let envVal = '';
  // Check client-side environment safely across ESM and CommonJS tsc outputs
  // 1. Check compile-time constant injected by Vite via define
  if (typeof __DORMEX_VITE_APP_ENV__ !== 'undefined' && __DORMEX_VITE_APP_ENV__) {
    envVal = __DORMEX_VITE_APP_ENV__;
  }

  // 2. Check client-side environment safely across ESM and CommonJS
  if (!envVal) {
    try {
      const metaObj = (0, eval)('typeof import.meta !== "undefined" ? import.meta : null');
      if (metaObj && metaObj.env) {
        envVal = metaObj.env.VITE_APP_ENV || '';
      }
    } catch {}
  }

  // Fallback for Node / Vitest test runner
  if (!envVal && typeof process !== 'undefined' && process.env) {
    envVal = process.env.VITE_APP_ENV || process.env.DORMEX_APP_ENV || '';
  }

  const clean = envVal.trim().toLowerCase();
  const isDeployed = isDeployedCloudBuild();

  if (isDeployed) {
    if (!clean) {
      throw new Error(
        'FATAL_CONFIG_ERROR: Deployed cloud frontend requires an explicit VITE_APP_ENV (must be "staging" or "production"). Fail closed.'
      );
    }
    if (!VALID_FRONTEND_ENVIRONMENTS.includes(clean)) {
      throw new Error(
        `FATAL_CONFIG_ERROR: Invalid VITE_APP_ENV '${clean}' in deployed build. Must be one of: ${VALID_FRONTEND_ENVIRONMENTS.join(', ')}.`
      );
    }
    return clean;
  }

  if (clean && !VALID_FRONTEND_ENVIRONMENTS.includes(clean)) {
    throw new Error(
      `FATAL_CONFIG_ERROR: Invalid VITE_APP_ENV '${clean}'. Must be one of: ${VALID_FRONTEND_ENVIRONMENTS.join(', ')}.`
    );
  }

  return clean || 'development';
}

/**
 * Validates that a given base URL is safe for the specified environment.
 * Throws explicit errors if staging points to production backends.
 */
export function validateApiBaseUrl(baseUrl: string, appEnv: string): void {
  if (!baseUrl) {
    if (appEnv === 'staging') {
      throw new Error(
        'FATAL_CONFIG_ERROR: Staging frontend requires an explicit VITE_API_BASE_URL. ' +
        'Refusing to silently fall back to production rewrites.'
      );
    }
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error(`FATAL_CONFIG_ERROR: Malformed VITE_API_BASE_URL: '${baseUrl}'`);
  }

  const hostname = parsed.hostname.toLowerCase();

  // If in staging, strictly forbid connecting to production backend endpoints
  if (appEnv === 'staging') {
    const isProductionBackend = KNOWN_PRODUCTION_BACKEND_HOSTS.some(
      prodHost => hostname === prodHost || hostname.endsWith(`.${prodHost}`)
    );
    if (isProductionBackend) {
      throw new Error(
        `FATAL_CONFIG_ERROR: Staging frontend cannot target production backend '${hostname}'. ` +
        'Cross-environment target violation.'
      );
    }
  }
}

export function getApiBaseUrl(): string {
  let envUrl = '';
  // 1. Check compile-time constant injected by Vite via define
  if (typeof __DORMEX_VITE_API_BASE_URL__ !== 'undefined' && __DORMEX_VITE_API_BASE_URL__) {
    envUrl = String(__DORMEX_VITE_API_BASE_URL__).trim();
  }

  // 2. Check client-side environment safely across ESM and CommonJS
  if (!envUrl) {
    try {
      const metaObj = (0, eval)('typeof import.meta !== "undefined" ? import.meta : null');
      if (metaObj && metaObj.env && metaObj.env.VITE_API_BASE_URL) {
        envUrl = String(metaObj.env.VITE_API_BASE_URL).trim();
      }
    } catch {}
  }

  // Fallback check process.env.VITE_API_BASE_URL (Node / Vitest testing)
  if (!envUrl && typeof process !== 'undefined' && process.env && process.env.VITE_API_BASE_URL) {
    envUrl = String(process.env.VITE_API_BASE_URL).trim();
  }

  const appEnv = getAppEnv();

  // Clean trailing slashes
  const cleanUrl = envUrl ? envUrl.replace(/\/+$/, '') : '';

  // Validate base URL against current environment
  validateApiBaseUrl(cleanUrl, appEnv);

  return cleanUrl;
}

/**
 * Resolves an API path to an absolute or normalized endpoint URL.
 * Example:
 * resolveApiUrl('/api/auth/login') -> 'https://dormex-api-staging.onrender.com/api/auth/login' (if VITE_API_BASE_URL configured)
 * resolveApiUrl('/api/auth/login') -> '/api/auth/login' (if VITE_API_BASE_URL unset / local dev)
 */
export function resolveApiUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }

  const base = getApiBaseUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  // In deployed Vercel Preview (staging), use same-origin /api/... so the Vercel
  // serverless proxy forwards requests to staging Render and cookies remain first-party.
  if (getAppEnv() === 'staging' && isDeployedCloudBuild()) {
    return cleanPath;
  }

  if (!base) {
    return cleanPath;
  }

  return `${base}${cleanPath}`;
}
