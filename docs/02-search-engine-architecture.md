# 02 - Search Engine Architecture

## 1. Design overview

FileSure replaces naive full-array scanning with an in-memory hybrid index built once after fetching `data/companies.json`. All dataset loading, validation, indexing, querying, and live suggestion generation run inside a dedicated module Web Worker (`js/workers/search-worker.js`) when supported, keeping typing and animations responsive on the main thread. If `Worker` is unavailable or initialization fails, `js/app.js` dynamically imports `js/search/fallback-loader.js` and runs the same `SearchEngine` class on the main thread.

> **Important runtime detail:** The browser does **not** parse `companies.csv` at runtime. It fetches `data/companies.json` directly via `js/data/data-loader.js`, validates every record with `js/data/data-validator.js`, freezes each object (`Object.freeze`), and passes the array into `SearchEngine`.

## 2. Query flow

```mermaid
flowchart TD
    A["User input, suggestion pill, filter, or URL param"] --> B["SearchController (180 ms debounce or immediate)"]
    B --> C{"Worker available?"}
    C -->|Yes| D["WorkerSearchClient -> postMessage to search-worker.js"]
    C -->|No / init failed| E["fallback-loader.js -> main-thread SearchEngine"]
    D --> F["SearchEngine.search(query, options)"]
    E --> F
    F --> G["LRU cache check (max 100 entries)"]
    G -->|Hit| R["Return cached outcome (cacheHit: true)"]
    G -->|Miss| H["normalizeQuery (NFKC, punctuation, Pvt/Ltd)"]
    H --> I{"Empty query?"}
    I -->|Yes| J["All records -> applyFilters -> sortResults"]
    I -->|No| K{"isCinLike(query)?"}
    K -->|Yes| L["CinIndex O(1) Map lookup (no fuzzy CIN)"]
    K -->|No| M["Exact name maps + InvertedIndex + PrefixIndex + FuzzyIndex"]
    M --> N["Match tiers (95..60) + core-token quality gate"]
    N --> O["applyFilters (state, status, onlyWithOldName)"]
    L --> O
    O --> P["compareRankedEntries or sortResults"]
    P --> Q["Store in LRU cache and return outcome"]
    J --> Q
    Q --> S["SearchController ignores stale queryVersion, renders 20/page"]
```

## 3. Search module map

| Module | Responsibility |
| --- | --- |
| `js/data/data-loader.js` | Fetches `./data/companies.json`, parses JSON, calls `validateDataset`, rejects invalid data, and freezes each record |
| `js/data/data-validator.js` | Verifies exact 7-key schema, non-empty strings, valid ISO calendar dates, non-negative finite capital, duplicate CINs, and exact duplicates |
| `js/search/normalizer.js` | Applies Unicode `NFKC`, lowercasing, punctuation folding, whitespace collapsing, `pvt -> private` / `ltd -> limited` expansion, tokenization, and CIN detection (`isExactCinFormat`, `isCinLike`) |
| `js/search/cin-index.js` | `Map` keyed by normalized CIN for average `O(1)` case-insensitive lookup |
| `js/search/inverted-index.js` | Positional inverted index tracking `currentPositions`, `previousPositions`, `tfCurrent`, `tfPrevious`, document lengths, IDF, and BM25-style scoring (`k1 = 1.2`, `b = 0.75`) |
| `js/search/prefix-index.js` | Hash map of prefixes of length `2..14` pointing to vocabulary `Set`s, returning up to `25` shortest-first token expansions |
| `js/search/levenshtein.js` | Banded `Int32Array` two-row Levenshtein distance with early exit and length thresholds (`0` for length `<= 3`, `1` for `4..7`, `2` for `>= 8`) |
| `js/search/fuzzy-search.js` | SymSpell-inspired deletion index (`MAX_DELETE_INPUT_LENGTH = 24`) excluding `private` and `limited`; verifies candidate terms via `boundedLevenshtein`, returning up to `12` candidates |
| `js/search/index-builder.js` | Precomputes normalized strings and token arrays, populates all six structures, and collects unique display names and index metrics |
| `js/search/ranking.js` | Defines `MATCH_TIERS`, `computeWordOrderScore`, `compareCinAsc`, and deterministic `compareRankedEntries` comparator |
| `js/search/search-engine.js` | Coordinates exact CIN, exact name, prefix, substring, token, and fuzzy lookup, core-token quality gate, filtering, sorting, LRU cache, and `getSuggestions` |
| `js/search/search-controller.js` | Manages `180 ms` debounce, pending spinner callback, duplicate signature skipping, `queryVersion` stale-response dropping, and `AbortController` handle |
| `js/workers/search-worker.js` | Handles `init`, `search`, and `suggest` worker messages and returns status counts and filter metadata |
| `js/search/fallback-loader.js` | Lazy-loaded main-thread equivalent of worker `init` |

## 4. Normalization rules

