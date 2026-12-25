# Phase 3B.5C.14.9.6 — Mess Menu Results (`gj_1796504120495`)
- `POST /api/mess/menus` (student): **403**
- `POST /api/mess/menus` (invalid payload): **400**
- `POST /api/mess/menus` (`WARDEN` with MFA token): **201** (`menu_1796504135512_jwhqvx`, `week_start_date: 2026-12-06`, `week_end_date: 2026-12-12`, `status: DRAFT`)
- `GET /api/mess/menus` (student): **200**
- **Status**: **PASS**
