import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { STAGING_DEFAULT_ALLOWED_ORIGINS } from '../src/config/index.js';

describe('Staging CORS Isolation & Preview Origin Allowlist', () => {
  let app: any;
  const previewOrigin = 'https://dormex-pgdlbba1c-saugat-rauniyars-projects.vercel.app';
  const unauthorizedOrigin = 'https://evil-unauthorized.example.com';

  beforeAll(async () => {
    resetDatabaseInstance();
    const db = getDatabaseService(true);
    const fastifyApp = await buildApp(db);
    await fastifyApp.ready();
    app = fastifyApp.server;
  }, 30000);

  it('includes the deployed Vercel Preview origin in STAGING_DEFAULT_ALLOWED_ORIGINS', () => {
    expect(STAGING_DEFAULT_ALLOWED_ORIGINS).toContain(previewOrigin);
  });

  it('allows OPTIONS preflight from the Vercel Preview origin on /api/auth/login', async () => {
    const res = await request(app)
      .options('/api/auth/login')
      .set('Origin', previewOrigin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization');

    expect([200, 204]).toContain(res.status);
    expect(res.headers['access-control-allow-origin']).toBe(previewOrigin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('allows POST /api/auth/activate-account preflight from the Vercel Preview origin', async () => {
    const res = await request(app)
      .options('/api/auth/activate-account')
      .set('Origin', previewOrigin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect([200, 204]).toContain(res.status);
    expect(res.headers['access-control-allow-origin']).toBe(previewOrigin);
  });

  it('does not include unauthorized origins in STAGING_DEFAULT_ALLOWED_ORIGINS', () => {
    expect(STAGING_DEFAULT_ALLOWED_ORIGINS).not.toContain(unauthorizedOrigin);
    expect(STAGING_DEFAULT_ALLOWED_ORIGINS).not.toContain('*');
  });
});
