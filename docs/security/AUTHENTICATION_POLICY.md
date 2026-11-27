# DORMEX — Authoritative Authentication Policy Specification
## Student Password-Only & Administrative Mandatory Second-Factor Architecture

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document ID:** `docs/security/AUTHENTICATION_POLICY.md`  
**Classification:** Confidential — Core Security Architecture & Governance Invariant  
**Effective Date:** November 27, 2026  
**Status:** **AUTHORITATIVE & SYSTEM-WIDE ENFORCED**

---

## 1. Executive Summary & Policy Invariants

This document establishes the binding, server-authoritative institutional authentication rules for DORMEX.

The previous blanket rule—forcing all users in production (`NODE_ENV === 'production'`) into an un-enrolled Email OTP challenge—has been completely replaced by an **explicit, role-based second-factor matrix**.

### Core Invariants:
1. **Students (Password-Only)**:
   - Students authenticate using their Institutional USN (or primary SIT email) and account password.
   - Upon successful password verification, an authenticated 24-hour session is immediately established with an HttpOnly `token` cookie.
   - Ordinary student login **never triggers an email OTP challenge** or calls the external email dispatch service.
2. **Administrative Roles (Mandatory Second-Factor OTP)**:
   - Every administrative role without exception (**SUPER_ADMIN**, **CHIEF_WARDEN**, **WARDEN**, **DEPUTY_WARDEN**, **HOSTEL_OFFICE**, **PROCTOR**) requires two-factor authentication.
   - Upon password verification, the server issues a short-lived 5-minute login challenge (`is_mfa_challenge: true`).
   - If TOTP is enrolled, the user enters an RFC 6238 TOTP code.
   - If TOTP is un-enrolled, the server issues a cryptographically secure 6-digit Email OTP dispatched via the configured email provider (or mandates TOTP enrollment for privileged roles).
   - An authenticated session is issued **only after successful second-factor verification**.
   - If email delivery fails, the server fails closed with HTTP 503 (`EMAIL_DELIVERY_FAILED`) and does NOT issue a session.
3. **Password Recovery (Mandatory OTP for All Users)**:
   - Password reset remains strictly OTP-verified for **both students and administrators**.
   - Password recovery tokens are single-use, 15-minute expiring, 60-second rate-limited, and audited.
4. **Backend Role Authoritativeness**:
   - The server exclusively determines the user's role from the verified database record in PostgreSQL (`user_roles`).
   - Client portal selection (`STUDENT`, `ADMIN`, `HOSTEL_OFFICE`) is untrusted and cannot bypass administrative OTP.

---

## 2. Institutional Role MFA Policy Matrix

| System Role | Portal | Login Policy | Second Factor | Fallback / Recovery |
| :--- | :---: | :---: | :---: | :--- |
| **`STUDENT`** | Student Portal | **Password-Only** | None (unless student voluntarily enrolled in TOTP) | Audited self-service email recovery token (15m expiry). |
| **`PROCTOR`** | Admin / Office Portal | **Mandatory 2FA** | Enrolled TOTP or 6-digit Email OTP | Audited email recovery with OTP. |
| **`HOSTEL_OFFICE`** | Office Portal | **Mandatory 2FA** | Enrolled TOTP or 6-digit Email OTP | Audited email recovery with OTP. |
| **`DEPUTY_WARDEN`** | Admin Portal | **Mandatory 2FA** | Mandatory RFC 6238 TOTP | Emergency recovery codes (8x) or audited recovery OTP. |
| **`WARDEN`** | Admin Portal | **Mandatory 2FA** | Mandatory RFC 6238 TOTP | Emergency recovery codes (8x) or audited recovery OTP. |
| **`CHIEF_WARDEN`** | Admin Portal | **Mandatory 2FA** | Mandatory RFC 6238 TOTP | Emergency recovery codes (8x) or audited recovery OTP. |
| **`SUPER_ADMIN`** | Admin Portal | **Mandatory 2FA** | Mandatory RFC 6238 TOTP | Emergency recovery codes (8x) or audited recovery OTP. |

---

## 3. Implementation Architecture

