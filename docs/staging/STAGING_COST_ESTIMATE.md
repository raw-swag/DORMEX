# DORMEX — ZERO-COST STAGING COST ESTIMATE & BILLING PROTECTION
## Strict $0/Month Infrastructure Budget, Quota Enforcement & Provider Truth

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — Financial Policy & Billing Safety  
**Policy Directive:** Permanent Zero-Cost Infrastructure ($0/Month Fixed Budget)  
**Version:** 1.2.0 (Phase 3.5 Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Zero-Cost Architecture Overview

DORMEX's staging environment operates **exclusively within permanently free tiers**. No paid subscriptions, paid add-ons, paid domains, or credit card authorizations are permitted.

| Provider | Service Role | Plan Tier | Monthly Cost (USD) | Included Usage Quotas | Hard Limit / Over-Quota Behavior | Classification |
|---|---|---|---|---|---|---|
| **Vercel** | Frontend Edge SPA | **Hobby Tier** | **$0.00** | 100 GB bandwidth/month, unlimited edge deployments. Subdomain: `dormex-staging.vercel.app`. | Bandwidth throttled or blocked if 100 GB exceeded. Zero charges. | **Verified official provider fact** |
| **Render** | Backend Fastify Web Service | **Render Free Tier** | **$0.00** | • **750 instance-hours/month** per workspace<br>• **5 GB/month outbound bandwidth**<br>• **500 build-minutes/month**<br>• 512 MB RAM, 0.1 shared CPU | • **Without payment method:** Affected free services suspended upon exceeding 5 GB bandwidth or 750 hours. New builds paused upon exceeding 500 build-minutes.<br>• **With payment method:** Supplementary charges billed automatically. | **Verified official provider fact** |
| **Neon** | PostgreSQL Database | **Neon Free Tier** | **$0.00** | • Up to 100 projects<br>• 1 GB storage per project<br>• **20 GB total storage account-wide cap**<br>• 100 CU-hours/project/month<br>• Up to 10 branches/project<br>• **6-hour instant restore window** | Auto-suspends after 5 min idle. Read/write operations locked if storage exceeded. Zero charges. | **Verified official provider fact** |
| **Resend** | Email Delivery | **Resend Free Tier** | **$0.00** | 100 emails/day, 3,000 emails/month. Sends from `onboarding@resend.dev` to account owner only. | HTTP 429 when daily cap met. Zero charges. | **Verified official provider fact** |
| **DNS / SSL** | Routing & Certificates | **Provider Subdomains + Automated TLS** | **$0.00** | Free subdomains provided by Vercel & Render. Automated Let's Encrypt certificates. | Included free permanently. Zero domain purchase. | **Verified official provider fact** |
| **Total Monthly Recurring Cost** | — | — | **$0.00 / month** | — | **Guaranteed $0.00/month recurring cost.** | **Verified official provider fact** |

---

## 2. Comprehensive Free-Tier Limitations & Operational Risks

### 2.1 Render Free Tier: Bandwidth, Build Minutes & Spin-Down Truth
- **Bandwidth Quota:** **5 GB / month** included outbound bandwidth per workspace (Hobby workspace).  
  *Correction Notice: The previously claimed 100 GB figure was incorrect. The actual limit is strictly 5 GB/month.*
- **Billing Mechanics on Over-Quota:**
  - **With Payment Method Attached:** Exceeding 5 GB outbound bandwidth results in **automatic supplementary billing**.
  - **Without Payment Method Attached:** Render **suspends** the affected free service for the remainder of the calendar month.
- **Build Pipeline Quotas:** 500 build-minutes/month. Without a payment method or when spend limits are reached, **new builds are paused** until the next calendar month.
- **15-Minute Inactivity Spin-Down:** Container terminates after 15 minutes of zero inbound HTTP traffic.
- **50–70 Second Cold-Start Latency:** First inbound request to a spun-down container waits ~60s for initialization.

### 2.2 Neon Free Tier: Storage Caps & 6-Hour Instant Restore
- **Per-Project Storage:** 1 GB PostgreSQL storage per project.
- **Account-Wide Storage Cap:** **20 GB total storage allowance across all projects**.  
  *Correction Notice: Having up to 100 projects does NOT grant 100 GB of storage. Total combined account storage across all projects cannot exceed 20 GB.*
- **Estimated Database Footprint:** The base DORMEX relational schema and 50 synthetic test students are estimated at ~15 MB.  
  *Classification: **Untested assumption** (Estimated footprint must be formally measured with `SELECT pg_database_size('dormex_staging')` after deployment).*
- **Point-in-Time Restore (PITR):** Strictly a **6-hour instant restore window** (not 24 hours). State can be rewound to any second within the past 6 hours.

### 2.3 Resend Free Tier: Delivery Boundaries
- **Daily Cap:** 100 emails per 24-hour rolling window.
- **Sender Truth:** Delivery from `auth@dormex.sit.ac.in` is physically rejected with HTTP 403 until college IT verifies DNS records (SPF/DKIM) on `sit.ac.in`. Outbound sends on the free tier without custom domain verification are restricted to `onboarding@resend.dev` directed strictly to the account owner's single verified email.

---

## 3. Strict Billing Protection Runbook

To guarantee that the project owner **never incurs unexpected charges**:

1. **Strict Zero-Payment-Method Policy:**
   - The project owner must **never** add a credit card or payment method to the Render, Neon, Vercel, or Resend accounts.
   - Without a payment method, providers hard-suspend services upon quota exhaustion instead of billing overages.
2. **Bandwidth & Build Monitoring:**
   - Regularly monitor Render outbound bandwidth (5 GB limit) and build minutes (500 limit) in the Render Dashboard.
3. **No Artificial Keep-Alive Scripts:**
   - Automated cron pings to evade Render's 15-minute idle sleep are strictly prohibited: they exhaust the 750-hour monthly allowance and consume unnecessary outbound bandwidth, causing mid-month service suspension.
