# Phase 3B.5C.14.1 — Cross-Workflow Evidence (`dormex_staging`)

- Eligibility approval (`PUT /api/students/:id/eligibility`) -> Fee verification (`PUT /api/students/:id/verify-fee`) -> Valid-session turn enforcement (`POST /api/booking-sessions/:id/confirm-seat` -> `403 NOT_YOUR_TURN`) all verified on `dormex_staging`.
