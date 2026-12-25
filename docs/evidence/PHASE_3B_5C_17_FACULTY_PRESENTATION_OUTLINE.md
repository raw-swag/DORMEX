# DORMEX — 20-Slide Faculty & Stakeholder Presentation Outline (15–20 Minutes)

1. **Hostel Management Problem**: Manual allotment bottlenecks, duplicate claims, opaque priority queues.
2. **DORMEX Solution**: PostgreSQL-authoritative hostel allocation & operations platform for SIT Tumakuru.
3. **System Architecture**: Node.js/Fastify/TypeScript modular monolith + PostgreSQL 18 + React/Vite/Tailwind.
4. **Student Registration & Onboarding**: USN-based identity (`1SI25...`), activation tokens, mandatory profile completion.
5. **Hostel Eligibility**: Server-enforced `ELIGIBLE` / `INELIGIBLE` gating before queue entry.
6. **Fee Verification**: `HOSTEL_OFFICE`-only `PUT /api/students/:id/verify-fee` with audit trail.
7. **Priority-Based Allocation**: Strict ascending priority (`1–50`, `51–100`, `101–150` manual schedule).
8. **Waiting-Room Enforcement**: `FOR UPDATE` row locking, turn exclusivity, `priority_window_closes_at`.
9. **Roommate Coordination**: Group creation, fee + terms prerequisites, recipient-only acceptance (`200` / `403`).
10. **Room Occupancy**: Real-time seat/room capacity tracking with zero over-capacity rooms.
11. **Complaints**: Student submission (`building_id`), `WARDEN` resolution (`RESOLVED`).
12. **Mess Menu**: `WARDEN` weekly upload (`YYYY-MM-DD` + image), student read access.
13. **Notifications**: Event-driven notifications + idempotent mark-read.
14. **Admin Dashboard**: Live occupancy, student registry, and cycle monitoring.
15. **Security & RBAC**: JWT, `EMAIL_OTP` MFA for `WARDEN` & `HOSTEL_OFFICE`, `401`/`403` API boundaries.
16. **Mobile Responsiveness**: 4-col phone, 6-col tablet, 12-col desktop room matrix (`>=48px` targets).
17. **Demonstration Results**: `demo16_1796529191730` (30 students, 15 rooms, 0 duplicates) + `81/81` suites (`738/738` tests).
18. **Current Limitations**: Wall-clock 5:00/5:15/5:30 PM tier opening is manual/operational; `s4`–`s30` seeded only.
19. **Future Improvements**: Automated wall-clock tier scheduler, production email/SMS gateway, CI/CD release gate.
20. **Conclusion**: Staging-verified, secure, and ready for controlled SIT Tumakuru demonstration.
