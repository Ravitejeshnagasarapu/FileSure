# 02 - Search Engine Architecture

## 1. Design overview

FileSure uses a generic, dataset-wide **hybrid indexed similarity search engine** built in pure Vanilla ES Modules. Loading, schema validation, index construction, querying, and autocomplete suggestions execute inside a dedicated module Web Worker (`js/workers/search-worker.js`) with a lazy main-thread fallback (`js/search/fallback-loader.js`).

> **Runtime detail:** The browser fetches `data/companies.json` (`600` records) directly, validates every record, freezes each object (`Object.freeze`), and builds all indexes once at startup. No CSV parsing happens in the browser, and zero company names, CINs, aliases, or typo mappings are hardcoded.

## 2. Query flow

```mermaid
flowchart TD
    A["User input, suggestion pill, filter, or URL param"] --> B["SearchController (180 ms debounce or immediate)"]
    B --> C{"Worker available?"}
    C -->|Yes| D["WorkerSearchClient -> search-worker.js"]
    C -->|No / init failed| E["fallback-loader.js -> main-thread SearchEngine"]
    D --> F["SearchEngine.search(query, options)"]
    E --> F
    F --> G["LRU cache check (max 100 entries)"]
    G -->|Hit| R["Return cached outcome (cacheHit: true)"]
    G -->|Miss| H["normalizeQuery (NFKC, punctuation, Pvt/Ltd)"]
    H --> I{"Empty or CIN?"}
    I -->|Empty| J["All records -> applyFilters -> sortResults"]
    I -->|CIN| K["CinIndex O(1) lookup (no fuzzy CIN)"]
    I -->|Name| L["Controlled union: Exact + Inverted + Prefix + FuzzyDelete + Ngram + Split"]
    L --> M["5-signal hybrid scoring (DL/Ngram/Token/Prefix/Phonetic) + dynamic thresholds"]
    M --> N["Separated rankingTier (95..52) + multi-token confidence gate"]
    N --> O["applyFilters -> compareRankedEntries or sortResults"]
    K --> O
    O --> Q["Store in LRU cache with telemetry & phase timings"]
    J --> Q
    Q --> S["SearchController drops stale queryVersion, renders 20/page"]
```

## 3. Search module map (`js/search/`, `14` modules)

| Module | Responsibility |
| --- | --- |
| `normalizer.js` | Unicode `NFKC`, lowercasing, punctuation folding, whitespace collapsing, `pvt -> private` / `ltd -> limited`, tokenization, and CIN detection |
| `cin-index.js` | `Map` keyed by normalized CIN for average `O(1)` case-insensitive exact lookup |
| `inverted-index.js` | Positional inverted index with BM25-style scoring (`k1 = 1.2`, `b = 0.75`); legal-suffix-only exact pulls are skipped when core tokens exist |
| `prefix-index.js` | Prefix hash map (`2..14` chars, cap `25` terms) reporting `postingCount` |
| `levenshtein.js` | Banded `Int32Array` `boundedLevenshtein` and 3-row `boundedDamerauLevenshtein` (transposition = `1` edit, early exit), `commonPrefixRatio`, `lcsLength` |
| `phonetic.js` | Lightweight Metaphone-inspired encoder and consonant skeleton (capped at `5%` weight; never passes alone) |
| `ngram-index.js` | Precomputed character bigram (`2`) & trigram (`3`) inverted index with `maxBucketSize` guard, Dice & Jaccard similarity, cap `18` |
| `fuzzy-search.js` | SymSpell-inspired deletion map (`maxDist = 2` for len `>= 4`, cap `18`) verified with `boundedDamerauLevenshtein` |
| `similarity.js` | Normalized 5-signal scorer (`SIMILARITY_WEIGHTS`), length-aware `passesTokenConfidence`, `getTokenConfidenceThreshold`, and `isHighConfidenceToken` |
| `index-builder.js` | Precomputes normalized text, core token sets, n-gram sets, phonetic codes, and posting telemetry once at startup |
| `ranking.js` | Defines `MATCH_TIERS` (`100..52`), `computeWordOrderScore`, `compareCinAsc`, and deterministic `compareRankedEntries` |
| `search-engine.js` | Controlled candidate union, merged-token splitter (`_trySplitMergedToken`), separated `rankingTier`/`hybridScore`/`similarityBreakdown`, telemetry & phase timings, LRU `100` cache |
| `search-controller.js` | `180 ms` debounce, pending indicator, duplicate-signature skipping, `queryVersion` stale guard |
| `fallback-loader.js` | Lazy main-thread fallback if Worker is unavailable |

