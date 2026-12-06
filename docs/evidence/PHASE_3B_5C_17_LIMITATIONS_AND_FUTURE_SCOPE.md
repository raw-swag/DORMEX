# Phase 3B.5C.17 — Limitations & Future Scope
- **Wall-Clock Tier Opening**: `1–50: 5:00 PM`, `51–100: 5:15 PM`, `101–150: 5:30 PM` is an operational/manual schedule, not an automated wall-clock scheduler in `src/`.
- **30-Student Coverage**: `s1`–`s3` completed live HTTP workflows in Phase 16; `s4`–`s30` were seeded only.
- **Regression & UI Evidence**: `81/81` files (`738/738` tests) and mobile UI tests are from Phase 14.9.8 (no `src/` or `tests/` changes since).
- **Production Prerequisites**: Production email/OTP provider, TLS `verify-full`, and explicit release-gate sign-off.
