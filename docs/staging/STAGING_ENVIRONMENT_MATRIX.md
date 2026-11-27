# DORMEX — STAGING ENVIRONMENT MATRIX
## Physical Isolation & Resource Mapping

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — System Topology & Isolation Audit  
**Version:** 1.1.0 (Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Environment Comparison Matrix

| Property | Development | Isolated Staging Environment (Target Specification) | Live Production Environment (Existing) |
|---|---|---|---|
| **Purpose** | Local authoring & unit tests | Rehearsal, load verification, Auth V2 pilot | Live institutional student room allocation |
| **Frontend URL** | `http://127.0.0.1:5173` | Proposed: `https://dormex-staging.vercel.app` *(NOT VERIFIED)* | `https://dormex.vercel.app` *(VERIFIED)* |
| **Backend URL** | `http://127.0.0.1:3000` | Proposed: `https://dormex-api-staging.onrender.com` *(NOT VERIFIED)* | `https://dormex-api-s4qq.onrender.com` *(VERIFIED)* |
| **Database Host** | In-Memory `pg-mem` / Local PG | Neon Singapore (`dormex_staging`) *(NOT VERIFIED - Unprovisioned)* | Neon Singapore (`ep-restless-dream-b3frepsh-pooler`) *(VERIFIED)* |
| **Database Credentials** | Dev credentials / ephemeral | Dedicated `dormex_staging_user` *(Pending creation)* | Dedicated production user |
| **Current Shared Compute Risk** | None | **HIGH RISK**: Currently only one Neon database (`neondb`) exists in the repository environment. Both staging and dev point to the same compute. | Neon compute endpoint is shared unless an isolated database/branch is created. |
| **Data Population** | 30 synthetic demo students (`DEMO-*`) | 50 isolated synthetic pilot students (`1SI25TS001`–`050`) | Real SIT student population only (Zero `DEMO-*`) |
| **Email Delivery** | In-Memory `TestEmailProvider` (no mail) | Resend API (strictly authorized test mailboxes) | Resend / Institutional SIT SMTP Relay |
| **Target Mailboxes** | None (logged in outbox memory) | `dormex-test-*@sit.ac.in` test inboxes only *(Pending DNS/key)* | Verified SIT student email addresses (`@sit.ac.in`) |
| **MFA Office Policy** | Configurable (`TOTP_OR_EMAIL_OTP`) | Configurable (`TOTP_OR_EMAIL_OTP`) | `TOTP_OR_EMAIL_OTP` (Awaiting sign-off for mandatory) |
| **Warden / Admin Policy**| `MANDATORY_TOTP` | `MANDATORY_TOTP` | `MANDATORY_TOTP` |
| **Session Cookies** | `Secure: false`, `SameSite: Lax` | `Secure: true`, `SameSite: Lax`, `HttpOnly` | `Secure: true`, `SameSite: Lax`, `HttpOnly` |

---

## 2. Neon Database Isolation Audit & Findings

### 2.1 Project Identity & Connection Strings
- **Neon Host:** `ep-restless-dream-b3frepsh-pooler.c-4.ap-southeast-1.aws.neon.tech` (Singapore region).
- **Current Database Name:** `neondb` (Default database).
- **Isolation Finding:** The repository currently configures a single connection string pointing to `neondb`. **A separate physical database or branch named `dormex_staging` does not yet exist on the Neon project.**
- **Accidental Collision Risk:** **CRITICAL**. If staging migrations or pilot data seeds are run against the current connection string, they will execute against `neondb`.
- **Mandatory Isolation Requirement:**
  Before executing Migration 059 or seeding staging data, an operator must explicitly create a separate database `dormex_staging` (or isolated Neon branch `staging`) via the Neon Console.

### 2.2 Strict Database Isolation Invariants
1. **Physical Segregation:**
   - Production database name: `dormex` (or production branch).
   - Staging database name: `dormex_staging` (isolated branch or DB).
   - The two databases must share **zero tables, zero sequences, and zero connection pools**.
2. **Safety Guard:**
   - `tests/staging_postgresql_concurrency.test.ts` enforces that connection strings must contain `staging` in host or path.
3. **Synthetic Student USN Formatting:**
   - Synthetic pilot students use test branch prefixes and numbers (`1SI25TS001` through `1SI25TS050`) where `TS` = Test Student, ensuring immediate distinctness from active institutional students.
