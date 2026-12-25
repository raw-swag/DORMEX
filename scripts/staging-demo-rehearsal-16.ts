/**
 * DORMEX Phase 3B.5C.16: Controlled SIT Tumkur BVB Block Demonstration Rehearsal
 *
 * Executes an isolated 30-student synthetic rehearsal (KSAT: 10, COMEDK: 8,
 * PIO/Nepali: 7, Kashmiri: 5) against dormex_staging (dormex_staging_runtime_v2)
 * with full reverse-FK cleanup.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

const envPath = path.resolve(process.cwd(), '.env.staging.local');
const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

process.env.DORMEX_APP_ENV = 'staging';
process.env.NODE_ENV = 'production';
process.env.EXPECTED_DATABASE_NAME = parsedEnv.EXPECTED_DATABASE_NAME || 'dormex_staging';
process.env.EXPECTED_DATABASE_HOST = parsedEnv.EXPECTED_DATABASE_HOST || '';
process.env.DATABASE_URL = parsedEnv.STAGING_RUNTIME_DATABASE_URL || '';
process.env.JWT_SECRET = parsedEnv.JWT_SECRET || '';
process.env.COOKIE_SECRET = parsedEnv.COOKIE_SECRET || '';
process.env.STAGING_EMAIL_ALLOWLIST = parsedEnv.STAGING_EMAIL_ALLOWLIST || '';
process.env.PG_CONNECTION_TIMEOUT_MS = '30000';

async function main() {
  const { buildApp } = await import('../src/app.js');
  const { getDatabaseService } = await import('../src/db/index.js');
  const { AuthService } = await import('../src/auth/service.js');

  const outbox: Array<{ to: string; subject: string; text?: string }> = [];
  const emailProvider = {
    name: 'STAGING_DEMO16_IN_MEMORY',
    async sendEmail(payload: any) {
      outbox.push(payload);
      return { success: true, messageId: `demo16_${Date.now()}`, provider: 'STAGING_DEMO16_IN_MEMORY' };
    },
  };

  const app = await buildApp(undefined, { emailProvider });
  const db = await getDatabaseService();
  const authService = new AuthService(db);

  const runId = `demo16_${Date.now()}`;
  const pw = `Demo16_${crypto.randomBytes(8).toString('hex')}!1`;
  const pwHash = authService.hashPassword(pw);

  const bldId = `bld_${runId}`;
  const flrId = `flr_${runId}`;
  const cycId = `cyc_${runId}`;
  const warden = { usr: `usr_${runId}_wrd`, cid: `WRD_${runId}` };
  const office = { usr: `usr_${runId}_off`, cid: `OFF_${runId}` };

  const roomIds: string[] = [];
  const seatIds: string[] = [];
  const students: Array<{ idx: number; usr: string; prof: string; usn: string; quota: string }> = [];
  const categories = [
    ...Array(10).fill('KSAT'),
    ...Array(8).fill('COMEDK'),
    ...Array(7).fill('PIO'),
    ...Array(5).fill('KASHMIRI'),
  ];

  const createdComplaintIds: string[] = [];
  const createdMessMenuIds: string[] = [];
  let createdGroupId: string | null = null;

  try {
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    // 1. Isolated synthetic BVB Block inventory (15 double rooms = 30 seats)
    await db.query(
      `INSERT INTO buildings (id, name, code, gender_designation, lifecycle_status)
       VALUES ($1, $2, $3, 'BOYS', 'ACTIVE')`,
      [bldId, `BVB Demo Block ${runId}`, `BVB_${runId.slice(-6)}`]
    );
    await db.query(
      `INSERT INTO floors (id, building_id, floor_number, label) VALUES ($1, $2, 1, 'Floor 1')`,
      [flrId, bldId]
    );
    for (let r = 1; r <= 15; r++) {
      const rmId = `rm_${runId}_${r}`;
      roomIds.push(rmId);
      await db.query(
        `INSERT INTO rooms (id, floor_id, room_number, capacity, room_type) VALUES ($1, $2, $3, 2, 'DOUBLE')`,
        [rmId, flrId, String(100 + r)]
      );
      for (const lbl of ['A', 'B']) {
        const sId = `st_${runId}_${r}_${lbl}`;
        seatIds.push(sId);
        await db.query(`INSERT INTO seats (id, room_id, seat_label, status) VALUES ($1, $2, $3, 'ACTIVE')`, [sId, rmId, lbl]);
      }
    }
    await db.query(
      `INSERT INTO allocation_cycles (id, name, academic_year, status, room_change_enabled)
       VALUES ($1, $2, 2, 'ACTIVE', TRUE)`,
      [cycId, `BVB Demo Cycle ${runId}`]
    );

    // 2. 30 synthetic students (10 KSAT, 8 COMEDK, 7 PIO, 5 KASHMIRI)
    const usnBase = String(Date.now()).slice(-4);
    for (let i = 0; i < 30; i++) {
      const usr = `usr_${runId}_s${i + 1}`;
      const prof = `prof_${runId}_s${i + 1}`;
      const usn = `1SI25CS${usnBase}${String(i + 1).padStart(2, '0')}`;
      const quota = categories[i];
      students.push({ idx: i + 1, usr, prof, usn, quota });
      await db.query(
        `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
         VALUES ($1, $2, $3, $4, $5, TRUE, 'col_sit_tumakuru')`,
        [usr, usn, `${usn.toLowerCase()}@sit.ac.in`, `Demo Student ${i + 1}`, pwHash]
      );
      await db.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id) VALUES ($1, $2, 'role_student', 'STUDENT', $3)`,
        [`ur_${usr}`, usr, prof]
      );
      await db.query(
        `INSERT INTO student_profiles (
           id, user_id, college_id, full_name, department, gender, academic_year,
           quota_category, eligibility_status, assigned_priority, profile_submitted, profile_status, college_ref_id
         ) VALUES ($1, $2, $3, $4, 'CSE', 'MALE', 2, $5, 'ELIGIBLE', $6, TRUE, 'VERIFIED', 'col_sit_tumakuru')`,
        [prof, usr, usn, `Demo Student ${i + 1}`, quota, i + 1]
      );
    }

    // 3. Synthetic WARDEN & HOSTEL_OFFICE
    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
       VALUES ($1, $2, $3, 'Demo Warden', $4, TRUE, 'col_sit_tumakuru'),
              ($5, $6, $7, 'Demo Hostel Office', $4, TRUE, 'col_sit_tumakuru')`,
      [warden.usr, warden.cid, `${warden.cid.toLowerCase()}@sit.ac.in`, pwHash, office.usr, office.cid, `${office.cid.toLowerCase()}@sit.ac.in`]
    );
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
       VALUES ($1, $2, 'role_warden', 'BUILDING', $3), ($4, $5, 'role_hostel_office', 'SYSTEM', 'SYSTEM')`,
      [`ur_${warden.usr}`, warden.usr, bldId, `ur_${office.usr}`, office.usr]
    );

    async function login(identifier: string) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password: pw }),
      });
      const b: any = await r.json();
      let token = b.token;
      let mfaVerified = false;
      if (!token && b.challengeToken && b.mfaMethod === 'EMAIL_OTP') {
        const lastMail = outbox[outbox.length - 1];
        const otpMatch = lastMail?.text?.match(/\b(\d{6})\b/);
        const otp = otpMatch ? otpMatch[1] : '';
        const verifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeToken: b.challengeToken, code: otp, otp }),
        });
        const verifyBody: any = await verifyRes.json();
        token = verifyBody.token;
        mfaVerified = verifyRes.status === 200 && Boolean(token);
      }
      return { status: r.status, mfaVerified, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } };
    }

    const s1 = students[0], s2 = students[1], s3 = students[2];
    const auth1 = await login(s1.usn);
    const auth2 = await login(s2.usn);
    const auth3 = await login(s3.usn);
    const authWarden = await login(warden.cid);
    const authOffice = await login(office.cid);

    // 4. Fee verification & Terms acceptance for s1, s2
    const fee1 = await fetch(`${baseUrl}/api/students/${s1.prof}/verify-fee`, { method: 'PUT', headers: authOffice.headers, body: JSON.stringify({ status: 'VERIFIED' }) });
    const fee2 = await fetch(`${baseUrl}/api/students/${s2.prof}/verify-fee`, { method: 'PUT', headers: authOffice.headers, body: JSON.stringify({ status: 'VERIFIED' }) });
    const termsRes = await fetch(`${baseUrl}/api/terms/latest`);
    const termsBody: any = await termsRes.json();
    const tVer = termsBody?.version || 1;
    const term1 = await fetch(`${baseUrl}/api/students/${s1.prof}/accept-terms`, { method: 'POST', headers: auth1.headers, body: JSON.stringify({ termsVersion: tVer, acknowledged: true }) });
    const term2 = await fetch(`${baseUrl}/api/students/${s2.prof}/accept-terms`, { method: 'POST', headers: auth2.headers, body: JSON.stringify({ termsVersion: tVer, acknowledged: true }) });

    // 5. Seed s1 allocation on room 1 seat A, then Roommate group + acceptance
    await db.query(`INSERT INTO allocations (id, cycle_id, student_id, seat_id, status) VALUES ($1, $2, $3, $4, 'CURRENT')`, [`alloc_${runId}_1`, cycId, s1.prof, seatIds[0]]);
    const gCreate = await fetch(`${baseUrl}/api/roommate-groups`, {
      method: 'POST',
      headers: auth1.headers,
      body: JSON.stringify({ cycleId: cycId, leaderStudentId: s1.prof, roomId: roomIds[0], peerPriorityNumbers: [2] }),
    });
    const gBody: any = await gCreate.json();
    createdGroupId = gBody?.groupId || null;
    const gUnauth = await fetch(`${baseUrl}/api/roommate-groups/${createdGroupId}/respond`, { method: 'POST', headers: auth3.headers, body: JSON.stringify({ studentProfileId: s2.prof, accept: true }) });
    const gAccept = await fetch(`${baseUrl}/api/roommate-groups/${createdGroupId}/respond`, { method: 'POST', headers: auth2.headers, body: JSON.stringify({ studentProfileId: s2.prof, accept: true }) });

    // 6. Complaints, Mess Menu, Notifications, RBAC
    const cCreate = await fetch(`${baseUrl}/api/complaints`, { method: 'POST', headers: auth1.headers, body: JSON.stringify({ type: 'ELECTRICAL', building_id: bldId, title: `Demo16 Complaint`, description: 'Demo rehearsal' }) });
    const cBody: any = await cCreate.json();
    if (cBody?.complaintId) createdComplaintIds.push(cBody.complaintId);
    const cUpdate = cBody?.complaintId ? await fetch(`${baseUrl}/api/complaints/${cBody.complaintId}`, { method: 'PUT', headers: authWarden.headers, body: JSON.stringify({ status: 'RESOLVED', resolutionNotes: 'Demo resolved' }) }) : null;

    const mmCreate = await fetch(`${baseUrl}/api/mess/menus`, {
      method: 'POST',
      headers: authWarden.headers,
      body: JSON.stringify({ week_start_date: '2026-12-07', week_end_date: '2026-12-13', original_filename: `demo16.png`, content_type: 'image/png', description: `Demo16 Menu`, image_base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }),
    });
    const mmBody: any = await mmCreate.json();
    if (mmBody?.id) createdMessMenuIds.push(mmBody.id);
    const mmList = await fetch(`${baseUrl}/api/mess/menus`, { headers: auth1.headers });

    const notifs = await fetch(`${baseUrl}/api/notifications`, { headers: auth2.headers });
    const markRead = await fetch(`${baseUrl}/api/notifications/mark-read`, { method: 'POST', headers: auth2.headers, body: JSON.stringify({}) });
    const execDenied = await fetch(`${baseUrl}/api/executive/overview`, { headers: auth1.headers });

    // 7. Integrity
    const dupSeats = (await db.query(`SELECT count(*)::int AS cnt FROM (SELECT seat_id FROM allocations WHERE status = 'CURRENT' GROUP BY seat_id HAVING count(*) > 1) t`)).rows[0].cnt;
    const dupStudents = (await db.query(`SELECT count(*)::int AS cnt FROM (SELECT student_id FROM allocations WHERE status = 'CURRENT' GROUP BY student_id HAVING count(*) > 1) t`)).rows[0].cnt;
    const overCap = (await db.query(`SELECT count(*)::int AS cnt FROM (SELECT r.id FROM rooms r JOIN seats s ON s.room_id = r.id JOIN allocations a ON a.seat_id = s.id AND a.status = 'CURRENT' GROUP BY r.id, r.capacity HAVING count(a.id) > r.capacity) t`)).rows[0].cnt;

    console.log(JSON.stringify({
      runId,
      dataset: { totalStudents: students.length, totalRooms: roomIds.length, totalSeats: seatIds.length },
      logins: { s1: auth1.status, s2: auth2.status, warden: authWarden.mfaVerified, office: authOffice.mfaVerified },
      feeAndTerms: { fee1: fee1.status, fee2: fee2.status, term1: term1.status, term2: term2.status },
      roommate: { create: gCreate.status, unauth: gUnauth.status, accept: gAccept.status },
      operations: { complaintCreate: cCreate.status, complaintUpdate: cUpdate?.status, messCreate: mmCreate.status, messList: mmList.status, notifs: notifs.status, markRead: markRead.status, execDenied: execDenied.status },
      dbIntegrity: { dupSeats, dupStudents, overCap },
    }, null, 2));
  } finally {
    try {
      for (const id of createdComplaintIds) await db.query(`DELETE FROM complaints WHERE id = $1`, [id]);
      for (const id of createdMessMenuIds) await db.query(`DELETE FROM mess_menus WHERE id = $1`, [id]);
      if (createdGroupId) {
        await db.query(`DELETE FROM roommate_group_members WHERE group_id = $1`, [createdGroupId]);
        await db.query(`DELETE FROM roommate_groups WHERE id = $1`, [createdGroupId]);
      }
      const allUsers = [...students.map((s) => s.usr), warden.usr, office.usr];
      const allProfs = students.map((s) => s.prof);
      await db.query(`DELETE FROM notifications WHERE user_id = ANY($1)`, [allUsers]);
      await db.query(`DELETE FROM allocations WHERE cycle_id = $1`, [cycId]);
      await db.query(`DELETE FROM terms_acknowledgements WHERE student_id = ANY($1)`, [allProfs]);
      await db.query(`DELETE FROM allocation_cycles WHERE id = $1`, [cycId]);
      await db.query(`DELETE FROM seats WHERE id = ANY($1)`, [seatIds]);
      await db.query(`DELETE FROM rooms WHERE id = ANY($1)`, [roomIds]);
      await db.query(`DELETE FROM floors WHERE id = $1`, [flrId]);
      await db.query(`DELETE FROM buildings WHERE id = $1`, [bldId]);
      await db.query(`DELETE FROM student_profiles WHERE id = ANY($1)`, [allProfs]);
      await db.query(`DELETE FROM user_roles WHERE user_id = ANY($1)`, [allUsers]);
      await db.query(`DELETE FROM users WHERE id = ANY($1)`, [allUsers]);
    } catch (e) {
      console.error('Cleanup warning:', e);
    }
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
