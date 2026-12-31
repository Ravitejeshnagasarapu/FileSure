# Search Scalability and Complexity Analysis

This document describes the hardened FileSure frequency-aware, multi-stage hybrid search engine implemented in `js/search/`. Every measured figure below comes from direct Node.js (`v26.15.1`) and Headless Chrome (`159.0.0.0`) runs on `win32 10.0.26300` (`11th Gen Intel(R) Core(TM) i7-11370H @ 3.30GHz`, `8` cores, `15.75 GB` RAM).

## 1. Notation

| Symbol | Meaning | Real Dataset (`companies.json`) |
| --- | --- | --- |
| `N` | Total company records indexed | `600` |
| `V` | Unique normalized vocabulary tokens | `40` (`38` core + `2` legal suffixes) |
| `Q` | Normalized tokens in a query | Typically `1` to `5` |
| `L` | Average token length (characters) | `~7.2` chars |
| `P` | Posting list length (`documentFrequency`) for a token | `1` to `600` (`Limited`) |
| `C` | Retrieved candidate companies entering Stage A | Typically `1` to `49` (default `candidateBudget = 1,000`) |
| `R` | Stage B reranked candidates receiving full hybrid scoring | Default `rerankBudget = 150` (never silently truncates total matches) |
| `K` | Requested page/result limit (`limit` / `resultLimit`) | `null` (all eligible matches) or positive integer |
| `d` | Maximum deletion/edit distance (`maxFuzzyDistanceForLength`) | `0` (`<=2`), `1` (`len=3`), `2` (`len>=4`) |

## 2. Result Contract and Pagination Guarantees

`SearchEngine.search(query, options)` explicitly separates retrieval/reranking budgets from total matches and pagination:

```js
{
  results,                // Slice returned for (offset, limit)
  totalMatches,           // Filtered eligible match count
  totalUnfilteredMatches, // Count prior to state/status/onlyWithOldName filters
  totalMatchesExact,      // true iff totalMatches counts all eligible records
  offset,                 // Integer >= 0
  limit,                  // Positive integer or null (all eligible matches)
  hasMore,                // true iff more matching records remain past offset + results.length
  truncated,              // true iff results returned < totalMatches or safety cap hit
  candidatesRetrieved,    // C
  cheapRankedCount,       // Stage A count
  rerankedCount,          // Stage B count (R)
}
```

- **No silent `150`-result truncation:** When `limit = null` (or when paginating past `rerankBudget`), the top `rerankBudget = 150` records get full Stage B hybrid scoring and breakdown, and remaining eligible matches stay in a deterministic cheap-ranked tail (`stageRank: 0`, sorted by cheap score -> `normalizedName` -> `CIN` ascending). On `companies.json`, `"Private"` returns all `506`, `"Limited"` returns all `600`, and `"in"` returns all `> 150` matches (`totalMatchesExact: true`, `truncated: false`).
- **Complete non-relevance sorting:** `name_asc`, `cin_asc`, `state_asc`, `status_asc`, `date_*`, and `capital_*` bypass `candidateBudget` and `rerankBudget` so sorting operates across 100% of eligible records. On large datasets (`100k–1M`) with broad tokens (`"agro"`), this honest full scan is why `paginated` (`name_asc`) costs `328 ms` at `100k` and `4.8–6.4 s` at `1M`.
- **Huge unrefined tail safety cap:** `maxTailMaterialize = 25000` guards browser tabs against materializing `720,000` row objects on unrefined suffix queries across `1M` rows. If hit, `totalMatchesExact` (when filtered/multi-term) becomes `false` and `truncated` becomes `true`, and `js/ui/renderer.js` displays `"+"` and a partial-set notice.
- **Exact vs fuzzy pagination:** Browse, exact CIN, exact name, filtered browse, and non-relevance sorts guarantee complete pagination (`5,200`-match test suite verified zero duplicates and zero missing CINs). Fuzzy candidate expansion remains bounded (`maxFuzzyCandidates = 18`, `maxNgramCandidates = 18`, `maxPrefixCandidates = 25`), so pagination over fuzzy queries is complete only over the bounded fuzzy candidate set.
- **Cache key:** Includes normalized query, `state`, `status`, `onlyWithOldName`, `sortBy`, `sortDir`, `offset`, `limit`, `candidateBudget`, and `rerankBudget`. Both query and fuzzy-token LRU caches clear on `setDataset()`.

## 3. Exact Entity Ranking Hierarchy

1. Exact CIN (`100`)
2. Exact normalized current company name (`95`)
3. Exact normalized previous company name (`90`)
4. Exact current core-name token sequence (`88`, `exactSequencePriority: 2`)
5. Exact previous core-name token sequence (`88`, `exactSequencePriority: 1`)
6. Reordered full core-token set (`88`, `exactSequencePriority: 0`)
7. Current / previous name prefix (`85` / `80`) and substring (`75` / `70`)
8. Strong token match (`65`) ordered with IDF-weighted `distinctiveCoverage` (zero hardcoded low-value word lists)
9. High-confidence typo-tolerant match (`60`)
10. Lower-confidence approximate match (`52`)

