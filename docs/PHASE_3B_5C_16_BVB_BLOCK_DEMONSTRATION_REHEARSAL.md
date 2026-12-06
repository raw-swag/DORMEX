# DORMEX — Phase 3B.5C.16: Controlled SIT Tumkur BVB Block Demonstration Rehearsal Report

**Status:** **PASS** *(Controlled 30-student SIT Tumkur BVB Block demonstration rehearsal executed cleanly against `dormex_staging` (`demo16_1796529191730`, PostgreSQL 18.7) with 0 source/test changes, 0 duplicate allocations, 0 over-capacity rooms, and full reverse-FK cleanup.)*

## 1. Rehearsal Summary (`runId: demo16_1796529191730`)
- **Dataset**: 30 synthetic students (`KSAT: 10`, `COMEDK: 8`, `PIO: 7`, `KASHMIRI: 5`), 15 synthetic double-occupancy rooms (30 seats total).
- **Auth & MFA**: `s1: 200`, `s2: 200`, `WARDEN` (`EMAIL_OTP` MFA: `true`), `HOSTEL_OFFICE` (`EMAIL_OTP` MFA: `true`).
- **Fee & Terms**: `fee1: 200`, `fee2: 200`, `term1: 200`, `term2: 200`.
- **Roommate**: `create: 201`, `unauth: 403`, `accept: 200`.
- **Operations & RBAC**: `complaintCreate: 201`, `complaintUpdate: 200`, `messCreate: 201`, `messList: 200`, `notifs: 200`, `markRead: 200`, `execDenied: 403`.
- **DB Integrity & Cleanup**: `dupSeats: 0`, `dupStudents: 0`, `overCap: 0`, all `demo16_1796529191730` records cleaned up.
