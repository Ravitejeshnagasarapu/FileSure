# 07 - Testing and Validation

## 1. Automated test suite

Run the complete test suite from inside `FileSure/`:

```bash
node tests/run-all.js
```

Latest verified run (Node.js `v26.15.1`): **`12/12` suites passed (`0` failed)**.

| Suite file | Focus |
| --- | --- |
| `tests/test-cin-search.js` | Exact and case-insensitive CIN lookup, missing CIN returns `0` |
| `tests/test-data-validation.js` | Exact 7-field schema, `600` records, `600` unique CINs, duplicate rejection |
| `tests/test-filters.js` | Independent/combined filters, cache isolation, sorting |
| `tests/test-fuzzy-search.js` | Bounded Levenshtein and deletion index, core typo queries |
| `tests/test-hybrid-search.js` | Damerau-Levenshtein, `NgramIndex`, phonetic collapse, `15` multi-company typo cases, suffix-first `tier 88` alignment, telemetry/timings, `11` negatives, `150` generated dataset-driven queries (`R@1=100.0%`, `R@10=100.0%`, `p95=0.61 ms`) |
| `tests/test-name-search.js` | Exact current/previous names, abbreviations, duplicate-name results, reversed order |
| `tests/test-normalizer.js` | NFKC, punctuation folding, `Pvt`/`Ltd` expansion, `isCinLike` |
| `tests/test-pagination.js` | `DEFAULT_PAGE_SIZE = 20`, clamping after filter narrowing, cross-page uniqueness (`600` unique across `30` pages) |
| `tests/test-pagination-and-contract.js` | Zero silent `150`-result truncation (`"Private"=506`, `"Limited"=600`, `"in">150`), Top-10 explicit `truncated=true`, `5,200`-match browse + relevance + filter pagination with zero duplicates/missing CINs, `name_asc`/`cin_asc`/`state_asc`/`status_asc` across all `5,200` records, `offset` cache-key isolation, dataset replacement invalidation, exact core-sequence priority (`2 > 1 > 0`), IDF distinctive-token weighting |
| `tests/test-performance.js` | Load, index build (`< 500 ms`), exact CIN (`< 20 ms`), name (`< 100 ms`), fuzzy (`< 200 ms`) |
| `tests/test-pipeline-optimizations.js` | `120` randomized `selectTopK` vs full-sort equality tests, duplicate-company deterministic ordering, rare-token-first posting traversal, secondary filter indexes (`stateIndex`, `statusIndex`, `oldNameMask`), `resultLimit` cache-key isolation, fuzzy telemetry + fuzzy LRU cache hits, `stageTimings` |
| `tests/test-ranking.js` | Tier precedence (`100 > 95 > 90`), deterministic CIN tie-break, repeat determinism |

### Latest `test-performance.js` output (Node.js `v26.15.1`, `600` records)

| Metric | Observed | Threshold |
| --- | ---: | ---: |
| Dataset load + parse | `0.493 ms` | n/a |
| Index build time | `15.070 ms` | `< 500 ms` |
| Exact CIN lookup (avg of `5`) | `0.082 ms` (`1` result) | `< 20 ms` |
| Exact current name (avg of `5`) | `0.820 ms` (`7` results) | `< 100 ms` |
| Exact previous name (avg of `5`) | `0.169 ms` (`2` results) | `< 100 ms` |
| Prefix search (avg of `5`) | `0.434 ms` (`5` results) | n/a |
| Fuzzy typo search (avg of `5`) | `0.460 ms` (`7` results) | `< 200 ms` |
| Cached query lookup (`cacheHit=true`) | `0.029 ms` | n/a |
| Node `heapUsed` | `7.88 MB` | n/a |

## 2. Search-quality evaluation: exact entity vs company group

Two separate relevance definitions are reported and never conflated:
- **Exact entity relevance (`|R| = 1`):** whether the single target CIN was retrieved and ranked.
- **Company-group relevance (`|R| >= 1`):** whether any company sharing the same normalized core name (current or previous) was retrieved.

### Independent-template held-out evaluation (`300` odd-indexed companies x `7` = `2,100` queries)

Uses distinct typo transformations (`qwerty_sub`, `vowel_sub`, `double_cons`, `drop_middle_both`, `rev_adj_reordered`) not shared with the earlier development generator. **Independence caveat:** `108/176` (`61.36%`) of held-out base name pairs still overlap with dev companies because the `600`-row synthetic corpus draws from a `25 x 12` name pool.

