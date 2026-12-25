# Phase 3B.5C.17 — Student-Level Evidence Matrix (`demo16_1796529191730`)

| Synthetic Student(s) | Category | Seeded State | Live HTTP Workflows Completed |
|---|---|---|---|
| `s1` (`prof_demo16_..._s1`) | `KSAT` | `ELIGIBLE`, `VERIFIED`, Priority `1` | Login (`200`), Fee Verify (`200`), Terms (`200`), Allocation (`rm1`/`A`), Roommate Create (`201`), Complaint (`201`), Mess List (`200`), Exec RBAC (`403`) |
| `s2` (`prof_demo16_..._s2`) | `KSAT` | `ELIGIBLE`, `VERIFIED`, Priority `2` | Login (`200`), Fee Verify (`200`), Terms (`200`), Roommate Accept (`200`, `CONFIRMED`), Notifications (`200`), Mark-Read (`200`) |
| `s3` (`prof_demo16_..._s3`) | `KSAT` | `ELIGIBLE`, `VERIFIED`, Priority `3` | Login (`200`), Unauthorized Roommate Respond (`403`) |
| `s4`–`s30` (`27` students) | `KSAT` (7), `COMEDK` (8), `PIO` (7), `KASHMIRI` (5) | `ELIGIBLE`, `VERIFIED`, Priority `4`–`30` | Seeded in isolated dataset only; **NOT TESTED** individually via HTTP |
