import crypto from 'crypto';
import { DatabaseService } from '../db/index.js';
import { AuthActor, canAsync } from '../auth/policy.js';
import { EmailService, defaultEmailService, getEmailDeliveryStatus, getEmailOutboxDeliveryMethod } from '../auth/emailService.js';
import { testEmailOutbox } from '../auth/service.js';
import {
  normalizeUsn,
  validateInstitutionalUsn,
  parseInstitutionalUsn,
  generateInstitutionalEmail,
} from './studentModel.js';
import { parseXlsxBuffer, parseCsvText } from './xlsxParser.js';

export type ImportVerificationStatus =
  | 'VALID'
  | 'EXCLUDED'
  | 'MANUAL_REVIEW_REQUIRED'
  | 'DUPLICATE'
  | 'INVALID'
  | 'ALREADY_EXISTS';

export interface RawImportCandidateInput {
  sourceRow?: number;
  usn?: string;
  fullName?: string;
  full_name?: string;
  email?: string;
  departmentCode?: string;
  departmentName?: string;
  academicYear?: number | string | null;
  academic_year?: number | string | null;
  semester?: number | string | null;
  current_semester?: number | string | null;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  phone?: string;
}

export interface ImportManifestEntry {
  sourceRow: number;
  usn: string;
  fullName: string;
  generatedEmail: string;
  department: string;
  departmentCode: string;
  admissionYear: number | null;
  academicYear: number | null;
  academicYearDisplay: string;
  semester: number | null;
  semesterDisplay: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  verificationStatus: ImportVerificationStatus;
  importEligible: boolean;
  assignedPriority: number | null;
  priorityStatus: 'PRIORITY_PENDING';
  validationErrors: string[];
  alreadyExistsInDb: boolean;
}

export interface ImportPreviewReport {
  batchId?: string;
  sourceFilename: string;
  fileSha256?: string;
  summary: {
    totalWorkbookRows: number;
    regular2025Count: number;
    excludedCount: number;
    manualReviewCount: number;
    validCandidateCount: number;
    duplicateCount: number;
    invalidCount: number;
    alreadyExistsCount: number;
    priorityAssignmentRequiredCount: number;
    generatedEmails: Array<{ usn: string; email: string }>;
  };
  manifest: ImportManifestEntry[];
  excludedRecords: ImportManifestEntry[];
  manualReviewRecords: ImportManifestEntry[];
  validCandidates: ImportManifestEntry[];
}

export interface ApproveImportOptions {
  batchId?: string;
  rows?: RawImportCandidateInput[];
  sourceFilename?: string;
  excludedUsns?: string[];
  manualReviewUsns?: Record<string, string>;
  sendActivationEmails?: boolean;
  appBaseUrl?: string;
}

const DEFAULT_EXCLUDED_USNS = new Set(['4SI26CS174']);

function parsePositiveIntOrNull(val: unknown): { value: number | null; display: string } {
  if (val === null || val === undefined) return { value: null, display: 'Pending verification' };
  const s = String(val).trim();
  if (!s) return { value: null, display: 'Pending verification' };
  const num = Number(s);
  if (Number.isInteger(num) && num > 0) {
    return { value: num, display: String(num) };
  }
  return { value: null, display: s };
}

function isSuspiciousFullName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length < 2) {
    return 'MISSING_FULL_NAME: Full name is required';
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed) || /^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(trimmed) || /\d{2}:\d{2}/.test(trimmed)) {
    return 'INVALID_FULL_NAME: Timestamp or date value detected in full name field';
  }
  if (/^\d+$/.test(trimmed)) {
    return 'INVALID_FULL_NAME: Full name cannot be purely numeric';
  }
  return null;
}

