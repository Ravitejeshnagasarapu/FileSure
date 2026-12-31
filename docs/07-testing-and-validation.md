# 07 - Testing and Validation

## 1. Automated test suite

Run the complete test suite from inside `FileSure/`:

```bash
node tests/run-all.js
```

Latest verified run (Node.js `v26.15.1`): **`9/9` suites passed (`0` failed)**.

> **Correction from earlier documentation:** Older docs claimed `10/10` suites and referenced `tests/test-csv-export.js`. CSV export was removed from the application along with `tests/test-csv-export.js`, so the active suite count is **`9`**.

### Suites vs individual checks

| Suite file | Type | `assert.*` calls | Focus |
| --- | --- | ---: | --- |
| `tests/test-cin-search.js` | Unit/integration | `11` | Exact and case-insensitive CIN lookup, missing CIN returns `0` (no fuzzy fallback) |
| `tests/test-data-validation.js` | Data integrity | `12` | Exact 7-field schema, `600` records, `600` unique CINs, `132` repeated names, `90` `old_name`, `0` warnings |
| `tests/test-filters.js` | Integration | `17` | Independent and combined `state`, `status`, and `onlyWithOldName` filters |
| `tests/test-fuzzy-search.js` | Unit/integration | `12` | Deletion index + bounded Levenshtein typo tolerance, suffix exclusion |
| `tests/test-name-search.js` | Integration | `17` | Exact current/previous names, abbreviations, duplicate-name results, non-matching queries |
| `tests/test-normalizer.js` | Unit | `15` | NFKC normalization, punctuation folding, `Pvt`/`Ltd` expansion, `isCinLike` |
| `tests/test-pagination.js` | Unit | `17` | `DEFAULT_PAGE_SIZE = 20`, clamping, ranges, `buildPageList` ellipses |
| `tests/test-ranking.js` | Unit/integration | `10` | Nine tier scores, current-above-previous precedence, deterministic CIN tie-break |
| `tests/test-performance.js` | Benchmark threshold | `0` (`process.exit(1)` gate) | Load, index build (`< 500 ms`), exact CIN (`< 20 ms`), exact name (`< 100 ms`), fuzzy (`< 200 ms`) |
| **Total** | **`9` suites** | **`111` `assert.*` calls + `1` threshold script** | |

### Latest `test-performance.js` output (Node.js `v26.15.1`, `600` records)

| Metric | Observed | Threshold |
| --- | ---: | ---: |
| Dataset load + parse | `0.506 ms` | n/a |
| Index build time | `8.320 ms` | `< 500 ms` |
| Exact CIN lookup (avg of `5`) | `0.074 ms` (`1` result) | `< 20 ms` |
| Exact current name (avg of `5`) | `1.306 ms` (`7` results) | `< 100 ms` |
| Exact previous name (avg of `5`) | `0.918 ms` (`2` results) | `< 100 ms` |
| Prefix search (avg of `5`) | `0.361 ms` (`5` results) | n/a |
| Fuzzy typo search (avg of `5`) | `0.220 ms` (`7` results) | `< 200 ms` |
| Cached query lookup (`cacheHit=true`) | `0.007 ms` | n/a |
| Node `heapUsed` | `9.83 MB` | n/a |

Index counts reported during the same run: `recordCount: 600`, `uniqueCinCount: 600`, `uniqueCurrentNames: 417`, `uniquePreviousNames: 84`, `populatedOldNames: 90`, `uniqueTokens: 40`, `totalPostings: 2684`, `prefixEntries: 271`, `fuzzyTerms: 38`, `fuzzyDeleteEntries: 1193`, `cache.maxEntries: 100`.

## 2. Verified live `SearchEngine` query matrix

Executed directly against `js/search/search-engine.js` and `data/companies.json`:

