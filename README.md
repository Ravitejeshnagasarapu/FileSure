# FileSure

FileSure is a client-side Indian company search application built with semantic HTML5, modular CSS3, and vanilla ES module JavaScript. It replaces naive array scanning with a custom hybrid indexed search engine running inside a Web Worker (with a lazy main-thread fallback) supporting exact CIN lookup, exact current-name and previous-name maps, inverted token postings, prefix expansion, and bounded fuzzy spelling tolerance.

> **Dataset notice:** The bundled `data/companies.json` file contains `600` synthetic assignment records converted verbatim from the supplied `companies.csv`. It is not verified official Ministry of Corporate Affairs (MCA) data.

## Key features

- **Custom hybrid indexed search** over `company_number`, `name`, and `old_name`:
  - Average `O(1)` case-insensitive CIN hash lookup (no fuzzy matching on CINs).
  - Separate exact maps for current and previous company names, returning duplicate-named companies without dropping records.
  - Positional inverted token index with BM25-style secondary scoring (`k1 = 1.2`, `b = 0.75`), skipping legal-suffix-only pulls when core tokens exist.
  - Prefix index (`2..14` chars, cap `25`) for partial company names and live suggestions.
  - Character bigram & trigram inverted index (`NgramIndex`, cap `18`, bucket cap) with Dice + Jaccard similarity.
  - SymSpell-inspired deletion index (`maxDist = 2` for len `>= 4`, cap `18`) verified with banded **`boundedDamerauLevenshtein`** (transpositions = `1` edit), plus lightweight phonetic + consonant-skeleton signal (capped at `5%`, never allowed alone).
  - Generic merged-token splitter (`_trySplitMergedToken`) and normalization via Unicode `NFKC`, punctuation folding, whitespace collapsing, and abbreviation expansion (`Pvt`/`Pvt.` to `Private`, `Ltd`/`Ltd.` to `Limited`).
- **Off-thread execution:** Dedicated module Web Worker (`js/workers/search-worker.js`) with lazy main-thread fallback (`js/search/fallback-loader.js`).
- **Separated ranking tiers & hybrid similarity:** Eleven deterministic tiers (`100` exact CIN down to `52` approximate/partial match, keeping tier separate from normalized `0..1` `hybridScore` and `similarityBreakdown`), dynamic length-aware thresholds, and deterministic tie-breaking down to `hybridScore`, `normalizedName`, and ascending CIN.
- **Debouncing & LRU cache:** `180 ms` typing debounce, immediate execution on submit/clear/pill/chip, `queryVersion` stale-response guard, and `Map` LRU cache (`max 100` entries).
- **Quick suggestions & deep links:** Centered `Try searching:` pill bar (`Aarohan Agroo`, `Everline Foods Pvt Ltd`, `U84883GJ2013PLC125071`) plus `?q=<query>` and `?cin=<cin>` URL parameters.
- **Filters, custom dropdowns, sorting & pagination:** Independent and combined `State` and `Status` filters, quick-view tabs, `6` sort modes over the full filtered set, `20` records per page, and keyboard-accessible portal dropdowns (`js/ui/custom-select.js`).
- **Lazy company details drawer:** Loads `drawer.*.min.css` and `company-drawer.*.min.js` on demand, showing all `7` unmodified source fields, exact INR plus compact Cr/L readout, copy-CIN button with toast feedback, focus trap, and `Escape`/backdrop dismissal.
- **Light & dark themes:** Default dark (`#0a0a0a`) and light (`#eef1f6`) palettes with FileSure Orchid accents, CSP-hashed inline `theme-boot` script, and Shadow DOM `<theme-toggle>` with View Transitions `spread` animation.
- **Custom 404 & SVG guard:** Branded responsive [404.html](./404.html) (`noindex, nofollow`) and single delegated `contextmenu`/`dragstart` guard on SVGs (`js/ui/svg-context-guard.js`).
- **Hardened hosting:** Explicit default-deny public allowlist in [Fronend-Server.py](./Fronend-Server.py) and explicit `public/` staging build in [scripts/prepare-public.mjs](./scripts/prepare-public.mjs) wired through [vercel.json](./vercel.json).

## Technology stack

