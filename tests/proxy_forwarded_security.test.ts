import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { getDatabaseService, resetDatabaseInstance, DatabaseService } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';

describe('Proxy Header & X-Forwarded-For Rate Limiting Security Regression Suite', () => {
  let db: DatabaseService;

  beforeEach(async () => {
    resetDatabaseInstance();
    db = getDatabaseService(true);
    await runMigrations(db);
  });

  afterEach(async () => {
    delete process.env.RENDER;
    delete process.env.VERCEL;
    delete process.env.IS_RENDER;
    await db.close();
    resetDatabaseInstance();
  });

  it('1. Cloud mode (RENDER=true): spoofed leftmost X-Forwarded-For is ignored, real external client IP is extracted', async () => {
    process.env.RENDER = 'true';
    process.env.NODE_ENV = 'test';
    const app = await buildApp(db);

    let capturedIp = '';
    app.addHook('onRequest', async (req) => {
      if (req.url.startsWith('/health')) {
        capturedIp = req.ip;
      }
    });
    await app.ready();

    // In a multi-hop proxy forwarding chain where the immediate proxy is a trusted loopback/local address:
    // Leftmost = spoofed client IP (198.51.100.1)
    // Middle = real client IP appended by edge proxy (203.0.113.195)
    // Fastify/proxy-addr walks right-to-left: socket (127.0.0.1 trusted) -> 203.0.113.195 (untrusted, stops).
    const res = await request(app.server)
      .get('/health')
      .set('X-Forwarded-For', '198.51.100.1, 203.0.113.195');

    expect(res.status).toBe(200);
    expect(capturedIp).toBe('203.0.113.195');
    expect(capturedIp).not.toBe('198.51.100.1');

    await app.close();
  });

  it('2. Cloud mode (RENDER=true): single forwarded client address', async () => {
    process.env.RENDER = 'true';
    process.env.NODE_ENV = 'test';
    const app = await buildApp(db);

    let capturedIp = '';
    app.addHook('onRequest', async (req) => {
      if (req.url.startsWith('/health')) {
        capturedIp = req.ip;
      }
    });
    await app.ready();

    const res = await request(app.server)
      .get('/health')
      .set('X-Forwarded-For', '203.0.113.42');

    expect(res.status).toBe(200);
    expect(capturedIp).toBe('203.0.113.42');

    await app.close();
  });

  it('3. Cloud mode (RENDER=true): missing X-Forwarded-For defaults safely to socket remote address', async () => {
    process.env.RENDER = 'true';
    process.env.NODE_ENV = 'test';
    const app = await buildApp(db);

    let capturedIp = '';
    app.addHook('onRequest', async (req) => {
      if (req.url.startsWith('/health')) {
        capturedIp = req.ip;
      }
    });
    await app.ready();

    const res = await request(app.server).get('/health');

    expect(res.status).toBe(200);
    expect(['127.0.0.1', '::1', '::ffff:127.0.0.1']).toContain(capturedIp);

    await app.close();
  });

  it('4. Cloud mode (RENDER=true): malformed or whitespace-only X-Forwarded-For does not crash and defaults to socket address', async () => {
    process.env.RENDER = 'true';
    process.env.NODE_ENV = 'test';
    const app = await buildApp(db);

    let capturedIp = '';
    app.addHook('onRequest', async (req) => {
      if (req.url.startsWith('/health')) {
        capturedIp = req.ip;
      }
    });
    await app.ready();

    const resEmpty = await request(app.server)
      .get('/health')
      .set('X-Forwarded-For', '   ');

    expect(resEmpty.status).toBe(200);
    expect(['127.0.0.1', '::1', '::ffff:127.0.0.1']).toContain(capturedIp);

    const resGarbage = await request(app.server)
      .get('/health')
      .set('X-Forwarded-For', 'invalid_ip_string');

    expect(resGarbage.status).toBe(200);
    // Invalid IP is treated as untrusted and returned without crashing
    expect(capturedIp).toBe('invalid_ip_string');

    await app.close();
  });

  it('5. Cloud mode (RENDER=true): multiple trusted proxy hops (e.g. 10.0.0.1, 127.0.0.1) are traversed until public client IP', async () => {
    process.env.RENDER = 'true';
    process.env.NODE_ENV = 'test';
    const app = await buildApp(db);

    let capturedIp = '';
    app.addHook('onRequest', async (req) => {
      if (req.url.startsWith('/health')) {
        capturedIp = req.ip;
      }
    });
    await app.ready();

    // 198.51.100.1 (spoofed) -> 203.0.113.88 (real public client) -> 10.0.0.5 (internal VPC proxy)
    const res = await request(app.server)
      .get('/health')
      .set('X-Forwarded-For', '198.51.100.1, 203.0.113.88, 10.0.0.5');

    expect(res.status).toBe(200);
    // 10.0.0.5 is trusted (uniquelocal); stops at 203.0.113.88 (public, untrusted)
    expect(capturedIp).toBe('203.0.113.88');
    expect(capturedIp).not.toBe('198.51.100.1');
    expect(capturedIp).not.toBe('10.0.0.5');

    await app.close();
  });

  it('6. Non-cloud mode: trustProxy is disabled, ignoring all X-Forwarded-For headers (direct local request simulation)', async () => {
    delete process.env.RENDER;
    delete process.env.VERCEL;
    delete process.env.IS_RENDER;
    process.env.NODE_ENV = 'test';

    const app = await buildApp(db);
    let capturedIp = '';
    app.addHook('onRequest', async (req) => {
      if (req.url.startsWith('/health')) {
        capturedIp = req.ip;
      }
    });
    await app.ready();

    const res = await request(app.server)
      .get('/health')
      .set('X-Forwarded-For', '198.51.100.99, 203.0.113.50');

    expect(res.status).toBe(200);
    // Because trustProxy is false, Fastify completely ignores X-Forwarded-For
    expect(capturedIp).not.toBe('198.51.100.99');
    expect(capturedIp).not.toBe('203.0.113.50');
    expect(['127.0.0.1', '::1', '::ffff:127.0.0.1']).toContain(capturedIp);

    await app.close();
  });
});
