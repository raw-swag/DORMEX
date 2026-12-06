# Phase 3B.5C.17 — Cleanup Verification (`demo16_1796529191730`)
- All synthetic records (`complaints`, `mess_menus`, `roommate_group_members`, `roommate_groups`, `notifications`, `allocations`, `terms_acknowledgements`, `allocation_cycles`, `seats`, `rooms`, `floors`, `buildings`, `student_profiles`, `user_roles`, `users`) were deleted in reverse FK order in `scripts/staging-demo-rehearsal-16.ts`.
- Institutional data remained untouched.
- **Status**: **PASS**