export function extractCandidatesFromXlsxBuffer(buffer: Buffer): {
  rows: RawImportCandidateInput[];
  manualReviewMap: Record<string, string>;
  workbookSummary?: Record<string, string>;
} {
  const wb = parseXlsxBuffer(buffer);
  const prepSheetName =
    wb.sheetNames.find((n) => n.toLowerCase().includes('import')) || wb.sheetNames[0];
  if (!prepSheetName) {
    throw new Error('INVALID_WORKBOOK: No worksheets found in workbook');
  }

  const prepRows = wb.sheets[prepSheetName] || [];
  if (prepRows.length < 2) {
    throw new Error('EMPTY_WORKBOOK: Import worksheet contains no student rows');
  }

  const headers = prepRows[0].map((h) => h.trim().toLowerCase());
  const findCol = (aliases: string[]) => {
    const exact = headers.findIndex((h) => aliases.some((a) => h === a));
    if (exact !== -1) return exact;
    return headers.findIndex((h) => aliases.some((a) => h.includes(a)));
  };

  const colUsn = findCol(['usn']);
  const colName = findCol(['full name', 'full_name', 'name']);
  const colEmail = findCol(['generated sit email', 'email']);
  const colDeptCode = findCol(['department code', 'branch', 'dept code']);
  const colDeptName = findCol(['department name', 'department']);
  const colAcYear = findCol(['academic year', 'academic_year']);
  const colSem = findCol(['semester', 'current_semester']);
  const colSourceRow = findCol(['source excel row', 'source_row']);
  const colGender = findCol(['gender']);

  if (colUsn === -1 || colName === -1) {
    throw new Error('INVALID_WORKBOOK_COLUMNS: Missing required USN or Full Name column');
  }

  const rows: RawImportCandidateInput[] = [];
  for (let i = 1; i < prepRows.length; i++) {
    const r = prepRows[i];
    const sourceRowRaw = colSourceRow >= 0 ? parseInt(r[colSourceRow] || '', 10) : NaN;
    rows.push({
      sourceRow: Number.isFinite(sourceRowRaw) ? sourceRowRaw : i + 1,
      usn: r[colUsn] || '',
      fullName: r[colName] || '',
      email: colEmail >= 0 ? r[colEmail] || '' : undefined,
      departmentCode: colDeptCode >= 0 ? r[colDeptCode] || '' : undefined,
      departmentName: colDeptName >= 0 ? r[colDeptName] || '' : undefined,
      academicYear: colAcYear >= 0 ? r[colAcYear] : undefined,
      semester: colSem >= 0 ? r[colSem] : undefined,
      gender:
        colGender >= 0 && r[colGender]
          ? (r[colGender].trim().toUpperCase() as 'MALE' | 'FEMALE' | 'OTHER')
          : undefined,
    });
  }

  const manualReviewMap: Record<string, string> = {};
  const reviewSheetName = wb.sheetNames.find((n) => n.toLowerCase().includes('review'));
  if (reviewSheetName) {
    const revRows = wb.sheets[reviewSheetName] || [];
    if (revRows.length >= 2) {
      const revHeaders = revRows[0].map((h) => h.trim().toLowerCase());
      const rUsnIdx = revHeaders.findIndex((h) => h.includes('usn'));
      const rIssueIdx = revHeaders.findIndex((h) => h.includes('issue') || h.includes('reason'));
      for (let i = 1; i < revRows.length; i++) {
        const rr = revRows[i];
        const flaggedUsn = normalizeUsn(rUsnIdx >= 0 ? rr[rUsnIdx] || '' : '');
        const issue = (rIssueIdx >= 0 ? rr[rIssueIdx] : '') || 'Flagged in Review Required sheet';
        if (flaggedUsn) {
          manualReviewMap[flaggedUsn] = issue.trim();
        }
      }
    }
  }

  const workbookSummary: Record<string, string> = {};
  const summarySheetName = wb.sheetNames.find((n) => n.toLowerCase().includes('summary'));
  if (summarySheetName) {
    for (const sr of wb.sheets[summarySheetName] || []) {
      if (sr[0]) workbookSummary[sr[0].trim()] = (sr[1] || '').trim();
    }
  }

  return { rows, manualReviewMap, workbookSummary };
}

export function extractCandidatesFromCsvText(csvText: string): RawImportCandidateInput[] {
  const matrix = parseCsvText(csvText);
  if (matrix.length < 2) {
    throw new Error('EMPTY_CSV: CSV file contains no student rows');
  }
  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const findCol = (aliases: string[]) => {
    const exact = headers.findIndex((h) => aliases.some((a) => h === a));
    if (exact !== -1) return exact;
    return headers.findIndex((h) => aliases.some((a) => h.includes(a)));
  };

  const colUsn = findCol(['usn']);
  const colName = findCol(['full name', 'full_name', 'name']);
  const colEmail = findCol(['generated sit email', 'email']);
  const colDeptCode = findCol(['department code', 'branch', 'dept code']);
  const colDeptName = findCol(['department name', 'department']);
  const colAcYear = findCol(['academic year', 'academic_year']);
  const colSem = findCol(['semester', 'current_semester']);
  const colGender = findCol(['gender']);

  if (colUsn === -1 || colName === -1) {
    throw new Error('INVALID_CSV_COLUMNS: Missing required USN or Full Name column');
  }

  return matrix.slice(1).map((r, idx) => ({
    sourceRow: idx + 2,
    usn: r[colUsn] || '',
    fullName: r[colName] || '',
    email: colEmail >= 0 ? r[colEmail] || '' : undefined,
    departmentCode: colDeptCode >= 0 ? r[colDeptCode] || '' : undefined,
    departmentName: colDeptName >= 0 ? r[colDeptName] || '' : undefined,
    academicYear: colAcYear >= 0 ? r[colAcYear] : undefined,
    semester: colSem >= 0 ? r[colSem] : undefined,
    gender:
      colGender >= 0 && r[colGender]
        ? (r[colGender].trim().toUpperCase() as 'MALE' | 'FEMALE' | 'OTHER')
        : undefined,
  }));
}

export class InstitutionalImportService {
  private emailService: EmailService;

  constructor(private db: DatabaseService, emailService?: EmailService) {
    this.emailService = emailService || defaultEmailService;
  }

