import { DatabaseService } from '../db/index.js';
import { AuthActor, can } from '../auth/policy.js';

/**
 * Institutional USN pattern:
 * - Prefix: '1SI' (Regular admission) or '4SI' (Lateral entry / Temporary polytechnic quota)
 * - 2-digit admission year (e.g. 25, 26)
 * - 2-letter branch / department code (e.g. CS, IM, IS, EC, EE, ME, CV, AI)
 * - 3-digit sequence roll number (e.g. 001, 174, 217)
 *
 * Examples: 1SI25CS217, 1SI26CS217, 4SI26CS174
 */
export const INSTITUTIONAL_USN_REGEX = /^(1SI|4SI)(\d{2})([A-Z]{2})(\d{3})$/i;

/**
 * Centralized SIT Tumakuru Department Dictionary
 * Strictly maps 2-letter branch code to formal academic department name.
 * Unknown codes are never guessed or defaulted.
 */
export const SIT_DEPARTMENT_MAP: Record<string, string> = {
  CS: 'Computer Science and Engineering',
  IM: 'Industrial Engineering and Management',
  IS: 'Information Science and Engineering',
  EC: 'Electronics and Communication Engineering',
  EE: 'Electrical and Electronics Engineering',
  ME: 'Mechanical Engineering',
  CV: 'Civil Engineering',
  AI: 'Artificial Intelligence and Data Science',
  BT: 'Biotechnology',
  CH: 'Chemical Engineering',
  TE: 'Telecommunication Engineering',
};

/**
 * Normalizes USN to uppercase and validates institutional pattern.
 */
export function normalizeUsn(usn: string): string {
  if (!usn || typeof usn !== 'string') return '';
  return usn.trim().toUpperCase();
}

/**
 * Validates whether a given USN matches institutional syntax (1SI or 4SI).
 */
export function validateInstitutionalUsn(usn: string): boolean {
  if (!usn || typeof usn !== 'string') return false;
  return INSTITUTIONAL_USN_REGEX.test(usn.trim());
}

/**
 * Parses USN components (prefix, admission year, branch code, roll number sequence).
 */
export function parseInstitutionalUsn(usn: string): {
  prefix: '1SI' | '4SI';
  admissionYear: number;
  branch: string;
  departmentName: string;
  sequence: number;
} | null {
  const clean = normalizeUsn(usn);
  const match = clean.match(INSTITUTIONAL_USN_REGEX);
  if (!match) return null;

  const prefix = match[1].toUpperCase() as '1SI' | '4SI';
  const admissionYear = 2000 + parseInt(match[2], 10);
  const branch = match[3].toUpperCase();
  const sequence = parseInt(match[4], 10);
  const departmentName = getDepartmentName(branch);

  return {
    prefix,
    admissionYear,
    branch,
    departmentName,
    sequence,
  };
}

/**
 * Look up official SIT department name.
 * Throws or returns undefined for unknown codes (no silent default).
 */
export function getDepartmentName(branchCode: string): string {
  const code = (branchCode || '').trim().toUpperCase();
  if (!SIT_DEPARTMENT_MAP[code]) {
    throw new Error(`UNKNOWN_DEPARTMENT_CODE: Department code "${code}" is not registered in the SIT institutional structure`);
  }
  return SIT_DEPARTMENT_MAP[code];
}

/**
 * Generates official institutional SIT student email address:
 * lowercase(normalized_USN) + "@sit.ac.in"
 *
 * Example: 1SI25CS217 -> 1si25cs217@sit.ac.in
 */
export function generateInstitutionalEmail(usn: string): string {
  const clean = normalizeUsn(usn);
  if (!validateInstitutionalUsn(clean)) {
    throw new Error(`INVALID_USN_FOR_EMAIL: Cannot generate institutional email from invalid USN "${usn}"`);
  }
  return `${clean.toLowerCase()}@sit.ac.in`;
}

export interface StudentRecord {
  usn: string;
  user_id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  admission_year: number;
  branch: string;
  academic_year: number;
  current_semester: number;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  account_status: 'ACTIVE' | 'DEACTIVATED' | 'SUSPENDED';
  eligibility_status: 'PENDING' | 'ELIGIBLE' | 'INELIGIBLE' | 'FEE_PENDING';
  onboarding_status?: 'INCOMPLETE' | 'SUBMITTED' | 'COMPLETE';
  previous_usn?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface StudentYearPriorityRecord {
  id: string;
  student_usn: string;
  academic_year: number;
  building_id?: string | null;
  semester?: number | null;
  assigned_priority: number;
  priority_source: 'AUTOMATIC_FEE' | 'MANUAL' | 'OVERRIDE';
  override_reason?: string | null;
  assigned_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface BuildingEligibilityPolicy {
  id: string;
  building_id: string;
  academic_year?: number | null;
  admission_year?: number | null;
  branch?: string | null;
  gender?: string | null;
  quota_category?: string | null;
  student_usn?: string | null;
  policy_type: 'GRANT' | 'RESTRICTION';
  reason: string;
  issued_by?: string | null;
  is_active: boolean;
  effective_from?: string | null;
  effective_until?: string | null;
  created_at?: string;
}

export interface StudentImportRow {
  usn: string;
  full_name: string;
  email?: string;
  phone?: string;
  admission_year?: number;
  branch?: string;
  academic_year?: number;
  current_semester?: number;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
}

export interface StudentImportResult {
  total_processed: number;
  inserted: number;
  updated: number;
  rejected: Array<{ usn: string; reason: string }>;
  report_timestamp: string;
}

export interface MandatoryOnboardingData {
  student_phone: string;
  date_of_birth: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  parent_name: string;
  parent_relationship: string;
  parent_phone: string;
  permanent_address: string;
  city: string;
  state: string;
  pincode: string;
  local_guardian_name?: string;
  local_guardian_relationship?: string;
  local_guardian_phone?: string;
  local_guardian_address?: string;
}
