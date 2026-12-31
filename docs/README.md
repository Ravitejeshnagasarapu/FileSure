# FileSure Documentation

This folder documents the live FileSure Company Search implementation inside `FileSure/`. Every module name, dataset count, test result, header value, bundle size, and Lighthouse measurement here is derived from the current files on disk rather than earlier drafts.

> **Dataset notice:** The bundled `data/companies.json` file contains `600` synthetic assignment records converted from the supplied `companies.csv`. It is not verified official Ministry of Corporate Affairs (MCA) data.

## Contents

| Document | Purpose |
| --- | --- |
| [01-application-specification.md](./01-application-specification.md) | Product scope, actual stack, active features, and explicitly removed or out-of-scope items |
| [02-search-engine-architecture.md](./02-search-engine-architecture.md) | Indexing pipeline, Web Worker and main-thread fallback, matching tiers, ranking formula, caching, and interview summary |
| [03-data-validation-report.md](./03-data-validation-report.md) | Verified schema, counts, state/status breakdowns, duplicate groups, and CSV-to-JSON parity check |
| [04-frontend-architecture-and-ui.md](./04-frontend-architecture-and-ui.md) | Page structure, Dock navigation, custom dropdowns, lazy drawer, footer, themes, SVG guard, typography, and accessibility |
| [05-security-and-server.md](./05-security-and-server.md) | `Fronend-Server.py` allowlist, traversal defense, CSP/headers, `404.html` handling, and Vercel hosting differences |
| [06-performance-and-lighthouse.md](./06-performance-and-lighthouse.md) | Built `assets/dist/` bundles, runtime optimizations, and recorded Lighthouse `13.9.1` results with caveats |
| [07-testing-and-validation.md](./07-testing-and-validation.md) | `12/12` automated suite results, exact-entity vs group metrics, independent-template eval, Chrome production verification |
| [08-deployment-guide.md](./08-deployment-guide.md) | Local server usage, static asset build notes, Vercel configuration, and pre/post-deployment checks |
| [08-search-scalability-and-complexity.md](./08-search-scalability-and-complexity.md) | Multi-stage pipeline complexity, before/after Node (`600` to `1M`) and Chrome benchmarks, memory breakdown, and backend migration path |
| [09-production-scalability.md](./09-production-scalability.md) | Planned future migration path for millions of records (not implemented in this build) |
| [10-bug-tracking-and-limitations.md](./10-bug-tracking-and-limitations.md) | Recorded defects, verified fixes, naming/config discrepancies, and known limitations |
| [11-demo-and-interview-guide.md](./11-demo-and-interview-guide.md) | Live-app walkthrough script, technical interview Q&A, and submission checklist |

## Quick facts

- **Application type:** Client-side static web app (`index.html` and `404.html`) with an optional Python local server (`Fronend-Server.py`).
- **Source footprint:** `36` JavaScript modules under `js/`, `13` stylesheets under `css/`, `12` test scripts plus `tests/run-all.js`, and no repository `package.json`.
- **Runtime bundles:** Hashed, minified assets in `assets/dist/` (`index.html` and `404.html` reference these files directly) plus self-hosted WOFF2 fonts (`Inter` and `Manrope`) in `assets/fonts/`.
- **Dataset:** `600` records, `600` unique CINs, `10` states, `4` statuses, `90` populated `old_name` values (`510` blank), `0` mismatches against `../companies.csv`.
- **Automated tests:** `node tests/run-all.js` passes `12/12` suites (`0` failed; includes `test-hybrid-search.js`, `test-pipeline-optimizations.js`, and `test-pagination-and-contract.js`).
- **Local server command:** `python Fronend-Server.py` (default `http://127.0.0.1:5500`, health endpoint at `/healthz`).

## Related files outside `docs/`

- Root overview: [../README.md](../README.md) (synchronized with this folder).
- Dataset notes: [../data/README.md](../data/README.md).
- Submission evidence: `../ai-chats/` (preserved as part of the workspace).