| Metric | Exact Entity | Company Group |
| --- | ---: | ---: |
| Hit@1 | `55.29%` (`100.0%` unambiguous, `n=168`; `51.40%` ambiguous, `n=1,932`) | `100.0%` |
| Hit@5 | `98.81%` | `100.0%` |
| Hit@10 | `100.0%` | `100.0%` |
| Recall@5 / Recall@10 | n/a | `87.13% / 88.59%` |
| Precision@5 | n/a | `99.46%` |
| MRR / MAP | `MRR 0.7281` | `MRR 1.0000 / MAP 0.8859` |
| Zero-result rate | `0.0%` (`0` missing/rejected) | `0.0%` |

### Exact full-name query across all `600` records

- Unambiguous names (`n = 60`, `|R| = 1`): Exact CIN Hit@1 **`100.0%`**.
- Ambiguous duplicate groups (`n = 540`, `|R| > 1`): Exact CIN Hit@1 `66.11%`, Hit@5 `100.0%`, Present `100.0%`. Group Hit@1 `100.0%`, Precision@5 `100.0%`, MRR `1.0000`.

### High-cardinality synthetic quality (`10,000` distinct brand tokens, `n = 200`)

- Exact name Hit@1: **`100.0%`**
- Adjacent transposition Hit@1: **`99.0%`**
- Nonexistent query false positives: **`0.0%`**

### Prior severe adversarial audit (`n = 200`, `SEED=20261231`)

- Group Hit@1 `89.5%`, Hit@10 `90.0%`, Zero-result `10.0%` (`21` failures documented):
  - `4` candidate retrieval failures (`evvgori`, `deyaan`, `irrner`, `DL=3` on len `6-7`, `ng=0.16-0.21`).
  - `16` confidence/multi-token gate failures (`4` `DL=3` len-`7` tokens with `dlSim=0`, `12` dual `2`-edit queries where len `3-4` tokens like `aho`/`ego`/`agu`/`onra`/`ipra` have `ng=0.00-0.16`).
  - `1` ranking-tie failure (`westbooki onra`: `onra` rejected below confidence threshold, leaving `Westbrooke Infra` tied at `#7`).
- Decision: **thresholds intentionally kept conservative** rather than globally loosened for `43-67%`-corrupted tokens.

### Realistic-looking negative queries (`n = 12`)

- `10/12` returned **`0` results** (`Tata Motors`, `Infosys Consulting`, `Reliance Retail`, `Wipro Digital`, `Bajaj Housing`, `Zomato Hyperpure`, `Razorpay Software`, `Swiggy Instamart`, `Manthan Banking`, `Girnar Telecom`).
- `2/12` (`"Aarohan Motors Private Limited"`, `"Everline Airlines Limited"`) returned partial `approximate_match` (`tier 52`) solely because `"Aarohan"` and `"Everline"` exist verbatim in `companies.json`.

## 3. Production-bundle browser verification (Headless Chrome `159.0.0.0`)

Verified via `prepare-public.mjs` (`20` allowlisted files) + `Fronend-Server.py --dir public`:

- Restricted URL probes (`/docs/README.md`, `/tests/run-all.js`, `/Fronend-Server.py`, `/js/search/search-engine.js`, `/vercel.json`, `/scripts/prepare-public.mjs`): all `6/6` returned HTTP **`404`**.
- Broad queries without silent `150`-result truncation: `"Private"` -> `506` (`totalMatchesExact=true`, `truncated=false`, page 26 has `6` rows), `"Limited"` -> `600`.
- UI flows verified: `180 ms` debounced input + pending indicator, empty-result message, previous-name (`Everline Foods Pvt Ltd` -> `Quillon Agro India Private Limited`, `tier 90`), combined filter + sort, lazy company drawer (open/close + `tier 60, sim 0.77` display), `/` keyboard shortcut, Shadow DOM `<theme-toggle>` switch + reload persistence (`dark -> light`), mobile `390x844` zero horizontal overflow, Worker fallback (`window.Worker = undefined` -> `"Private"` returns `506`).
- `500` Worker round-trips (`limit: 20`): cold init `312 ms`, Worker round-trip p50 `0.1 ms` / p95 `0.3 ms` / p99 `1.8 ms`, engine exec p50 `0.0 ms` / p95 `0.1 ms` / p99 `0.2 ms`, input-to-render (`n=30`) p50 `33.3 ms` / p95 `36.3 ms`, heap `3.48 MB -> 7.67 MB`, `0` long tasks, `0` CSP/console/page/network errors.

## 4. Untested environments

- Firefox (not installed on this machine), Safari (desktop/iOS), physical mobile hardware, screen readers (NVDA/VoiceOver/TalkBack), live Vercel HTTPS deployment, and GitHub remote verification remain pending.