| Layer | Implementation |
| --- | --- |
| Entry documents | Semantic HTML5 (`index.html`, `404.html`) |
| Source styling | `13` modular CSS3 stylesheets under `css/` with CSS custom properties |
| Source logic | `36` vanilla ES modules under `js/` (zero UI frameworks, zero runtime npm dependencies) |
| Production assets | Hashed, minified bundles in `assets/dist/` + self-hosted WOFF2 fonts (`Manrope`, `Inter`) |
| Dataset | Static JSON (`data/companies.json`, `157,047 B`, `600` records) |
| Search runtime | Module Web Worker + lazy main-thread fallback |
| Theme storage | `localStorage` key `filesure-theme` with `prefers-color-scheme` fallback |
| Local server | Python 3 standard-library server (`Fronend-Server.py`, default port `5500`) |
| Tests | Node.js built-in `assert` runner (`tests/run-all.js`) |
| Production build & host | `node scripts/prepare-public.mjs` -> `public/` on Vercel static hosting (`vercel.json`) |

No React, Next.js, TypeScript, Tailwind CSS, Fuse.js, Lenis, backend API, database, or repository `package.json` is used.

## Local setup and running

Run FileSure through the bundled Python server (ES modules, `fetch('./data/companies.json')`, and module Web Workers require HTTP):

```bash
cd FileSure
python Fronend-Server.py
```

- Application: `http://127.0.0.1:5500`
- Health check: `http://127.0.0.1:5500/healthz`
- Production-like cache headers locally: `python Fronend-Server.py --cache-seconds 3600`

*(Note: The script filename on disk is `Fronend-Server.py`. Do not use `python -m http.server` for security or custom `404.html` checks, because it exposes internal directories and skips the allowlist.)*

## Dataset schema

Each of the `600` objects in [data/companies.json](./data/companies.json) contains exactly seven fields (`0` cell mismatches against `../companies.csv`):

```json
{
  "company_number": "U33701WB2020PTC143155",
  "name": "Udayan Electricals Private Limited",
  "old_name": "",
  "state": "West Bengal",
  "incorporated": "2020-09-18",
  "status": "Active",
  "paid_up_capital_inr": 24400000
}
```

See [data/README.md](./data/README.md) and [docs/03-data-validation-report.md](./docs/03-data-validation-report.md) for full validated counts (`10` states, `4` statuses, `90` populated `old_name` values, `132` repeated current-name groups).

## Example searches grounded in the dataset

| Query | Count | Result / behavior |
| --- | ---: | --- |
| `U33701WB2020PTC143155` | `1` | Exact CIN match (`Udayan Electricals Private Limited`, score `100`) |
| `u96644tg2011plc145073` | `1` | Case-insensitive CIN match (`Girnar Trading Limited`, score `100`) |
| `U33701WB2020PTC143154` | `0` | One-digit-off CIN returns `cin_not_found` (no fuzzy CIN fallback) |
| `Manthan Logistics Private Limited` | `7` | `5` exact tier-`95` matches plus `Manthan Logistics India Private Limited` and `Manthan Logistics Limited` (`65`) |
| `Indrayani Steels Limited` | `2` | Current-name hit (`U80811WB2021PLC107124`, `95`) above previous-name hit (`Girnar Trading Limited`, `90`) |
| `Everline Software Pvt Ltd` | `3` | Abbreviation expansion matches `Everline Software India Private Limited` (`65`) |
| `Everline Foods Pvt Ltd` | `1` | Exact previous-name match (`Quillon Agro India Private Limited`, `90`) |
| `Aarohan Agroo` | `3` | Typo-tolerant match (`60`), top `U84883GJ2013PLC125071` (`Aarohan Agro Limited`) |
| `Manthan Logistcs` | `7` | Typo-tolerant match returning all `7` `Manthan Logistics*` records (`60`) |
| `Reliance Industries Limited` / `Relience` | `0` | Absent from supplied synthetic dataset (`no_results`) |

## Automated tests and benchmarks

```bash
node tests/run-all.js
```

Latest verified result (Node.js `v26.15.1`): **`12/12` suites passed (`0` failed)**.

- `tests/test-cin-search.js`
- `tests/test-data-validation.js`
- `tests/test-filters.js`
- `tests/test-fuzzy-search.js`
- `tests/test-hybrid-search.js` (`150` generated dataset-driven queries: `R@1=100.0%`, `R@10=100.0%`, `p95=0.61 ms`)
- `tests/test-name-search.js`
- `tests/test-normalizer.js`
- `tests/test-pagination.js`
- `tests/test-pagination-and-contract.js` (no silent `150`-result truncation, `5,200`-match pagination, `cin_asc`/`state_asc`/`status_asc` sorts, exact core-sequence & IDF ranking)
- `tests/test-performance.js`
- `tests/test-pipeline-optimizations.js` (`120` randomized `selectTopK` vs full sort, duplicate tie-break, rare-token-first, secondary filter indexes, fuzzy telemetry)
- `tests/test-ranking.js`