  private async ensureHostelOfficeImportPermission(actor: AuthActor): Promise<void> {
    const allowed = await canAsync(actor, 'student.import', this.db);
    if (!allowed) {
      throw new Error(
        'FORBIDDEN: Only an authorized HOSTEL_OFFICE account may preview, validate, or import institutional student accounts'
      );
    }
  }

  /**
   * Build a machine-readable import manifest and dry-run preview without mutating student records.
   */
  async buildImportPreview(
    params: {
      sourceFilename: string;
      rows?: RawImportCandidateInput[];
      xlsxBuffer?: Buffer;
      csvText?: string;
      excludedUsns?: string[];
      manualReviewUsns?: Record<string, string>;
      persistBatch?: boolean;
    },
    actor: AuthActor
  ): Promise<ImportPreviewReport> {
    await this.ensureHostelOfficeImportPermission(actor);

    let inputRows: RawImportCandidateInput[] = params.rows || [];
    let manualReviewMap: Record<string, string> = {};
    let fileSha256: string | undefined;

    if (params.xlsxBuffer) {
      fileSha256 = crypto.createHash('sha256').update(params.xlsxBuffer).digest('hex');
      const extracted = extractCandidatesFromXlsxBuffer(params.xlsxBuffer);
      inputRows = extracted.rows;
      manualReviewMap = { ...extracted.manualReviewMap };
    } else if (params.csvText) {
      fileSha256 = crypto.createHash('sha256').update(params.csvText, 'utf8').digest('hex');
      inputRows = extractCandidatesFromCsvText(params.csvText);
    }

    if (params.manualReviewUsns) {
      for (const [k, v] of Object.entries(params.manualReviewUsns)) {
        manualReviewMap[normalizeUsn(k)] = v;
      }
    }

    const excludedSet = new Set<string>(DEFAULT_EXCLUDED_USNS);
    if (params.excludedUsns) {
      for (const u of params.excludedUsns) {
        excludedSet.add(normalizeUsn(u));
      }
    }

    // Snapshot existing USNs, user college IDs, aliases, and emails (case-insensitive)
    const [existingStuRes, existingUsrRes, existingAliasRes] = await Promise.all([
      this.db.query(`SELECT LOWER(usn) as l_usn, LOWER(email) as l_email FROM students`),
      this.db.query(`SELECT LOWER(college_id) as l_id, LOWER(email) as l_email FROM users`),
      this.db.query(`SELECT LOWER(alias_usn) as l_alias FROM student_usn_aliases`),
    ]);

    const dbUsns = new Set<string>();
    const dbEmails = new Set<string>();
    for (const r of existingStuRes.rows) {
      if (r.l_usn) dbUsns.add(r.l_usn);
      if (r.l_email) dbEmails.add(r.l_email);
    }
    for (const r of existingUsrRes.rows) {
      if (r.l_id) dbUsns.add(r.l_id);
      if (r.l_email) dbEmails.add(r.l_email);
    }
    for (const r of existingAliasRes.rows) {
      if (r.l_alias) dbUsns.add(r.l_alias);
    }

    const seenUsns = new Set<string>();
    const seenEmails = new Set<string>();
    const manifest: ImportManifestEntry[] = [];

    let regular2025Count = 0;

    for (let idx = 0; idx < inputRows.length; idx++) {
      const row = inputRows[idx];
      const sourceRow = row.sourceRow ?? idx + 2;
      const usn = normalizeUsn(row.usn || '');
      const fullName = (row.fullName ?? row.full_name ?? '').trim();
      const acParsed = parsePositiveIntOrNull(row.academicYear ?? row.academic_year);
      const semParsed = parsePositiveIntOrNull(row.semester ?? row.current_semester);
      const gender: 'MALE' | 'FEMALE' | 'OTHER' =
        row.gender === 'FEMALE' || row.gender === 'OTHER' ? row.gender : 'MALE';

      const errors: string[] = [];
      let parsed: ReturnType<typeof parseInstitutionalUsn> = null;
      let generatedEmail = '';

      if (!usn) {
        errors.push('MISSING_USN: USN is required');
      } else if (!validateInstitutionalUsn(usn)) {
        errors.push(`INVALID_USN_FORMAT: "${usn}" does not match (1SI|4SI)<YY><BRANCH><NNN>`);
      } else {
        try {
          parsed = parseInstitutionalUsn(usn);
          generatedEmail = generateInstitutionalEmail(usn);
        } catch (parseErr: any) {
          errors.push(parseErr?.message || `INVALID_USN: ${usn}`);
        }
      }

      if (parsed && parsed.prefix === '1SI' && parsed.admissionYear === 2025) {
        regular2025Count++;
      }

      if (row.email && generatedEmail && row.email.trim().toLowerCase() !== generatedEmail) {
        errors.push(`EMAIL_MISMATCH: Supplied email "${row.email.trim()}" does not match expected "${generatedEmail}"`);
      }

      const departmentCode = parsed?.branch || (row.departmentCode || '').trim().toUpperCase();
      const department = parsed?.departmentName || (row.departmentName || '').trim();

      const isExcluded = Boolean(usn && (excludedSet.has(usn) || (parsed && parsed.prefix === '4SI' && parsed.admissionYear === 2026)));
      const reviewIssue = usn ? manualReviewMap[usn] : undefined;
      const nameIssue = isSuspiciousFullName(fullName);

      const lowerUsn = usn.toLowerCase();
      const lowerEmail = generatedEmail.toLowerCase();
      const isDuplicateInBatch = Boolean(
        (usn && seenUsns.has(lowerUsn)) || (generatedEmail && seenEmails.has(lowerEmail))
      );
      if (usn && seenUsns.has(lowerUsn)) {
        errors.push(`DUPLICATE_USN_IN_BATCH: Duplicate normalized USN ${usn}`);
      }
      if (generatedEmail && seenEmails.has(lowerEmail)) {
        errors.push(`DUPLICATE_EMAIL_IN_BATCH: Duplicate generated email ${generatedEmail}`);
      }
      if (usn) seenUsns.add(lowerUsn);
      if (generatedEmail) seenEmails.add(lowerEmail);

      const alreadyExistsInDb = Boolean(
        (usn && dbUsns.has(lowerUsn)) || (generatedEmail && dbEmails.has(lowerEmail))
      );

      let verificationStatus: ImportVerificationStatus = 'VALID';
      let importEligible = true;

      if (isExcluded) {
        verificationStatus = 'EXCLUDED';
        importEligible = false;
        errors.push(`EXCLUDED_FROM_COHORT: ${usn} is excluded from this import phase`);
      } else if (reviewIssue) {
        verificationStatus = 'MANUAL_REVIEW_REQUIRED';
        importEligible = false;
        errors.push(`MANUAL_REVIEW_REQUIRED: ${reviewIssue}`);
      } else if (nameIssue) {
        verificationStatus = 'MANUAL_REVIEW_REQUIRED';
        importEligible = false;
        errors.push(nameIssue);
      } else if (isDuplicateInBatch) {
        verificationStatus = 'DUPLICATE';
        importEligible = false;
      } else if (errors.length > 0) {
        verificationStatus = 'INVALID';
        importEligible = false;
      } else if (alreadyExistsInDb) {
        verificationStatus = 'ALREADY_EXISTS';
        importEligible = false;
        errors.push(`ALREADY_EXISTS: Student account for ${usn} already exists`);
      }

      manifest.push({
        sourceRow,
        usn,
        fullName,
        generatedEmail,
        department,
        departmentCode,
        admissionYear: parsed?.admissionYear ?? null,
        academicYear: acParsed.value,
        academicYearDisplay: acParsed.display,
        semester: semParsed.value,
        semesterDisplay: semParsed.display,
        gender,
        verificationStatus,
        importEligible,
        // Never infer priority from workbook row or USN; awaits Hostel Office assignment after verification
        assignedPriority: null,
        priorityStatus: 'PRIORITY_PENDING',
        validationErrors: errors,
        alreadyExistsInDb,
      });
    }

    const excludedRecords = manifest.filter((m) => m.verificationStatus === 'EXCLUDED');
    const manualReviewRecords = manifest.filter((m) => m.verificationStatus === 'MANUAL_REVIEW_REQUIRED');
    const validCandidates = manifest.filter((m) => m.verificationStatus === 'VALID');
    const duplicateRecords = manifest.filter((m) => m.verificationStatus === 'DUPLICATE');
    const invalidRecords = manifest.filter((m) => m.verificationStatus === 'INVALID');
    const alreadyExistsRecords = manifest.filter((m) => m.verificationStatus === 'ALREADY_EXISTS');

    const summary = {
      totalWorkbookRows: manifest.length,
      regular2025Count,
      excludedCount: excludedRecords.length,
      manualReviewCount: manualReviewRecords.length,
      validCandidateCount: validCandidates.length,
      duplicateCount: duplicateRecords.length,
      invalidCount: invalidRecords.length,
      alreadyExistsCount: alreadyExistsRecords.length,
      priorityAssignmentRequiredCount: validCandidates.length,
      generatedEmails: manifest
        .filter((m) => m.generatedEmail)
        .map((m) => ({ usn: m.usn, email: m.generatedEmail })),
    };

    let batchId: string | undefined;
    if (params.persistBatch) {
      batchId = `imp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await this.db.transaction(async (client) => {
        await client.query(
          `INSERT INTO student_import_batches (
            id, source_filename, file_sha256, college_ref_id,
            total_rows, regular_2025_count, excluded_count, review_required_count,
            valid_count, duplicate_count, invalid_count, status, summary_json, uploaded_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PREVIEW', $12, $13)`,
          [
            batchId,
            params.sourceFilename,
            fileSha256 || null,
            actor.college_ref_id || null,
            summary.totalWorkbookRows,
            summary.regular2025Count,
            summary.excludedCount,
            summary.manualReviewCount,
            summary.validCandidateCount,
            summary.duplicateCount,
            summary.invalidCount,
            JSON.stringify(summary),
            actor.id,
          ]
        );

        for (let i = 0; i < manifest.length; i++) {
          const entry = manifest[i];
          await client.query(
            `INSERT INTO student_import_rows (
              id, batch_id, source_row, usn, full_name, generated_email,
              department_code, department_name, admission_year, academic_year, current_semester,
              verification_status, import_eligible, validation_errors
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
            [
              `${batchId}_r${i + 1}`,
              batchId,
              entry.sourceRow,
              entry.usn || null,
              entry.fullName || null,
              entry.generatedEmail || null,
              entry.departmentCode || null,
              entry.department || null,
              entry.admissionYear,
              entry.academicYear,
              entry.semester,
              entry.verificationStatus,
              entry.importEligible,
              entry.validationErrors.length > 0 ? entry.validationErrors.join('; ') : null,
            ]
          );
        }

        const audId = `aud_imp_prev_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await client.query(
          `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
           VALUES ($1, $2, 'STUDENT_IMPORT_PREVIEWED', 'IMPORT_BATCH', $3, $4)`,
          [
            audId,
            actor.id,
            batchId,
            `Previewed ${params.sourceFilename}: ${summary.totalWorkbookRows} rows, ${summary.validCandidateCount} valid, ${summary.excludedCount} excluded, ${summary.manualReviewCount} review required`,
          ]
        );
      });
    }

    return {
      batchId,
      sourceFilename: params.sourceFilename,
      fileSha256,
      summary,
      manifest,
      excludedRecords,
      manualReviewRecords,
      validCandidates,
    };
  }

