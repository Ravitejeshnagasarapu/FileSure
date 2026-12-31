# 06 - Final Release Audit Report

**Audit Date:** `2026-12-31` | **Application:** FileSure Company Search (`600` synthetic records, client-side static architecture)

## 1. Executive summary

- **Overall release readiness (pre-deployment code/data/security):** Ready for staging/Vercel deployment; **zero P0 or P1 defects found in the active implementation.**
- **Current deployment status:** **Not deployed** (no `.git/` repository inside `FileSure/`, no Vercel CLI installed, no live HTTPS URL, deployment approval not yet granted).
- **Checklist counts across `01`–`04` (`51` total checks):**
  - **PASS:** `19` (`PRE-01`..`PRE-12`, `PRE-14`..`PRE-17`, `DEP-09`, `SCL-01`, `SCL-02`)
  - **FAIL:** `1` (`PRE-20`: missing unedited AI chat exports inside `ai-chats/`, P2 submission item)
  - **NOT TESTED:** `5` (`PRE-18`, `PRE-19`, `DEP-04`, `DEP-05`, `POST-14`)
  - **NOT APPLICABLE:** `8` (`PRE-13`, `DEP-08`, `POST-06`, `SCL-03`..`SCL-07`)
  - **BLOCKED:** `18` (`PRE-21`, `DEP-01`..`DEP-03`, `DEP-06`, `DEP-07`, `POST-01`..`POST-05`, `POST-07`..`POST-13`)
  *(Exact sum: `19 + 1 + 5 + 8 + 18 = 51`.)*
- **Critical defects:** `0` P0, `0` P1 in active codebase. Open P2 items: `AUD-001` (CSV export scope decision), `AUD-002` (empty `ai-chats/`), `AUD-003` (missing Git/Vercel/live URL).

## 2. Technical results

### Dataset validation
- `../companies.csv` (`61,117 B`, `600` rows) vs `data/companies.json` (`157,047 B` raw / `17,316 B` gzip-6, `600` rows): **`0` cell mismatches**.
- `validateDataset`: `valid: true`, `0` errors, `0` warnings, `600` unique CINs, `0` duplicate CINs, `0` invalid CINs/dates/capital/missing/extra fields, `0` exact duplicates, `90` populated `old_name` (`510` blank), `132` repeated current-name groups, `10` states, `4` statuses.
- Mutation guard: original records unchanged after searches (`Object.freeze` in `data-loader.js`).

### Search correctness & architecture
- Verified live modules: `CinIndex` (`O(1)` map), exact current/previous name `Map`s, positional `InvertedIndex` (BM25 `k1=1.2, b=0.75`), `PrefixIndex` (`2..14`), SymSpell-style `FuzzyIndex` with banded `Int32Array` `boundedLevenshtein`, LRU `100` cache, Web Worker + lazy fallback.
- `16/16` matrix queries passed with `0` duplicate CINs, `100%` repeat determinism, and `cacheHit: true` on repeats. CIN lookup never falls back to fuzzy matching (`U33701WB2020PTC143154` -> `0`). Legal suffixes (`private`/`limited`) excluded from fuzzy index (`Limted` -> `0`). Absent `Reliance` records honestly return `0`.

### Performance measurements
Environment: Windows 11, Node.js `v26.15.1`, `HeadlessChrome/159.0.0.0` (1440x900 desktop).

| Benchmark | Target | Avg | p50 | p95 | p99 | Max | Status |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Node index build (`warmup=3, n=20`) | `< 500 ms` | `7.26 ms` | `7.44 ms` | `12.07 ms` | `12.07 ms` | `12.07 ms` | PASS |
| Node exact CIN (`warmup=10, n=100`, uncached) | `< 20 ms` | `0.02 ms` | `0.01 ms` | `0.02 ms` | `0.20 ms` | `0.20 ms` | PASS |
| Node exact name (`warmup=10, n=100`, uncached) | `< 100 ms` | `1.02 ms` | `0.99 ms` | `1.81 ms` | `2.10 ms` | `2.10 ms` | PASS |
| Node partial prefix (`warmup=10, n=100`, uncached) | `< 100 ms` | `0.09 ms` | `0.04 ms` | `0.23 ms` | `0.91 ms` | `0.91 ms` | PASS |
| Node prev name (`warmup=10, n=100`, uncached) | `< 100 ms` | `0.97 ms` | `0.83 ms` | `2.05 ms` | `2.68 ms` | `2.68 ms` | PASS |
| Node fuzzy typo (`warmup=10, n=100`, uncached) | `< 200 ms` | `0.13 ms` | `0.11 ms` | `0.30 ms` | `0.37 ms` | `0.37 ms` | PASS |
| Chrome startup (`appReadyWallMs`) | `< 3,000 ms` | `331 ms` | n/a | n/a | n/a | n/a | PASS |
| Chrome Worker exact CIN (`warmup=5, n=30`) | `< 20 ms` | `0.12 ms` | `0.10 ms` | `0.20 ms` | `0.40 ms` | `0.40 ms` | PASS |
| Chrome Worker exact name (`warmup=5, n=30`) | `< 100 ms` | `0.23 ms` | `0.20 ms` | `0.80 ms` | `1.00 ms` | `1.00 ms` | PASS |
| Chrome Worker partial (`warmup=5, n=30`) | `< 100 ms` | `0.14 ms` | `0.10 ms` | `0.30 ms` | `0.40 ms` | `0.40 ms` | PASS |
| Chrome Worker prev name (`warmup=5, n=30`) | `< 100 ms` | `0.15 ms` | `0.10 ms` | `0.40 ms` | `1.30 ms` | `1.30 ms` | PASS |
| Chrome Worker fuzzy (`warmup=5, n=30`) | `< 200 ms` | `0.19 ms` | `0.10 ms` | `0.60 ms` | `1.30 ms` | `1.30 ms` | PASS |

