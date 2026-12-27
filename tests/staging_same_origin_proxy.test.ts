import { describe, it, expect } from 'vitest';
import { resolveProxyTarget, resolveUpstreamPath, rewriteSetCookieForProxy } from '../api/proxy.js';
import { resolveApiUrl } from '../src/client/api/apiUrl.js';

describe('Staging Same-Origin Vercel API Proxy & Isolation', () => {
  it('routes Vercel Preview (staging) exclusively to an isolated staging Render API', () => {
    const target = resolveProxyTarget({
      VERCEL_ENV: 'preview',
      VITE_APP_ENV: 'staging',
      VITE_API_BASE_URL: 'https://dormex-api-preview.onrender.com',
    });
    expect(target).toBe('https://dormex-api-preview.onrender.com');
  });

  it('routes Vercel Production to PRODUCTION_API_BASE_URL when valid and HTTPS', () => {
    const target = resolveProxyTarget({
      VERCEL_ENV: 'production',
      VITE_APP_ENV: 'production',
      PRODUCTION_API_BASE_URL: 'https://dormex-api-staging.onrender.com/',
    });
    expect(target).toBe('https://dormex-api-staging.onrender.com');
  });

  it('fails closed in Production if PRODUCTION_API_BASE_URL is missing, non-HTTPS, or disallowed', () => {
    expect(() =>
      resolveProxyTarget({
        VERCEL_ENV: 'production',
        VITE_APP_ENV: 'production',
      })
    ).toThrow(/PRODUCTION_PROXY_CONFIG_ERROR/);

    expect(() =>
      resolveProxyTarget({
        VERCEL_ENV: 'production',
        VITE_APP_ENV: 'production',
        PRODUCTION_API_BASE_URL: 'http://dormex-api-staging.onrender.com',
      })
    ).toThrow(/PRODUCTION_PROXY_CONFIG_ERROR/);

    expect(() =>
      resolveProxyTarget({
        VERCEL_ENV: 'production',
        VITE_APP_ENV: 'production',
        PRODUCTION_API_BASE_URL: 'https://dormex-api.onrender.com',
      })
    ).toThrow(/PRODUCTION_PROXY_CONFIG_ERROR/);
  });

  it('fails closed if staging target is missing or points to production', () => {
    expect(() =>
      resolveProxyTarget({
        VERCEL_ENV: 'preview',
        VITE_APP_ENV: 'staging',
      })
    ).toThrow(/STAGING_PROXY_CONFIG_ERROR/);

    expect(() =>
      resolveProxyTarget({
        VERCEL_ENV: 'preview',
        VITE_APP_ENV: 'staging',
        VITE_API_BASE_URL: 'https://dormex-api.onrender.com',
      })
    ).toThrow(/STAGING_ISOLATION_VIOLATION/);
  });

  it('strips Domain attribute from Set-Cookie while preserving HttpOnly, Secure, Path, and SameSite', () => {
    const rewritten = rewriteSetCookieForProxy(
      'token=redacted; Path=/; Domain=dormex-api-staging.onrender.com; HttpOnly; Secure; SameSite=None'
    );
    expect(rewritten).not.toMatch(/Domain=/i);
    expect(rewritten).toContain('Path=/');
    expect(rewritten).toContain('HttpOnly');
    expect(rewritten).toContain('Secure');
    expect(rewritten).toContain('SameSite=None');
  });

  it.each([
    ['health', '/health'],
    ['readyz', '/readyz'],
  ])('allows only the named root health probe %s through the proxy', (probe, expectedPath) => {
    expect(resolveUpstreamPath(probe, '')).toBe(expectedPath);
    expect(resolveUpstreamPath(probe, 'check=1')).toBe(`${expectedPath}?check=1`);
  });

  it('keeps regular routes under /api and rejects arbitrary or traversal root paths', () => {
    expect(resolveUpstreamPath('auth/login', 'next=1')).toBe('/api/auth/login?next=1');
    expect(resolveUpstreamPath('admin/overview', '')).toBe('/api/admin/overview');
    expect(resolveUpstreamPath('health/details', '')).toBe('/api/health/details');
    expect(resolveUpstreamPath(null, 'x=1', '/api/proxy')).toBe('/api/proxy?x=1');
    expect(resolveUpstreamPath('../health', '')).toBeNull();
    expect(resolveUpstreamPath('%2e%2e/health', '')).toBeNull();
    expect(resolveUpstreamPath('..%2fhealth', '')).toBeNull();
    expect(resolveUpstreamPath(null, '')).toBeNull();
  });

  it('resolves /api/* to same-origin relative paths in deployed staging builds', () => {
    const prevEnv = { ...process.env };
    try {
      process.env.VERCEL = '1';
      process.env.VITE_APP_ENV = 'staging';
      process.env.VITE_API_BASE_URL = 'https://dormex-api-staging.onrender.com';
      expect(resolveApiUrl('/api/auth/login')).toBe('/api/auth/login');
      expect(resolveApiUrl('/api/students/prof_1si25cs217/mandatory-onboarding')).toBe(
        '/api/students/prof_1si25cs217/mandatory-onboarding'
      );
    } finally {
      process.env = prevEnv;
    }
  });
});