  /**
   * Approve and transactionally create student accounts for validated candidates in an idempotent batch.
   * Creates PENDING_ACTIVATION accounts with cryptographically random single-use activation tokens (hash stored only).
   * Optionally dispatches activation emails through the configured provider and logs delivery outcomes.
   */
  async approveAndImportBatch(
    options: ApproveImportOptions,
    actor: AuthActor
  ): Promise<{
    batchId: string;
    status: string;
    importedCount: number;
    skippedExistingCount: number;
    excludedCount: number;
    manualReviewCount: number;
    importedStudents: Array<{ usn: string; email: string; userId: string; profileId: string }>;
    emailDelivery: {
      attempted: number;
      sent: number;
      failed: number;
      unavailable: number;
      provider: string | null;
      status: 'NOT_ATTEMPTED' | 'SENT' | 'PARTIAL' | 'UNAVAILABLE' | 'FAILED';
      results: Array<{ usn: string; email: string; status: 'SENT' | 'FAILED' | 'UNAVAILABLE' | 'SKIPPED'; provider?: string; error?: string }>;
    };
  }> {
    await this.ensureHostelOfficeImportPermission(actor);

    let sourceFilename = options.sourceFilename || 'manual_batch.json';
    let rowsToEvaluate: RawImportCandidateInput[] = options.rows || [];
    let batchManualReviewMap: Record<string, string> = options.manualReviewUsns || {};

    if (options.batchId && rowsToEvaluate.length === 0) {
      const batchRes = await this.db.query(`SELECT * FROM student_import_batches WHERE id = $1`, [options.batchId]);
      if (batchRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Import batch not found');
      }
      sourceFilename = batchRes.rows[0].source_filename;
      const savedRowsRes = await this.db.query(
        `SELECT * FROM student_import_rows WHERE batch_id = $1 ORDER BY source_row ASC`,
        [options.batchId]
      );
      rowsToEvaluate = savedRowsRes.rows.map((r: any) => {
        if (r.verification_status === 'MANUAL_REVIEW_REQUIRED' && r.usn) {
          batchManualReviewMap[normalizeUsn(r.usn)] = r.validation_errors || 'Flagged for manual review';
        }
        return {
          sourceRow: r.source_row,
          usn: r.usn,
          fullName: r.full_name,
          email: r.generated_email,
          departmentCode: r.department_code,
          departmentName: r.department_name,
          academicYear: r.academic_year,
          semester: r.current_semester,
        };
      });
    }

    if (rowsToEvaluate.length === 0) {
      throw new Error('EMPTY_IMPORT: No candidate rows supplied or found in batch');
    }

    // Re-run full validation authoritatively on server before transaction
    const preview = await this.buildImportPreview(
      {
        sourceFilename,
        rows: rowsToEvaluate,
        excludedUsns: options.excludedUsns,
        manualReviewUsns: batchManualReviewMap,
        persistBatch: false,
      },
      actor
    );

    const activeBatchId = options.batchId || `imp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const issuedTokensForDelivery: Array<{
      usn: string;
      email: string;
      fullName: string;
      userId: string;
      rawToken: string;
      expiresAt: Date;
    }> = [];
    const importedStudents: Array<{ usn: string; email: string; userId: string; profileId: string }> = [];

    const txSummary = await this.db.transaction(async (client) => {
      // Ensure batch row exists
      const existingBatch = await client.query(`SELECT id FROM student_import_batches WHERE id = $1`, [activeBatchId]);
      if (existingBatch.rows.length === 0) {
        await client.query(
          `INSERT INTO student_import_batches (
            id, source_filename, college_ref_id,
            total_rows, regular_2025_count, excluded_count, review_required_count,
            valid_count, duplicate_count, invalid_count, status, summary_json, uploaded_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'APPROVED', $11, $12)`,
          [
            activeBatchId,
            sourceFilename,
            actor.college_ref_id || null,
            preview.summary.totalWorkbookRows,
            preview.summary.regular2025Count,
            preview.summary.excludedCount,
            preview.summary.manualReviewCount,
            preview.summary.validCandidateCount,
            preview.summary.duplicateCount,
            preview.summary.invalidCount,
            JSON.stringify(preview.summary),
            actor.id,
          ]
        );
      }

      const roleRes = await client.query(`SELECT id FROM roles WHERE name = 'STUDENT'`);
      const roleId = roleRes.rows[0]?.id || 'role_student';

      let importedCount = 0;
      let skippedExistingCount = preview.summary.alreadyExistsCount;

      for (const candidate of preview.validCandidates) {
        const lowerUsn = candidate.usn.toLowerCase();
        const lowerEmail = candidate.generatedEmail.toLowerCase();

        // Concurrency-safe case-insensitive duplicate guard inside transaction
        const dupRes = await client.query(
          `SELECT 1 FROM students WHERE LOWER(usn) = $1 OR LOWER(email) = $2
           UNION ALL
           SELECT 1 FROM users WHERE LOWER(college_id) = $1 OR LOWER(email) = $2
           UNION ALL
           SELECT 1 FROM student_usn_aliases WHERE LOWER(alias_usn) = $1
           LIMIT 1`,
          [lowerUsn, lowerEmail]
        );
        if (dupRes.rows.length > 0) {
          skippedExistingCount++;
          continue;
        }

        const userId = `usr_${lowerUsn}`;
        const profileId = `prof_${lowerUsn}`;
        const lockedSentinel = `LOCKED_ACTIVATION_PENDING$${crypto.randomBytes(32).toString('hex')}`;
        const admissionYear = candidate.admissionYear || 2025;
        const academicYear = candidate.academicYear ?? 1;
        const semester = candidate.semester ?? 1;

        await client.query(
          `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id, must_change_password)
           VALUES ($1, $2, $3, $4, $5, FALSE, $6, FALSE)`,
          [userId, candidate.usn, lowerEmail, candidate.fullName, lockedSentinel, actor.college_ref_id || null]
        );

        await client.query(
          `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
           VALUES ($1, $2, $3, 'STUDENT', NULL)
           ON CONFLICT (id) DO NOTHING`,
          [`ur_${userId}`, userId, roleId]
        );

        await client.query(
          `INSERT INTO students (
            usn, user_id, full_name, email, admission_year, branch, academic_year, current_semester,
            gender, account_status, eligibility_status, onboarding_status, college_ref_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING_ACTIVATION', 'PENDING', 'INCOMPLETE', $10)`,
          [
            candidate.usn,
            userId,
            candidate.fullName,
            lowerEmail,
            admissionYear,
            candidate.departmentCode,
            academicYear,
            semester,
            candidate.gender,
            actor.college_ref_id || null,
          ]
        );

