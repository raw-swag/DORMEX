# Phase 3B.5C.14.9.6 — Mess Menu HTTP 400 Diagnosis
- **Source**: `src/operations/messMenuService.ts:21-30, 64-86` (`uploadMenu`)
- **Root Cause**: Service expects snake_case `{ week_start_date, week_end_date, image_base64, original_filename, content_type }`, not camelCase `weekStartDate`/`weekEndDate`.
- **Fix**: Updated `scripts/staging-workflows-gj-e2e.ts` to send snake_case fields.
