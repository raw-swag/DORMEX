# Phase 3B.5C.14.9.3 — Complaint Building-ID Results (`gj_1796503113914`)
- **Root Cause**: `submitComplaint` (`src/operations/service.ts`) expects `building_id` (snake_case), not `buildingId`.
- `POST /api/complaints` (with `building_id: bldId`): **201** (`cmp_1796503124222_zwn6gc`)
- `POST /api/complaints` (invalid payload): **400**
- **Status**: **PASS** (creation & validation; staff `PUT` pending Warden MFA token)