| Query | Count | `queryType` | Top match / behavior |
| --- | ---: | --- | --- |
| `U33701WB2020PTC143155` | `1` | `exact_cin` | `Udayan Electricals Private Limited` (score `100`) |
| `u96644tg2011plc145073` | `1` | `exact_cin` | `Girnar Trading Limited` (score `100`) |
| `U99999XX2025PTC999999` | `0` | `cin_not_found` | Honest miss, no fuzzy CIN fallback |
| `U33701WB2020PTC143154` | `0` | `cin_not_found` | One-digit-off CIN returns `0` |
| `Manthan Logistics Private Limited` | `7` | `exact_current_name` | `5` exact tier-`95` matches, plus `Manthan Logistics India Private Limited` and `Manthan Logistics Limited` (`65`) |
| `Indrayani Steels Limited` | `2` | `exact_current_name` | `U80811WB2021PLC107124` (`95`) above `Girnar Trading Limited` (`90`) |
| `Everline Software Pvt Ltd` | `3` | `strong_token_match` | `Everline Software India Private Limited` (`65`) |
| `Everline Software Solutions` | `3` | `strong_token_match` | `Everline Software India Private Limited` (`65`) |
| `Manthan Logistcs` | `7` | `typo_tolerant_match` | All `7` `Manthan Logistics*` records (`60`), no unrelated noise |
| `Aarohan Agroo` | `3` | `typo_tolerant_match` | Top `U84883GJ2013PLC125071` (`Aarohan Agro Limited`, `60`) |
| `Everline Foods Pvt Ltd` | `1` | `exact_previous_name` | `Quillon Agro India Private Limited` (`90`) |
| `U84883GJ2013PLC125071` | `1` | `exact_cin` | `Aarohan Agro Limited` (`100`) |
| `Harbourly Trading Private Limited` | `2` | `exact_previous_name` | `U98736TG2000PTC157129` (`90`), `U23118KA1990PLC114796` (`65`) |
| `West Bengal` / `Uttar Pradesh` / `Tamil Nadu` | `0` | `no_results` | State strings do not falsely match names |
| `Limted` / `Prvate` | `0` | `no_results` | Legal suffixes excluded from fuzzy index |
| `Reliance Industries Limited` / `Relience` | `0` | `no_results` | Absent from supplied synthetic dataset |

## 3. Manual / scripted verification recorded in this workspace

- **HTTP server security & routing (`Fronend-Server.py`):** `17/17` valid `GET` requests returned `200`; `49/49` invalid, restricted, hidden, directory, and encoded traversal `GET`/`HEAD` requests returned identical custom `404.html` (`404`, `text/html; charset=utf-8`, `X-Robots-Tag: noindex, nofollow`); `POST` returned `405`.
- **Static DOM hygiene:** `0` occurrences of `innerHTML`, `outerHTML`, `document.write` in `js/`; `0` inline `style=` attributes in `index.html` and `404.html`.
- **Headless Chromium CDP checks:** Verified dark/light themes, `404.html` (`CLS: 0`, desktop `1440x900` and mobile `412x915`), custom dropdown portal (`ArrowDown`/`ArrowUp`/`Escape`/auto-flip/single-open), `Quick Lookup` filter reset, `bfcache` (`pageshow.persisted: true`), and SVG right-click/drag blocking across inline, `<img>`, dynamic, and Shadow DOM SVGs (allowing PNG/text/input context menus).

## 4. What has NOT been tested

Do not claim coverage for these environments until executed manually:

- **Other browsers:** Firefox, Safari (desktop/iOS), Microsoft Edge.
- **Physical mobile devices:** Android Chrome hardware, iPhone Safari touch/viewport behavior.
- **Assistive technology:** NVDA, JAWS, VoiceOver, TalkBack screen-reader announcements.
- **Live production deployment:** Deployed Vercel HTTPS URL, TLS/HSTS headers, real-user Core Web Vitals (`INP`).
- **Post-SVG-guard Lighthouse re-run:** Latest bundle hashes after adding `js/ui/svg-context-guard.js` have not been re-audited in Lighthouse CLI.
