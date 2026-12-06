# DORMEX — SIT Tumkur BVB Block Demonstration Script (15–20 Minutes)

1. **Introduction (2m)**: Institutional hostel allocation problem & PostgreSQL-authoritative architecture.
2. **Student Onboarding & Fee Verification (3m)**: `HOSTEL_OFFICE` (`EMAIL_OTP` MFA) verifies student fee (`PUT /api/students/:id/verify-fee` → `200`); student accepts Hostel Room Responsibility Agreement (`POST /api/students/:id/accept-terms` → `200`).
3. **Priority Queue & Seat Allocation (4m)**: Show strict priority ordering (`1–50`, `51–100`, `101–150` manual tier schedule) and concurrent seat protection (`200` vs `409 SEAT_UNAVAILABLE`).
4. **Roommate Coordination (3m)**: Leader creates group (`201`), unauthorized student rejected (`403`), invited student accepts (`200`, `CONFIRMED`).
5. **WARDEN Operations: Complaints & Mess Menu (3m)**: Student submits complaint (`201`), `WARDEN` resolves (`200`) and uploads weekly mess menu (`201`).
6. **Notifications & RBAC Closing (2m)**: Student views/marks-read notifications (`200`); student denied `/api/executive/overview` (`403`).
