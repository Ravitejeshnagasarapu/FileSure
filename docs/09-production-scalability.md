# 09 - Production Scalability Plan

> **Status: Planned / Not Implemented.** The live application in this repository runs 100% client-side on `600` synthetic records. Everything below describes the architectural path if FileSure needs to grow to millions of official corporate filings.

## 1. Why the client-side model stops scaling

In the current build, the browser downloads `data/companies.json` (`157,047 B` raw), validates all objects, and builds six in-memory JavaScript `Map`/`Set` structures inside a Web Worker. That works cleanly for hundreds or a few thousand companies (`~8 ms` index build, `~10 MB` heap in Node.js for `600` records).

At `100,000+` or `5,000,000+` records, browser-side indexing breaks down:
- Full dataset downloads become multi-hundred-megabyte payloads.
- Index construction stalls mobile devices and exhausts tab memory.
- Incremental updates (daily MCA filings) cannot be pushed selectively without re-downloading the snapshot.

## 2. Target production architecture

```mermaid
flowchart LR
    U["Browser UI (static SPA / CDN)"] --> G["Search API (Node.js / Fastify / Go)"]
    G --> C["Redis cache (hot queries & facet counts)"]
    G --> S["Meilisearch / OpenSearch (names, old names, typo tolerance)"]
    G --> P["PostgreSQL (source of truth, CIN PK, audit history)"]
    I["Ingestion pipeline (MCA filings / CSV deltas)"] --> P
    P --> S
```

## 3. Component responsibilities

| Layer | Role |
| --- | --- |
| **PostgreSQL** | System of record with `company_number` primary key, historical `company_name_history` table (1-to-many previous names), exact `numeric` paid-up capital, and indexed `state` / `status` / `incorporated` columns |
| **Meilisearch / OpenSearch** | Full-text, prefix, and bounded typo-tolerant search over current and historical names; syncs asynchronously from PostgreSQL via CDC or outbox queue |
| **Search API** | Keeps `GET /api/companies?q=&state=&status=&sort=&page=` contract close to `SearchEngine.search()`, enforces rate limiting, input length caps, and exact CIN routing straight to PostgreSQL PK lookup |
| **Redis** | Short-TTL cache for empty-query directory pages, facet counts, and popular searches |
| **Frontend** | Replaces `WorkerSearchClient` with an HTTP adapter implementing the same `search()` / `suggest()` contract; keeps debounce (`180 ms`), `AbortController` cancellation, URL state, and `20/page` server-side pagination |

## 4. Migration steps when needed

1. Keep the `SearchEngine` response envelope (`results`, `totalUnfilteredMatches`, `queryType`, `correctedTerms`, `latencyMs`) stable so UI components stay untouched.
2. Introduce a thin `ApiSearchClient` beside `WorkerSearchClient` behind a runtime flag.
3. Add cursor or keyset pagination for deep result sets beyond page `50`.
4. Add structured observability (p50/p95/p99 latency, zero-result queries, index lag) and automated ingestion validation matching `js/data/data-validator.js`.
5. Replace synthetic assignment records with licensed official filings and document data freshness timestamps in the UI.
