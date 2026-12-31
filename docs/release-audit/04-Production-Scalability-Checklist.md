# 04 - Production Scalability Checklist (Future Enterprise Boundary)

> **Important boundary:** The current FileSure application is built specifically for the `600`-record assignment dataset (`157,047 B` raw / `17,316 B` gzip-6). It downloads the public JSON snapshot to the browser and indexes in Web Worker memory. It is **not** intended for millions of corporate records or confidential data.

| ID | Requirement | Status | Verification method | Evidence | Remarks |
| --- | --- | --- | --- | --- | --- |
| `SCL-01` | Public JSON exposure acknowledged (no confidential/PII data) | PASS | Audit docs & inspection | Documented in `06-Final-Release-Audit-Report.md` and `data/README.md` | `data/companies.json` is synthetic public data |
| `SCL-02` | Client-side memory/token boundary documented (`600` records, `40` tokens) | PASS | `test-performance.js` + Chrome heap check | Node `9.35 MB` heapUsed; Chrome `1.38 MB` -> `1.92 MB` | Scales cleanly to a few thousand records; stops scaling at `100k+` |
| `SCL-03` | Authoritative PostgreSQL database (`CIN` PK, `company_name_history` table) | NOT APPLICABLE | Planned architecture (`docs/09-production-scalability.md`) | Not implemented (frontend-only assignment) | Required for millions of records |
| `SCL-04` | Dedicated Meilisearch / OpenSearch index for full-text & typo search | NOT APPLICABLE | Planned architecture (`docs/09-production-scalability.md`) | Not implemented | Keeps heavy indexing off client devices |
| `SCL-05` | Backend API enforcing access control, rate limits & server pagination | NOT APPLICABLE | Planned architecture (`docs/09-production-scalability.md`) | Not implemented | Replace `WorkerSearchClient` with HTTP adapter |
| `SCL-06` | Index synchronization, retry queues & reconciliation pipeline | NOT APPLICABLE | Planned architecture (`docs/09-production-scalability.md`) | Not implemented | Required for daily MCA deltas |
| `SCL-07` | Load testing, p95/p99 SLAs & capacity planning | NOT APPLICABLE | Future enterprise gate | Only `600`-record local benchmarks collected | Must precede enterprise rollout |