Within any tier: `stageRank` -> `statePriority` -> `statusPriority` -> `coreCoverage` -> `distinctiveCoverage` -> `hybridScore` -> `coverage` -> `avgSimilarity` -> `fieldPriority` -> `orderScore` -> `bm25Score` -> `lengthDelta` -> `normalizedName` -> `CIN` ascending.

## 4. Complexity Table

| Pipeline Stage | Best / Expected Time | Worst-Case / Output-Sensitive Time | Auxiliary Space |
| --- | --- | --- | --- |
| Index build | `O(N * L_name + V * C(L, d))` | `O(N * L_name + V * C(min(L, 24), 2))` | `O(N + postings + delEntries)` |
| Cache hit (LRU `100`) | `O(Q * L)` | `O(Q * L)` | `O(1)` |
| Exact CIN / exact name hash | `O(1)` avg | `O(N)` collision | `O(N)` |
| Token resolution (prefix/fuzzy/n-gram) | `O(Q * (C(L, d) + T_cand * L))` | `O(Q * maxBucketSize)` | `O(1)` DP scratch (`Int32Array`), `O(256)` fuzzy LRU |
| Rare-token-first retrieval | `O(P_min + \|anchor\| * Q)` | `O(N)` for non-relevance broad sort; `O(candidateBudget)` for Top-K relevance | `O(C)` |
| Suffix check (`private` / `limited`) | `O(\|anchor\|)` | `O(C)` | `1 B / company` (`Uint8Array`) |
| Stage A cheap pre-ranking | `O(C log R)` (skipped if `C <= R`) | `O(C log C)` when materializing tail | `O(C)` |
| Stage B hybrid scoring | `O(R * Q)` | `O(N * Q)` for non-relevance broad sort | `O(R)` |
| Empty filtered browse | `O(min(\|S_state\|, \|S_status\|))` | `O(N)` unfiltered | `O(N)` (`stateIndex`, `statusIndex`, `oldNameMask`) |
| Top-K selection (`selectTopK`) | `O(C_f log K)` | `O(C_f log C_f)` when `K >= C_f` | `O(K)` |

## 5. Measured Performance and Isolated Memory (`scratch/final_comparable_bench.mjs`)

All `7` datasets ran in fresh isolated Node.js subprocesses (`--expose-gc --max-old-space-size=6144`) across the same `15` query categories (`exact_cin`, `exact_name`, `exact_prev`, `prefix`, `partial_token`, `typo1`, `typo2`, `transposition`, `token_deletion`, `token_reorder`, `severe_typo`, `nonexistent`, `broad_common`, `filtered`, `paginated` with `sortBy: 'name_asc'`). `0` correctness mismatches across all `7` datasets.

**Comparison caveat:** Prior `BASELINE` numbers (`scalability_bench.mjs`) used an earlier 5-category `resultLimit: null` script without `external`/`arrayBuffers` reporting. The earlier `8e4fc7d` Git commit was not re-benchmarked against this new 15-category matrix in this pass, so no speedup percentage is claimed between unmatched workloads.

### 5.1 Isolated Memory (includes Typed-Array `arrayBuffers`)

| Dataset | Unique Tokens | Del Entries | Build (ms) | Raw Heap (MB) | Inc. Heap (MB) | Inc. `external` / `arrayBuffers` (MB) | Peak Build Delta (MB) | RSS After Index (MB) | Bytes/Co Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `real-600` | `40` | `1,359` | `17.2` | `5.45` | `0.46` | `0.04 / 0.04` | `1.53` | `46.64` | `874 B` |
| `synth-10k-v2000` | `1,998` | `28,338` | `141.7` | `9.04` | `9.83` | `0.74 / 0.74` | `40.00` | `106.43` | `1,108 B` |
| `synth-10k-v10000` | `6,181` | `86,087` | `222.5` | `9.04` | `26.96` | `0.92 / 0.92` | `48.00` | `139.12` | `2,923 B` |
| `synth-100k-v5000` | `5,019` | `65,880` | `769.4` | `43.79` | `41.44` | `6.82 / 6.82` | `73.42` | `285.36` | `506 B` |
| `synth-100k-v50000` | `42,387` | `512,790` | `2,402.2` | `44.41` | `191.13` | `9.17 / 9.17` | `417.11` | `530.12` | `2,100 B` |
| `synth-1m-v5000` | `5,019` | `65,880` | `8,311.3` | `391.32` | `172.84` | `71.74 / 71.74` | `207.29` | `1,303.98` | `256 B` |
| `synth-1m-v100000` | `100,011` | `1,085,609` | `12,976.5` | `399.25` | `585.16` | `70.46 / 70.46` | `617.78` | `1,948.51` | `687 B` |

### 5.2 Latency Matrix (`limit: 10` vs `limit: null`, uncached median across reps)

