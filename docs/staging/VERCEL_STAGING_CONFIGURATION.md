# DORMEX — VERCEL HOBBY FREE STAGING CONFIGURATION
## Non-Commercial Terms, Data Privacy & Cloudflare Pages Candidate Alternative

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — Frontend Infrastructure & Legal Fact-Check  
**Hosting Model:** Vercel Hobby Free Plan ($0/Month)  
**Version:** 1.2.0 (Phase 3.5 Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Vercel Hobby Terms & Data Protection Audit

The Vercel Hobby plan provides edge hosting for single-page applications at zero cost, subject to specific platform legal terms:

### 1.1 Non-Commercial / Personal Use Restriction
- **Platform Clause:** Vercel Hobby explicitly restricts usage to personal or non-commercial projects.
- **No Educational Exception:** The current official Vercel terms **do not establish an explicit educational exception** for institutional university administration.
- **Institutional Status:** **UNVERIFIED**. Institutional eligibility under Vercel Hobby is unverified and requires project-owner and institutional legal confirmation before deployment.

### 1.2 Content Provisions & Model-Training Scrutiny
- **Data Handling:** Under Vercel Hobby terms, submitted content and telemetry may be used for platform improvements and AI model training, subject to available account opt-out settings.
- **Synthetic Data Invariant:** Using synthetic student records (`1SI25TS001` through `1SI25TS050`) mitigates PII privacy leaks, but **synthetic data does not itself establish compliance with the plan's personal/non-commercial use restrictions.** Real student records are strictly barred until privacy and terms reviews are complete.

---

## 2. Cloudflare Pages Candidate Alternative Evaluation

Cloudflare Pages Free is evaluated as a potential alternative if Vercel Hobby is determined to be non-compliant with SIT's institutional requirements:

| Cloudflare Pages Free Metric | Allowance & Quotas | Operational Relevance for DORMEX | Evidence Classification |
|---|---|---|---|
| **Static Asset Hosting** | **Unlimited bandwidth & requests** | Completely free static CDN delivery for the Vite React bundle. | **Verified official provider fact** |
| **Build Quota** | **500 builds / month** | Ample for staging updates. | **Verified official provider fact** |
| **Concurrent Builds** | **1 concurrent build** | Sufficient for staging. | **Verified official provider fact** |
| **Deployment Retention** | Unlimited previews & deployments | Rollback to prior deployment hashes supported. | **Verified official provider fact** |
| **Workers / Pages Functions** | 100,000 requests / day (Free tier) | Cloudflare Pages Free allows static asset delivery without limits. If Pages Functions (edge proxy) are proposed to route `/api/*`, the 100k requests/day limit applies. | **Verified official provider fact** |
| **Terms of Service** | Review required | While Cloudflare Free does not restrict non-commercial use as narrowly as Vercel Hobby, applicable Cloudflare terms must still be formally reviewed for institutional student-management compliance. | **Untested assumption / Review required** |
| **Status** | **CANDIDATE ALTERNATIVE** | Retained as a candidate alternative; NOT an approved replacement until reviewed. | **Proposed architecture** |

---

## 3. Configuration & Cross-Call Prevention (`vercel.staging.json`)

To prevent the staging UI from communicating with the production backend, `vercel.staging.json` explicitly targets the staging backend:

```json
{
  "version": 2,
  "rewrites": [
    {
      "source": "/api/(.*)",
      "destination": "https://dormex-api-staging.onrender.com/api/$1"
    },
    {
      "source": "/health",
      "destination": "https://dormex-api-staging.onrender.com/health"
    },
    {
      "source": "/readyz",
      "destination": "https://dormex-api-staging.onrender.com/readyz"
    },
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ],
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "X-XSS-Protection", "value": "1; mode=block" },
        { "key": "Strict-Transport-Security", "value": "max-age=31536000; includeSubDomains; preload" }
      ]
    }
  ]
}
```