        await client.query(
          `INSERT INTO student_profiles (
            id, user_id, college_id, full_name, admission_batch_year, academic_year,
            department, gender, quota_category, eligibility_status, fee_status,
            profile_submitted, profile_status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'GENERAL', 'PENDING', 'UNPAID', FALSE, 'INCOMPLETE')`,
          [
            profileId,
            userId,
            candidate.usn,
            candidate.fullName,
            String(admissionYear),
            academicYear,
            candidate.departmentCode,
            candidate.gender,
          ]
        );

        // Cryptographically secure random single-use activation token (hash stored only)
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const tokenId = `act_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

        await client.query(
          `INSERT INTO password_reset_tokens (id, user_id, token_hash, purpose, expires_at, requested_ip)
           VALUES ($1, $2, $3, 'ACTIVATION', $4, 'HOSTEL_OFFICE_IMPORT')`,
          [tokenId, userId, tokenHash, expiresAt.toISOString()]
        );

        await client.query(
          `UPDATE student_import_rows
           SET verification_status = 'IMPORTED', imported_user_id = $1
           WHERE batch_id = $2 AND LOWER(usn) = $3`,
          [userId, activeBatchId, lowerUsn]
        );

        importedCount++;
        importedStudents.push({ usn: candidate.usn, email: lowerEmail, userId, profileId });
        issuedTokensForDelivery.push({
          usn: candidate.usn,
          email: lowerEmail,
          fullName: candidate.fullName,
          userId,
          rawToken,
          expiresAt,
        });
      }

      const finalStatus = importedCount === 0 && skippedExistingCount > 0 ? 'COMPLETED' : 'COMPLETED';
      await client.query(
        `UPDATE student_import_batches
         SET status = $1,
             imported_count = COALESCE(imported_count, 0) + $2,
             skipped_existing_count = $3,
             approved_by = $4,
             approved_at = CURRENT_TIMESTAMP
         WHERE id = $5`,
        [finalStatus, importedCount, skippedExistingCount, actor.id, activeBatchId]
      );

      const audId = `aud_imp_app_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'STUDENT_IMPORT_APPROVED', 'IMPORT_BATCH', $3, $4)`,
        [
          audId,
          actor.id,
          activeBatchId,
          `Approved import batch ${sourceFilename}: created ${importedCount} pending-activation accounts, skipped ${skippedExistingCount} existing`,
        ]
      );

      return { importedCount, skippedExistingCount, finalStatus };
    });

    const emailResults: Array<{ usn: string; email: string; status: 'SENT' | 'FAILED' | 'UNAVAILABLE' | 'SKIPPED'; provider?: string; error?: string }> = [];
    let sentCount = 0;
    let failedCount = 0;

    if (options.sendActivationEmails) {
      const baseUrl = (options.appBaseUrl || process.env.FRONTEND_ORIGIN || 'https://dormex-sit.vercel.app').replace(/\/+$/, '');
      for (const item of issuedTokensForDelivery) {
        const activationUrl = `${baseUrl}/?mode=activate&token=${encodeURIComponent(item.rawToken)}`;
        const delivery = await this.emailService.sendAccountActivationEmail(
          item.email,
          activationUrl,
          item.fullName,
          item.usn
        );

        if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
          testEmailOutbox.record({
            to: item.email,
            subject: `Activate your DORMEX SIT account (${item.usn})`,
            token: item.rawToken,
            expiresAt: item.expiresAt,
            deliveryMethod: getEmailOutboxDeliveryMethod(delivery.provider),
            provider: delivery.provider,
            dispatchedAt: new Date(),
            purpose: 'ACTIVATION',
          });
        }

        const logId = `eml_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const status = getEmailDeliveryStatus(delivery);
        await this.db.query(
          `INSERT INTO email_delivery_logs (
            id, recipient_user_id, recipient_email, student_usn, purpose,
            provider, status, provider_message_id, error_message, import_batch_id, sent_by
          ) VALUES ($1, $2, $3, $4, 'ACCOUNT_ACTIVATION', $5, $6, $7, $8, $9, $10)`,
          [
            logId,
            item.userId,
            item.email,
            item.usn,
            delivery.provider,
            status === 'UNAVAILABLE' ? 'FAILED' : status,
            delivery.messageId || null,
            delivery.error || null,
            activeBatchId,
            actor.id,
          ]
        );

        if (delivery.success) {
          sentCount++;
          emailResults.push({ usn: item.usn, email: item.email, status: 'SENT', provider: delivery.provider });
        } else {
          failedCount++;
          emailResults.push({ usn: item.usn, email: item.email, status, provider: delivery.provider, error: delivery.error });
        }
      }
    }

    return {
      batchId: activeBatchId,
      status: txSummary.finalStatus,
      importedCount: txSummary.importedCount,
      skippedExistingCount: txSummary.skippedExistingCount,
      excludedCount: preview.summary.excludedCount,
      manualReviewCount: preview.summary.manualReviewCount,
      importedStudents,
      emailDelivery: {
        attempted: options.sendActivationEmails ? issuedTokensForDelivery.length : 0,
        sent: sentCount,
        failed: failedCount,
        unavailable: emailResults.filter((result) => result.status === 'UNAVAILABLE').length,
        provider: options.sendActivationEmails ? this.emailService.getActiveProviderName() : null,
        status: !options.sendActivationEmails || issuedTokensForDelivery.length === 0
          ? 'NOT_ATTEMPTED'
          : sentCount === issuedTokensForDelivery.length
            ? 'SENT'
            : sentCount > 0
              ? 'PARTIAL'
              : emailResults.some((result) => result.status === 'UNAVAILABLE') ? 'UNAVAILABLE' : 'FAILED',
        results: emailResults,
      },
    };
  }

  /**
   * Issue a fresh single-use activation token and dispatch activation email for a pending student.
   */
  async resendActivationEmail(
    usnInput: string,
    actor: AuthActor,
    appBaseUrl?: string
  ): Promise<{
    usn: string;
    email: string;
    sent: boolean;
    provider: string;
    status: 'SENT' | 'FAILED' | 'UNAVAILABLE';
    error?: string;
    expiresAt: Date;
  }> {
    await this.ensureHostelOfficeImportPermission(actor);
    const usn = normalizeUsn(usnInput);
    if (!usn) {
      throw new Error('INVALID_USN: USN is required');
    }

    const userRes = await this.db.query(
      `SELECT u.id, u.college_id, u.email, u.full_name, u.is_active, u.activated_at, u.password_hash, st.account_status
       FROM users u
       LEFT JOIN students st ON u.id = st.user_id
       WHERE LOWER(u.college_id) = $1`,
      [usn.toLowerCase()]
    );
    if (userRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Student account not found');
    }
    const user = userRes.rows[0];
    if (user.is_active === true && user.activated_at) {
      throw new Error('ALREADY_ACTIVATED: Student account is already activated');
    }
    if (user.password_hash?.startsWith('RETIRED_') || user.account_status === 'DEACTIVATED' || user.account_status === 'SUSPENDED') {
      throw new Error('ACCOUNT_DEACTIVATED: Retired or suspended accounts cannot receive activation links');
    }
    if (!user.email) {
      throw new Error('EMAIL_MISSING: Student institutional email is missing');
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const tokenId = `act_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP
         WHERE user_id = $1 AND purpose = 'ACTIVATION' AND used_at IS NULL`,
        [user.id]
      );
      await client.query(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, purpose, expires_at, requested_ip)
         VALUES ($1, $2, $3, 'ACTIVATION', $4, 'HOSTEL_OFFICE_REQUEST')`,
        [tokenId, user.id, tokenHash, expiresAt.toISOString()]
      );
      const audId = `aud_act_res_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'ACTIVATION_EMAIL_REQUESTED', 'USER', $3, $4)`,
        [audId, actor.id, user.id, `Hostel Office requested an activation email for ${user.college_id}`]
      );
    });

    const baseUrl = (appBaseUrl || process.env.FRONTEND_ORIGIN || 'https://dormex-sit.vercel.app').replace(/\/+$/, '');
    const activationUrl = `${baseUrl}/?mode=activate&token=${encodeURIComponent(rawToken)}`;
    const delivery = await this.emailService.sendAccountActivationEmail(
      user.email,
      activationUrl,
      user.full_name,
      user.college_id
    );

    if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
      testEmailOutbox.record({
        to: user.email,
        subject: `Activate your DORMEX SIT account (${user.college_id})`,
        token: rawToken,
        expiresAt,
        deliveryMethod: getEmailOutboxDeliveryMethod(delivery.provider),
        provider: delivery.provider,
        dispatchedAt: new Date(),
        purpose: 'ACTIVATION',
      });
    }

    const logId = `eml_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO email_delivery_logs (
        id, recipient_user_id, recipient_email, student_usn, purpose,
        provider, status, provider_message_id, error_message, sent_by
      ) VALUES ($1, $2, $3, $4, 'ACCOUNT_ACTIVATION', $5, $6, $7, $8, $9)`,
      [
        logId,
        user.id,
        user.email,
        user.college_id,
        delivery.provider,
        getEmailDeliveryStatus(delivery) === 'UNAVAILABLE' ? 'FAILED' : getEmailDeliveryStatus(delivery),
        delivery.messageId || null,
        delivery.error || null,
        actor.id,
      ]
    );

    return {
      usn: user.college_id,
      email: user.email,
      sent: delivery.success,
      provider: delivery.provider,
      status: getEmailDeliveryStatus(delivery),
      error: delivery.error,
      expiresAt,
    };
  }

  /**
   * Retrieve Hostel Office import batch history, activation status, and recent email delivery logs.
   */
  async getImportAndDeliveryStatus(actor: AuthActor): Promise<{
    batches: any[];
    emailLogs: any[];
    activationStatus: any[];
    auditRecords: any[];
  }> {
    await this.ensureHostelOfficeImportPermission(actor);

    const [batchesRes, emailLogsRes, activationRes, auditRes] = await Promise.all([
      this.db.query(
        `SELECT b.*, u.full_name as uploaded_by_name, au.full_name as approved_by_name
         FROM student_import_batches b
         LEFT JOIN users u ON b.uploaded_by = u.id
         LEFT JOIN users au ON b.approved_by = au.id
         ORDER BY b.created_at DESC
         LIMIT 25`
      ),
      this.db.query(
        `SELECT * FROM email_delivery_logs ORDER BY created_at DESC LIMIT 100`
      ),
      this.db.query(
        `SELECT st.usn, st.full_name, st.email, st.account_status, st.eligibility_status, st.onboarding_status,
                u.is_active, u.activated_at
         FROM students st
         JOIN users u ON st.user_id = u.id
         ORDER BY st.created_at DESC
         LIMIT 200`
      ),
      this.db.query(
        `SELECT al.*, u.college_id as actor_college_id, u.full_name as actor_name
         FROM audit_logs al
         LEFT JOIN users u ON al.actor_id = u.id
         WHERE al.action LIKE 'STUDENT_%' OR al.action LIKE 'ACTIVATION_%'
         ORDER BY al.created_at DESC
         LIMIT 100`
      ),
    ]);

    return {
      batches: batchesRes.rows,
      emailLogs: emailLogsRes.rows,
      activationStatus: activationRes.rows,
      auditRecords: auditRes.rows,
    };
  }
}
