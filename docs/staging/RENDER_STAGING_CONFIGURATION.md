# DORMEX — RENDER FREE STAGING CONFIGURATION & OPERATIONAL IMPACT
## Detailed Analysis of 15-Minute Spin-Down, Quotas & Allocation-Turn Dynamics

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — Backend Infrastructure Fact-Check  
**Hosting Model:** Render Free Plan ($0/Month)  
**Version:** 1.2.0 (Phase 3.5 Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Verified Official Render Free Tier Specifications

The following figures reflect official Render documentation for the Free Plan:

| Resource Metric | Verified Official Render Free Allowance | Operational Impact for DORMEX Staging | Evidence Classification |
|---|---|---|---|
| **Monthly Compute Allowance** | **750 instance-hours per workspace per calendar month** | Shared across all free services in the workspace. A single staging backend running continuously consumes ~744h in a 31-day month. | **Verified official provider fact** |
| **Outbound Bandwidth** | **5 GB / month** per workspace | Exceeding 5 GB suspends free services if no card is on file, or bills supplementary charges if a card is attached. | **Verified official provider fact** |
| **Build Pipeline Quota** | **500 build-minutes / month** | Pauses new deployment builds when depleted. | **Verified official provider fact** |
| **Instance Memory & CPU** | **512 MB RAM, 0.1 CPU core** (Shared, throttled) | Adequate for low-volume staging, but memory-tight under parallel student compilation or heavy JSON serialization. | **Verified official provider fact** |
| **Idle Spin-Down** | **Spins down after 15 minutes of zero inbound traffic** | Container shuts down when no inbound HTTP requests arrive for 15m. | **Verified official provider fact** |
| **Cold-Start Latency** | **~50 to 70 seconds** | The first inbound request to a spun-down container initiates container boot. | **Verified official provider fact** |
| **Filesystem Persistence** | **Ephemeral** | Any files written to disk are wiped whenever the container restarts or spins down. | **Verified official provider fact** |

---

## 2. Render Free Billing Mechanics & Outbound Bandwidth Truth

> [!IMPORTANT]
> **Authoritative Billing Reality on Render:**
> - **Outbound Bandwidth Limit:** **5 GB/month** (not 100 GB).
> - **When a Payment Method IS Attached:** Exceeding 5 GB outbound bandwidth results in **automatic supplementary charges** billed to the credit card.
> - **When NO Payment Method is Attached:** Render **suspends** the affected free service for the remainder of the calendar month.
> - **Build-Minute Overages:** When 500 build-minutes are exhausted without a payment method, **new builds are paused**.

### Strict Operational Policy:
1. **Zero Payment Method:** The project owner must **never** add a credit card or payment method to the Render workspace.
2. **Regular Usage Monitoring:** Monitor the 750-hour compute pool, 5 GB bandwidth meter, and 500 build-minute quota directly in the Render dashboard.
3. **No Artificial Keep-Alive Scripts:** Pinging the service every 10 minutes to bypass the 15-minute idle spin-down is strictly prohibited: it exhausts the 750-hour monthly allowance prematurely and wastes outbound bandwidth, resulting in mid-month service suspension.

---

## 3. Reconciled Allocation-Turn & Operational Risk Dynamics

### 3.1 Normal Turn Execution Does NOT Suffer From Idle Spin-Down
- **Inbound Activity Resets Idle Timer:** The student's turn begins when they request or acknowledge the turn via HTTP. This inbound request resets Render's 15-minute idle timer.
- Because the entire turn window is **120 seconds (2 minutes)**, a normal active turn occurs well within the 15-minute idle threshold. **Idle spin-down alone cannot consume 50–70 seconds of an active, communicating student's 120-second turn.**

### 3.2 Real Technical Failure Modes During an Active Turn
1. **Cold Start BEFORE Turn Initiation:** If a student accesses the portal after 15 minutes of site-wide silence, initial page load experiences a 50–70s cold start before the turn begins.
2. **Unexpected Container Restarts:** Free-tier instances run on shared infrastructure and may be restarted or migrated by Render during host maintenance.
3. **Connection Interruption & Client Reconnect:** If a student's cellular or Wi-Fi connection drops, the client cannot communicate seat selection until reconnected.
4. **PostgreSQL Database Reconnection:** Neon Free compute suspends after 5 minutes of idle. If the backend is awake but Neon is cold, the first database query takes ~2–4s to resume.
5. **Server-Sent Events (SSE) Truth:**  
   - Server-Sent Events stream updates *from* the server *to* the client.
   - **Render idle timers track INBOUND HTTP requests.** Purely outbound SSE events from server to client do **not** reliably keep the instance awake.
   - *Classification: **Untested assumption** (The exact keep-alive behavior of SSE streams against Render's idle detection must be verified through actual deployed staging tests before making definitive claims).*
