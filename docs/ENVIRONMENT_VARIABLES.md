# DORMEX — Environment Variables & Configuration Matrix

This document provides the canonical specification of all configuration and secret parameters required across environments (Local Development, Staging, and Production), their scopes, and hosting provider assignments.

---

## 1. Environment Variable Matrix

| Variable Name | Required In | Target Environment / Host | Exposure Scope | Description & Constraints | Safe Fallback / Default |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Production & Staging | **Render** (Web Service) | **Server-Only (Private)** | Full PostgreSQL connection string (`postgresql://<user>:<password>@<host>:<port>/<dbname>`). Must never be exposed to client. | None (Server terminates if missing in prod) |
| `JWT_SECRET` | Production & Staging | **Render** (Web Service) | **Server-Only (Private)** | Cryptographic secret key used to sign and verify Fastify JWTs. Minimum 32 characters in production. | In `development`/`test` defaults to dummy key if unset. |
| `COOKIE_SECRET` | Production & Staging | **Render** (Web Service) | **Server-Only (Private)** | Cryptographic signing secret for signed HttpOnly session cookies. Minimum 32 characters. | In `development`/`test` defaults to dummy key if unset. |
| `PORT` | All | **Render** & Local | **Server-Only (Private)** | Port on which Fastify listens. In Render, automatically injected as `10000`. | `3000` |
| `HOST` | All | **Render** & Local | **Server-Only (Private)** | Network interface binding. Must be `0.0.0.0` in containerized environments (Render). | `0.0.0.0` |
| `NODE_ENV` | All | **Render**, **Vercel**, Local | **System Runtime** | Defines runtime execution mode (`production`, `staging`, `development`, `test`). | `development` |
| `DORMEX_APP_ENV` | All | **Render** (Web Service) | **Server-Only (Private)** | Application environment identifier (`production`, `staging`, `development`). Guard against demo seeders running in production. | `development` |
| `CORS_ALLOWED_ORIGINS` | Optional | **Render** (Web Service) | **Server-Only (Private)** | Comma-separated extra origins. Production defaults already include `https://dormex-sit.vercel.app`; do not use `*`. | Environment-specific defaults |
| `EMAIL_PROVIDER` | Production | **Render** (Web Service) | **Server-Only (Private)** | Explicit hosted provider selection: `smtp` or `resend`. | No hosted provider fallback |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Production for SMTP | **Render** (Web Service) | **Server-Only (Private)** | SMTP connection and authentication. Runtime reads `SMTP_PASS`, not `SMTP_PASSWORD`. | None |
| `SMTP_SECURE` | Production for SMTP | **Render** (Web Service) | **Server-Only (Private)** | Implicit TLS toggle; usually false with port 587, true with port 465. | `false` |
| `SMTP_FROM_EMAIL` | Production for SMTP | **Render** (Web Service) | **Server-Only (Private)** | Preferred verified sender. `SMTP_FROM` remains a compatibility fallback, then `SMTP_USER`. | `SMTP_USER` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Production for Resend | **Render** (Web Service) | **Server-Only (Private)** | Resend credentials and verified sender. `EMAIL_FROM` configures Resend, not explicit SMTP. | None |
| `VITE_APP_ENV` | Production & Staging | **Vercel** (Build Environment) | **Public Build Flag** | Required build-time environment identity (`production` or `staging`). Contains no secret. | None |
| `SUPER_ADMIN_EMAIL` | Optional (CLI) | Local / Ops Admin | **Server-Only (Private)** | Used by `scripts/bootstrap-super-admin.ts` to provision initial super admin. | `superadmin@dormex.internal` |

---

## 2. Platform Configuration Guide

### A. Render (Backend Web Service)
In the Render Dashboard (`Dashboard -> dormex-api -> Environment`):
1. **`DATABASE_URL`**: Set to the internal connection string of `dormex_db` (`postgres://dormex_db_user:...@dpg-...:5432/dormex_db`).
2. **`JWT_SECRET`**: Set to a cryptographically random 64-character hex string (e.g., generated with `openssl rand -hex 32`).
3. **`COOKIE_SECRET`**: Set to a cryptographically random 64-character hex string.
4. **`NODE_ENV`**: `production`
5. **`DORMEX_APP_ENV`**: `production`
6. **`PORT`**: Render injects this automatically.
7. **SMTP**: For institutional SMTP, set `EMAIL_PROVIDER=smtp` and the SMTP variables above. Never put these credentials in Vercel.

### B. Vercel (Frontend Static SPA)
In the Vercel Project Settings (`Settings -> Environment Variables`):
- **NO PRIVATE SECRETS SHOULD BE ADDED TO VERCEL.**
- `VITE_APP_ENV=production` is required for the production build. `vercel.json` routes `/api/*`, `/health`, and `/readyz` through the same `/api/proxy` function; `api/proxy.ts` selects the backend by Vercel environment. Do not hardcode a backend URL in the rewrite configuration.
- Because requests are rewritten by Vercel edge nodes:
  1. The browser talks directly to `/api/...` on the Vercel domain (same-origin).
  2. Cookies set by the backend (`HttpOnly`, `SameSite=lax`) are cleanly accepted by the browser without cross-domain third-party cookie restrictions.
  3. No backend endpoints or credentials need to be baked into client-side JS bundles.

---

## 3. Local Development Template (`.env.example`)

A sanitized `.env.example` file is tracked at the root:

```ini
# DORMEX Local Environment Configuration Template
# DO NOT COMMIT REAL CREDENTIALS TO VERSION CONTROL

NODE_ENV=development
DORMEX_APP_ENV=development
PORT=3000
HOST=0.0.0.0

# Database Connection (Local Docker or PostgreSQL)
DATABASE_URL=postgresql://dormex:dormex@localhost:5432/dormex_dev

# Cryptographic Secrets (Minimum 32 characters in production)
JWT_SECRET=local_development_jwt_secret_min_32_chars_long!!
COOKIE_SECRET=local_development_cookie_secret_min_32_chars!

# CORS / Origin Settings
CORS_ORIGIN=http://localhost:5173
```
