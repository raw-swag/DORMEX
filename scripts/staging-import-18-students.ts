/**
 * DORMEX Staging-Only Import: 18 Real 2025 Students (1SI25*)
 *
 * Strictly targets dormex_staging (dormex_staging_runtime_v2).
 * Filters DORMEX_Student_Import_Preparation.xlsx to /^1SI25/i (18 records)
 * and excludes 4SI26*.
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { parseXlsxBuffer } from '../src/student/xlsxParser.js';

const envPath = path.resolve(process.cwd(), '.env.staging.local');
const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

process.env.DORMEX_APP_ENV = 'staging';
process.env.NODE_ENV = 'production';
process.env.EXPECTED_DATABASE_NAME = parsedEnv.EXPECTED_DATABASE_NAME || 'dormex_staging';
process.env.EXPECTED_DATABASE_HOST = parsedEnv.EXPECTED_DATABASE_HOST || '';
process.env.DATABASE_URL = parsedEnv.STAGING_RUNTIME_DATABASE_URL || '';
process.env.JWT_SECRET = parsedEnv.JWT_SECRET || '';
process.env.COOKIE_SECRET = parsedEnv.COOKIE_SECRET || '';
process.env.PG_CONNECTION_TIMEOUT_MS = '30000';

async function main() {
  const { getDatabaseService } = await import('../src/db/index.js');
  const { InstitutionalImportService, extractCandidatesFromCsvText } = await import('../src/student/importService.js');

  const wb = parseXlsxBuffer(fs.readFileSync('DORMEX_Student_Import_Preparation.xlsx'));
  const rawRows = (wb.sheets['Import Preparation'] || []).slice(1).filter((r) => r.some((c) => String(c || '').trim()));
  const filtered = rawRows.filter((r) => /^1SI25/i.test(String(r[0] || '').trim()));

  if (filtered.length !== 18) {
    throw new Error(`Expected exactly 18 1SI25* records, found ${filtered.length}`);
  }

  const db = await getDatabaseService();
  const idRes = await db.query('SELECT current_database() AS db, current_user AS usr');
  if (idRes.rows[0].db !== 'dormex_staging' || idRes.rows[0].usr !== 'dormex_staging_runtime_v2') {
    throw new Error(`Staging identity mismatch: ${JSON.stringify(idRes.rows[0])}`);
  }

  const importService = new InstitutionalImportService(db);
  // Build CSV from the 18 filtered 1SI25* rows (excluding 4SI26*)
  const headers = (wb.sheets['Import Preparation'] || [])[0] || [];
  const csvLines = [
    headers.map((h) => `"${String(h || '').replace(/"/g, '""')}"`).join(','),
    ...filtered.map((row) => row.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')),
  ];
  const csvText = csvLines.join('\n');
  const candidates = extractCandidatesFromCsvText(csvText);

  const officeRes = await db.query(
    `SELECT u.id, u.college_id, u.college_ref_id, ur.scope_type, ur.scope_id
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     WHERE ur.role_id = 'role_hostel_office' AND u.is_active = TRUE
     LIMIT 1`
  );
  if (officeRes.rows.length === 0) {
    throw new Error('No active HOSTEL_OFFICE user found in dormex_staging');
  }
  const actor = {
    id: officeRes.rows[0].id,
    userId: officeRes.rows[0].id,
    role: 'HOSTEL_OFFICE' as const,
    college_id: officeRes.rows[0].college_id,
    college_ref_id: officeRes.rows[0].college_ref_id || 'col_sit_tumakuru',
    scope_type: officeRes.rows[0].scope_type || 'SYSTEM',
    scope_id: officeRes.rows[0].scope_id || 'SYSTEM',
    mfa_level: 'TOTP' as const,
  };

  const preview = await importService.buildImportPreview(
    {
      sourceFilename: 'DORMEX_Student_Import_Preparation_1SI25.csv',
      rows: candidates,
      persistBatch: true,
    },
    actor
  );
  const commitRes = await importService.approveAndImportBatch(
    {
      batchId: preview.batchId,
      sendActivationEmails: false,
    },
    actor
  );

  // Ensure scope_id is linked to profileId for all 18 students so student dashboard routes work
  const usns = filtered.map((r) => String(r[0]).trim().toUpperCase());
  await db.query(
    `UPDATE user_roles ur
     SET scope_id = sp.id
     FROM users u
     JOIN student_profiles sp ON sp.user_id = u.id
     WHERE ur.user_id = u.id
       AND ur.role_id = 'role_student'
       AND ur.scope_id IS NULL
       AND UPPER(u.college_id) = ANY($1)`,
    [usns]
  );

  // Verify all 18 in PostgreSQL
  const verifyRes = await db.query(
    `SELECT count(*)::int AS total_students,
            count(*) FILTER (WHERE EXISTS(SELECT 1 FROM users u WHERE u.id = st.user_id))::int AS with_user,
            count(*) FILTER (WHERE EXISTS(SELECT 1 FROM student_profiles sp WHERE sp.user_id = st.user_id))::int AS with_profile,
            count(*) FILTER (WHERE EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id = st.user_id AND ur.role_id = 'role_student' AND ur.scope_id IS NOT NULL))::int AS with_role_scope
     FROM students st
     WHERE UPPER(st.usn) = ANY($1)`,
    [usns]
  );

  const check4si26 = await db.query(`SELECT count(*)::int AS cnt FROM students WHERE UPPER(usn) LIKE '4SI26%'`);

  console.log(JSON.stringify({
    status: 'IMPORTED',
    database: idRes.rows[0].db,
    user: idRes.rows[0].usr,
    batchId: preview.batchId,
    commitSummary: commitRes,
    verified18: verifyRes.rows[0],
    excluded4SI26CountInDb: check4si26.rows[0].cnt,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
