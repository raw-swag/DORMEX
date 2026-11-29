import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getDatabaseService, DatabaseService } from '../src/db/index.js';
import { buildApp } from '../src/app.js';
import { ExecutiveService } from '../src/executive/executiveService.js';
import { FastifyInstance } from 'fastify';

describe('Executive Platform & College Multi-Tenant Management', () => {
  let db: DatabaseService;
  let app: FastifyInstance;
  let executiveService: ExecutiveService;
  let execToken: string;
  let adminCookie: string;
  let studentCookie: string;

  beforeAll(async () => {
    db = getDatabaseService();
    executiveService = new ExecutiveService(db);
    app = await buildApp();
    await app.ready();

    // Authenticate single Platform Executive account
    const execLoginRes = await app.inject({
      method: 'POST',
      url: '/api/executive/auth/login',
      payload: {
        username: process.env.EXECUTIVE_USERNAME || 'executive',
        password: process.env.EXECUTIVE_PASSWORD || 'DormexExec#2026',
      },
    });
    expect(execLoginRes.statusCode).toBe(200);
    execToken = JSON.parse(execLoginRes.body).token;

    // Authenticate institutional Chief Warden / SUPER_ADMIN (ADM001)
    const adminLoginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        identifier: 'ADM001',
        password: 'password',
        portal: 'ADMIN',
      },
    });

    if (adminLoginRes.statusCode === 200) {
      const setCookie = adminLoginRes.headers['set-cookie'];
      adminCookie = Array.isArray(setCookie) ? setCookie[0] : (setCookie as string);
    }

    // Authenticate Student (DEMO-001)
    const stuLoginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        identifier: 'DEMO-001',
        password: 'password',
        portal: 'STUDENT',
      },
    });

    if (stuLoginRes.statusCode === 200) {
      const setCookie = stuLoginRes.headers['set-cookie'];
      studentCookie = Array.isArray(setCookie) ? setCookie[0] : (setCookie as string);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('verifies canonical college SIT exists in database', async () => {
    const colleges = await executiveService.listColleges();
    expect(colleges.length).toBeGreaterThanOrEqual(1);
    const sit = colleges.find((c) => c.code === 'SIT');
    expect(sit).toBeDefined();
    expect(sit?.name).toContain('Siddaganga Institute of Technology');
    expect(sit?.city).toBe('Tumakuru');
    expect(sit?.is_active).toBe(true);
  });

  it('allows Executive / Chief Warden to create a new college via executiveService', async () => {
    const testCode = `TEST_${Date.now().toString().slice(-4)}`;
    const newCol = await executiveService.createCollege({
      code: testCode,
      name: 'RV College of Engineering',
      domain: 'rvce.edu.in',
      city: 'Bengaluru',
      state: 'Karnataka',
      actorId: 'usr_admin',
    });

    expect(newCol).toBeDefined();
    expect(newCol.code).toBe(testCode);
    expect(newCol.name).toBe('RV College of Engineering');
    expect(newCol.is_active).toBe(true);

    // Verify it shows up in listColleges
    const colleges = await executiveService.listColleges();
    const found = colleges.find((c) => c.code === testCode);
    expect(found).toBeDefined();
    expect(found?.city).toBe('Bengaluru');
  });

  it('prevents creating duplicate college codes', async () => {
    await expect(
      executiveService.createCollege({
        code: 'SIT',
        name: 'Duplicate SIT',
        city: 'Tumakuru',
        state: 'Karnataka',
        actorId: 'usr_admin',
      })
    ).rejects.toThrow(/CONFLICT/);
  });

  it('allows updating an existing college details and status', async () => {
    const colleges = await executiveService.listColleges();
    const sit = colleges.find((c) => c.code === 'SIT')!;

    const updated = await executiveService.updateCollege({
      collegeId: sit.id,
      city: 'Tumakuru City',
      actorId: 'usr_admin',
    });

    expect(updated.city).toBe('Tumakuru City');

    // Restore back
    await executiveService.updateCollege({
      collegeId: sit.id,
      city: 'Tumakuru',
      actorId: 'usr_admin',
    });
  });

  it('restricts GET /api/executive/colleges to Executive / Chief Warden (rejects Students with 403)', async () => {
    if (!studentCookie) return;
    const res = await app.inject({
      method: 'GET',
      url: '/api/executive/colleges',
      headers: {
        cookie: studentCookie,
      },
    });

    expect(res.statusCode).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('FORBIDDEN');
  });

  it('rejects institutional operators (ADM001) from /api/executive/colleges with 403', async () => {
    if (!adminCookie) return;
    const res = await app.inject({
      method: 'GET',
      url: '/api/executive/colleges',
      headers: {
        cookie: adminCookie,
      },
    });

    expect(res.statusCode).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('FORBIDDEN');
  });

  it('allows Platform Executive to list and create colleges with provisioned Operator ID via API', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/executive/colleges',
      headers: {
        authorization: `Bearer ${execToken}`,
      },
    });

    expect(listRes.statusCode).toBe(200);
    const listData = JSON.parse(listRes.body);
    expect(listData.success).toBe(true);
    expect(Array.isArray(listData.colleges)).toBe(true);

    const suffix = Date.now().toString().slice(-4);
    const apiTestCode = `BMS_${suffix}`;
    const opId = `OP-BMS-${suffix}`;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/executive/colleges',
      headers: {
        authorization: `Bearer ${execToken}`,
      },
      payload: {
        code: apiTestCode,
        name: 'BMS College of Engineering',
        domain: 'bmsce.ac.in',
        city: 'Bengaluru',
        state: 'Karnataka',
        operatorId: opId,
        operatorName: 'BMS Chief Warden',
        operatorEmail: `warden.${suffix}@bmsce.ac.in`,
        operatorPassword: 'OperatorPass#2026',
      },
    });

    expect(createRes.statusCode).toBe(201);
    const createData = JSON.parse(createRes.body);
    expect(createData.success).toBe(true);
    expect(createData.college.code).toBe(apiTestCode);
    expect(createData.college.chief_warden_college_id).toBe(opId);
  });
});
