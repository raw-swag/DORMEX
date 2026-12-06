# DORMEX — Phase 3B.5C.17: Final Demonstration Evidence Verification & Faculty Presentation Readiness

**Status:** **PASS** *(Phase 16 execution evidence (`demo16_1796529191730`) is verified and reconciled honestly, student-level coverage is accurately distinguished, cleanup is verified, and the 20-slide faculty presentation outline and live demonstration runbook are complete. **0** source or test files modified.)*

## 1. Evidence & Readiness Summary
- **Phase 16 Dataset**: `30` synthetic students (`KSAT: 10`, `COMEDK: 8`, `PIO: 7`, `KASHMIRI: 5`), `15` double-occupancy rooms (`30` seats) on `dormex_staging` (`demo16_1796529191730`, PostgreSQL 18.7).
- **Honest Student-Level Coverage**:
  - `s1`, `s2`, `s3` completed live HTTP workflows (`login`, `verify-fee`, `accept-terms`, `roommate`, `complaints`, `mess/menus`, `notifications`, `RBAC`).
  - `s4`–`s30` (`27` students) were seeded as `ELIGIBLE` with `assigned_priority` `4`–`30` and were **not** individually exercised via HTTP.
- **Cleanup**: All `demo16_1796529191730` records removed in reverse FK order; `dupSeats: 0`, `dupStudents: 0`, `overCap: 0`.
- **Deliverables**:
  - [PHASE_3B_5C_17_STUDENT_LEVEL_EVIDENCE_MATRIX.md](./evidence/PHASE_3B_5C_17_STUDENT_LEVEL_EVIDENCE_MATRIX.md)
  - [PHASE_3B_5C_17_ALLOCATION_AND_ROOMMATE_VERIFICATION.md](./evidence/PHASE_3B_5C_17_ALLOCATION_AND_ROOMMATE_VERIFICATION.md)
  - [PHASE_3B_5C_17_CLEANUP_VERIFICATION.md](./evidence/PHASE_3B_5C_17_CLEANUP_VERIFICATION.md)
  - [PHASE_3B_5C_17_FACULTY_PRESENTATION_OUTLINE.md](./evidence/PHASE_3B_5C_17_FACULTY_PRESENTATION_OUTLINE.md)
  - [PHASE_3B_5C_17_LIVE_DEMONSTRATION_RUNBOOK.md](./evidence/PHASE_3B_5C_17_LIVE_DEMONSTRATION_RUNBOOK.md)
  - [PHASE_3B_5C_17_LIMITATIONS_AND_FUTURE_SCOPE.md](./evidence/PHASE_3B_5C_17_LIMITATIONS_AND_FUTURE_SCOPE.md)
