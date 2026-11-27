# DORMEX — ZERO-COST STAGING PROVISIONING DECISION & OPERATOR RUNBOOK
## Authoritative Architecture Sign-Off, 3-Tier Email Acceptance & Operational Risk Register

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — System Architecture & Institutional Decision  
**Milestone:** Phase 3.5 Zero-Cost Provider Fact-Check & Risk Correction  
**Recurring Budget:** Strictly $0.00/Month  
**Version:** 1.2.0 (Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Zero-Cost Architectural Decisions

| Architecture Component | Free Provider Selection | Technical & Legal Justification | Evidence Classification |
|---|---|---|---|
| **Database Isolation** | **Option B: Dedicated Neon Free Project (`dormex-staging-db`)** | 100 projects allowed on free plan. Dedicated compute, 1 GB storage per project, 20 GB account cap, 100 CU-hours/mo, 6-hour instant restore window, segregated connection endpoints. | **Verified official provider fact** |
| **Backend Runtime** | **Render Free Web Service (`dormex-api-staging`)** | 750 free instance-hours/month, 5 GB outbound bandwidth/month, 500 build-minutes/month, 512 MB RAM, 0.1 CPU in Singapore (`ap-southeast-1`). Accepts 15-min idle spin-down. Zero payment method attached. | **Verified official provider fact** |
| **Frontend Runtime** | **Vercel Hobby Tier (`dormex-staging.vercel.app`)** | Free edge CDN hosting. Hobby terms permit personal/non-commercial use (no explicit educational exception). Synthetic data only. (Cloudflare Pages as candidate alternative). | **Proposed architecture / Institutional review required** |
| **Email Delivery** | **Resend Free Tier (`onboarding@resend.dev`)** | 100 emails/day tier restricted to owner's inbox. No domain purchase required. | **Verified official provider fact** |
| **Domain & Certificates** | **Provider Free Subdomains** | Uses `*.vercel.app` and `*.onrender.com` with automated TLS. Zero domain registration expenditure. | **Verified official provider fact** |

---

## 2. 3-Tier Resend Email Acceptance Test Structure

To maintain strict truth in advertising and avoid conflating simulations with live delivery, email testing is categorized into three distinct, non-overlapping acceptance tiers:

```
+---------------------------------------------------------------------------------------------------+
| Category A: Unit & In-Memory Integration Tests                                                    |
|  - Provider: TestEmailProvider (src/auth/emailService.ts)                                         |
|  - Nature: In-memory test outbox logging; zero network calls.                                     |
|  - Acceptance Scope: Verifies code generation, 5-minute TTL, hashing, cooldown, attempt limits.   |
|  - Evidence Classification: Verified repository configuration                                     |
+---------------------------------------------------------------------------------------------------+
                                                  |
                                                  v
+---------------------------------------------------------------------------------------------------+
| Category B: Resend Simulated Delivery & Bounce Tests                                              |
|  - Provider: Resend HTTP API using official test addresses (e.g. delivered@resend.dev,            |
|    bounced@resend.dev, complained@resend.dev).                                                    |
|  - Nature: Real HTTP communication with Resend API; confirms API key authentication, JSON parsing,|
|    and 503 error handling on delivery failure. Zero actual mailbox reception.                     |
|  - Evidence Classification: Verified official provider fact                                       |
+---------------------------------------------------------------------------------------------------+
                                                  |
                                                  v
+---------------------------------------------------------------------------------------------------+
| Category C: Actual Email OTP Acceptance Test (Live Inbox Delivery)                                |
|  - Provider: Resend HTTP API delivering from onboarding@resend.dev.                               |
|  - Recipient: Real owner-approved test inbox (account owner's registered email).                  |
|  - Nature: Physical email receipt in inbox, code extraction, and successful portal login.          |
|  - Boundary: Does NOT prove delivery to @sit.ac.in student addresses until domain is verified.    |
|  - Evidence Classification: Untested assumption (Requires owner-approved execution)               |
+---------------------------------------------------------------------------------------------------+
```

> [!NOTE]
> Testing Category A or B does **not** constitute proof of Category C. Category C requires explicit owner sign-off.

---

## 3. Demonstration vs. Real 50-Student Pilot Decision

### 3.1 Demonstration Readiness Assessment
- **Status:** **The free-tier architecture is a candidate for demonstration. Actual demonstration readiness remains unverified until deployment, health checks, authentication, database connectivity, waiting-room, allocation, and recovery smoke tests have passed on the deployed staging instance.**
- *Pre-Warming Requirement:* The service must be accessed 2 minutes prior to an interactive demonstration to clear container and database idle sleep.

### 3.2 Real 50-Student Live Pilot Decision
- **Status:** **STRICTLY NOT APPROVED.**
- **Rationale:** The free hosting stack **must not be declared reliable for the real allocation event** without appropriate performance, recovery, and concurrency evidence. The shared 0.1 CPU core, 512 MB memory constraint, 5 GB outbound bandwidth cap, 15-minute idle spin-down, 5-minute database sleep, and lack of commercial SLA create unacceptable risks of dropped connections, unfair turn timeouts, and service suspension during official student allocation.

---

## 4. Consolidated Operational Risk Register

Every claim is categorized using the authoritative risk taxonomy:
- **[A] Verified official provider fact**
- **[B] Verified repository configuration**
- **[C] Proposed architecture**
- **[D] Untested assumption**
- **[E] Owner approval required**

| Risk ID | Risk Description | Evidence Source | Likelihood | Impact | Concrete Mitigation | Risk Classification |
|---|---|---|---|---|---|---|
| **RSK-01** | **Unexpected Render Charges upon Quota Overage** | Official Render Terms (Exceeding 5 GB outbound bandwidth incurs charges if payment method attached; suspends service if no card attached) | Low | High | **Strict Policy:** Never attach a payment method to Render. Service auto-suspends on overage instead of billing. | **[A] Verified provider fact / [E] Owner approval required** |
| **RSK-02** | **Initial 50–70s Cold Start on First Portal Visit** | Official Render Docs (50–70s container boot after 15m idle) | High | Medium | Pre-warm service before testing. Note: Turn timer resets upon inbound turn-start request. | **[A] Verified provider fact / [E] Owner approval required** |
| **RSK-03** | **Data Loss Due to 6-Hour Neon Restore Window** | Official Neon Docs (Free plan PITR strictly 6 hours) | Medium | High | Documented manual operator `pg_dump` taken prior to every migration or test cycle. | **[A] Verified provider fact / [B] Verified repo config** |
| **RSK-04** | **Vercel Hobby Terms Violation for Institutional Data** | Official Vercel Terms (Personal/non-commercial use only; no explicit educational exception) | Medium | High | **Strict Data Boundary:** Only synthetic student records permitted on Vercel Hobby. Evaluate Cloudflare Pages as free alternative. | **[A] Verified provider fact / [E] Owner approval required** |
| **RSK-05** | **Email Delivery Failure to Real Student Inboxes** | Official Resend Docs (Domain unverified on sit.ac.in; sends blocked) | High | High | Use `onboarding@resend.dev` to owner's inbox for Category C test; in-memory provider for 50-student rehearsal. | **[A] Verified provider fact / [E] Owner approval required** |
| **RSK-06** | **Render 750 Compute-Hour & 500 Build-Min Exhaustion** | Official Render Docs (750h pooled per workspace per month; builds paused at 500m) | Medium | High | Run only 1 staging service; zero artificial keep-alive pings. Monitor monthly meters in dashboard. | **[A] Verified provider fact / [B] Verified repo config** |
| **RSK-07** | **SSE Stream Keep-Alive Behavior Unverified** | Fastify SSE implementation & Render reverse proxy docs | Medium | Medium | Server-to-client SSE events do not reliably reset inbound idle timers. Verify behavior in deployed staging tests. | **[D] Untested assumption** |
| **RSK-08** | **Database Storage Footprint Exceeding Cap** | Neon Docs (1 GB/project, 20 GB account cap) | Low | Medium | Measure physical database footprint with `SELECT pg_database_size()` after deployment (estimated ~15 MB). | **[D] Untested assumption** |

---

## 5. Exact Approvals Required From the Project Owner

```text
[ ] 1. ZERO-COST DIRECTIVE CONFIRMATION: Confirm strict $0/month budget; no payment method will be entered on Render, Neon, Vercel, or Resend.
[ ] 2. RENDER FREE ACCEPTANCE: Acknowledge that the free backend spins down after 15m, takes ~60s to boot on initial visit, and has a 5 GB/month bandwidth limit without keep-alive scripts.
[ ] 3. NEON FREE PROJECT: Authorize creating a separate free project "dormex-staging-db" (1 GB storage, 20 GB account cap, 100 CU-hrs, 6h restore window) on Neon.
[ ] 4. VERCEL HOBBY DATA RESTRICTION & TERMS: Acknowledge Vercel Hobby personal/non-commercial terms; confirm that ONLY synthetic student records (1SI25TS001–050) will be used.
[ ] 5. RESEND TEST INBOX SIGN-OFF: Authorize designating the project owner's verified email for Category C live OTP delivery testing.
```