## 4. Calibrated similarity weights & thresholds

| Signal | Weight | Notes |
| --- | ---: | --- |
| Damerau-Levenshtein (`dlSim`) | `34%` | Banded DP with adjacent transpositions = `1` edit and early exit |
| Character n-gram (`ngramSim`) | `30%` | Bigram + trigram Dice/Jaccard blend from precomputed sets |
| Token similarity (`tokenSim`) | `22%` | `0.75 * LCS/maxLen + 0.25 * minLen/maxLen` |
| Prefix similarity (`prefixSim`) | `9%` | Common prefix ratio (rewarded, never mandatory) |
| Phonetic + skeleton (`phoneticSim`) | `5%` | Strictly forbidden from passing without lexical/n-gram support |

Length-aware token thresholds:
- `1..2` chars: exact or prefix only (no fuzzy)
- `3` chars: `0.68` single / `0.58` multi-token (`dlSim >= 0.60`)
- `4` chars: `0.64` single / `0.50` multi-token (`ngramSim >= 0.38`), or multi-token `dlSim >= 0.58 && tokenSim >= 0.62 && score >= 0.43`
- `5..7` chars: `0.50` single / `0.46` multi-token, or `dlSim >= 0.66 && tokenSim >= 0.68 && score >= 0.45`
- `8+` chars: `0.49` single / `0.44` multi-token

## 5. Separated ranking tiers vs similarity scores

`rankingTier` (also mirrored on `score` for compatibility) is **not** a percentage; `hybridScore` (`0..1`) and `similarityBreakdown` expose the actual normalized similarity signals. The company drawer displays `tier <N>` (plus `sim <0.xx>` when `< 1`).

| Tier key | Label | `rankingTier` |
| --- | --- | ---: |
| `exact_cin` | Exact CIN | `100` |
| `exact_current_name` | Exact company name | `95` |
| `exact_previous_name` | Exact previous name | `90` |
| `normalized_full_name` | Normalized name match | `88` |
| `current_name_prefix` | Name prefix match | `85` |
| `previous_name_prefix` | Previous name prefix | `80` |
| `current_name_substring` | Name phrase match | `75` |
| `previous_name_substring` | Previous name phrase | `70` |
| `strong_token_match` | Token match (`coreCoverage === 1`) | `65` |
| `typo_tolerant_match` | Typo-tolerant match (high-confidence fuzzy) | `60` |
| `approximate_match` | Approximate match (partial/moderate hybrid) | `52` |

Tie-breaking within the same tier: `coreCoverage` -> `hybridScore` -> `coverage` -> `avgSimilarity` -> `fieldPriority` -> `orderScore` -> `bm25Score` -> `lengthDelta` -> `normalizedName` -> ascending `company_number`.

## 6. Verified index counts & telemetry

On `data/companies.json` (`600` records, `42` raw tokens -> `40` normalized -> `38` core tokens):
- `totalPostings` (inverted): `2,684`
- `prefixEntries` / `prefixPostings`: `271` / `277`
- `fuzzyDeleteEntries` / `fuzzyDeletePostings`: `1,359` / `1,360`
- `ngramBigramEntries` / `ngramBigramPostings`: `142` / `263`
- `ngramTrigramEntries` / `ngramTrigramPostings`: `201` / `227`
- Build time & incremental heap (`--expose-gc`): `7.77 ms`, `3.34 MB` (`5.17 MB` -> `8.51 MB`)

Every search response includes `telemetry` (`candidateCount`, `companyEvaluations`, `fuzzyTokenComparisons`, `editDistanceCalls`, `ngramScoringCalls`, `retrievalSources`) and `timings` (`indexLookupMs`, `candidateRetrievalMs`, `candidateFilteringMs`, `editDistanceMs`, `ngramScoringMs`, `rankingMs`, `totalMs`).

Note: `getSuggestions()` scans up to `84` unique previous display names (`displayNames.previous`) when `< limit` suggestions remain; on millions of records that lookup would migrate to `PrefixIndex`.

For benchmark metrics and methodology, see [07-testing-and-validation.md](./07-testing-and-validation.md). For future enterprise architecture, see [09-production-scalability.md](./09-production-scalability.md).