1. **Unicode normalization:** `value.normalize('NFKC')` handles compatibility forms.
2. **CIN detection (`isCinLike`):** Matches exact 21-character Indian CIN syntax (`^[lu]\d{5}[a-z]{2}\d{4}[a-z]{3}\d{6}$`), partial CIN prefixes (`^[lu]\d{4,}`), or whitespace-free alphanumeric strings of length `>= 10` containing at least `5` digits.
3. **Company name normalization:** Lowercases, replaces non-letter/non-number Unicode sequences (`[^\p{L}\p{N}\s]+`) with spaces, collapses whitespace, and expands `pvt -> private` and `ltd -> limited`.
4. **Core tokens:** Filters out `NON_FUZZY_SUFFIXES` (`private`, `limited`) so generic legal suffixes never trigger false fuzzy matches (queries like `Limted` or `Prvate` return `0` results).

## 5. Candidate generation and quality gate

For non-CIN queries of length `>= 2` (single-character text queries do not run fuzzy/prefix matching):

1. Exact normalized matches are collected from `currentNameIndex` and `previousNameIndex`.
2. Each query token is resolved against `InvertedIndex` (exact term), `PrefixIndex` (prefix expansion, length `>= 2`), and `FuzzyIndex` (deletion candidates verified with `boundedLevenshtein`, excluding `private`/`limited`, length `>= 4`).
3. Note on `exact_previous_name` vs `exact_current_name`: matching documents are evaluated on both current and previous name fields; exact name maps take precedence over prefix, substring, token, and fuzzy tiers.
4. When a query has **more than 1 core token** (`coreTokens.length > 1`):
   - If any candidate reaches substring tier (`score >= 75`) or matches `100%` of core tokens (`coreCoverage === 1`), partial-only noise is dropped. That is why `Manthan Logistcs` keeps all `7` `Manthan Logistics*` records and drops unrelated `Manthan Steels` records.
   - Otherwise, a candidate must match at least `Math.ceil((coreTokens.length * 2) / 3)` core tokens. That prevents 2-word non-company strings like `West Bengal` from falsely matching via a single token.
5. **CIN isolation:** CIN-like queries go solely through `CinIndex.lookup`. If no exact CIN matches, `queryType` is `cin_not_found` and `0` results are returned. Fuzzy matching is never applied to CINs.

## 6. Match tiers and deterministic ranking

| Tier key | Label | Score |
| --- | --- | ---: |
| `exact_cin` | Exact CIN | `100` |
| `exact_current_name` | Exact company name | `95` |
| `exact_previous_name` | Exact previous name | `90` |
| `current_name_prefix` | Name prefix match | `85` |
| `previous_name_prefix` | Previous name prefix | `80` |
| `current_name_substring` | Name phrase match | `75` |
| `previous_name_substring` | Previous name phrase | `70` |
| `strong_token_match` | Token match | `65` |
| `typo_tolerant_match` | Typo-tolerant match | `60` |

When `sortBy === 'relevance'`, ties break deterministically in `compareRankedEntries`:

1. Higher tier `score`
2. Higher `coreCoverage`
3. Higher total `coverage`
4. Higher `avgSimilarity`
5. Higher `fieldPriority` (`2` for current name, `1` for previous name)
6. Higher `orderScore` (`0.75 * orderedPairs/totalPairs + 0.25 * adjacentPairs/totalPairs`)
7. Higher `bm25Score`
8. Smaller `lengthDelta` (`Math.abs(docLength - queryTokens.length)`)
9. Ascending `company_number` (`compareCinAsc`)

## 7. Filtering, sorting, caching, and debouncing

- **Filters (`js/features/filters.js`):** Applied after candidate qualification and before sorting/pagination. Supports independent and combined `state`, `status`, and `onlyWithOldName`.
- **Sorting (`js/features/sorting.js`):** Runs over the entire filtered result array before slicing `20` items for the active page (`relevance`, `name_asc`, `date_desc`, `date_asc`, `capital_desc`, `capital_asc`). All non-relevance modes break ties by ascending CIN.
- **LRU cache (`js/search/search-engine.js`):** `Map` capped at `100` entries. Keys combine normalized query (or CIN prefix), `state`, `status`, `onlyWithOldName`, `sortBy`, and `sortDir`. Cache hits delete and re-insert the key to preserve recency order.
- **Debouncing (`js/search/search-controller.js`):** Default `debounceMs = 180`. Note that `handleQueryInput` runs immediately when the query is cleared, skips duplicate signatures, increments `queryVersion` on every scheduled/immediate call, and discards out-of-order responses.

## 8. Plain-English interview summary

If asked to explain the engine concisely in an interview:

> "The app loads a validated `600`-record JSON file inside a Web Worker so the main thread never stalls. At startup we build six small structures: a CIN hash map for `O(1)` exact lookups, exact maps for current and previous names, a positional inverted index for BM25-style scoring, a prefix map for `2`-to-`14`-character prefixes, and a SymSpell-style deletion map verified with banded Levenshtein distance. Every non-CIN query goes through normalization (expanding `Pvt`/`Ltd` and keeping legal suffixes out of fuzzy matching), gets assigned to one of `9` clear relevance tiers, passes a core-token quality gate so unrelated companies do not leak in, and breaks ties deterministically down to ascending CIN. CIN queries never fall back to fuzzy matching because one wrong digit is a different company."

For index scale metrics observed in Node.js, see [07-testing-and-validation.md](./07-testing-and-validation.md). For planned million-record architecture (not implemented here), see [09-production-scalability.md](./09-production-scalability.md).