Browser resources: `549` DOM elements (unchanged after `175` Worker queries); JS heap `1.38 MB` -> `1.92 MB` (`4,192 MB` limit).

### Automated test results
- `node tests/run-all.js`: **`10/10` suites passed (`0` failed)** (`146` `assert.*` calls across `9` assertion suites, including `tests/test-hybrid-search.js` with `150` generated queries at `R@1=100.0%`, `R@10=100.0%`, `p95=0.84 ms`, plus `1` performance threshold script `test-performance.js`, `heapUsed 9.25 MB`).
- Full 600-company independent dev/held-out evaluation (`SEED=20261231`, `300` dev / `300` held-out companies, `5,100` queries each): held-out **`R@1 = 99.57%`**, **`R@5 = 99.96%`**, **`P@5 = 99.37%`**, **`MRR = 0.9972`**, **`noRes = 0.00%`**, **`p95 = 0.684 ms`**, **`0/41` (`0.00%`)** false positives on non-overlapping negatives (`4/45` raw including literal legal suffixes & overlapping `"Mahindra Logistics"`).
- Rebuilt bundles verified in `index.html`: `search-worker.e9c08f60.min.js`, `search-fallback.aad84778.min.js`, `company-drawer.73901985.min.js` (`0` console/page/CSP errors in Chrome CDP).
- CSV export remains omitted per explicit prior user requests (Turns 16, 17, and 32); flagged as `AUD-001` for rubric confirmation.

### Security, UI, responsive, CSV & configuration
- **Security:** `0` unsafe DOM sinks, `0` secrets, `0` external URLs, `0` debugging logs in `js/`, `0` CSP violations on `/` and `/does-not-exist` (both themes), single SHA-256 hash (`'sha256-TwRvekTo8ljhv5VVOv+an1XfsEFgIT5h7PZIiiPTrEc='`, zero `'unsafe-inline'`), `20` allowlisted files staged in `public/`, `36/36` restricted/missing `GET`+`HEAD` probes return custom `404.html`. **Note:** `data/companies.json` is intentionally public/downloadable and must never contain confidential data.
- **UI & responsive:** Startup, empty state, invalid CIN state, HTTP `500` error/retry state, drawer (`7` fields, populated & empty `old_name`, `Escape` close), `/` shortcut, light-theme reload persistence, and `0` horizontal overflow at `375`, `768`, `1024`, `1440` px verified in Headless Chrome `159`. Headless Edge `159` smoke check passed (`hasWorker: true`, `Aarohan Agroo` -> `3`, `0` page errors).
- **CSV export:** `NOT APPLICABLE` in current build (intentionally removed in an earlier request). Flagged as `AUD-001` for rubric confirmation.
- **Configs & docs:** `.gitignore`, `.vercelignore`, `vercel.json`, `robots.txt`, `LICENSE` (review holder), `README.md`, `data/README.md`, `ai-chats/README.md`, and `docs/01..11` verified (`0` broken Markdown links).

## 3. Production results
- **Verified production URL:** Pending (`BLOCKED`)
- **Deployment commit:** Pending (`BLOCKED`)
- **Deployment status:** Not deployed (`BLOCKED`)
- **Live smoke tests & production perf:** Pending (`BLOCKED`)
- **Browser compatibility verified locally:** Chrome `159` (full CDP) & Edge `159` (smoke); Firefox, Safari, Android Chrome, iPhone Safari, and screen readers are `NOT TESTED`.

## 4. Enterprise scalability boundary
This build serves `600` synthetic records downloaded to the browser and indexed in memory. It is **not** designed for millions of records. Future enterprise migration (`PostgreSQL` + `Meilisearch`/`OpenSearch` + Backend API + Redis + sync/reconciliation + load testing) is documented in [../09-production-scalability.md](../09-production-scalability.md).

## 5. Final release decision

### **CONDITIONAL GO — Approved with documented non-blocking risks**

- **Why not `NO-GO`:** Zero P0 or P1 defects exist in the active application, dataset parity is `600/600` (`0` mismatches), all `9/9` automated suites (`117` assertions + threshold check) pass, CSP/security staging checks pass with `0` violations, and both Chrome and Edge load and search cleanly under local benchmarks that beat every target by an order of magnitude.
- **Why not unqualified `GO`:** Production deployment has **not** occurred yet (`BLOCKED` pending GitHub push, Vercel access, and explicit approval), `ai-chats/` is currently empty of conversation exports (`AUD-002`), CSV export was previously removed (`AUD-001` — confirm with assignment rubric), and Firefox/Safari/mobile-hardware/post-SVG-guard Lighthouse checks remain pending.
