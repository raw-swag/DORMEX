# Phase 3B.5C.14.2 — Fee & Eligibility Allocation Evidence (`dormex_staging`)

- `prof_e2e_s1_14_1796403143462` (`ELIGIBLE` + `VERIFIED` fee): **HTTP 200** seat confirmation.
- `prof_e2e_s2_14_1796403143462` (`INELIGIBLE`): **HTTP 403** on non-owner session confirmation; **HTTP 400** `INELIGIBLE` on waiting-room join (Phase 3B.5C.13).
