# DORMEX — Phase 3B.5C.6: RBAC Permission Matrix

| Role | Scope | `POST /api/institutional-students` | `GET /api/admin/overview` | `GET /api/institutional-students` |
| :--- | :--- | :--- | :--- | :--- |
| `SUPER_ADMIN` | `SYSTEM` | **403** (Separation of duties) | **200** | **200** |
| `HOSTEL_OFFICE` | `SYSTEM` | **Authorized** (passes RBAC guard) | — | **200** |
