# DORMEX — Phase 3B.5C.8: Registration Defect Evidence

- **Before**: `POST /api/institutional-students` with omitted `full_name` returned `400 { "error": "Cannot read properties of undefined (reading 'trim')" }`.
- **After Fix**: Returns `400 { "error": "VALIDATION_FAILED: Student full_name is required" }`.
- **Valid Request**: Returned `201` and persisted `student.usn = "1SI25CS883"`, `student.user_id = "usr_1si25cs883"` in `dormex_staging`.
