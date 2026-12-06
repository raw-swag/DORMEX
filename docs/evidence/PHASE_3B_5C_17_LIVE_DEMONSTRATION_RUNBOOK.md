# DORMEX — Live Demonstration Runbook

1. **Environment**: `dormex_staging` (`dormex_staging_runtime_v2`, PostgreSQL 18.7, `.env.staging.local`).
2. **Startup & Health**: Start server (`npm run start:dev` or `node dist/server.js`) and client (`npm run dev:client`); verify `GET /health` (`200`) and `GET /readyz` (`200`).
3. **Provisioning**: Because Phase 16 synthetic data was cleaned up, run an isolated demo seed/script (e.g., `scripts/staging-demo-rehearsal-16.ts` without cleanup, or dedicated demo accounts) before the live presentation.
4. **Sequence**: `HOSTEL_OFFICE` (`EMAIL_OTP` MFA) verifies fee → Student accepts terms → Allocation & roommate acceptance → `WARDEN` (`EMAIL_OTP` MFA) resolves complaint & uploads mess menu → Student views notifications → Admin dashboard.
5. **Fallback**: If Neon staging network is unavailable, run local `pg-mem` / `npm run test:serial` evidence walkthrough.
