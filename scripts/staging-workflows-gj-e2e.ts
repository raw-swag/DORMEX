/**
 * DORMEX Phase 3B.5C.14.9: Live Staging Functional E2E Closure (Workflows G-J)
 *
 * Executes against dormex_staging (dormex_staging_runtime_v2, pooled) using
 * isolated synthetic records with traceable runId and full cleanup.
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
    name: 'STAGING_E2E_IN_MEMORY',
    async sendEmail(payload: any) {
      outbox.push(payload);
      return { success: true, messageId: `e2e_${Date.now()}`, provider: 'STAGING_E2E_IN_MEMORY' };
    },
  };

  const app = await buildApp(undefined, { emailProvider });
  const db = await getDatabaseService();
  const authService = new AuthService(db);

  const runId = `gj_${Date.now()}`;
  const pw = `E2E_${crypto.randomBytes(8).toString('hex')}!1`;
  const pwHash = authService.hashPassword(pw);

  const bldId = `bld_${runId}`;
  const flrId = `flr_${runId}`;
  const rm1Id = `rm1_${runId}`;
  const rm2Id = `rm2_${runId}`;
  const seat1A = `st1a_${runId}`;
  const seat1B = `st1b_${runId}`;
  const seat2A = `st2a_${runId}`;
  const cycId = `cyc_${runId}`;
  const allocAId = `alloc_${runId}_a`;

  const stuA = { usr: `usr_${runId}_a`, prof: `prof_${runId}_a`, usn: `1SI25CS9${String(Date.now()).slice(-3)}1` };
  const stuB = { usr: `usr_${runId}_b`, prof: `prof_${runId}_b`, usn: `1SI25CS9${String(Date.now()).slice(-3)}2` };
  const stuC = { usr: `usr_${runId}_c`, prof: `prof_${runId}_c`, usn: `1SI25CS9${String(Date.now()).slice(-3)}3` };
  const warden = { usr: `usr_${runId}_wrd`, cid: `WRD_${runId}` };
  const office = { usr: `usr_${runId}_off`, cid: `OFF_${runId}` };

  const createdComplaintIds: string[] = [];
  const createdRoomChangeIds: string[] = [];
  const createdMessMenuIds: string[] = [];
  let createdGroupId: string | null = null;

  try {
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    // 0. Health & Readyz
    const healthRes = await fetch(`${baseUrl}/health`);
    const readyzRes = await fetch(`${baseUrl}/readyz`);

    // Seed isolated synthetic fixtures
    await db.query(
      `INSERT INTO buildings (id, name, code, gender_designation, lifecycle_status)
       VALUES ($1, $2, $3, 'BOYS', 'ACTIVE')`,
      [bldId, `E2E Block ${runId}`, `E2E_${runId.slice(-6)}`]
    );
    await db.query(
      `INSERT INTO floors (id, building_id, floor_number, label) VALUES ($1, $2, 1, 'Floor 1')`,
      [flrId, bldId]
    );
    await db.query(
      `INSERT INTO rooms (id, floor_id, room_number, capacity, room_type)
       VALUES ($1, $2, '101', 2, 'DOUBLE'), ($3, $2, '102', 1, 'SINGLE')`,
      [rm1Id, flrId, rm2Id]
    );
    await db.query(
      `INSERT INTO seats (id, room_id, seat_label, status)
       VALUES ($1, $2, 'A', 'ACTIVE'), ($3, $2, 'B', 'ACTIVE'), ($4, $5, 'A', 'ACTIVE')`,
      [seat1A, rm1Id, seat1B, seat2A, rm2Id]
    );
    await db.query(
      `INSERT INTO allocation_cycles (id, name, academic_year, status, room_change_enabled)
       VALUES ($1, $2, 2, 'ACTIVE', TRUE)`,
      [cycId, `E2E Cycle ${runId}`]
    );

    for (const s of [stuA, stuB, stuC]) {
      await db.query(
        `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
         VALUES ($1, $2, $3, $4, $5, TRUE, 'col_sit_tumakuru')`,
        [s.usr, s.usn, `${s.usn.toLowerCase()}@sit.ac.in`, `E2E Student ${s.usn}`, pwHash]
      );
      await db.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id) VALUES ($1, $2, 'role_student', 'STUDENT', $3)`,
        [`ur_${s.usr}`, s.usr, s.prof]
      );
      await db.query(
        `INSERT INTO student_profiles (
           id, user_id, college_id, full_name, department, gender, academic_year,
           quota_category, eligibility_status, assigned_priority, profile_submitted, profile_status, college_ref_id
         ) VALUES ($1, $2, $3, $4, 'CSE', 'MALE', 2, 'GENERAL', 'ELIGIBLE', $5, TRUE, 'VERIFIED', 'col_sit_tumakuru')`,
        [s.prof, s.usr, s.usn, `E2E Student ${s.usn}`, s === stuA ? 1 : s === stuB ? 2 : 3]
      );
    }

    // Give stuA an active synthetic allocation in rm1 (seat1A)
    await db.query(
      `INSERT INTO allocations (id, cycle_id, student_id, seat_id, status)
       VALUES ($1, $2, $3, $4, 'CURRENT')`,
      [allocAId, cycId, stuA.prof, seat1A]
    );

    // Seed synthetic HOSTEL_OFFICE
    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
       VALUES ($1, $2, $3, 'E2E Hostel Office', $4, TRUE, 'col_sit_tumakuru')`,
      [office.usr, office.cid, `${office.cid.toLowerCase()}@sit.ac.in`, pwHash]
    );
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
       VALUES ($1, $2, 'role_hostel_office', 'SYSTEM', 'SYSTEM')`,
      [`ur_${office.usr}`, office.usr]
    );
    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
       VALUES ($1, $2, $3, 'E2E Warden', $4, TRUE, 'col_sit_tumakuru')`,
      [warden.usr, warden.cid, `${warden.cid.toLowerCase()}@sit.ac.in`, pwHash]
    );
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
       VALUES ($1, $2, 'role_warden', 'BUILDING', $3)`,
      [`ur_${warden.usr}`, warden.usr, bldId]
    );

    async function login(identifier: string) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password: pw }),
      });
      const b: any = await r.json();
      let token = b.token;
      let mfaEnrolled = false;
      if (!token && b.challengeToken && b.mfaMethod === 'TOTP_ENROLLMENT') {
        const enrollRes = await fetch(`${baseUrl}/api/auth/mfa/enroll`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${b.challengeToken}` },
          body: JSON.stringify({}),
        });
        const enrollBody: any = await enrollRes.json();
        const base32Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        const secret = (enrollBody.secret || '').toUpperCase().replace(/=+$/, '');
        let bits = '';
        for (const ch of secret) {
          const val = base32Chars.indexOf(ch);
          if (val >= 0) bits += val.toString(2).padStart(5, '0');
        }
        const keyBytes = Buffer.from(bits.match(/.{1,8}/g)!.slice(0, Math.floor(bits.length / 8)).map((byte) => parseInt(byte, 2)));
        const counter = Math.floor(Date.now() / 1000 / 30);
        const buf = Buffer.alloc(8);
        buf.writeBigUInt64BE(BigInt(counter));
        const hmac = crypto.createHmac('sha1', keyBytes).update(buf).digest();
        const offset = hmac[hmac.length - 1] & 0x0f;
        const code = (((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff)) % 1000000;
        const totp = String(code).padStart(6, '0');
        const verifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${b.challengeToken}` },
          body: JSON.stringify({ token: totp, code: totp }),
        });
        const verifyBody: any = await verifyRes.json();
        token = verifyBody.token || b.challengeToken;
        mfaEnrolled = verifyRes.status === 200;
        if (!mfaEnrolled) {
          console.error('WARDEN_MFA_DEBUG:', {
            loginKeys: Object.keys(b),
            mfaMethod: b.mfaMethod,
            enrollStatus: enrollRes.status,
            enrollKeys: Object.keys(enrollBody || {}),
            enrollErr: enrollBody?.error,
            verifyStatus: verifyRes.status,
            verifyErr: verifyBody?.error,
          });
        }
      } else if (!token && b.challengeToken && b.mfaMethod === 'EMAIL_OTP') {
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
        mfaEnrolled = verifyRes.status === 200 && Boolean(token);
      } else if (!token) {
        console.error('WARDEN_LOGIN_NO_TOKEN:', { status: r.status, keys: Object.keys(b), mfaMethod: b.mfaMethod, mfaRequired: b.mfaRequired });
      }
      return { status: r.status, mfaEnrolled, token, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } };
    }

    const authA = await login(stuA.usn);
    const authB = await login(stuB.usn);
    const authC = await login(stuC.usn);
    const authWarden = await login(warden.cid);
    const authOffice = await login(office.cid);

    // === FEE VERIFICATION PREREQUISITE ===
    const feeUnauth = await fetch(`${baseUrl}/api/students/${stuA.prof}/verify-fee`, {
      method: 'PUT',
      headers: authA.headers,
      body: JSON.stringify({ status: 'VERIFIED' }),
    });
    const feeVerifyA = await fetch(`${baseUrl}/api/students/${stuA.prof}/verify-fee`, {
      method: 'PUT',
      headers: authOffice.headers,
      body: JSON.stringify({ status: 'VERIFIED' }),
    });
    const feeVerifyB = await fetch(`${baseUrl}/api/students/${stuB.prof}/verify-fee`, {
      method: 'PUT',
      headers: authOffice.headers,
      body: JSON.stringify({ status: 'VERIFIED' }),
    });

    // === TERMS ACKNOWLEDGEMENT PREREQUISITE ===
    const latestTermsRes = await fetch(`${baseUrl}/api/terms/latest`);
    const latestTerms: any = await latestTermsRes.json();
    const termsVersion = latestTerms?.version || 1;
    const acceptTermsA = await fetch(`${baseUrl}/api/students/${stuA.prof}/accept-terms`, {
      method: 'POST',
      headers: authA.headers,
      body: JSON.stringify({ termsVersion, acknowledged: true }),
    });
    const acceptTermsB = await fetch(`${baseUrl}/api/students/${stuB.prof}/accept-terms`, {
      method: 'POST',
      headers: authB.headers,
      body: JSON.stringify({ termsVersion, acknowledged: true }),
    });

    // === WORKFLOW G: Roommate Coordination ===
    const gCreate = await fetch(`${baseUrl}/api/roommate-groups`, {
      method: 'POST',
      headers: authA.headers,
      body: JSON.stringify({
        cycleId: cycId,
        leaderStudentId: stuA.prof,
        roomId: rm1Id,
        peerPriorityNumbers: [2],
      }),
    });
    const gCreateBody: any = await gCreate.json();
    createdGroupId = gCreateBody?.id || gCreateBody?.groupId || null;

    let gUnauthRespondStatus: number | null = null;
    let gAcceptStatus: number | null = null;
    let gAcceptBody: any = null;
    if (createdGroupId) {
      const gUnauth = await fetch(`${baseUrl}/api/roommate-groups/${createdGroupId}/respond`, {
        method: 'POST',
        headers: authC.headers,
        body: JSON.stringify({ studentProfileId: stuB.prof, accept: true }),
      });
      gUnauthRespondStatus = gUnauth.status;

      const gAccept = await fetch(`${baseUrl}/api/roommate-groups/${createdGroupId}/respond`, {
        method: 'POST',
        headers: authB.headers,
        body: JSON.stringify({ studentProfileId: stuB.prof, accept: true }),
      });
      gAcceptStatus = gAccept.status;
      gAcceptBody = await gAccept.json().catch(() => null);
    }
    const gListA = await fetch(`${baseUrl}/api/roommate-groups/student/${stuA.prof}?cycleId=${cycId}`, { headers: authA.headers });

    // === WORKFLOW H1: Complaints ===
    const cCreate = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: authA.headers,
      body: JSON.stringify({
        type: 'ELECTRICAL',
        building_id: bldId,
        title: `E2E Complaint ${runId}`,
        description: 'Synthetic staging complaint verification',
      }),
    });
    const cCreateBody: any = await cCreate.json();
    const complaintId = cCreateBody?.complaintId || cCreateBody?.id;
    if (complaintId) createdComplaintIds.push(complaintId);

    const cInvalid = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: authA.headers,
      body: JSON.stringify({ category: 'ELECTRICAL' }),
    });

    let cUpdateStatus: number | null = null;
    if (complaintId) {
      const cUpd = await fetch(`${baseUrl}/api/complaints/${complaintId}`, {
        method: 'PUT',
        headers: authWarden.headers,
        body: JSON.stringify({ status: 'RESOLVED', resolutionNotes: 'E2E verified' }),
      });
      cUpdateStatus = cUpd.status;
    }

    // === WORKFLOW H2: Room Changes ===
    const rcCreate = await fetch(`${baseUrl}/api/room-change-requests`, {
      method: 'POST',
      headers: authA.headers,
      body: JSON.stringify({
        cycleId: cycId,
        studentProfileId: stuA.prof,
        targetRoomId: rm2Id,
        reason: `E2E Room Change ${runId}`,
      }),
    });
    const rcCreateBody: any = await rcCreate.json();
    const rcId = rcCreateBody?.requestId || rcCreateBody?.id;
    if (rcId) createdRoomChangeIds.push(rcId);

    let rcRejectStatus: number | null = null;
    if (rcId) {
      const rcRej = await fetch(`${baseUrl}/api/room-change-requests/${rcId}/review`, {
        method: 'PUT',
        headers: authWarden.headers,
        body: JSON.stringify({ decision: 'REJECTED', notes: 'E2E reject check' }),
      });
      rcRejectStatus = rcRej.status;
    }

    // Room-change approval on isolated synthetic inventory
    const rcCreate2 = await fetch(`${baseUrl}/api/room-change-requests`, {
      method: 'POST',
      headers: authA.headers,
      body: JSON.stringify({
        cycleId: cycId,
        studentProfileId: stuA.prof,
        targetRoomId: rm2Id,
        reason: `E2E Room Change Approve ${runId}`,
      }),
    });
    const rcCreate2Body: any = await rcCreate2.json();
    const rc2Id = rcCreate2Body?.requestId || rcCreate2Body?.id;
    if (rc2Id) createdRoomChangeIds.push(rc2Id);
    let rcApproveStatus: number | null = null;
    if (rc2Id) {
      const rcApp = await fetch(`${baseUrl}/api/room-change-requests/${rc2Id}/review`, {
        method: 'PUT',
        headers: authWarden.headers,
        body: JSON.stringify({ decision: 'APPROVED', notes: 'E2E approve check', targetSeatId: seat2A }),
      });
      rcApproveStatus = rcApp.status;
    }

    // === WORKFLOW H3: Mess Menu ===
    const mmUnauth = await fetch(`${baseUrl}/api/mess/menus`, {
      method: 'POST',
      headers: authA.headers,
      body: JSON.stringify({ title: 'Unauthorized Menu', effectiveFrom: '2026-12-06', effectiveTo: '2026-12-12' }),
    });
    const mmInvalid = await fetch(`${baseUrl}/api/mess/menus`, {
      method: 'POST',
      headers: authWarden.headers,
      body: JSON.stringify({}),
    });
    const mmCreate = await fetch(`${baseUrl}/api/mess/menus`, {
      method: 'POST',
      headers: authWarden.headers,
      body: JSON.stringify({
        week_start_date: '2026-12-07',
        week_end_date: '2026-12-13',
        original_filename: `e2e_menu_${runId}.png`,
        content_type: 'image/png',
        description: `E2E Mess Menu ${runId}`,
        image_base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      }),
    });
    const mmCreateBody: any = await mmCreate.json();
    if (mmCreateBody?.id) createdMessMenuIds.push(mmCreateBody.id);
    const mmListStu = await fetch(`${baseUrl}/api/mess/menus`, { headers: authA.headers });

    // === WORKFLOW I: Admin & RBAC ===
    const iUnauth = await fetch(`${baseUrl}/api/executive/overview`);
    const iStuExec = await fetch(`${baseUrl}/api/executive/overview`, { headers: authA.headers });
    const iStuLogs = await fetch(`${baseUrl}/api/executive/logs`, { headers: authA.headers });

    // === WORKFLOW J: Notifications ===
    const jListB = await fetch(`${baseUrl}/api/notifications`, { headers: authB.headers });
    const jListBBody: any = await jListB.json();
    const jMarkRead1 = await fetch(`${baseUrl}/api/notifications/mark-read`, {
      method: 'POST',
      headers: authB.headers,
      body: JSON.stringify({}),
    });
    const jMarkRead2 = await fetch(`${baseUrl}/api/notifications/mark-read`, {
      method: 'POST',
      headers: authB.headers,
      body: JSON.stringify({}),
    });

    // === DB INTEGRITY CHECKS ===
    const dupSeats = (await db.query(
      `SELECT count(*)::int AS cnt FROM (SELECT seat_id FROM allocations WHERE status = 'CURRENT' GROUP BY seat_id HAVING count(*) > 1) t`
    )).rows[0].cnt;
    const dupStudents = (await db.query(
      `SELECT count(*)::int AS cnt FROM (SELECT student_id FROM allocations WHERE status = 'CURRENT' GROUP BY student_id HAVING count(*) > 1) t`
    )).rows[0].cnt;
    const overCap = (await db.query(
      `SELECT count(*)::int AS cnt FROM (
         SELECT r.id FROM rooms r
         JOIN seats s ON s.room_id = r.id
         JOIN allocations a ON a.seat_id = s.id AND a.status = 'CURRENT'
         GROUP BY r.id, r.capacity
         HAVING count(a.id) > r.capacity
       ) t`
    )).rows[0].cnt;
    const migCount = (await db.query(`SELECT count(*)::int AS cnt FROM schema_migrations`)).rows[0].cnt;

    console.log(JSON.stringify({
      runId,
      health: { health: healthRes.status, readyz: readyzRes.status },
      logins: { a: authA.status, b: authB.status, c: authC.status, warden: authWarden.status, wardenMfaEnrolled: authWarden.mfaEnrolled, office: authOffice.status, officeMfaEnrolled: authOffice.mfaEnrolled },
      feeVerification: { unauth: feeUnauth.status, verifyA: feeVerifyA.status, verifyB: feeVerifyB.status },
      termsAcceptance: { latest: latestTermsRes.status, a: acceptTermsA.status, b: acceptTermsB.status },
      workflowG: { create: gCreate.status, createBody: gCreateBody, unauthRespond: gUnauthRespondStatus, accept: gAcceptStatus, acceptBody: gAcceptBody, list: gListA.status },
      workflowH: {
        complaints: { create: cCreate.status, createBody: cCreateBody, invalid: cInvalid.status, update: cUpdateStatus },
        roomChange: { create: rcCreate.status, createBody: rcCreateBody, reject: rcRejectStatus, create2: rcCreate2.status, approve: rcApproveStatus },
        messMenu: { unauth: mmUnauth.status, invalid: mmInvalid.status, create: mmCreate.status, createBody: mmCreateBody, list: mmListStu.status },
      },
      workflowI: { unauthExec: iUnauth.status, studentExec: iStuExec.status, studentLogs: iStuLogs.status },
      workflowJ: {
        list: jListB.status,
        notifCount: Array.isArray(jListBBody?.notifications) ? jListBBody.notifications.length : (Array.isArray(jListBBody) ? jListBBody.length : 0),
        markRead1: jMarkRead1.status,
        markRead2: jMarkRead2.status,
      },
      dbIntegrity: { dupSeats, dupStudents, overCap, migCount },
    }, null, 2));
  } finally {
    // Cleanup only synthetic records created by this run
    try {
      for (const id of createdRoomChangeIds) await db.query(`DELETE FROM room_change_requests WHERE id = $1`, [id]);
      for (const id of createdComplaintIds) await db.query(`DELETE FROM complaints WHERE id = $1`, [id]);
      for (const id of createdMessMenuIds) await db.query(`DELETE FROM mess_menus WHERE id = $1`, [id]);
      if (createdGroupId) {
        await db.query(`DELETE FROM roommate_group_members WHERE group_id = $1`, [createdGroupId]);
        await db.query(`DELETE FROM roommate_groups WHERE id = $1`, [createdGroupId]);
      }
      await db.query(`DELETE FROM notifications WHERE user_id IN ($1, $2, $3, $4, $5)`, [stuA.usr, stuB.usr, stuC.usr, warden.usr, office.usr]);
      await db.query(`DELETE FROM allocations WHERE cycle_id = $1`, [cycId]);
      await db.query(`DELETE FROM terms_acknowledgements WHERE student_id IN ($1, $2, $3)`, [stuA.prof, stuB.prof, stuC.prof]);
      await db.query(`DELETE FROM allocation_cycles WHERE id = $1`, [cycId]);
      await db.query(`DELETE FROM seats WHERE id IN ($1, $2, $3)`, [seat1A, seat1B, seat2A]);
      await db.query(`DELETE FROM rooms WHERE id IN ($1, $2)`, [rm1Id, rm2Id]);
      await db.query(`DELETE FROM floors WHERE id = $1`, [flrId]);
      await db.query(`DELETE FROM buildings WHERE id = $1`, [bldId]);
      await db.query(`DELETE FROM student_profiles WHERE id IN ($1, $2, $3)`, [stuA.prof, stuB.prof, stuC.prof]);
      await db.query(`DELETE FROM user_roles WHERE user_id IN ($1, $2, $3, $4, $5)`, [stuA.usr, stuB.usr, stuC.usr, warden.usr, office.usr]);
      await db.query(`DELETE FROM users WHERE id IN ($1, $2, $3, $4, $5)`, [stuA.usr, stuB.usr, stuC.usr, warden.usr, office.usr]);
    } catch (cleanupErr) {
      console.error('Cleanup warning:', cleanupErr);
    }
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