| Dataset | Mode (`q x reps`) | Overall p50 / p95 (ms) | `exact_cin` p50 | `exact_name` p50 | `typo1` p50 | `filtered` p50 | `broad_common` p50 | `paginated` (`name_asc`) p50 | Cached p50 | Avg JSON Serialize (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `real-600` | `limit: 10` (`300 x 3`) | `0.131 / 1.148` | `0.013` | `0.087` | `0.103` | `0.017` | `0.101` | `1.091` | `0.007` | `0.018` |
| `real-600` | `limit: null` (`300 x 3`) | `0.102 / 1.205` | `0.026` | `0.122` | `0.118` | `0.027` | `0.159` | `1.431` | `0.004` | `0.039` |
| `synth-10k-v2000` | `limit: 10` (`225 x 3`) | `0.127 / 21.338` | `0.040` | `0.061` | `1.034` | `0.018` | `0.422` | `22.359` | `0.004` | `0.014` |
| `synth-10k-v2000` | `limit: null` (`225 x 3`) | `0.130 / 20.578` | `0.047` | `0.057` | `1.021` | `0.026` | `0.877` | `21.292` | `0.003` | `0.203` |
| `synth-10k-v10000` | `limit: 10` (`225 x 3`) | `0.175 / 20.958` | `0.038` | `0.045` | `0.716` | `0.019` | `0.438` | `21.510` | `0.006` | `0.014` |
| `synth-10k-v10000` | `limit: null` (`225 x 3`) | `0.161 / 20.460` | `0.049` | `0.047` | `0.721` | `0.026` | `0.854` | `21.845` | `0.004` | `0.176` |
| `synth-100k-v5000` | `limit: 10` (`90 x 3`) | `0.369 / 76.844` | `0.053` | `0.261` | `1.532` | `0.038` | `0.554` | `328.763` | `0.004` | `0.020` |
| `synth-100k-v5000` | `limit: null` (`90 x 3`) | `0.431 / 336.447` | `0.057` | `0.253` | `2.068` | `0.096` | `11.280` | `347.587` | `0.005` | `2.510` |
| `synth-100k-v50000` | `limit: 10` (`60 x 2`) | `1.067 / 326.703` | `0.054` | `0.096` | `3.705` | `0.058` | `0.709` | `328.015` | `0.005` | `0.023` |
| `synth-100k-v50000` | `limit: null` (`60 x 2`) | `1.015 / 359.581` | `0.105` | `0.134` | `3.658` | `0.140` | `24.886` | `363.613` | `0.006` | `2.258` |
| `synth-1m-v5000` | `limit: 10` (`30 x 1`) | `0.829 / 626.946` | `0.062` | `0.829` | `14.620` | `0.193` | `0.742` | `6,385.833` | `0.007` | `0.026` |
| `synth-1m-v5000` | `limit: null` (`30 x 1`) | `1.244 / 4,873.310` | `0.101` | `1.229` | `10.503` | `0.517` | `249.906` | `5,360.528` | `0.010` | `39.614` |
| `synth-1m-v100000` | `limit: 10` (`15 x 1`) | `2.343 / 491.607` | `0.104` | `0.324` | `7.136` | `0.093` | `0.861` | `491.607` | `0.010` | `0.027` |
| `synth-1m-v100000` | `limit: null` (`15 x 1`) | `5.453 / 4,838.470` | `0.063` | `0.166` | `6.647` | `0.248` | `118.556` | `4,838.470` | `0.007` | `27.231` |

*Notes:*
- `fuzzyCacheHitRate` was `0` in uncached runs because `engine.invalidateCache()` clears both query and fuzzy-token LRU caches; `cachedHitRate` was `1.0` (`100%`) in cached runs.
- `synth-1m-v100000` (`1M` records, `100,011` unique tokens) finished cleanly in `1.95 GB` RSS (`12.98 s` build), confirming the client-side boundary clearly: `exact_cin`, `exact_name`, `filtered`, and Top-10 `broad_common` stay `< 1 ms`, while un-truncated `name_asc` pagination on broad tokens (`492 ms–6.39 s`) and `13 s` build time / `~2 GB` RSS belong on a backend service.

## 6. Browser vs Server Scalability Boundary

| Scale Trigger | Recommended Tier | Key Pattern |
| --- | --- | --- |
| `600` to `~25k` records (low vocab) | Current client-side Worker engine | Static JSON + compact typed-array indexes |
| `50k` to `500k` records | PostgreSQL (`pg_trgm` GIN + `tsvector` FTS) | B-tree CIN, partial state/status indexes, keyset/offset SQL pagination |
| `500k` to `10M+` records | Meilisearch / Typesense | Automaton fuzzy matching, faceted bitsets, immutable snapshot swaps |
| `10M+` records | Elasticsearch / OpenSearch or Rust/Go SymSpell daemon | Sharded compressed postings (Roaring/FOR), Stage A/B reranking, caching |