Recent `test-performance.js` run (`600` records): load + parse `0.493 ms`, index build `15.070 ms` (`< 500 ms`), exact CIN `0.082 ms` (`< 20 ms`), exact current name `0.820 ms` (`< 100 ms`), exact previous name `0.169 ms`, prefix `0.434 ms`, fuzzy `0.460 ms` (`< 200 ms`), cached lookup `0.029 ms`, heapUsed `7.88 MB`.

Independent-template held-out evaluation (`300` odd-indexed companies x `7` = `2,100` queries, distinct typo transforms): **Group** Hit@1 `100.0%`, Hit@5 `100.0%`, Precision@5 `99.46%`, MRR `1.0000`; **Exact CIN** Hit@1 `55.29%` (`100.0%` on unambiguous `|R|=1`), Hit@10 `100.0%`, MRR `0.7281`. High-cardinality synthetic check (`10,000` distinct brands, `n=200`): exact Hit@1 `100.0%`, transposition Hit@1 `99.0%`, nonexistent FP `0.0%`. See [docs/07-testing-and-validation.md](./docs/07-testing-and-validation.md) and [docs/08-search-scalability-and-complexity.md](./docs/08-search-scalability-and-complexity.md).

## Production build and deployment (Vercel)

`tests/` is **not** a runtime dependency; it stays in GitHub as assignment evaluation evidence and is excluded from production output.

1. Run `node tests/run-all.js` and `node scripts/prepare-public.mjs` to validate tests, CSP hashes, and HTML asset references.
2. Commit and push the latest changes to GitHub (`origin`: `https://github.com/Ravitejeshnagasarapu/FileSure.git`; current working tree has uncommitted changes).
3. Import into Vercel with **Root Directory** set to `FileSure` (leaving `vercel.json` settings active: `buildCommand: "node scripts/prepare-public.mjs"`, `outputDirectory: "public"`).
4. Deploy (**live Vercel URL: pending**) and run the smoke checks in [docs/08-deployment-guide.md](./docs/08-deployment-guide.md).

## Project structure

```text
FileSure/
  index.html                 # Main application entry
  404.html                   # Custom responsive 404 page (noindex, nofollow)
  Fronend-Server.py          # Hardened Python local static server
  vercel.json                # Vercel build, outputDirectory, CSP, headers
  .vercelignore              # CLI upload exclusions
  .gitignore                 # Git exclusions (keeps source, tests, docs, ai-chats)
  robots.txt                 # Minimal crawler allow rule
  LICENSE                    # MIT license
  assets/
    dist/                    # Hashed, minified JS/CSS bundles and SVGs (12 files)
    fonts/                   # Self-hosted Inter & Manrope WOFF2 fonts (2 files)
    icons/                   # Source SVG icon and logo (2 files)
  css/                       # Modular CSS3 source stylesheets (13 files)
  js/                        # Modular vanilla ES source modules (36 files)
  data/                      # companies.json (600 records) & README.md
  scripts/                   # prepare-public.mjs staging + CSP gate
  tests/                     # run-all.js + 12 automated test suites
  docs/                      # Synchronized project documentation (13+ files)
  ai-chats/                  # Assignment AI conversation export folder
```

## Documentation index

Start at [docs/README.md](./docs/README.md):

- [01-application-specification.md](./docs/01-application-specification.md)
- [02-search-engine-architecture.md](./docs/02-search-engine-architecture.md)
- [03-data-validation-report.md](./docs/03-data-validation-report.md)
- [04-frontend-architecture-and-ui.md](./docs/04-frontend-architecture-and-ui.md)
- [05-security-and-server.md](./docs/05-security-and-server.md)
- [06-performance-and-lighthouse.md](./docs/06-performance-and-lighthouse.md)
- [07-testing-and-validation.md](./docs/07-testing-and-validation.md)
- [08-deployment-guide.md](./docs/08-deployment-guide.md)
- [09-production-scalability.md](./docs/09-production-scalability.md)
- [10-bug-tracking-and-limitations.md](./docs/10-bug-tracking-and-limitations.md)
- [11-demo-and-interview-guide.md](./docs/11-demo-and-interview-guide.md)

## Known limitations

- Runs client-side on `600` synthetic records (`40` unique normalized tokens); not an official MCA registry.
- No `package.json` or committed asset bundler lives inside `FileSure/`; editing `css/` or `js/` requires regenerating hashed `assets/dist/` bundles.
- Live Vercel HTTPS URL, GitHub URL, post-SVG-guard Lighthouse re-audit, and cross-browser/physical-device/screen-reader testing remain pending.
- Planned million-record architecture (`Frontend -> Search API -> PostgreSQL + Meilisearch`) is documented in [docs/09-production-scalability.md](./docs/09-production-scalability.md) (not implemented here).