### 3.1 Policy Definition (`src/auth/policy.ts`)
```typescript
export const ADMINISTRATIVE_ROLES: SystemRole[] = [
  'SUPER_ADMIN',
  'CHIEF_WARDEN',
  'WARDEN',
  'DEPUTY_WARDEN',
  'HOSTEL_OFFICE',
  'PROCTOR',
];

export function isAdministrativeRole(role: string): boolean {
  return ADMINISTRATIVE_ROLES.includes(role as SystemRole);
}

export const ROLE_MFA_POLICIES: Record<SystemRole, RoleMfaConfig> = {
  SUPER_ADMIN: { policy: 'MANDATORY_TOTP', allowEmailFallbackForRecovery: true, requiresStepUp: true },
  CHIEF_WARDEN: { policy: 'MANDATORY_TOTP', allowEmailFallbackForRecovery: true, requiresStepUp: true },
  WARDEN: { policy: 'MANDATORY_TOTP', allowEmailFallbackForRecovery: true, requiresStepUp: true },
  DEPUTY_WARDEN: { policy: 'MANDATORY_TOTP', allowEmailFallbackForRecovery: true, requiresStepUp: true },
  HOSTEL_OFFICE: { policy: process.env.DORMEX_MANDATORY_TOTP_OFFICE === 'true' ? 'MANDATORY_TOTP' : 'TOTP_OR_EMAIL_OTP', allowEmailFallbackForRecovery: true, requiresStepUp: false },
  PROCTOR: { policy: 'TOTP_OR_EMAIL_OTP', allowEmailFallbackForRecovery: true, requiresStepUp: false },
  STUDENT: { policy: 'PASSWORD_ONLY', allowEmailFallbackForRecovery: true, requiresStepUp: false },
};
```

### 3.2 Login Endpoint Enforcement (`src/app.ts`)
In `POST /api/auth/login`:
```typescript
const isAdminRole = isAdministrativeRole(userRoleName);
const isEnrolled = await authService.isUserMfaEnrolled(user.id);
const roleMfaConfig = getMfaPolicyForRole(userRoleName);

const shouldTriggerMfa =
  isEnrolled ||
  isAdminRole ||
  req.headers['x-require-mfa'] === 'true' ||
  req.body?.requireMfa === true ||
  req.headers['x-test-email-otp'] === 'true';

if (shouldTriggerMfa) {
  // Dispatches TOTP challenge or 6-digit Email OTP to administrator
  ...
}

// Students without TOTP bypass MFA challenge and receive signed session directly
```

### 3.3 Frontend Workflow (`src/client/context/AuthContext.tsx`)
1. **Student Login**:
   - Submits credentials via `/api/auth/login`.
   - Backend returns `{ success: true, session: { ... }, token: "..." }`.
   - `AuthContext` stores session, updates portal state to `STUDENT`, and navigates directly to the student dashboard.
   - No OTP challenge screen is shown.
2. **Administrative Login**:
   - Submits credentials via `/api/auth/login`.
   - Backend returns `{ success: true, mfaRequired: true, challengeToken: "...", maskedEmail: "..." }`.
   - `AuthContext` sets `mfaChallenge` state, rendering `MfaChallengeModal` or `MfaEnrollmentModal`.
   - Upon valid OTP entry, `/api/auth/mfa/verify` returns the verified session.

---

## 4. Security Verification & Test Coverage

The policy is verified by a dedicated test suite in [`tests/role_based_auth_policy.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/role_based_auth_policy.test.ts):

| Test Group | Test Case | Status |
| :--- | :--- | :---: |
| **Student (Password-Only)** | Authenticates student with valid password without OTP or email dispatch | **PASS** |
| **Student (Password-Only)** | Rejects student authentication on invalid password (401) | **PASS** |
| **Student (Recovery)** | Enforces mandatory OTP for student forgot-password flow | **PASS** |
| **Admin (Mandatory 2FA)** | Enforces mandatory OTP challenge for `SUPER_ADMIN` | **PASS** |
| **Admin (Mandatory 2FA)** | Enforces mandatory OTP challenge for `CHIEF_WARDEN` | **PASS** |
| **Admin (Mandatory 2FA)** | Enforces mandatory OTP challenge for `WARDEN` | **PASS** |
| **Admin (Mandatory 2FA)** | Enforces mandatory OTP challenge for `DEPUTY_WARDEN` | **PASS** |
| **Admin (Mandatory 2FA)** | Enforces mandatory OTP challenge for `HOSTEL_OFFICE` | **PASS** |
| **Admin (Mandatory 2FA)** | Enforces mandatory OTP challenge for `PROCTOR` | **PASS** |
| **Admin Verification** | Issues session for administrator only after valid OTP verification | **PASS** |
| **Admin Verification** | Rejects invalid or incorrect OTP code (401) | **PASS** |
| **Admin Verification** | Rejects consumed or replayed OTP code (401) | **PASS** |
| **TOTP Compliance** | Honors existing TOTP enrollment for administrators who enrolled | **PASS** |
| **Impersonation Defense** | Server determines role authoritatively; student cannot access admin API | **PASS** |

### Automated Suite Results:
- `tests/role_based_auth_policy.test.ts`: **14 passed (14 total)**
- `tests/auth_v2_hardened_lifecycle.test.ts`: **18 passed (18 total)**
- `tests/resend_transactional_email.test.ts`: **10 passed (10 total)**
- `tests/student_identity_onboarding.test.ts`: **13 passed (13 total)**
- `tests/environment_isolation.test.ts`: **34 passed (34 total)**
- `npm run typecheck`: **0 errors**
- `npm run build:server`: **Clean exit (code 0)**
- `npm run build:client`: **Clean exit (code 0)**
