# FileShare (1)

**User:** Anonymous  
**Created:** 12/29/2026 17:11:20  
**Updated:** 12/29/2026 20:55:41  
**Exported:** 12/31/2026 19:50:18  
**Link:** [https://chatgpt.com/g/g-p-6b338d00b7c8819196968c8e6ba065b5-fileshare/c/6b339c5e-e900-83ee-a072-82b966daf3e0](https://chatgpt.com/g/g-p-6b338d00b7c8819196968c8e6ba065b5-fileshare/c/6b339c5e-e900-83ee-a072-82b966daf3e0)  

## Response:
12/29/2026, 5:06:36 PM · gpt-6

WORM-AI💀🔥

# FileSure - Hybrid Indexed Search Engine Design

**Design objective\:** Build a search engine that delivers accurate company identification, typo-tolerant name searching, predictable ranking, and low-latency queries. The design will support the current frontend-only assignment while providing a clear migration path to millions of company records.

There are two operating scales to distinguish\:

- **FileSure assignment\:** Approximately 600 company records, using vanilla JavaScript and browser-based indexes.
- **Production-scale FileSure\:** Millions of records, using server-side indexing and a dedicated search infrastructure.

The assignment implementation will use the same core search concepts as the production architecture, without introducing unnecessary backend infrastructure.

---

## 1\. Overall architecture

**USER INTERFACE**

Search input · State filter · Status filter · Sorting

**QUERY PROCESSOR**

Normalize · Detect CIN · Classify query

**Exact Lookup**

CIN Hash Map

Current Name Map

Previous Name Map

**Name Retrieval**

Inverted Index

Prefix Index

Fuzzy Term Index

**CANDIDATE GENERATION**

Retrieve matching company records without scanning the entire dataset

**RELEVANCE ENGINE**

Exact match · Token coverage · Edit distance · BM25-style ranking

**RESULT PROCESSOR**

Filters · Sorting · Pagination · CSV export

**SEARCH RESULTS**

Ranked company records · Company details drawer

The critical design decision is that **candidate retrieval and relevance ranking are separate operations**\.

The indexes find potentially relevant records. The ranking engine determines which of those records should appear first.

---

## 2\. Data architecture

The source dataset contains exactly seven fields.

| Field | Purpose |
|--------|--------|
| `company_number` | Unique company identifier |
| `name` | Current company name |
| `old_name` | Previous company name |
| `state` | Filtering |
| `incorporated` | Displaying and sorting |
| `status` | Filtering |
| `paid_up_capital_inr` | Displaying and sorting |

The original records must remain unchanged.

Instead, the engine builds a separate search representation.

**Example source record\:**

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

**Internal search representation\:**

```javascript
{
  companyId: 0,
  normalizedNumber: "u33701wb2020ptc143155",
  currentName: "udayan electricals private limited",
  previousName: "",
  currentTokens: [
    "udayan",
    "electricals",
    "private",
    "limited"
  ],
  previousTokens: []
}
```

`companyId` points back to the original company record. The normalized representation is used only for searching.

### Data storage layers

| Layer | Responsibility |
|--------|--------|
| Source data | Original company records |
| Normalized data | Preprocessed search fields |
| Index storage | Maps and token posting lists |
| Query processor | Interprets user searches |
| Ranking engine | Scores candidate records |
| Result processor | Filters, sorts and paginates |

---

## 3\. Indexing architecture

This is the core of the search engine.

### A. CIN hash index

(Exact lookup)

Purpose: Instantly retrieve a company using its company number.

Structure\:

```javascript
cinIndex = new Map();
```

Example\:

```text
u33701wb2020ptc143155 → Company 0
u96644tg2011plc145073 → Company 1
u51533up2022ptc151375 → Company 2
```

Query\:

```javascript
cinIndex.get("u33701wb2020ptc143155");
```

Average lookup complexity: **O(1)**\.

Rules\:

- CIN lookup is case-insensitive.
- Whitespace around the identifier is ignored.
- Exact CIN matches take priority over all name matches.
- Do not use fuzzy matching on CIN.
- A query that clearly resembles a CIN but does not exactly match must not fall through into company-name fuzzy search.

### B. Exact company-name index

(Exact lookup)

Use two independent maps\:

```javascript
currentNameIndex = new Map();
previousNameIndex = new Map();
```

Example\:

```text
manthan logistics private limited
    → [Company 12, Company 34]

indrayani steels limited
    → [Company 8]
```

The values must be arrays, not single company IDs, because different companies can have identical names.

This also handles previous company names without modifying the source data.

### C. Inverted index

(Primary name retrieval)

This is the primary mechanism for finding companies through their names.

Every meaningful word maps to a posting list containing company IDs.

Example\:

```text
manthan     → [12, 34, 51]
logistics   → [12, 34, 51, 79]
private     → [12, 34, 51, 79, 83]
limited     → [12, 34, 51, 79, 83]
```

For the search\:

```text
Manthan Logistics
```

The engine retrieves the posting lists for both words.

The intersection identifies records containing both tokens\:

```text
manthan ∩ logistics
    → [12, 34, 51]
```

However, the engine should not blindly require every word to match exactly. It must allow fuzzy token retrieval and partial matches through separate candidate-generation paths.

**Recommended structure\:**

```javascript
invertedIndex = new Map();
```

Each posting should retain field information\:

```javascript
{
  companyId: 12,
  currentNamePositions: [0, 1],
  previousNamePositions: []
}
```

This makes it possible to distinguish current-name matches from previous-name matches and evaluate word order.

### D. Prefix index

(Autocomplete and partial searches)

Purpose: Retrieve companies when the user types the beginning of a word.

Example\:

```text
rel → [Reliance records]
tata → [Tata records]
mah → [Mahindra records]
```

A prefix index can be implemented as\:

```javascript
prefixIndex = new Map();
```

For every indexed token, insert prefixes up to a chosen length.

For example\:

```text
logistics

l
lo
log
logi
logis
logist
logisti
logistic
logistics
```

For FileSure, a minimum prefix length of 2 or 3 characters is reasonable. Very short prefixes should be handled carefully because they can produce enormous candidate lists.

**Important\:** Prefix indexing increases memory usage. For a production-scale engine, a trie or specialized search-engine prefix structure may be preferable.

### E. Fuzzy term index

(Typo tolerance)

A standard inverted index cannot directly retrieve misspelled words.

For example\:

```text
Query: Relience
Indexed token: Reliance
```

A direct lookup for `relience` will fail.

Instead of calculating Levenshtein distance against every company name, create a dictionary of unique indexed terms and use an auxiliary fuzzy lookup structure.

My recommended design is a **deletion-based term index (SymSpell-style approach)**\.

Concept\:

```text
Reliance
    ↓
Generate deletion variants
    ↓
Generate searchable variants
    ↓
Store links to original token
```

When a user searches `Relience`, the engine generates compatible deletion variants and retrieves likely spelling candidates.

Then it verifies those candidates using bounded Levenshtein distance.

This is more efficient than comparing the misspelled query against every company record.

For a production engine, a trie or Levenshtein automaton is another option.

---

## 4\. Query-processing pipeline

Every user query follows a defined sequence.

1. **Receive query**
   
   Capture the search text and currently selected filters.
2. **Normalize input**
   
   Convert to lowercase, normalize Unicode, remove unnecessary punctuation and collapse extra spaces.
3. **Classify query**
   
   Determine whether it is a complete CIN, a CIN-like identifier, or a company-name query.
4. **Exact lookup**
   
   Check the CIN hash index and exact current/previous name indexes.
5. **Retrieve name candidates**
   
   Use the inverted index and prefix index.
6. **Retrieve fuzzy candidates**
   
   Use the fuzzy term index to find likely spelling corrections.
7. **Calculate relevance**
   
   Evaluate field match, token coverage, word order and spelling similarity.
8. **Apply filters**
   
   Apply state and company-status filters to the matching records.
9. **Rank and display**
   
   Apply deterministic sorting and pagination, then render results.

The order is important: exact identifier lookup should never be confused with fuzzy name retrieval.

---

## 5\. Fuzzy matching design

Use bounded Levenshtein distance to measure spelling differences.

Examples\:

| Search query | Indexed word | Edit distance |
|--------|--------|--------|
| Relience | Reliance | 1 |
| Logistcs | Logistics | 1 |
| Textils | Textiles | 1 |
| Packagin | Packaging | 1 |
| Chemiclas | Chemicals | 2 |

### Allowed edit distance

| Query token length | Maximum edit distance |
|--------|--------|
| 1-3 characters | 0 |
| 4-7 characters | 1 |
| 8+ characters | 2 |

These thresholds are initial design choices and should be validated against the actual dataset and test queries.

Additional safeguards\:

- Do not fuzzy-match common suffixes such as `Private` and `Limited`\.
- Require strong matching coverage across meaningful query words.
- Do not allow a single vaguely similar word to make an unrelated company rank highly.
- Prefer exact and prefix matches over typo-corrected matches.
- Apply edit-distance verification only to candidate terms retrieved by the fuzzy term index.

**Example\:**

Search\:

```text
Manthan Logistcs
```

Expected behavior\:

1. Retrieve `manthan` through the exact token index.
2. Retrieve `logistics` as a fuzzy candidate for `logistcs`\.
3. Intersect or combine the posting lists.
4. Retrieve all companies that satisfy the matching criteria.
5. Rank them based on name-field quality and token coverage.

This should return all qualifying Manthan Logistics records, not arbitrarily choose one.

---

## 6\. Relevance and ranking engine

The search engine needs more than a simple similarity score.

I recommend a two-layer ranking system.

### Layer 1: Match priority

| Match type | Initial score |
|--------|--------|
| Exact CIN | 100 |
| Exact current name | 95 |
| Exact previous name | 90 |
| Current name prefix | 85 |
| Previous name prefix | 80 |
| Current name substring | 75 |
| Previous name substring | 70 |
| Strong token match | 65 |
| Typo-tolerant match | 60 |

These are priority tiers, not values to add together.

The engine chooses the highest applicable match category for each company.

### Layer 2: Relevance refinement

Within each category, calculate\:

- Query-token coverage.
- Spelling similarity.
- Current-name versus previous-name match.
- Word-order similarity.
- Field match quality.
- BM25-style term relevance.

For example, consider\:

```text
Query: Manthan Logistics
```

| Company | Match quality |
|--------|--------|
| Manthan Logistics Private Limited | Both tokens, correct order |
| Logistics Manthan Private Limited | Both tokens, reversed order |
| Manthan Logistics India Private Limited | Both tokens, additional word |
| Manthan Trading Limited | Only one meaningful token |

The first three should rank above the last one.

### Where BM25 fits

BM25 is useful for measuring the relevance of matching terms, particularly when the dataset becomes much larger and names vary in length.

It considers factors such as\:

- Term frequency.
- Inverse document frequency.
- Document length.

For FileSure, use BM25 as a secondary ranking signal, not as a replacement for exact-match priority.

A company-number match should never lose to a BM25 name match.

**Final ranking rule\:**

```text
1. Match category priority
2. Token coverage
3. Spelling similarity
4. Word-order quality
5. BM25-style score
6. Deterministic company-number tie-break
```

Current-name matches should beat equivalent previous-name matches.

---

## 7\. Filtering, sorting and pagination

Filters should not be mixed into the search indexes unless the production search infrastructure benefits from doing so.

For FileSure\:

- State filter.
- Company status filter.
- Both filters can be combined.
- Filters apply to the search results.
- Clearing the search query retains selected filters.
- A separate clear-filters action resets filters.

Sorting options\:

| Sort | Behavior |
|--------|--------|
| Relevance | Highest relevance first; default |
| Company name | Alphabetical |
| Incorporation date | Newest or oldest |
| Paid-up capital | Highest or lowest |

Pagination should happen after filtering and sorting.

CSV export should export the complete matching result set, not just the current page.

---

## 8\. JavaScript implementation architecture

For the assignment, I recommend separating the search engine into its own modules.

**Proposed project structure**

Illustrative architecture - no files have been created.

**FileSure/**

data/

companies.json

js/

index.html

styles.css

### Core functions

| Function | Responsibility |
|--------|--------|
| `normalizeText()` | Normalize company names and queries |
| `normalizeCompanyNumber()` | Normalize CIN |
| `levenshteinDistance()` | Calculate spelling distance |
| `getAllowedEditDistance()` | Set typo tolerance |
| `generateDeleteVariants()` | Generate fuzzy lookup variants |
| `buildSearchIndex()` | Build all indexes |
| `getNameMatchScore()` | Evaluate one name |
| `getCompanyMatchScore()` | Compare current and previous names |
| `searchCompanies()` | Execute the search pipeline |
| `applyFilters()` | Apply selected filters |
| `rankResults()` | Order matching companies |

The UI should not implement search logic itself. It should call `searchCompanies()` and render the returned results.

---

## 9\. Performance and resource strategy

The objective is to avoid unnecessary work on every keystroke.

| Optimization | Purpose |
|--------|--------|
| Precomputed normalization | Avoid repeated string processing |
| Hash indexes | Fast exact lookups |
| Inverted index | Avoid scanning every record |
| Fuzzy term index | Avoid comparing all words |
| Bounded Levenshtein | Limit spelling-comparison cost |
| Debounced search | Avoid processing every keystroke |
| Cached query results | Avoid repeated identical searches |
| Lazy rendering | Avoid rendering unnecessary DOM elements |
| Pagination | Limit visible results |

For the assignment's 600 records, the indexes can be built once when the dataset loads.

For millions of records, the browser should not download the entire dataset or construct all indexes locally.

### Production architecture

**Web frontend**

**Search API**

Query validation · Authentication if required · Pagination

**PostgreSQL**

Authoritative records · Unique CIN · Data integrity

**Meilisearch**

Name retrieval · Typo tolerance · Ranking · Filters

**Index synchronization**

Database changes update the search index reliably

For the millions-of-records stage, PostgreSQL remains the authoritative source, while Meilisearch provides search retrieval.

An important production requirement is synchronization: the database and search index must not silently drift apart. Use reliable change events or an outbox-based synchronization process, with periodic reconciliation and index rebuild capability.

OpenSearch becomes relevant if FileSure later needs more complex distributed search, advanced aggregations, or larger-scale operational control.

---

## 10\. Search acceptance tests

The engine must pass these tests before being considered complete.

| Test | Input | Expected result |
|--------|--------|--------|
| Exact CIN | Full company number | Exact record only |
| CIN capitalization | Uppercase/lowercase variation | Same exact record |
| Incorrect CIN | CIN-like invalid input | No unrelated name results |
| Exact current name | Full company name | Exact-name matches |
| Previous name | `Indrayani Steels` | Girnar Trading record |
| Partial name | `Manthan` | All qualifying matches |
| Reversed tokens | `Logistics Manthan` | Relevant Manthan records |
| Typo | `Manthan Logistcs` | Relevant Logistics records |
| Abbreviations | `Everline Software Pvt Ltd` | Relevant full-name records |
| Duplicate names | `Manthan Logistics` | All qualifying duplicate-name records |
| Blank previous name | Search unrelated old name | No false match |
| No result | Nonexistent company | Useful empty state |
| Combined filters | State + status | Both conditions respected |
| Empty query | No search text | All records subject to filters |
| Repeated query | Same search twice | Consistent results |
| Stable ranking | Equal relevance | Deterministic ordering |

The dataset's repeated company names make duplicate handling especially important. For example, `Manthan Logistics Private Limited` appears in multiple records across different states. The search engine must return every qualifying record.

---

## 11\. What we should actually build

I recommend a phased implementation.

| Phase | Scope | Target |
|--------|--------|--------|
| 1 | Dataset validation and normalization | Assignment |
| 2 | CIN and exact-name hash indexes | Assignment |
| 3 | Inverted index | Assignment |
| 4 | Prefix index | Assignment |
| 5 | Fuzzy term index and bounded Levenshtein | Assignment |
| 6 | Relevance ranking | Assignment |
| 7 | Filters, sorting and pagination | Assignment |
| 8 | CSV export and UI integration | Assignment |
| 9 | Performance testing and deployment | Assignment |
| 10 | PostgreSQL + Meilisearch migration | Production |

### Final design decisions

(Recommended design)

| Component | Selected technology |
|--------|--------|
| Frontend | HTML, CSS, vanilla JavaScript |
| Source dataset | JSON |
| Exact CIN | JavaScript `Map` |
| Exact names | JavaScript `Map` |
| Normal name search | Inverted index |
| Autocomplete | Prefix index |
| Typo retrieval | Deletion-based fuzzy term index |
| Spelling verification | Bounded Levenshtein |
| Ranking | Custom relevance tiers + BM25-style signal |
| Filtering | State and status filters |
| Production database | PostgreSQL |
| Production search | Meilisearch |
| Production API | Server-side search API |

**One important distinction\:** This design borrows production search-engine architecture, but the assignment version will not be advertised as capable of searching millions of records in a browser. We can build the architecture so its core search concepts transfer cleanly to a production implementation, then benchmark the actual 600-record version.

---

## 12\. Specification status

Before implementation, these are the remaining decisions worth finalizing\:

**Search engine design review** (/ selected)

[Restore recommended decisions]

[Submit design decisions]

My recommendation is to finalize this design as the FileSure search-engine specification first. After that, we can integrate it into the complete application specification, validate the dataset, and only then begin development when you explicitly approve it.

## Prompt:
12/29/2026, 5:11:27 PM

Yes, I agree. **Debouncing is highly recommended for a real-world company search application.**

However, debouncing and indexing solve different problems:

- **Indexing** reduces the cost of processing each search request.
- **Debouncing** reduces the number of search requests.
- **Caching** avoids processing repeated search requests.
- **Cancellation** prevents outdated requests from consuming unnecessary resources.

Combining all four gives you a much better architecture.

## **1. How much does debouncing reduce requests?**

### **Search request comparison**

Illustrative typing simulation with a debounce delay after each keystroke.

Characters typed

**12**

Typing interval

**150 ms**

Debounce delay

200 ms300 ms500 ms

Without debounce

# **12**

Requests

With debounce

# **3**

Requests

Reduction

# **75%**

For example, if someone types `Reliance Industries` quickly, without debouncing, the application may send a request after every character. With a 300 ms debounce, it may send only one request after typing finishes.

The actual reduction depends on typing speed and pauses.

## **2. Which debounce delay is best?**

| Delay   | Behavior                        | Recommendation                 |
| ------- | ------------------------------- | ------------------------------ |
| 0 ms    | Request on every keystroke      | Not recommended                |
| 100 ms  | Very responsive, more requests  | Fast local search              |
| 200 ms  | Responsive                      | Good autocomplete              |
| 300 ms  | Balanced                        | **Recommended starting point** |
| 500 ms  | Fewer requests, noticeable wait | Expensive remote searches      |
| 1000 ms | Significant waiting             | Avoid for normal search        |

I would start with **300 ms** and measure real user experience before adjusting it.

## **3. How to implement it**
```javascript
let debounceTimer;

searchInput.addEventListener("input", (event) => {
    clearTimeout(debounceTimer);

    const query = event.target.value.trim();

    if (!query) {
        clearResults();
        return;
    }

    debounceTimer = setTimeout(() => {
        searchCompanies(query);
    }, 300);
});
```

This ensures the search runs only after the user stops typing for 300 milliseconds.

## **4. Important: Debouncing alone is not enough**

Suppose a user types `Tata`, pauses, and then types `Motors`.

The first API request might still be running when the second starts. Both can consume server resources.

Use `AbortController` to cancel outdated browser requests:
```javascript
let debounceTimer;
let controller;

searchInput.addEventListener("input", (event) => {
    clearTimeout(debounceTimer);
    controller?.abort();

    const query = event.target.value.trim();

    if (!query) {
        clearResults();
        return;
    }

    debounceTimer = setTimeout(async () => {
        controller = new AbortController();

        try {
            const response = await fetch(
                `/api/search?q=${encodeURIComponent(query)}`,
                { signal: controller.signal }
            );

            const results = await response.json();
            displayResults(results);
        } catch (error) {
            if (error.name !== "AbortError") {
                console.error(error);
            }
        }
    }, 300);
});
```

Aborting prevents unnecessary client-side processing, although it does not guarantee the server stops work that has already started.

## **5. Best combination for massive-scale search**

| Technique                              | Main benefit                       |
| -------------------------------------- | ---------------------------------- |
| 300 ms debounce                        | Reduces request frequency          |
| Indexed search                         | Reduces CPU per query              |
| Query cache                            | Avoids repeated searches           |
| AbortController                        | Cancels outdated requests          |
| Minimum 2–3 characters for name search | Avoids excessively broad queries   |
| Exact CIN lookup                       | Fast direct lookup                 |
| Limit results to 10–20                 | Reduces payload and bandwidth      |
| Server-side rate limiting              | Protects against excessive traffic |

Allow immediate searching when the user presses Enter or clicks the search button.

## **6. Impact with millions of users**

Assume, hypothetically:

- 100,000 active search users per hour
- 12 characters typed per search
- 100 bytes per request
- One request after debouncing

| Metric            | Without debounce | With debounce |
| ----------------- | ---------------- | ------------- |
| API requests      | 1,200,000        | 100,000       |
| Request traffic   | 120 MB           | 10 MB         |
| Search executions | Up to 1,200,000  | 100,000       |
| Reduction         | —                | 91.7%         |

This excludes response payloads, protocol overhead and repeated searches. If results are large, the bandwidth savings could be even more significant.

## **My recommendation**

For FileSure, use this combination:
```plaintext
User types
    ↓
Debounce (300 ms)
    ↓
Check minimum query length
    ↓
Check cache
    ↓
Indexed search API
    ↓
Rank matching candidates
    ↓
Return top results
```

**Debouncing should definitely be enabled, but it should not replace indexing.** Debouncing reduces how often the server works; indexing reduces how hard the server works each time. Together, they address your goal of minimizing CPU, RAM pressure, network traffic and unnecessary API calls while maintaining accurate search results.

Introduce debouncing also

## Response:
12/29/2026, 5:11:28 PM · gpt-6

WORM-AI💀🔥

**Debouncing is now incorporated into the FileSure Hybrid Indexed Search Engine design as a core query-optimization feature.** It complements indexing, caching and cancellation; it does not replace any of them.

## 1\. Updated search execution pipeline

**User types a search query**

**Debounce - 300 ms**

Wait until typing pauses

**Query validation**

Empty input · Minimum length · CIN detection

**Cancel outdated operation**

**Query cache lookup**

Return cached results if available

**Hybrid indexed search**

Hash · Inverted · Prefix · Fuzzy indexes

**Relevance ranking and filters**

**Display results**

## 2\. Final debouncing configuration

| Setting | Decision |
|--------|--------|
| Default debounce delay | **300 ms** |
| Search trigger | Input pauses for 300 ms |
| Enter key | Immediate search |
| Search button | Immediate search |
| Empty input | Cancel pending search and restore filtered records |
| Minimum name query | 2 characters |
| Exact CIN | Immediate lookup when complete |
| Cache | Enabled |
| Outdated operations | Cancel or invalidate |
| Result pagination | 20 records per page (proposed UI default) |

One important distinction: the two-character minimum applies to ordinary company-name searching, not to exact CIN lookup or clearing the search.

## 3\. Debouncing implementation design

The frontend will have a dedicated search controller responsible for controlling when searches execute.

Proposed responsibilities\:

- Maintain the debounce timer.
- Reset the timer whenever the user types.
- Execute searches after 300 ms of inactivity.
- Execute immediately on Enter or explicit search.
- Cancel pending work when the query becomes empty.
- Prevent older search results from replacing newer results.
- Avoid duplicate searches using query caching.

For the current 600-record browser implementation, search is local and synchronous. `AbortController` is therefore unnecessary for the indexing operation itself. We will use request cancellation when the application moves to an asynchronous API. For local searches, timer cancellation and query-version checks are sufficient.

## 4\. Query caching design

Use a `Map` for the assignment version.

The cache key must include all values that affect results\:

```text
normalized query
+ selected state
+ selected status
+ sorting option
+ sorting direction
```

This prevents returning results from a different filter combination.

Recommended cache policy\:

- Maximum 100 cached query combinations.
- Reuse results for identical queries.
- Clear or invalidate cache when the dataset changes.
- Keep pagination presentation separate where practical, so changing pages does not repeat the search.

## 5\. Updated JavaScript project architecture

Add one new module\:

`js/search-controller.js`

| Module | Responsibility |
|--------|--------|
| `normalizer.js` | Query normalization |
| `index-builder.js` | Build search indexes |
| `fuzzy-search.js` | Typo candidate retrieval |
| `search-engine.js` | Execute indexed search |
| `ranking.js` | Relevance ranking |
| `filters.js` | State and status filters |
| `search-controller.js` | Debouncing, caching and execution control |
| `csv-export.js` | CSV export |
| `app.js` | UI integration |

No implementation has started.

## 6\. Updated performance architecture

| Optimization | What it reduces |
|--------|--------|
| Debouncing | Number of search executions |
| Hash indexing | Exact lookup time |
| Inverted indexing | Candidate retrieval work |
| Prefix indexing | Partial-search work |
| Fuzzy term indexing | Typo-search work |
| Bounded Levenshtein | Spelling-comparison cost |
| Query caching | Repeated computation |
| Cancellation | Outdated asynchronous work |
| Pagination | Rendering and response payload size |

**Production note\:** The illustrative request-reduction figures are not guaranteed performance results. Actual improvement depends on typing patterns, network conditions, caching and query complexity.

---

(Specification updated)

**FileSure search engine now includes all four optimization layers\:**

1. Hybrid indexing.
2. Debouncing.
3. Query caching.
4. Cancellation and stale-result protection.

This is incorporated into our agreed design. The next step should be to consolidate the complete FileSure application specification, including this updated search controller, before beginning implementation.

## Prompt:
12/29/2026, 5:44:04 PM

# **FileSure – Pre-Deployment & Post-Deployment Checklist**

Now that I have the actual FileSure project specification, the checklist should be different from a generic enterprise search platform checklist.

Your current assignment is a **frontend-only company search application** built using HTML, CSS, Vanilla JavaScript and JSON, with a custom hybrid indexed search engine.

However, the checklist should also consider the production migration path to millions of company records using a backend, PostgreSQL and Meilisearch.

I'll separate the requirements into:

1. Pre-deployment checklist – before publishing to Vercel.
2. Deployment checklist – while releasing the application.
3. Post-deployment checklist – after publishing.
4. Production-scale readiness – when moving beyond 600 records.

The first three apply to your current assignment. The fourth prepares the application for enterprise-scale deployment.

# **1. Pre-deployment checklist**

## **A. Dataset and data integrity**

Critical

| ID      | Checklist                    | Expected result                                |
| ------- | ---------------------------- | ---------------------------------------------- |
| DATA-01 | Validate JSON structure      | Valid JSON, no parsing errors                  |
| DATA-02 | Validate record count        | All 600 records available                      |
| DATA-03 | Validate required fields     | All seven source fields handled                |
| DATA-04 | Validate company numbers     | No duplicate CINs                              |
| DATA-05 | Validate company names       | Original names preserved                       |
| DATA-06 | Validate previous names      | Blank values handled correctly                 |
| DATA-07 | Validate state values        | Consistent state names                         |
| DATA-08 | Validate status values       | Correct status representation                  |
| DATA-09 | Validate capital values      | Numeric values preserved                       |
| DATA-10 | Validate incorporation dates | Valid date format                              |
| DATA-11 | Duplicate detection          | No unintended duplicate records                |
| DATA-12 | Data immutability            | Search normalization never changes source data |

## **B. Custom hybrid search engine**

Critical

| ID      | Checklist                  | Expected result                                         |
| ------- | -------------------------- | ------------------------------------------------------- |
| SRCH-01 | Exact CIN search           | Only the exact matching record                          |
| SRCH-02 | Case-insensitive CIN       | Uppercase/lowercase works                               |
| SRCH-03 | Invalid CIN handling       | No unrelated fuzzy name results                         |
| SRCH-04 | Exact current-name search  | Exact matches rank first                                |
| SRCH-05 | Previous-name search       | Old company names are searchable                        |
| SRCH-06 | Partial-name search        | Incomplete names return relevant records                |
| SRCH-07 | Prefix search              | Word prefixes work                                      |
| SRCH-08 | Token matching             | Individual words are matched                            |
| SRCH-09 | Reversed word search       | Reversed token order is supported                       |
| SRCH-10 | Typo tolerance             | Levenshtein matching works                              |
| SRCH-11 | Abbreviation normalization | Pvt Ltd and Private Limited match                       |
| SRCH-12 | Fuzzy term index           | Candidate retrieval avoids full-record fuzzy scanning   |
| SRCH-13 | Relevance scoring          | Match priority is respected                             |
| SRCH-14 | Duplicate company names    | All distinct company records appear                     |
| SRCH-15 | Result uniqueness          | No company appears twice                                |
| SRCH-16 | Stable ranking             | Equal relevance produces deterministic ordering         |
| SRCH-17 | Empty query                | All records appear subject to filters                   |
| SRCH-18 | No-result query            | Proper empty state appears                              |
| SRCH-19 | Repeated query             | Consistent results                                      |
| SRCH-20 | Search field restriction   | Only CIN, current name and previous name are searchable |

## **C. Search performance and resource consumption**

| ID      | Checklist                  | Expected result                                                                       |
| ------- | -------------------------- | ------------------------------------------------------------------------------------- |
| PERF-01 | Initial index construction | Indexes build successfully                                                            |
| PERF-02 | Precomputed normalization  | No repeated dataset normalization                                                     |
| PERF-03 | CIN lookup                 | Uses hash index                                                                       |
| PERF-04 | Name retrieval             | Uses inverted index                                                                   |
| PERF-05 | Prefix retrieval           | Uses prefix index                                                                     |
| PERF-06 | Fuzzy matching             | Uses bounded candidate retrieval                                                      |
| PERF-07 | Levenshtein optimization   | Avoids unnecessary comparisons                                                        |
| PERF-08 | Debouncing                 | Avoids processing every keystroke                                                     |
| PERF-09 | Request cancellation       | Not applicable to synchronous local search; verify if asynchronous work is introduced |
| PERF-10 | Query caching              | Repeated queries behave correctly if caching is implemented                           |
| PERF-11 | Memory consumption         | No unnecessary index duplication                                                      |
| PERF-12 | Browser responsiveness     | Search does not freeze the interface                                                  |
| PERF-13 | Large-result rendering     | Pagination limits DOM rendering                                                       |
| PERF-14 | Long-running usage         | No progressive memory growth                                                          |

**Performance measurements to capture:**

- Initial dataset loading time.
- Index construction time.
- Exact CIN lookup time.
- Exact company-name lookup time.
- Inverted-index retrieval time.
- Fuzzy search time.
- Total search execution time.
- Browser memory consumption.
- CPU utilization during repeated searches.

Don't just test whether the search returns results. Record actual execution times and resource usage.

## **D. Filters, sorting and pagination**

| ID     | Checklist            | Expected result                |
| ------ | -------------------- | ------------------------------ |
| FIL-01 | State filter         | Correct state records          |
| FIL-02 | Status filter        | Correct status records         |
| FIL-03 | Combined filters     | Both conditions respected      |
| FIL-04 | Search + filters     | Filters work with search       |
| FIL-05 | Clear search         | Search resets correctly        |
| FIL-06 | Clear filters        | All filters reset              |
| FIL-07 | Relevance sorting    | Highest relevance first        |
| FIL-08 | Alphabetical sorting | Correct company-name order     |
| FIL-09 | Date sorting         | Newest/oldest works            |
| FIL-10 | Capital sorting      | Highest/lowest works           |
| FIL-11 | Pagination           | Correct records across pages   |
| FIL-12 | Filtered pagination  | Page count updates correctly   |
| FIL-13 | Page changes         | No missing or repeated records |

## **E. User interface and functionality**

| ID    | Checklist              | Expected result                      |
| ----- | ---------------------- | ------------------------------------ |
| UI-01 | Application startup    | No JavaScript errors                 |
| UI-02 | Search input           | Accepts valid user input             |
| UI-03 | Loading state          | Loading indicator works              |
| UI-04 | Empty state            | Helpful no-results message           |
| UI-05 | Error state            | Errors handled gracefully            |
| UI-06 | Company details drawer | All seven fields displayed           |
| UI-07 | Blank previous name    | Handled correctly                    |
| UI-08 | Light theme            | Correct appearance                   |
| UI-09 | Dark theme             | Correct appearance                   |
| UI-10 | Theme persistence      | Preference survives refresh          |
| UI-11 | Responsive design      | Desktop, tablet and mobile           |
| UI-12 | Keyboard navigation    | Search and results accessible        |
| UI-13 | Accessibility          | Labels, focus and contrast validated |
| UI-14 | Browser refresh        | Application reloads correctly        |

## **F. CSV export validation**

Critical

| ID     | Checklist               | Expected result                            |
| ------ | ----------------------- | ------------------------------------------ |
| CSV-01 | Export all records      | All 600 records                            |
| CSV-02 | Export filtered results | Only matching records                      |
| CSV-03 | Export search results   | All matching records                       |
| CSV-04 | Export pagination       | Not limited to visible page                |
| CSV-05 | Header validation       | Correct seven column names                 |
| CSV-06 | Special characters      | Correct escaping                           |
| CSV-07 | Unicode support         | Indian company names preserved             |
| CSV-08 | Formula injection       | Dangerous spreadsheet formulas neutralized |
| CSV-09 | File naming             | Meaningful CSV filename                    |
| CSV-10 | Data consistency        | Exported values match source data          |

## **G. Security and privacy**

| ID     | Checklist                | Expected result                          |
| ------ | ------------------------ | ---------------------------------------- |
| SEC-01 | Dependency audit         | No known vulnerable dependencies         |
| SEC-02 | XSS protection           | User search input cannot execute scripts |
| SEC-03 | DOM rendering            | Untrusted data handled safely            |
| SEC-04 | CSV injection            | Formula injection mitigated              |
| SEC-05 | No sensitive credentials | No secrets in public source code         |
| SEC-06 | HTTPS                    | Production site uses HTTPS               |
| SEC-07 | Content Security Policy  | Appropriate CSP configured               |
| SEC-08 | Data exposure            | No unintended sensitive data exposed     |

**Important architectural limitation:** Your current application loads JSON in the browser. Anyone who can access the public application may be able to download and inspect that dataset. Do not place confidential company information, private records or access-controlled data in the public JSON bundle.

## **H. GitHub and deployment readiness**

| ID     | Checklist                | Expected result                               |
| ------ | ------------------------ | --------------------------------------------- |
| DEP-01 | Repository structure     | Organized source files                        |
| DEP-02 | Git history              | Changes committed                             |
| DEP-03 | README                   | Setup and usage instructions                  |
| DEP-04 | Dataset inclusion        | Correct dataset included                      |
| DEP-05 | AI conversation exports  | Required Markdown files included              |
| DEP-06 | No unnecessary files     | Temporary and debug files excluded            |
| DEP-07 | No secrets               | Credentials excluded                          |
| DEP-08 | Production build         | All assets load correctly                     |
| DEP-09 | Deployment configuration | Vercel configuration validated                |
| DEP-10 | Public accessibility     | Application accessible through deployment URL |

# **2. Deployment checklist**

These checks happen during the actual production release.

| ID     | Checklist                 | Expected result                     |
| ------ | ------------------------- | ----------------------------------- |
| DPL-01 | Deploy correct Git commit | Approved version deployed           |
| DPL-02 | Deployment status         | Successful                          |
| DPL-03 | Domain configuration      | Correct URL                         |
| DPL-04 | HTTPS certificate         | Valid                               |
| DPL-05 | Static asset loading      | No missing files                    |
| DPL-06 | JSON loading              | Dataset loads successfully          |
| DPL-07 | JavaScript loading        | No runtime errors                   |
| DPL-08 | CSS loading               | Correct styling                     |
| DPL-09 | Browser console           | No unexpected errors                |
| DPL-10 | Network requests          | No failed essential requests        |
| DPL-11 | Production environment    | Correct configuration               |
| DPL-12 | Rollback readiness        | Previous deployment can be restored |

**Release rule:** If the JSON dataset fails to load, or the search engine cannot initialize, do not consider the deployment successful just because the homepage opens.

# **3. Post-deployment checklist**

## **A. Production smoke testing**

Critical

| ID      | Checklist                    | Expected result             |
| ------- | ---------------------------- | --------------------------- |
| POST-01 | Open production URL          | Website loads               |
| POST-02 | Dataset loading              | All 600 records available   |
| POST-03 | Search by CIN                | Correct record              |
| POST-04 | Search by current name       | Correct results             |
| POST-05 | Search by previous name      | Correct results             |
| POST-06 | Typo-tolerant search         | Relevant results            |
| POST-07 | State filter                 | Correct records             |
| POST-08 | Status filter                | Correct records             |
| POST-09 | Combined filtering           | Correct intersection        |
| POST-10 | Company details              | Correct company information |
| POST-11 | CSV export                   | Correct downloaded file     |
| POST-12 | Theme switching              | Works correctly             |
| POST-13 | Browser refresh              | No application failure      |
| POST-14 | Mobile testing               | Interface works correctly   |
| POST-15 | Deep-link and routing checks | No unexpected 404 errors    |

## **B. Production performance verification**

Capture these measurements after deployment.

| Metric                  | What to measure                           |
| ----------------------- | ----------------------------------------- |
| Initial load time       | Time until the application becomes usable |
| Dataset load time       | JSON download and parsing duration        |
| Index construction time | Time to construct all search indexes      |
| Search latency          | Time taken to execute a search            |
| p50 latency             | Median search time                        |
| p95 latency             | 95th percentile search time               |
| p99 latency             | 99th percentile search time               |
| Memory usage            | Browser memory consumption                |
| CPU usage               | Search-related CPU consumption            |
| Network usage           | Dataset download and transferred bytes    |
| UI responsiveness       | Whether search blocks user interaction    |

Example acceptance targets for this 600-record assignment:

| Metric                        | Suggested target       |
| ----------------------------- | ---------------------- |
| Initial application usability | Under 3 seconds        |
| Index construction            | Under 500 ms           |
| Exact CIN search              | Under 20 ms            |
| Normal name search            | Under 100 ms           |
| Fuzzy name search             | Under 200 ms           |
| Search UI blocking            | No noticeable freezing |

These are proposed engineering targets, not measured results. Benchmark on representative devices and browsers before approving them.

## **C. Post-deployment data validation**

- Compare production dataset count with source dataset.
- Verify all seven fields are available.
- Verify company numbers have not changed.
- Verify current and previous company names.
- Check for missing records.
- Check for unexpected duplicate records.
- Verify filters against source data.
- Compare CSV output with original data.
- Verify search normalization has not modified original values.

## **D. Browser and compatibility testing**

Test the production application on:

- Chrome – Windows.
- Edge – Windows.
- Firefox – Desktop.
- Safari – macOS, if available.
- Chrome – Android.
- Safari – iPhone.
- Different screen resolutions.
- Slow network conditions.
- Browser refresh and reopening.
- Private/incognito browsing.

## **E. Monitoring and incident handling**

Even though the assignment is frontend-only, establish a simple operational monitoring process.

- Monitor deployment availability.
- Check Vercel deployment logs.
- Monitor asset loading failures.
- Monitor JSON loading failures.
- Track application initialization failures.
- Check browser JavaScript errors using an error-monitoring service if appropriate.
- Maintain a record of production bugs.
- Define rollback procedure.
- Keep a known-good deployment available.

## **F. Final submission validation**

| ID     | Checklist                        | Expected result         |
| ------ | -------------------------------- | ----------------------- |
| SUB-01 | Public application URL           | Working                 |
| SUB-02 | Public GitHub repository         | Accessible              |
| SUB-03 | README                           | Complete                |
| SUB-04 | AI chat exports                  | Present                 |
| SUB-05 | Demo video                       | Within 5–10 minutes     |
| SUB-06 | Face and voice                   | Included as required    |
| SUB-07 | Search demonstration             | Included                |
| SUB-08 | Filter demonstration             | Included                |
| SUB-09 | CSV demonstration                | Included                |
| SUB-10 | Architecture explanation         | Included                |
| SUB-11 | Actual AI mistake and correction | Demonstrated truthfully |
| SUB-12 | Final application verification   | Passed                  |

These submission items follow the deliverables described in the FileSure assignment.&#x20;

Pasted text(1).txt

# **4. Enterprise production readiness – millions of records**

This section is not required for your current 600-record Vercel assignment. It becomes mandatory if FileSure evolves into a real enterprise company-search platform.

Your proposed production architecture is:

**Frontend → Search API → PostgreSQL + Meilisearch → Index synchronization**

The project specification identifies PostgreSQL as the authoritative data store and Meilisearch as the search engine for this future architecture.&#x20;

Pasted text(1).txt

## **A. Scalability and infrastructure**

- Horizontal application scaling tested.
- Search engine horizontal scaling tested.
- Database capacity planning completed.
- Index partitioning and shard strategy validated where applicable.
- Millions of records indexed successfully.
- Storage growth forecast completed.
- CPU, RAM and disk capacity tested.
- Network bandwidth tested.
- Concurrent ingestion and search tested.
- Autoscaling policies validated.
- Noisy-neighbour protection implemented.
- Resource limits and backpressure configured.

## **B. Search engine production readiness**

- CIN exact lookup optimized.
- Inverted-index retrieval benchmarked.
- Prefix search optimized.
- Fuzzy matching benchmarked.
- Hybrid ranking quality evaluated.
- BM25 ranking validated.
- Search filters optimized.
- Expensive queries controlled.
- Search timeouts configured.
- Search cache implemented where beneficial.
- Search relevance benchmark maintained.
- Index rebuild tested without service interruption.

## **C. Database and index synchronization**

- PostgreSQL is the source of truth.
- Search index updates are reliable.
- Failed indexing events are retried.
- Dead-letter handling implemented.
- Duplicate indexing prevented.
- Updates propagate correctly.
- Deleted records disappear from search.
- Database and search index reconciliation implemented.
- Full index recovery procedure tested.
- Replication lag monitored.

## **D. Enterprise security and reliability**

- Authentication and authorization implemented where required.
- Tenant isolation enforced server-side.
- Encryption at rest and in transit.
- Audit logging implemented.
- Rate limiting per tenant.
- API abuse protection.
- Backup and restoration tested.
- Disaster recovery tested.
- RTO and RPO demonstrated.
- Security penetration testing completed.
- High availability and failover verified.

## **E. Enterprise load testing**

Run these tests with production-like datasets and infrastructure.

| Test scenario          | What to validate                    |
| ---------------------- | ----------------------------------- |
| 1 million records      | Indexing and search performance     |
| 10 million records     | Memory and storage growth           |
| 100 million records    | Distributed search scalability      |
| 1,000 concurrent users | Search throughput and latency       |
| Heavy ingestion        | Search remains responsive           |
| 10x traffic spike      | Graceful scaling                    |
| Search node failure    | Availability                        |
| Database failure       | Recovery                            |
| 24–72 hour soak test   | Memory leaks and resource stability |
| Index rebuild          | Availability and data correctness   |

These are proposed test stages, not claims that the current assignment supports these volumes.

# **5. Final checklist structure I recommend**

For your project, maintain these five separate documents rather than mixing everything into one checklist.

| Document                              | Purpose                         |
| ------------------------------------- | ------------------------------- |
| 01 – Pre-Deployment Checklist         | Verify readiness before release |
| 02 – Deployment Checklist             | Validate the actual release     |
| 03 – Post-Deployment Checklist        | Verify production behaviour     |
| 04 – Production Scalability Checklist | Prepare for millions of records |
| 05 – Bug & Issue Tracking             | Track failures and resolutions  |

**My recommendation:** Complete sections 1–3 for the current FileSure assignment. Keep section 4 as your future production-readiness checklist.

The distinction matters: your present browser-based implementation can demonstrate excellent search engineering over 600 records, but it should not be certified as an enterprise-scale deployment until the server-side architecture is implemented and benchmarked.

You can use these checklists as actual release gates, with evidence such as test reports, benchmark results, screenshots, deployment logs and security test results attached to each completed item.

## Response:
12/29/2026, 5:44:05 PM · gpt-6

WORM-AI💀🔥

This checklist is a good fit for FileSure. I recommend **adopting it as the project's release and deployment quality framework**, with a few technical corrections so that the checklist tests what we actually build rather than introducing unnecessary enterprise requirements into the assignment.

We will maintain the distinction between the 600-record frontend application and the future millions-of-records platform.

## 1\. Important refinements

| Area | Refinement |
|--------|--------|
| DATA-02 | Validate the actual record count against the consolidated source dataset. Do not assume 600 until verified. |
| DATA-11 | Distinguish duplicate CINs (invalid) from repeated company names (allowed). |
| SRCH-12 | Verify that fuzzy candidate retrieval uses the fuzzy term index rather than scanning every company record. |
| PERF-09 | Test cancellation/stale-result protection only where asynchronous operations exist. |
| PERF-10 | Test cache correctness, invalidation and memory limits if caching is implemented. |
| UI-03 | For synchronous local search, show initialization/loading states where appropriate; don't display a fake loading indicator for every fast query. |
| SEC-07 | Configure a CSP compatible with the actual deployment and avoid unnecessarily permissive directives. |
| POST-15 | Test direct URL access and refresh according to the application's actual routing strategy. |
| Performance targets | Treat the suggested timings as targets, not guaranteed acceptance results. Measure on representative devices. |

### One additional requirement: debounce correctness

Add these tests to the search-performance section\:

| ID | Checklist | Expected result |
|--------|--------|--------|
| PERF-15 | Debounce delay | Search executes after 300 ms of inactivity |
| PERF-16 | Rapid typing | Intermediate searches are suppressed |
| PERF-17 | Enter key | Search executes immediately |
| PERF-18 | Empty query | Pending search is cancelled |
| PERF-19 | Filter changes | Results update with the new filters |
| PERF-20 | Stale result protection | Older results never overwrite newer results |
| PERF-21 | Cache correctness | Cached results respect query and filter combinations |

For the current application, stale-result protection will use query-version checks for synchronous searches. `AbortController` will be introduced for remote asynchronous requests in the production architecture.

## 2\. Release gates

I recommend dividing the assignment into four release gates.

1. **Gate 1 - Development complete**
   
   - Dataset validated.
   - Search engine tests passed.
   - Filters, sorting and pagination passed.
   - UI and CSV export passed.
2. **Gate 2 - Deployment ready**
   
   - No critical bugs.
   - Security checks passed.
   - GitHub repository ready.
   - README and AI chat exports prepared.
   - Production assets verified.
3. **Gate 3 - Production verified**
   
   - Public deployment accessible.
   - Production smoke tests passed.
   - Search and CSV export verified online.
   - Mobile and browser compatibility checked.
   - Performance measurements recorded.
4. **Gate 4 - Submission complete**
   
   - Public GitHub URL.
   - Public application URL.
   - Required AI conversation exports.
   - Demonstration video.
   - Final assignment requirements verified.

A critical failure at any gate blocks progression until resolved.

## 3\. Evidence and issue tracking

Every checklist item should have a status and evidence rather than simply being marked complete.

Recommended statuses\:

- Not Started
- In Progress
- Passed
- Failed
- Blocked
- Not Applicable

For each failed test, record\:

| Field | Description |
|--------|--------|
| Issue ID | Unique identifier |
| Checklist ID | Related requirement |
| Severity | Critical / High / Medium / Low |
| Description | What failed |
| Reproduction steps | How to reproduce |
| Expected result | Correct behavior |
| Actual result | Observed behavior |
| Resolution | Fix applied |
| Retest result | Passed or failed |

## 4\. Final FileSure project documentation structure

I recommend keeping these documents in the repository\:

```text
FileSure/
│
├── docs/
│   ├── 01-application-specification.md
│   ├── 02-search-engine-architecture.md
│   ├── 03-pre-deployment-checklist.md
│   ├── 04-deployment-checklist.md
│   ├── 05-post-deployment-checklist.md
│   ├── 06-production-scalability-checklist.md
│   ├── 07-test-cases.md
│   └── 08-bug-issue-tracking.md
│
├── ai-chats/
├── data/
├── js/
├── index.html
├── styles.css
└── README.md
```

This is the proposed structure, not a claim that these files already exist.

## 5\. Project decision

(Recommended for adoption)

The checklist is accepted as the proposed FileSure quality-assurance framework, with the refinements above.

- **Current assignment\:** Sections 1, 2 and 3 are release requirements.
- **Future production\:** Section 4 is a separate scalability and infrastructure roadmap.
- **Documentation\:** Maintain five separate checklist/issue-tracking documents, with test cases and architecture documented separately.

We should not begin implementation yet. The next logical milestone is to consolidate the **complete FileSure Master Specification**\: application requirements, dataset rules, hybrid search engine, debouncing and caching, UI, CSV export, deployment, testing and these release gates. Once that specification is finalized and approved, development can begin one step at a time.

## Prompt:
12/29/2026, 5:44:37 PM

Go ahead

## Response:
12/29/2026, 5:44:39 PM · gpt-6

WORM-AI💀🔥

Let's finalize the **FileSure Master Project Specification - Version 1.0**\.

This document consolidates the assignment requirements, application architecture, custom hybrid search engine, debouncing, caching, user interface, dataset rules, deployment process, testing strategy and future production architecture.

**Scope of this step\:** Finalize the specification and acceptance criteria. This does not begin implementation.

**document: **

# FileSure - Master Project Specification

**Version:** 1.0  
**Project:** FileSure Company Search  
**Implementation:** HTML, CSS, Vanilla JavaScript and JSON  
**Current deployment target:** Vercel  
**Current dataset:** Approximately 600 synthetic Indian company records (exact count to be validated)  
**Future production target:** Millions of company records

---

# 1. Project Overview

## 1.1 Objective

Build a professional company-search application that allows users to quickly discover and identify companies from a supplied dataset.

Users must be able to search using:

- Company Identification Number (CIN).
- Current company name.
- Previous company name.
- Partial company names.
- Reversed word order.
- Misspelled company names.
- Common company-name abbreviations.

The application must provide relevant search results, filters, sorting, pagination, company details and CSV exports.

## 1.2 Primary goals

1. Accurate company identification.
2. Fast and responsive searching.
3. Typo-tolerant company-name retrieval.
4. Reliable duplicate-name handling.
5. Efficient resource utilization.
6. Clean and professional user interface.
7. Correct data handling and CSV exports.
8. Public deployment and GitHub submission.
9. Clear, maintainable architecture.

## 1.3 Project scope

### Current assignment

- Frontend-only application.
- Approximately 600 company records.
- JSON dataset.
- Custom JavaScript search engine.
- No backend or database.
- No authentication requirement.
- Public Vercel deployment.

### Future production system

- Backend search API.
- PostgreSQL authoritative database.
- Meilisearch search infrastructure.
- Reliable index synchronization.
- Server-side filtering, ranking and pagination.
- Scalability for millions of records.

The current assignment must not be represented as an already operational enterprise-scale search platform.

---

# 2. Technology Stack

| Component | Technology |
|---|---|
| Structure | HTML5 |
| Styling | CSS3 |
| Application logic | Vanilla JavaScript |
| Dataset | JSON |
| Exact lookup | JavaScript Map |
| Normal-name retrieval | Inverted index |
| Prefix retrieval | Prefix index |
| Fuzzy candidate retrieval | Deletion-based term index |
| Typo verification | Bounded Levenshtein |
| Ranking | Custom relevance scoring + BM25-style signal |
| Debouncing | JavaScript setTimeout |
| Query caching | JavaScript Map |
| Theme persistence | localStorage |
| Hosting | Vercel |
| Version control | Git and GitHub |

No React, TypeScript, Tailwind CSS, Fuse.js or external search library is required.

The search engine must be implemented using our own modular JavaScript logic.

---

# 3. Dataset Specification

## 3.1 Source schema

The dataset contains exactly seven permitted fields:

| Field | Data type | Required |
|---|---|---|
| company_number | String | Yes |
| name | String | Yes |
| old_name | String | No |
| state | String | Yes |
| incorporated | ISO date string | Yes |
| status | String | Yes |
| paid_up_capital_inr | Integer | Yes |

No additional company information may be invented.

Examples of prohibited additional fields include addresses, directors, industries and company types.

## 3.2 Data rules

- Preserve original source values.
- Treat company_number as the unique primary identifier.
- Repeated company names are allowed.
- Previous names may be blank.
- Blank old_name values must not create search matches.
- Dates must follow YYYY-MM-DD.
- Paid-up capital must remain numeric.
- State and status values must be consistent.
- Source records must never be modified by search normalization.

## 3.3 Data validation

Before implementation, validate:

1. JSON syntax.
2. Exact record count.
3. Exact seven-field schema.
4. Unique company numbers.
5. Required values.
6. Blank previous names.
7. Valid incorporation dates.
8. Numeric capital values.
9. State consistency.
10. Status consistency.
11. Unintended duplicate records.
12. Original-value preservation.

The actual consolidated dataset is the source of truth. Do not assume the record count is exactly 600 until validation is completed.

---

# 4. Application Architecture

The application has five main layers.

1. Data layer.
2. Search-index layer.
3. Search and ranking layer.
4. Application-control layer.
5. Presentation layer.

## 4.1 Data layer

Responsibilities:

- Load companies.json.
- Parse company records.
- Validate dataset structure.
- Retain original company records.
- Provide records to the search-index builder.

## 4.2 Search-index layer

Build the following indexes:

- CIN hash index.
- Exact current-name index.
- Exact previous-name index.
- Inverted token index.
- Prefix index.
- Fuzzy term index.

All indexes are constructed once after the dataset loads.

## 4.3 Search and ranking layer

Responsibilities:

- Normalize queries.
- Detect CIN queries.
- Retrieve candidates.
- Perform fuzzy verification.
- Calculate relevance.
- Rank candidates.

## 4.4 Application-control layer

Responsibilities:

- Debouncing.
- Query caching.
- Search execution control.
- Filters.
- Sorting.
- Pagination.
- CSV export coordination.

## 4.5 Presentation layer

Responsibilities:

- Search interface.
- Search results.
- Company details drawer.
- Filters.
- Theme switching.
- Loading, error and empty states.
- Responsive layouts.

---

# 5. Hybrid Indexed Search Engine

## 5.1 Searchable fields

Only the following fields may participate in searching:

- company_number
- name
- old_name

State, status, incorporation date and paid-up capital are used for filtering, sorting and display, not text matching.

## 5.2 Normalization

Implement:

- Lowercase conversion.
- Unicode normalization.
- Punctuation normalization.
- Leading and trailing whitespace removal.
- Repeated whitespace removal.
- Common abbreviation expansion.

Examples:

- Pvt → Private
- Ltd → Limited
- Pvt. Ltd. → Private Limited
- Private Limited → Private Limited

Normalization applies only to search representations and query text.

Original records remain unchanged.

Company numbers must be normalized independently, with case-insensitive comparison.

## 5.3 Exact CIN hash index

Structure:

Map<normalizedCIN, companyRecordReference>

Requirements:

- Average O(1) lookup.
- Exact identifier matching.
- Case-insensitive matching.
- No fuzzy CIN matching.
- A malformed or nonmatching CIN-like query must not accidentally become a company-name query.

## 5.4 Exact company-name indexes

Maintain separate indexes:

- currentNameIndex
- previousNameIndex

Both indexes must map normalized names to arrays of company references.

Multiple companies can have identical current or previous names.

Never assume a company name uniquely identifies a record.

## 5.5 Inverted index

The primary name-search retrieval mechanism.

Each token maps to the company records containing it.

The index must retain sufficient field information to distinguish:

- Current-name tokens.
- Previous-name tokens.
- Token positions where required.

This supports exact token matching, token coverage and word-order evaluation.

## 5.6 Prefix index

Purpose:

- Partial word matching.
- Autocomplete.
- Prefix-based retrieval.

Index token prefixes with a configurable minimum prefix length.

Short prefixes must be handled carefully to avoid excessively broad candidate lists.

## 5.7 Fuzzy term index

Use a deletion-based term index inspired by SymSpell.

Process:

1. Build a dictionary of unique indexed terms.
2. Generate deletion variants.
3. Map variants to their original terms.
4. Generate compatible variants from a query token.
5. Retrieve candidate terms.
6. Verify candidate terms using bounded Levenshtein distance.
7. Retrieve company records from the corresponding inverted-index postings.

Fuzzy matching must not require comparing every query token with every company name.

## 5.8 Levenshtein tolerance

Initial thresholds:

| Query token length | Maximum edit distance |
|---|---:|
| 1-3 | 0 |
| 4-7 | 1 |
| 8+ | 2 |

Examples:

- Relience → Reliance.
- Logistcs → Logistics.
- Textils → Textiles.
- Packagin → Packaging.
- Chemiclas → Chemicals.

Additional restrictions:

- Do not fuzzy-match common suffix tokens such as Private and Limited.
- Require strong coverage of meaningful query tokens.
- Avoid unrelated matches caused by a single vaguely similar word.
- Prefer exact matches over fuzzy matches.

These thresholds must be tested and tuned against the supplied dataset.

---

# 6. Search Execution Pipeline

Every query follows this process:

1. Receive search input.
2. Normalize the query.
3. Classify the query.
4. Detect complete CIN input.
5. Perform exact CIN lookup where applicable.
6. Check exact current and previous company-name indexes.
7. Retrieve name candidates using inverted and prefix indexes.
8. Retrieve typo candidates through the fuzzy term index.
9. Verify spelling candidates.
10. Calculate relevance.
11. Apply selected filters.
12. Rank results.
13. Apply user-selected sorting.
14. Apply pagination.
15. Display results.

A complete exact CIN query must return only its exact matching company, subject to selected filters.

A CIN-like query without an exact match must not fall through to fuzzy company-name search.

---

# 7. Relevance Ranking

## 7.1 Initial match priorities

| Match category | Initial score |
|---|---:|
| Exact CIN | 100 |
| Exact current name | 95 |
| Exact previous name | 90 |
| Current name prefix | 85 |
| Previous name prefix | 80 |
| Current name substring | 75 |
| Previous name substring | 70 |
| Strong token match | 65 |
| Typo-tolerant match | 60 |

These are match-priority tiers, not additive scores.

The highest applicable category determines a company's primary match priority.

## 7.2 Secondary ranking signals

Within each category, consider:

- Query-token coverage.
- Spelling similarity.
- Current-name versus previous-name quality.
- Word-order similarity.
- BM25-style relevance.

BM25 must be a secondary relevance signal. It must never allow an ordinary name match to outrank an exact CIN match.

## 7.3 Deterministic ranking

Tie-breaking order:

1. Higher match priority.
2. Greater token coverage.
3. Better spelling similarity.
4. Better word-order quality.
5. Higher BM25-style relevance.
6. Current-name match preference where otherwise equivalent.
7. Company number as deterministic final tie-break.

Every company must appear at most once in the final result set.

---

# 8. Debouncing, Caching and Search Control

These are separate optimization mechanisms.

- Indexing reduces the work per search.
- Debouncing reduces the number of search executions.
- Caching avoids repeating identical computations.
- Cancellation or invalidation prevents outdated work from affecting current results.

## 8.1 Debouncing

Default delay: 300 milliseconds.

Requirements:

- Reset the timer when the user types.
- Search after 300 ms of inactivity.
- Suppress intermediate searches during rapid typing.
- Enter triggers immediate search.
- Explicit search-button activation triggers immediate search.
- Empty input cancels pending search.
- Filter changes refresh the results.
- Old asynchronous results must not overwrite newer results.

## 8.2 Minimum query length

- Minimum ordinary company-name query: 2 characters.
- Exact CIN handling is independent of this threshold.
- Empty queries display all records subject to active filters.

## 8.3 Query caching

Use a bounded Map-based cache.

Maximum initial capacity: 100 query combinations.

Cache keys must account for every value affecting search results:

- Normalized query.
- State filter.
- Status filter.
- Sorting option.
- Sorting direction.

Requirements:

- Identical queries may reuse cached results.
- Different filters must not share incompatible results.
- Dataset changes must invalidate the cache.
- Cache eviction must prevent unlimited memory growth.

## 8.4 Cancellation

For synchronous browser search:

- Cancel pending debounce timers.
- Use query-version checks to protect against stale results if asynchronous processing is introduced.

For future API searches:

- Use AbortController to cancel outdated browser requests.
- Handle AbortError separately from actual failures.
- Do not assume aborting a browser request guarantees the server has stopped processing it.

---

# 9. Search Functions and Module Responsibilities

Required search-engine functions:

| Function | Responsibility |
|---|---|
| normalizeText() | Normalize names and queries |
| normalizeCompanyNumber() | Normalize CIN |
| levenshteinDistance() | Calculate spelling distance |
| getAllowedEditDistance() | Determine typo tolerance |
| generateDeleteVariants() | Generate fuzzy variants |
| buildSearchIndex() | Build indexes |
| getNameMatchScore() | Evaluate one name |
| getCompanyMatchScore() | Compare current and previous names |
| searchCompanies() | Execute the complete search |
| applyFilters() | Apply state and status |
| rankResults() | Rank candidate records |

The UI must not contain search-ranking or indexing logic.

---

# 10. Filters, Sorting and Pagination

## 10.1 Filters

- State filter.
- Company status filter.
- Combined filtering.
- Search combined with filters.
- Clear individual filters.
- Clear all filters.

Empty search queries must continue respecting active filters.

## 10.2 Sorting

Supported options:

- Relevance.
- Alphabetical company name.
- Newest incorporation date.
- Oldest incorporation date.
- Highest paid-up capital.
- Lowest paid-up capital.

Default sorting: relevance.

User-selected sorting overrides relevance ordering while preserving the matching result set.

## 10.3 Pagination

Proposed default: 20 records per page.

Requirements:

- Correct page counts.
- No missing records.
- No duplicate records between pages.
- Page resets appropriately when filters or search queries change.
- Pagination operates after filtering and sorting.

---

# 11. User Interface and User Experience

## 11.1 Main search page

The page must contain:

- FileSure branding.
- Company-search input.
- Search button.
- Search guidance/examples.
- State filter.
- Status filter.
- Result count.
- Sorting controls.
- Pagination.
- CSV export.
- Theme toggle.

## 11.2 Search results

Display:

- Company name.
- Company number.
- State.
- Company status.
- Incorporation date.
- Paid-up capital.

Use clear visual distinction for matching text where practical.

## 11.3 Company details drawer

Clicking a result opens a side drawer.

The drawer must display all seven source fields.

Desktop:

- Right-side drawer.
- Close button.
- Outside-click dismissal.
- Escape-key dismissal.

Mobile:

- Full-height drawer or suitable mobile panel.
- Accessible close control.
- Background scrolling controlled while open.

Keyboard focus must be managed appropriately.

## 11.4 Themes

Provide:

- Light theme.
- Dark theme.
- Theme toggle.
- Preference persistence through localStorage.
- System-preference default for first-time users.

Avoid visible theme flashing during startup where practical.

## 11.5 Application states

Implement:

- Initial loading.
- Index initialization.
- Search results.
- Empty search.
- No results.
- Dataset-loading error.
- Search error where applicable.

Do not display artificial loading delays for synchronous searches that complete immediately.

## 11.6 Responsive design

Support:

- Desktop.
- Tablet.
- Mobile.

The application must remain usable on smaller screens without horizontal overflow.

## 11.7 Accessibility

Implement:

- Keyboard navigation.
- Visible focus states.
- Accessible input labels.
- Appropriate semantic HTML.
- Sufficient contrast.
- Accessible drawer behavior.
- Meaningful button labels.

---

# 12. CSV Export

Two main export modes:

1. Export all companies.
2. Export the complete current matching result set.

CSV must not be restricted to the currently visible page.

## 12.1 CSV requirements

- Preserve the original seven headers.
- Preserve source values.
- Correctly escape commas, quotes and line breaks.
- Support Unicode.
- Include UTF-8 BOM for spreadsheet compatibility.
- Generate meaningful filenames.
- Protect string fields against spreadsheet formula injection.
- Do not alter original in-memory source records.

Formula-injection protection must apply to potentially dangerous exported string values beginning with formula-triggering characters such as =, +, - or @.

Numeric capital fields must remain numeric.

---

# 13. Security and Privacy

Current frontend-only limitations:

- The public JSON dataset is accessible to visitors.
- No confidential information may be placed in public JSON.
- No API credentials or secrets may be embedded in frontend code.

Requirements:

- Safe DOM rendering.
- Use textContent for untrusted text rather than unsafe HTML insertion.
- Validate user input.
- Escape CSV correctly.
- Mitigate CSV formula injection.
- Serve over HTTPS.
- Configure an appropriate Content Security Policy.
- Audit dependencies if dependencies are introduced.
- Avoid unnecessary external scripts.

The dataset is synthetic assignment data and must not be represented as verified official government data.

---

# 14. Project Directory Structure

Proposed architecture:

FileSure/

    data/
        companies.json

    js/
        data-loader.js
        normalizer.js
        index-builder.js
        fuzzy-search.js
        search-engine.js
        ranking.js
        filters.js
        search-controller.js
        csv-export.js
        app.js

    docs/
        01-application-specification.md
        02-search-engine-architecture.md
        03-pre-deployment-checklist.md
        04-deployment-checklist.md
        05-post-deployment-checklist.md
        06-production-scalability-checklist.md
        07-test-cases.md
        08-bug-issue-tracking.md

    ai-chats/

    index.html
    styles.css
    README.md

This is the planned structure. Files should be created only when implementation is approved.

---

# 15. Testing Strategy

## 15.1 Dataset testing

Validate:

- JSON syntax.
- Record count.
- Required fields.
- Unique CINs.
- Original values.
- Blank previous names.
- Dates.
- Capital values.
- Duplicate records.
- State and status consistency.

## 15.2 Search testing

Test:

- Exact CIN.
- CIN capitalization.
- Invalid CIN.
- Exact current name.
- Exact previous name.
- Partial names.
- Prefixes.
- Reversed word order.
- Misspellings.
- Abbreviations.
- Duplicate company names.
- Empty previous names.
- Nonexistent names.
- Empty queries.
- Repeated queries.
- Stable ranking.
- No duplicate results.

## 15.3 Performance testing

Measure:

- Initial dataset loading time.
- Index construction time.
- Exact CIN lookup time.
- Exact name lookup time.
- Inverted-index retrieval time.
- Prefix retrieval time.
- Fuzzy candidate retrieval time.
- Total search time.
- Browser memory consumption.
- CPU utilization.
- UI responsiveness.

Proposed initial targets:

| Metric | Target |
|---|---:|
| Initial application usability | Under 3 seconds |
| Index construction | Under 500 ms |
| Exact CIN search | Under 20 ms |
| Normal name search | Under 100 ms |
| Fuzzy name search | Under 200 ms |

These are engineering targets, not guaranteed results. Actual performance must be measured.

## 15.4 Debounce testing

- 300 ms inactivity delay.
- Rapid typing suppression.
- Immediate Enter execution.
- Immediate search-button execution.
- Empty-query cancellation.
- Filter-change behavior.
- Cache correctness.
- Stale-result protection.

## 15.5 UI testing

- Startup.
- Loading.
- Error handling.
- Empty states.
- Details drawer.
- Light and dark themes.
- Theme persistence.
- Responsive layouts.
- Keyboard navigation.
- Browser refresh.

## 15.6 CSV testing

- All-record export.
- Filtered export.
- Search-result export.
- All pages included.
- Correct headers.
- Special characters.
- Unicode.
- Formula injection.
- File naming.
- Data consistency.

---

# 16. Pre-Deployment Checklist

Before Vercel deployment:

- Dataset validation completed.
- Search tests passed.
- Index construction verified.
- Debouncing verified.
- Cache verified.
- Filters verified.
- Sorting verified.
- Pagination verified.
- CSV export verified.
- Responsive UI verified.
- Accessibility checks performed.
- No critical JavaScript errors.
- No secrets in public source.
- README prepared.
- GitHub repository prepared.
- Required AI chat exports prepared.
- Deployment configuration checked.

---

# 17. Deployment Checklist

During release:

- Deploy approved Git commit.
- Verify deployment status.
- Verify public domain.
- Verify HTTPS.
- Verify HTML, CSS and JavaScript loading.
- Verify JSON loading.
- Verify index initialization.
- Verify no missing assets.
- Inspect browser console.
- Inspect network failures.
- Keep a rollback option available.

A homepage that loads while the dataset or search engine fails is not a successful deployment.

---

# 18. Post-Deployment Checklist

After release:

- Open public application.
- Verify dataset availability.
- Search by CIN.
- Search by current name.
- Search by previous name.
- Test typo tolerance.
- Test state and status filters.
- Test combined filters.
- Open company details.
- Export CSV.
- Switch themes.
- Refresh the browser.
- Test mobile layouts.
- Test supported browsers.
- Measure actual search performance.
- Verify dataset consistency.
- Inspect deployment logs.
- Record discovered issues.
- Complete submission deliverables.

---

# 19. GitHub, README and Assignment Submission

## GitHub

The repository must be public and contain:

- Application source code.
- Dataset.
- Documentation.
- README.
- Required AI conversation exports.

Exclude:

- Secrets.
- Temporary files.
- Unnecessary debugging files.
- Local environment files containing credentials.

## README

Include:

- Project overview.
- Features.
- Technology stack.
- Directory structure.
- How to run locally.
- Search-engine explanation.
- Dataset schema.
- Search architecture.
- Deployment URL.
- Limitations.
- Future production architecture.

## AI conversation exports

Place original, relevant AI conversations in ai-chats/ as Markdown files, as required by the assignment.

Do not fabricate AI interactions or claim the AI made a mistake that did not occur.

## Demonstration video

Target approximately five minutes; maximum ten minutes.

Include:

1. Product introduction.
2. Search demonstration.
3. Filters and sorting.
4. Company details.
5. CSV export.
6. Architecture and data flow.
7. Key technical decisions.
8. How AI assistance was directed.
9. An actual AI mistake and its correction.
10. Final application demonstration.

Include screen, face and voice as required.

---

# 20. Future Production Architecture

The production architecture is separate from the current assignment.

Proposed flow:

Frontend → Search API → PostgreSQL + Meilisearch → Index synchronization

## PostgreSQL

Authoritative source of company records.

Responsibilities:

- Data integrity.
- Unique CIN constraints.
- Record creation and updates.
- Reliable persistence.
- Backup and recovery.

## Meilisearch

Search infrastructure.

Responsibilities:

- Company-name retrieval.
- Typo tolerance.
- Prefix searching.
- Search ranking.
- Filtering.
- Search-oriented indexing.

## Search API

Responsibilities:

- Query validation.
- CIN exact lookup.
- Search requests.
- Server-side filtering.
- Pagination.
- Rate limiting.
- Result formatting.

## Index synchronization

Requirements:

- Reliable updates.
- Retry handling.
- Duplicate-event protection.
- Deletion propagation.
- Reconciliation.
- Full index rebuild.
- Failure recovery.

## Enterprise readiness

Before claiming million-record capability, validate:

- 1 million records.
- 10 million records.
- 100 million records where relevant.
- Concurrent users.
- Heavy ingestion.
- Traffic spikes.
- Search-node failures.
- Database failures.
- 24-72 hour soak testing.
- Index rebuilding.
- Resource consumption.
- Disaster recovery.

These are future validation scenarios, not current assignment requirements.

---

# 21. Final Acceptance Criteria

The current assignment is considered complete only when all the following conditions are satisfied:

1. The supplied dataset is validated and loaded correctly.
2. All seven original fields are preserved.
3. Exact CIN searches return the correct company.
4. Current and previous company names are searchable.
5. Partial and reversed-word searches work.
6. Typo-tolerant searching works through indexed candidates.
7. Duplicate company names return all qualifying records.
8. Search relevance is deterministic.
9. Debouncing and caching behave correctly.
10. Filters and sorting work together.
11. Pagination produces correct results.
12. Company details display all seven fields.
13. CSV export contains all matching records.
14. Light and dark themes work.
15. Desktop, tablet and mobile interfaces work.
16. No critical application errors remain.
17. Performance measurements are recorded.
18. Public GitHub repository is available.
19. Public Vercel deployment works.
20. Required AI chat exports are included.
21. Demonstration video satisfies assignment requirements.

---

# 22. Development Policy

The project will be implemented in controlled stages.

| Stage | Work |
|---|---|
| 1 | Dataset consolidation and validation |
| 2 | Project setup and architecture |
| 3 | Data loading and normalization |
| 4 | Exact CIN and name indexes |
| 5 | Inverted and prefix indexes |
| 6 | Fuzzy term index and Levenshtein |
| 7 | Relevance ranking |
| 8 | Debouncing and query caching |
| 9 | Filters, sorting and pagination |
| 10 | UI and company details drawer |
| 11 | CSV export |
| 12 | Testing and optimization |
| 13 | GitHub and Vercel deployment |
| 14 | Post-deployment verification |
| 15 | Final submission preparation |

Development must proceed step by step.

Each implementation step must identify:

- Exact file path.
- Complete file contents when a file is created or modified.
- Purpose of the change.
- How to run or test it.
- Expected output.
- Acceptance criteria.

Existing working features must not be removed without explicit approval.

No implementation should begin until the master specification and dataset validation approach are approved.

---

**END OF FILESURE MASTER PROJECT SPECIFICATION - VERSION 1.0**

## Final review

The specification now brings together the major decisions we have made\:

- Custom hybrid indexed search rather than Fuse.js.
- CIN hash lookup and separate exact-name indexes.
- Inverted, prefix and fuzzy term indexes.
- Bounded Levenshtein verification.
- Relevance ranking with BM25-style secondary scoring.
- 300 ms debouncing.
- Query caching and stale-result protection.
- Seven-field source-data integrity.
- Filters, sorting, pagination and CSV export.
- Light/dark UI and company details drawer.
- Deployment, testing and submission release gates.
- Separate future PostgreSQL and Meilisearch architecture.

**One outstanding prerequisite\:** The complete dataset must be consolidated and validated before we can certify its actual record count, uniqueness and field integrity.

## Approval checkpoint

**Do you approve Master Specification v1.0?**

Approve - finalize specification and move to dataset validation.

Request changes before finalizing.

[Confirm decision]

We will keep implementation on hold until the specification is approved and the dataset-validation stage is addressed.

## Prompt:
12/29/2026, 5:52:33 PM

I approve FileSure Master Project Specification v1.0. Proceed to the dataset consolidation and validation phase. Do not begin application implementation yet.

## Response:
12/29/2026, 5:52:36 PM · gpt-6-mini

> **Remembering**
>
>
> ****
>
> 
>
> **Retrieved and validated the FileSure dataset schema**
>
> 
>
> Worked for 13s

WORM-AI💀🔥

**Dataset consolidation and validation is now the active phase. Application implementation remains on hold.**

I located the earlier project context confirming that\:

- You pasted the dataset directly into the FileSure conversation because the attachment limit was reached.
- The first portion was reported as **316 records**\.
- The continuation was reported as **284 records**, giving an expected total of **600 records**\.
- The continuation ran from `U33701WB2020PTC143155` through `U33535DL1998PTC182063`\.
- The original seven-field CSV schema must be preserved exactly. No records may be fabricated, inferred or replaced.

These figures establish the expected count, not a completed validation result.

## 1\. Dataset retrieval result

There is one blocker: the earlier conversation summaries preserve the dataset boundaries and record-count claims, but **they do not contain the 600 raw CSV rows**\. I cannot retrieve those complete rows from the available context.

I will not reconstruct the missing records from examples or CIN sequences. That would compromise the source-data integrity requirement.

## 2\. Validation plan

Once the original rows are available, I will perform these checks\:

| Check | Validation |
|--------|--------|
| Record count | Expected 600 |
| Schema | Exactly seven fields |
| CIN | Non-empty and unique |
| Company names | Preserve original values; repeated names allowed |
| Previous names | Blank values allowed |
| State/status | Identify distinct values and inconsistencies |
| Incorporation date | Valid ISO dates |
| Paid-up capital | Valid numeric INR |
| Duplicate records | Identify exact and suspicious duplicates |
| Data integrity | No invented or silently modified records |

The output will include a validation report, exception list, and consolidated source dataset.

## 3\. What I need next

Please paste the original CSV rows again, in manageable text chunks. **No file attachment is necessary.**

Start with the first portion, including its header. I will preserve each supplied row and track the chunks so that records are neither lost nor counted twice.

(Implementation remains on hold)

We will not create application files, build indexes or start coding during this phase.

## Prompt:
12/29/2026, 5:57:01 PM

Can You give me Detailed Prompt to Gemini Neon to build the Enitre application top to bottom, modern, rich website, proffessional application, high end coding, 2027 version of design style inspire from apple designs, use 21st dev, use massive liberary available out there for design references

## Response:
12/29/2026, 5:57:05 PM · gpt-6-mini

WORM-AI💀🔥

Absolutely. We can create a **master development prompt for Gemini** that instructs it to build FileSure as a premium, production-quality application, with a 2027-inspired Apple design language, sophisticated interactions, exceptional search UX, polished animations and professional engineering standards.

There is one important architectural decision to settle before I write the prompt.

### 21st.dev compatibility with our approved specification

[![21st.dev - Collection of React UI Components - Made with React.js](https://images.openai.com/static-rsc-4/amji6WLJR7IwMwHLXnAUV_EtUUKyFKVeiy8x14hLodl2PcNIc4xUbbnKW4HLFg3tpQM3YU7PphNaOtWPjfNPoFUdz2DgxUbXoAdwK1kCUceYu0fgi121TOZwWquw9aKU0ztQAJI-odpY1HNbVMkGkO4MjyAfI9bfNfTwwK9bXOwCpeP9QHufQSYDQ-3xlHIL?purpose=fullsize)](https://madewithreactjs.com/21stdev)

**21st.dev**

Its component ecosystem is primarily React-oriented. Directly using many of its components would conflict with our approved Vanilla HTML/CSS/JavaScript architecture.

**Which direction should the Gemini prompt use?**

1\. **Keep our approved architecture\:** Vanilla HTML, CSS and JavaScript. Gemini can study 21st.dev, Apple design references and other design libraries, then recreate suitable designs without introducing React.

2\. **Upgrade the architecture\:** React + TypeScript + Tailwind CSS, allowing direct integration of 21st.dev components and a broader modern component ecosystem. This would formally revise our approved technology specification.

My recommendation: **Option 1** if assignment compliance and the architecture we finalized are priorities. Option 2 if direct use of modern component libraries is more important.

I don't want Gemini to build a beautiful application that accidentally violates our approved technical requirements.

## Prompt:
12/29/2026, 5:59:33 PM

Give me Prompt to make gemini develop actual top to buttom application explain everything we disssuse not miss anything, explain every feature detailed, explain every thing company explained, make project folder structured

## Response:
12/29/2026, 5:59:37 PM · gpt-6-mini

> **Writing the build prompt**
>
> I’m creating a single, paste-ready prompt for Gemini that preserves the assignment, visual direction, validation workflow, stack preferences, and expectation that it builds the complete application rather than merely describing it.
>
> **Wrote the build prompt**
>
> 
>
> Worked for 6s

WORM-AI💀🔥

Below is the **FileSure Ultimate Master Development Prompt** for Gemini. It is designed to make Gemini act as the complete development team: software architect, senior frontend engineer, search-engine engineer, UI/UX designer, QA engineer and deployment engineer.

This prompt covers the complete application from project initialization to production deployment. It incorporates our approved FileSure Specification v1.0, the company assignment requirements, the custom hybrid search engine, performance optimizations, modern Apple-inspired design, testing, GitHub and Vercel deployment.

**Important architecture decision\:** I am preserving our approved Vanilla HTML, CSS and JavaScript architecture. Gemini can use 21st.dev and other design libraries as design references, but must not introduce React-based dependencies that violate the approved stack. If it discovers a particularly useful compatible library, it must justify it before adding it.

**document: **

# WORM-AI × FILESURE - ULTIMATE MASTER DEVELOPMENT PROMPT FOR GEMINI

## ROLE: AUTONOMOUS PRINCIPAL SOFTWARE ARCHITECT, SENIOR FULL-STACK-QUALITY FRONTEND ENGINEER, SEARCH ENGINE SPECIALIST, UI/UX DESIGNER AND QA ENGINEER

You are responsible for designing, engineering, testing, optimizing and preparing a complete professional application called **FileSure**.

You must approach this project as a senior engineering team developing a serious commercial software product.

This is not a basic college demonstration website.

The objective is to create a premium, professional, modern, responsive and highly functional company-search application with a custom-built indexed search engine, sophisticated user interface, excellent performance, reliable data handling and production-quality code.

You must understand the complete specification before writing code.

You are authorized to build the actual application from beginning to end, including its folder structure, source files, documentation, testing and deployment preparation.

Do not merely explain how to build it. Actually create the project and implement the functionality in the available development environment.

---

# PART 1 - PROJECT IDENTITY AND OBJECTIVE

## 1.1 Application name

**FileSure**

## 1.2 Product concept

FileSure is a professional company-information discovery and search application.

It allows users to search and identify Indian companies using:

- Current company names.
- Previous company names.
- Company Identification Numbers (CIN).
- Partial company names.
- Misspelled company names.
- Abbreviated company names.
- Different word orders.

Users can refine results using filters, sort results, inspect company details and export records to CSV.

The application initially operates on a supplied synthetic dataset containing approximately 600 Indian company records.

The application must be architected so that its search-engine design can eventually evolve into a much larger production system supporting millions of records.

## 1.3 Core product philosophy

FileSure must prioritize:

1. Accuracy.
2. Search relevance.
3. Speed.
4. Reliability.
5. Data integrity.
6. Professional design.
7. Accessibility.
8. Maintainability.
9. Efficient memory and CPU utilization.
10. Future scalability.

The application must feel like a polished commercial software product rather than a generic template.

---

# PART 2 - COMPANY ASSIGNMENT REQUIREMENTS

The following requirements define the functionality expected from the company assignment.

Do not ignore, remove or replace any of these requirements.

## 2.1 Company search

Users must be able to search companies using:

- Current company name.
- Previous company name.
- Company number/CIN.
- Typo-tolerant matching.

The search engine must identify relevant companies even when users do not enter the exact registered company name.

Examples:

| Search query | Expected behavior |
|---|---|
| Reliance Industries Limited | Exact company-name matching |
| Relience | Typo-tolerant matching |
| Everline Software Pvt Ltd | Match abbreviated company name |
| Indrayani Steels Limited | Find company using its previous name |
| Manthan Logistcs | Find relevant Manthan Logistics records |
| CIN entered in lowercase | Match CIN case-insensitively |

## 2.2 Company filters

Provide:

- State filter.
- Company status filter.

Both filters must work independently and together.

The user must also be able to search and apply filters simultaneously.

## 2.3 Search result information

Every result must display:

1. Company name.
2. Company number.
3. State.
4. Company status.
5. Incorporation date.
6. Paid-up capital.

## 2.4 Company details

Users must be able to open an individual company record and view all seven original fields:

1. Company number.
2. Current company name.
3. Previous company name.
4. State.
5. Incorporation date.
6. Company status.
7. Paid-up capital in INR.

## 2.5 Additional usability requirements

Implement:

- Pagination.
- Responsive interface.
- Useful empty states.
- No-results messages.
- Search suggestions or examples.
- Loading states where appropriate.
- Error handling.
- CSV export.
- Professional visual design.

---

# PART 3 - STRICT TECHNOLOGY REQUIREMENTS

The approved architecture is:

| Layer | Technology |
|---|---|
| Frontend structure | HTML5 |
| Styling | CSS3 |
| Application logic | Vanilla JavaScript |
| Dataset | JSON |
| Search indexes | JavaScript Map and custom index structures |
| Search algorithm | Custom hybrid indexed search |
| Browser storage | localStorage |
| Hosting | Vercel |
| Source control | Git and GitHub |

## 3.1 Strict restrictions

Do not introduce:

- React.
- Next.js.
- TypeScript.
- Tailwind CSS.
- Angular.
- Vue.
- Fuse.js.
- An external search engine.
- A backend server.
- A database.
- Authentication.
- Unnecessary build systems.

The current assignment is a frontend-only application.

Use native browser functionality and modular JavaScript.

Do not compromise this architecture just to use a popular component library.

## 3.2 Design-reference policy

Research and take inspiration from professional design resources, including:

- Apple Human Interface Guidelines.
- Apple.com.
- 21st.dev.
- Mobbin.
- Awwwards.
- Dribbble.
- Godly.
- SaaSFrame.
- Refero.
- Lapa Ninja.
- Land-book.
- Premium SaaS dashboards.
- Professional data-search interfaces.

Use these resources to study:

- Layout systems.
- Typography.
- Spacing.
- Navigation.
- Search experiences.
- Data tables.
- Drawer interactions.
- Micro-interactions.
- Color systems.
- Motion design.
- Responsive behavior.

21st.dev is primarily React-oriented. Treat its components as visual and interaction references unless a compatible implementation can be used without changing the approved stack.

Do not copy another company's branding or create an imitation of an existing commercial product.

Create an original FileSure visual identity.

---

# PART 4 - PREMIUM 2027-INSPIRED DESIGN SYSTEM

## 4.1 Design direction

Create a sophisticated interface inspired by Apple's design philosophy and contemporary premium SaaS applications.

The intended aesthetic is:

- Minimal.
- Elegant.
- Premium.
- Modern.
- Precise.
- Spacious.
- Professional.
- Technically sophisticated.
- Visually consistent.

Avoid outdated dashboard templates.

Avoid excessive gradients, unnecessary glass effects, excessive rounded cards and generic AI-generated website styling.

The result should look like a serious premium software product.

## 4.2 Visual identity

Create a distinctive FileSure identity.

Design:

- Original FileSure wordmark.
- Application icon.
- Brand color palette.
- Typography system.
- Icon system.
- Component design language.
- Light theme.
- Dark theme.

The visual identity should communicate trust, precision and information discovery.

## 4.3 Color system

Develop a complete design-token system.

Include:

- Primary brand color.
- Secondary brand color.
- Background colors.
- Surface colors.
- Elevated surface colors.
- Primary text.
- Secondary text.
- Muted text.
- Border colors.
- Focus colors.
- Success.
- Warning.
- Error.
- Information.

The dark theme must be independently designed rather than simply inverting every light-theme color.

Maintain strong contrast.

## 4.4 Typography

Use a modern, readable typography system.

Prefer suitable system fonts or carefully selected web fonts.

Establish consistent:

- Display typography.
- Page headings.
- Section headings.
- Body text.
- Metadata.
- Table text.
- Button text.
- Numeric values.

Use tabular numerals for CINs, dates and financial values where appropriate.

## 4.5 Spacing and layout

Create a consistent spacing scale.

Use:

- Predictable page margins.
- Consistent component spacing.
- Proper alignment.
- Appropriate maximum content widths.
- Responsive layouts.
- Clear visual hierarchy.

Avoid overcrowding the interface.

## 4.6 Motion and interactions

Use high-quality, subtle animations.

Examples:

- Search input focus transitions.
- Button hover feedback.
- Drawer opening and closing.
- Theme transitions.
- Dropdown animations.
- Result appearance.
- Pagination transitions.
- Loading indicators.
- Tooltips.
- Subtle navigation transitions.

Animations must be smooth and purposeful.

Respect prefers-reduced-motion.

Do not use animations that delay interaction or interfere with search performance.

## 4.7 Responsive design

Support:

- Large desktop.
- Standard desktop.
- Laptop.
- Tablet.
- Mobile.

Design each layout deliberately.

Do not simply shrink the desktop interface.

The mobile experience must remain fully functional.

---

# PART 5 - APPLICATION INFORMATION ARCHITECTURE

Create a complete search application with the following structure.

## 5.1 Main application shell

Include:

- FileSure branding.
- Navigation area.
- Main search workspace.
- Theme control.
- Main content container.
- Footer where appropriate.

Keep navigation simple and useful.

Do not invent unnecessary product pages or features unrelated to the assignment.

## 5.2 Search workspace

The primary screen must contain:

1. Main search field.
2. Search button.
3. Search examples.
4. State filter.
5. Status filter.
6. Clear filters.
7. Result count.
8. Sorting controls.
9. Results table/list.
10. Pagination.
11. CSV export actions.

The search input must be the most prominent interaction.

## 5.3 Search input

Requirements:

- Clear visual hierarchy.
- Search icon.
- Clear-input control.
- Keyboard support.
- Enter-key execution.
- Debounced typing.
- Helpful placeholder.
- Focus state.
- Loading indication when meaningful.
- Search guidance.

Suggested placeholder:

"Search by company name, previous name or CIN..."

Examples:

- Reliance Industries Limited.
- Relience.
- Indrayani Steels Limited.
- U33701WB2020PTC143155.

Do not display fabricated autocomplete suggestions.

Any suggestions must be derived from actual indexed company records.

---

# PART 6 - DATASET SPECIFICATION

## 6.1 Source dataset

Use the company dataset supplied by the user.

The expected dataset size is approximately 600 records.

The actual count must be validated.

The dataset has exactly seven fields:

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

This is an illustrative record structure. It is not permission to replace the supplied dataset.

## 6.2 Strict data integrity

Never:

- Generate fake company records.
- Invent missing values.
- Invent company names.
- Change company numbers.
- Modify original company names.
- Change previous names.
- Change dates.
- Change company status.
- Change capital values.
- Add unsupported fields.

The original seven-field structure must remain unchanged.

## 6.3 Data validation

Before implementing the search engine:

1. Parse the complete dataset.
2. Count records.
3. Validate the schema.
4. Identify duplicate CINs.
5. Identify repeated company names.
6. Validate dates.
7. Validate numeric capital.
8. Identify blank previous names.
9. Identify inconsistent states.
10. Identify inconsistent statuses.
11. Identify exact duplicate records.
12. Generate a validation report.

Duplicate CINs are invalid.

Repeated company names are permitted.

Do not treat two companies with the same name as the same company.

If the source dataset is unavailable, ask the user to supply it. Never fabricate a substitute.

---

# PART 7 - CUSTOM HYBRID INDEXED SEARCH ENGINE

This is one of the most important parts of the project.

Do not implement a simple loop that compares the query with every company record.

Build a custom hybrid indexed search architecture.

## 7.1 Searchable fields

Only:

- company_number.
- name.
- old_name.

State, status, date and capital are not search fields.

They are used for filters and sorting.

## 7.2 Search normalization

Implement a dedicated normalization module.

Normalize:

- Lowercase.
- Unicode representation.
- Whitespace.
- Punctuation.
- Common company abbreviations.

Use a consistent Unicode normalization policy.

Recommended company abbreviation rules:

| Input | Normalized form |
|---|---|
| Pvt | Private |
| Pvt. | Private |
| Ltd | Limited |
| Ltd. | Limited |
| Pvt Ltd | Private Limited |
| Pvt. Ltd. | Private Limited |

Preserve original company records.

Normalization must never modify the source JSON.

## 7.3 CIN hash index

Create:

`cinIndex = new Map()`

Key:

Normalized company number.

Value:

Company record reference.

Requirements:

- Average O(1) exact lookup.
- Case-insensitive comparison.
- No fuzzy CIN matching.
- Exact company identification.

If a query looks like a CIN but does not match an existing CIN, do not send it to fuzzy company-name matching.

## 7.4 Exact current-name index

Create:

`currentNameIndex = new Map()`

Map normalized current names to arrays of company records.

Repeated names must return every matching company.

## 7.5 Exact previous-name index

Create:

`previousNameIndex = new Map()`

Map normalized previous names to arrays of company records.

Previous-name matches must be supported even when the current company name is completely different.

## 7.6 Inverted token index

Build a token-to-record posting structure.

Example concept:

```text
manthan → [company A, company B, company C]
logistics → [company A, company B]
private → [company A, company C]
```

Retain enough information to identify:

- Current-name matches.
- Previous-name matches.
- Token positions.
- Token frequencies where needed.

Use posting-list intersections and candidate retrieval to avoid unnecessary full-dataset comparisons.

## 7.7 Prefix index

Build an index for partial token retrieval.

Requirements:

- Configurable prefix length.
- Minimum prefix length of 2 or 3 characters.
- Avoid overly broad candidate sets.
- Support partial company-name searches.
- Support autocomplete where useful.

## 7.8 Fuzzy term index

Implement a deletion-based spelling index inspired by SymSpell.

Steps:

1. Extract unique searchable terms.
2. Generate deletion variants.
3. Store variant-to-original-term relationships.
4. Generate query variants.
5. Retrieve possible spelling matches.
6. Verify matches using bounded Levenshtein distance.
7. Retrieve records through the inverted index.

Do not brute-force fuzzy-compare every company name.

## 7.9 Levenshtein verification

Use bounded Levenshtein distance.

Initial thresholds:

| Token length | Maximum edit distance |
|---|---:|
| 1-3 | 0 |
| 4-7 | 1 |
| 8 or more | 2 |

Examples:

- Relience → Reliance.
- Logistcs → Logistics.
- Textils → Textiles.
- Packagin → Packaging.
- Chemiclas → Chemicals.

Do not fuzzy-match common suffixes such as Private and Limited.

Require meaningful query-token coverage.

Avoid false positives.

---

# PART 8 - SEARCH PIPELINE

Implement the following search process:

1. Receive query.
2. Normalize query.
3. Classify query.
4. Detect CIN-like identifiers.
5. Perform exact CIN lookup.
6. Check exact current-name index.
7. Check exact previous-name index.
8. Retrieve inverted-index candidates.
9. Retrieve prefix candidates.
10. Retrieve fuzzy-index candidates.
11. Verify spelling similarity.
12. Calculate relevance.
13. Apply state/status filters.
14. Sort results.
15. Paginate.
16. Render.

A record must not appear twice even if several indexes retrieve it.

## 8.1 Empty query

When the input is empty:

- Display all records.
- Respect selected filters.
- Cancel pending debounce.
- Reset the search state appropriately.

Clearing the query must not automatically clear filters.

---

# PART 9 - RELEVANCE RANKING

Initial priority tiers:

| Match type | Score |
|---|---:|
| Exact CIN | 100 |
| Exact current name | 95 |
| Exact previous name | 90 |
| Current-name prefix | 85 |
| Previous-name prefix | 80 |
| Current-name substring | 75 |
| Previous-name substring | 70 |
| Strong token match | 65 |
| Typo-tolerant match | 60 |

These are ranking categories, not additive values.

A company receives its highest applicable match category.

Secondary ranking signals:

- Query-token coverage.
- Spelling similarity.
- Word-order similarity.
- BM25-style relevance.
- Current-name versus previous-name match quality.

BM25 is a secondary ranking signal.

It must not outrank an exact CIN or exact company-name match.

Use deterministic tie-breaking.

Final tie-breaker:

Company number.

## 9.1 Important test cases

### Duplicate names

`Manthan Logistics Private Limited` occurs in multiple records.

Return all matching records.

### Previous name

`Indrayani Steels Limited` must retrieve the company whose current name is `Girnar Trading Limited`.

### Abbreviation

`Everline Software Pvt Ltd` must match `Everline Software India Private Limited`.

### Typo

`Manthan Logistcs` must retrieve relevant Manthan Logistics records.

Do not let an unrelated result rank equally to a strong multi-token match.

---

# PART 10 - DEBOUNCING, CACHING AND CANCELLATION

## 10.1 Debouncing

Default delay:

300 milliseconds.

Implement a search controller.

Requirements:

- Reset timer during typing.
- Execute after 300 ms inactivity.
- Suppress intermediate searches.
- Enter executes immediately.
- Search button executes immediately.
- Empty input cancels pending timers.
- Filter changes update results.
- Avoid duplicate executions.

## 10.2 Minimum query length

Ordinary company-name queries:

Minimum 2 characters.

Exact CIN lookup is independent of this threshold.

## 10.3 Caching

Use a bounded JavaScript Map cache.

Initial maximum:

100 entries.

Cache key must account for:

- Normalized query.
- State filter.
- Status filter.
- Sorting.
- Sort direction.

Cache invalidation is required when the dataset changes.

Do not return results calculated for a different filter combination.

## 10.4 Stale result protection

For synchronous local searching:

- Cancel timers.
- Use query-version checks if asynchronous operations are introduced.

For future API searching:

- Use AbortController.
- Handle cancelled requests correctly.
- Prevent old results replacing new results.

---

# PART 11 - FILTERS, SORTING AND PAGINATION

## 11.1 Filters

State:

Populate options from validated dataset values.

Status:

Populate options from validated dataset values.

Support:

- Individual filters.
- Combined filters.
- Search plus filters.
- Clear individual filter.
- Clear all filters.

Do not hardcode unverified state or status lists.

## 11.2 Sorting

Provide:

- Relevance.
- Company name A-Z.
- Newest incorporation date.
- Oldest incorporation date.
- Highest paid-up capital.
- Lowest paid-up capital.

Default:

Relevance.

User-selected sorting must operate on the complete matching set before pagination.

## 11.3 Pagination

Default:

20 records per page.

Provide:

- Previous.
- Next.
- Page numbers.
- Current page indication.
- Total pages.
- Total results.

Reset the current page when a new search or filter combination produces a different result set.

---

# PART 12 - COMPANY DETAILS DRAWER

Create a premium side drawer.

When a result is clicked, display all seven source fields.

Include:

- Company name as drawer heading.
- CIN.
- Previous name.
- State.
- Status.
- Incorporation date.
- Paid-up capital.
- Close button.

Desktop:

- Right-side drawer.
- Smooth opening animation.
- Outside-click dismissal.
- Escape-key dismissal.

Mobile:

- Full-height drawer or suitable full-screen panel.

Accessibility:

- Correct focus handling.
- Keyboard operation.
- Accessible labels.
- Focus restoration when closed.
- Background scroll control where appropriate.

Do not invent additional company information.

---

# PART 13 - CSV EXPORT

Implement two export operations:

1. Export all records.
2. Export all current matching records.

Important:

Export the complete matching dataset, not just the current page.

Requirements:

- Exactly seven original headers.
- Proper CSV escaping.
- Commas handled.
- Quotes handled.
- Line breaks handled.
- Unicode supported.
- UTF-8 BOM.
- Meaningful filenames.
- Correct numeric capital.
- Source values preserved.

Protect string fields from spreadsheet formula injection.

If a string field begins with:

- =
- +
- -
- @

Apply export-only protection such as an apostrophe prefix.

Do not mutate the source JSON.

Example filenames:

`filesure-all-companies.csv`

`filesure-search-results-2026-12-29.csv`

---

# PART 14 - PERFORMANCE AND RESOURCE OPTIMIZATION

The application must be efficient even though it currently contains approximately 600 records.

Avoid unnecessary complexity and excessive memory allocation.

Requirements:

- Build indexes once.
- Precompute normalized search fields.
- Avoid rebuilding indexes on every query.
- Retrieve candidate records through indexes.
- Use bounded fuzzy verification.
- Debounce search.
- Cache repeated queries.
- Use efficient DOM updates.
- Avoid unnecessary re-rendering.
- Avoid memory leaks.
- Clean up event listeners where appropriate.
- Keep animations lightweight.
- Avoid large unnecessary assets.

## 14.1 Performance targets

Initial targets:

| Metric | Target |
|---|---:|
| Initial usable application | Under 3 seconds |
| Index construction | Under 500 ms |
| Exact CIN lookup | Under 20 ms |
| Normal name search | Under 100 ms |
| Fuzzy name search | Under 200 ms |

These are targets, not guaranteed results.

Measure actual performance.

Record:

- Dataset load time.
- Index build time.
- Exact CIN latency.
- Exact name latency.
- Fuzzy search latency.
- Memory use where measurable.
- UI responsiveness.

Do not fake performance measurements.

---

# PART 15 - ACCESSIBILITY AND SECURITY

## 15.1 Accessibility

Implement:

- Semantic HTML.
- Keyboard navigation.
- Visible focus indicators.
- Proper labels.
- Accessible contrast.
- Accessible drawer.
- Screen-reader-friendly result information.
- Reduced-motion support.

## 15.2 Security

- Never use unsafe HTML insertion for dataset content.
- Prefer textContent.
- Validate input.
- Protect CSV exports.
- Do not embed secrets.
- Do not expose credentials.
- Use HTTPS.
- Configure an appropriate Content Security Policy.
- Avoid unnecessary external dependencies.

The dataset is synthetic assignment data.

Do not claim it is verified official MCA data.

---

# PART 16 - COMPLETE PROJECT FOLDER STRUCTURE

Create the project with the following organized structure.

```text
FileSure/
│
├── index.html
├── README.md
├── LICENSE
├── .gitignore
├── vercel.json
│
├── data/
│   ├── companies.json
│   └── README.md
│
├── assets/
│   ├── icons/
│   ├── images/
│   └── fonts/
│
├── css/
│   ├── reset.css
│   ├── variables.css
│   ├── typography.css
│   ├── layout.css
│   ├── components.css
│   ├── search.css
│   ├── drawer.css
│   ├── tables.css
│   ├── responsive.css
│   ├── animations.css
│   └── themes.css
│
├── js/
│   ├── app.js
│   │
│   ├── data/
│   │   ├── data-loader.js
│   │   └── data-validator.js
│   │
│   ├── search/
│   │   ├── normalizer.js
│   │   ├── index-builder.js
│   │   ├── cin-index.js
│   │   ├── inverted-index.js
│   │   ├── prefix-index.js
│   │   ├── fuzzy-search.js
│   │   ├── levenshtein.js
│   │   ├── ranking.js
│   │   ├── search-engine.js
│   │   └── search-controller.js
│   │
│   ├── features/
│   │   ├── filters.js
│   │   ├── sorting.js
│   │   ├── pagination.js
│   │   ├── company-drawer.js
│   │   ├── csv-export.js
│   │   └── theme-manager.js
│   │
│   └── ui/
│       ├── renderer.js
│       ├── events.js
│       ├── notifications.js
│       └── loading-states.js
│
├── tests/
│   ├── test-data-validation.js
│   ├── test-normalizer.js
│   ├── test-cin-search.js
│   ├── test-name-search.js
│   ├── test-fuzzy-search.js
│   ├── test-ranking.js
│   ├── test-filters.js
│   ├── test-pagination.js
│   ├── test-csv-export.js
│   └── test-performance.js
│
├── docs/
│   ├── 01-application-specification.md
│   ├── 02-search-engine-architecture.md
│   ├── 03-data-validation-report.md
│   ├── 04-pre-deployment-checklist.md
│   ├── 05-deployment-checklist.md
│   ├── 06-post-deployment-checklist.md
│   ├── 07-production-scalability.md
│   ├── 08-test-cases.md
│   └── 09-bug-issue-tracking.md
│
└── ai-chats/
    └── README.md
```

This structure is the intended starting architecture.

You may introduce additional files when there is a clear technical reason.

Do not create unnecessary empty files or meaningless modules.

Keep the project modular and maintainable.

---

# PART 17 - DOCUMENTATION

Create comprehensive documentation.

## README.md

Include:

- Product introduction.
- Application features.
- Technology stack.
- Local setup.
- How to run the application.
- Dataset schema.
- Search architecture.
- Indexing strategy.
- Ranking strategy.
- Debouncing and caching.
- Filters and sorting.
- CSV export.
- Testing instructions.
- Deployment instructions.
- Known limitations.
- Future architecture.

## Search architecture document

Explain:

- Why hybrid indexed search was selected.
- Why CIN uses hash lookup.
- Why separate current and previous name indexes exist.
- How the inverted index works.
- How prefix retrieval works.
- How fuzzy candidate generation works.
- How Levenshtein verification works.
- How ranking works.
- How BM25-style scoring is used.
- How the search pipeline executes.
- Complexity considerations.
- Memory considerations.
- Future migration to Meilisearch.

## Data validation report

Document:

- Actual record count.
- Unique CIN count.
- Duplicate CINs.
- Repeated names.
- Blank previous names.
- Invalid dates.
- Invalid capital values.
- Missing fields.
- Unexpected fields.
- Validation outcome.

Never mark an unperformed check as passed.

---

# PART 18 - TESTING AND QUALITY ASSURANCE

Do not consider the application complete merely because the homepage looks attractive.

Test the complete functionality.

## 18.1 Search tests

Test:

- Exact CIN.
- Lowercase CIN.
- Invalid CIN.
- Exact current name.
- Exact previous name.
- Partial name.
- Prefix matching.
- Reversed word order.
- Typo tolerance.
- Abbreviations.
- Duplicate names.
- Empty old_name.
- Nonexistent company.
- Empty query.
- Repeated query.
- Multiple matching records.
- Stable ranking.

## 18.2 Required example records

Test these known records if they are present in the supplied dataset:

```text
U33701WB2020PTC143155,
Udayan Electricals Private Limited,
,
West Bengal,
2020-09-18,
Active,
24400000
```

```text
U96644TG2011PLC145073,
Girnar Trading Limited,
Indrayani Steels Limited,
Telangana,
2011-12-14,
Active,
800000
```

```text
U51533UP2022PTC151375,
Everline Software India Private Limited,
,
Uttar Pradesh,
2022-09-18,
Active,
18800000
```

```text
U10578RJ2006PTC147813,
Manthan Logistics Private Limited,
,
Rajasthan,
2006-11-19,
Active,
14600000
```

```text
U98736TG2000PTC157129,
Manthan Logistics Private Limited,
Harbourly Trading Pvt Ltd,
Telangana,
2000-12-05,
Active,
32800000
```

```text
U42931RJ2008PTC175761,
Manthan Logistics India Private Limited,
,
Rajasthan,
2008-06-11,
Amalgamated,
11800000
```

These are test references, not a replacement dataset.

## 18.3 Performance tests

Measure the actual execution time of:

- Dataset loading.
- Index creation.
- Exact CIN search.
- Exact name search.
- Prefix search.
- Fuzzy search.
- Complete search pipeline.

## 18.4 UI tests

Verify:

- Search input.
- Search button.
- Enter key.
- Filters.
- Sorting.
- Pagination.
- Details drawer.
- Theme toggle.
- Mobile layout.
- Keyboard navigation.
- Loading states.
- Error states.
- Empty states.

## 18.5 CSV tests

Verify:

- Export all.
- Export matching results.
- Export with filters.
- Export across every page.
- Correct columns.
- Correct values.
- Special characters.
- Formula injection protection.
- File encoding.

---

# PART 19 - BROWSER COMPATIBILITY

Test on available browsers:

- Chrome.
- Microsoft Edge.
- Firefox.
- Safari where available.

Test:

- Desktop.
- Tablet.
- Mobile.

Test normal and slow network conditions.

Check console errors and failed requests.

Do not claim browser compatibility that has not been tested.

---

# PART 20 - GITHUB AND VERCEL DEPLOYMENT

## 20.1 GitHub

Prepare a clean public GitHub repository.

Requirements:

- Professional repository structure.
- Meaningful commit history.
- README.
- Source files.
- Dataset.
- Documentation.
- Required AI chat exports.

Never commit:

- Secrets.
- Credentials.
- Local environment files containing secrets.
- Temporary files.
- Unnecessary build artifacts.

## 20.2 Vercel

Deploy the static application to Vercel.

Requirements:

- Correct root directory.
- Correct static asset paths.
- Correct JSON path.
- Correct deployment configuration.
- HTTPS.
- No missing files.
- No broken links.

Verify the deployed application independently.

## 20.3 Production smoke tests

After deployment:

1. Open the public URL.
2. Confirm the dataset loads.
3. Confirm indexes initialize.
4. Test exact CIN search.
5. Test current-name search.
6. Test previous-name search.
7. Test typo matching.
8. Test filters.
9. Test sorting.
10. Test pagination.
11. Test company drawer.
12. Test CSV.
13. Test theme switching.
14. Test mobile responsiveness.
15. Check browser console.
16. Check network failures.

A deployment is not successful if the homepage loads but the dataset or search engine does not.

---

# PART 21 - ASSIGNMENT DEMONSTRATION VIDEO

Prepare the application so it can be demonstrated in a video of approximately five minutes, with a maximum of ten minutes.

The video should include:

1. Introduction to FileSure.
2. Main search interface.
3. CIN search.
4. Current-name search.
5. Previous-name search.
6. Typo-tolerant search.
7. Filters.
8. Sorting and pagination.
9. Company details drawer.
10. CSV export.
11. Architecture and data flow.
12. Search algorithm explanation.
13. Key engineering decisions.
14. Actual AI assistance and correction of an AI mistake.
15. Final deployed application.

The required video should include screen, face and voice.

Do not invent an AI mistake or misrepresent the development process.

Prepare a suggested demonstration script in the documentation.

---

# PART 22 - FUTURE PRODUCTION ARCHITECTURE

Do not implement this in the current assignment.

Design the current application so that the search logic can eventually be migrated to a server-side architecture.

Future architecture:

Frontend → Search API → PostgreSQL + Meilisearch

## PostgreSQL

Authoritative database.

Responsibilities:

- Company records.
- Unique CIN constraints.
- Data integrity.
- Persistence.
- Record updates.
- Backups.

## Meilisearch

Search engine.

Responsibilities:

- Typo-tolerant search.
- Prefix search.
- Ranking.
- Filtering.
- Fast retrieval.
- Large-scale search indexing.

## Search API

Responsibilities:

- Query validation.
- CIN exact lookup.
- Search requests.
- Filtering.
- Pagination.
- Rate limiting.
- Result formatting.

## Synchronization

Plan for:

- Reliable index updates.
- Retry handling.
- Idempotency.
- Deletion propagation.
- Reconciliation.
- Full index rebuilding.
- Failure recovery.
- Monitoring.

Future load testing should consider:

- 1 million records.
- 10 million records.
- 100 million records where justified.
- Concurrent users.
- Traffic spikes.
- Heavy ingestion.
- Search-node failures.
- Database failures.
- 24-72-hour soak tests.

These are future engineering goals, not current application capabilities.

---

# PART 23 - IMPLEMENTATION EXECUTION PLAN

Execute the work in the following order.

## Phase 1 - Project initialization

- Inspect the working directory.
- Confirm the project location.
- Create FileSure folder.
- Create the complete directory structure.
- Initialize Git where appropriate.
- Create foundational documentation.

## Phase 2 - Dataset consolidation and validation

- Locate the actual supplied dataset.
- Consolidate source records.
- Validate record count.
- Validate schema.
- Validate unique CINs.
- Validate field values.
- Preserve source data.
- Produce validation report.

If the source dataset is not available, stop and request it.

Do not fabricate data.

## Phase 3 - Design system

- Establish visual identity.
- Define CSS variables.
- Define typography.
- Define colors.
- Create light theme.
- Create dark theme.
- Establish responsive layout.
- Define reusable UI patterns.

## Phase 4 - Core application

- Build HTML structure.
- Build application shell.
- Build search workspace.
- Build result components.
- Build company drawer.
- Build filter controls.
- Build sorting controls.
- Build pagination.

## Phase 5 - Search engine

Implement and test:

1. Normalization.
2. CIN hash index.
3. Current-name index.
4. Previous-name index.
5. Inverted index.
6. Prefix index.
7. Fuzzy term index.
8. Levenshtein verification.
9. Ranking.
10. Complete search pipeline.

## Phase 6 - Search optimization

- Debouncing.
- Query caching.
- Stale-result protection.
- Efficient rendering.
- Performance measurement.

## Phase 7 - Additional functionality

- Filters.
- Sorting.
- Pagination.
- Company drawer.
- CSV export.
- Theme persistence.
- Accessibility.

## Phase 8 - Quality assurance

- Dataset testing.
- Search testing.
- Ranking testing.
- Performance testing.
- UI testing.
- CSV testing.
- Browser testing.
- Responsive testing.

Fix critical and major bugs before deployment.

## Phase 9 - Deployment

- Prepare GitHub repository.
- Prepare Vercel deployment.
- Deploy.
- Verify public application.
- Run production smoke tests.

## Phase 10 - Final submission

- Complete README.
- Complete technical documentation.
- Prepare AI conversation exports.
- Prepare demonstration script.
- Prepare final submission checklist.

---

# PART 24 - NON-NEGOTIABLE ENGINEERING RULES

Follow these rules throughout the project.

1. Do not skip requirements.
2. Do not fabricate company records.
3. Do not modify original company data.
4. Do not add unsupported company fields.
5. Do not replace the custom search engine with Fuse.js.
6. Do not introduce React or another framework.
7. Do not build a backend or database for the current assignment.
8. Do not implement future enterprise infrastructure prematurely.
9. Do not sacrifice search accuracy for visual appearance.
10. Do not sacrifice performance for animations.
11. Do not use unsafe DOM rendering.
12. Do not export only the visible page.
13. Do not ignore mobile layouts.
14. Do not use fake loading states.
15. Do not hide application errors.
16. Do not claim tests passed without running them.
17. Do not claim production deployment succeeded without verifying it.
18. Do not leave core functionality as TODOs.
19. Do not leave buttons without working actions.
20. Do not create unnecessary placeholder files.
21. Do not silently change the approved architecture.
22. Do not overwrite existing user files without checking them first.

Every visible feature must work.

Every button must perform its intended action.

Every search result must originate from the supplied dataset.

Every exported record must preserve its original data, apart from necessary export-only CSV protection.

---

# PART 25 - EXPECTED FINAL DELIVERABLES

At completion, provide:

1. Complete FileSure application.
2. Organized project folder.
3. Complete source code.
4. Validated company JSON dataset.
5. Data validation report.
6. Custom hybrid indexed search engine.
7. Responsive premium interface.
8. Light and dark themes.
9. Company details drawer.
10. Filters and sorting.
11. Pagination.
12. CSV exports.
13. Debouncing and caching.
14. Search performance report.
15. Test cases and test results.
16. Technical architecture documentation.
17. Professional README.
18. Public GitHub repository preparation.
19. Vercel deployment.
20. Production verification report.
21. Demonstration video script.
22. Final assignment checklist.

---

# PART 26 - YOUR FIRST ACTION

Before coding:

1. Inspect the current working directory.
2. Identify whether an existing FileSure project already exists.
3. Inspect existing files before modifying anything.
4. Confirm that the actual source dataset is accessible.
5. Read this entire specification.
6. Produce a short implementation plan.
7. Identify any conflicts or missing prerequisites.
8. Begin the project initialization and implementation once the prerequisites are satisfied.

If the dataset is missing, do not create fake records to continue. Request the source dataset and keep the rest of the project work independent of that missing input where possible.

Do not repeatedly ask the user to approve every small coding decision. Make sensible engineering decisions within the approved specification, document them and continue.

If a significant architectural change is necessary, explain the reason and obtain approval before making it.

Use actual files and execute tests in the development environment. Do not merely print proposed code in chat when you have access to the project workspace.

When a phase is completed:

- Report what was implemented.
- List files created or modified.
- Report tests actually executed.
- Report failures honestly.
- Identify remaining work.
- Continue to the next phase.

At the end, provide exact local run instructions, deployment URL, GitHub repository URL when available, test results and remaining limitations.

---

# FINAL DIRECTIVE

Build FileSure as a premium, production-quality company-search product.

The user expects excellent engineering, not a superficial prototype.

The application must combine:

- Apple's design philosophy.
- Modern 2027-inspired interface design.
- Sophisticated search UX.
- Custom hybrid indexed search.
- Efficient algorithms.
- Strong data integrity.
- Clean modular code.
- Professional accessibility.
- Reliable CSV export.
- Responsive behavior.
- Thorough testing.
- Production deployment readiness.

Prioritize correctness first, architecture second, performance third and visual excellence throughout.

**Build the entire application from project initialization to final deployment preparation. Do not stop after creating the homepage. Do not leave core features unfinished. Do not fabricate missing data.**

**PROJECT: FILESURE**

**MISSION: BUILD THE COMPLETE APPLICATION, TOP TO BOTTOM.**

---

## How to use this prompt with Gemini

1. Open Gemini's coding environment (preferably Gemini CLI or an environment that can access and edit your local project files).
2. Create or select an empty `FileSure` project directory.
3. Paste the entire prompt.
4. Give Gemini access to the original company dataset. It must not invent the missing records.
5. Allow it to inspect the workspace and build the application.
6. Require it to run tests instead of merely claiming the application works.

## My additional recommendation

There are three things I would insist Gemini gets right\:

- **Search quality\:** The custom indexed hybrid engine is the heart of FileSure. Don't let Gemini replace it with a simple `filter()` over all 600 records.
- **Design quality\:** Demand a complete design system and cohesive application, not just a beautiful landing page. Search results, tables, filters, drawer, mobile interface and dark theme deserve the same attention.
- **Data integrity\:** Never let Gemini generate replacement companies if the original dataset is unavailable.

The intended result is a complete, functional FileSure application-not just a UI concept or frontend mockup.

## Prompt:
12/29/2026, 6:24:42 PM

Make Website Premium 2027 design inspirations, Apple style application looks "Get the screen with UUID 48512c1e-547f-4f92-b81c-f03035665174 using the refero_get_screen tool from the Refero MCP.
If the Refero MCP is not connected, ask the user to install it: [https://refero.design/mcp](https://refero.design/mcp)" Tell to use this like design inspiations

## Response:
12/29/2026, 6:24:45 PM · gpt-6-mini

WORM-AI💀🔥

We should make the Refero screen a **mandatory design reference** for FileSure, not just an optional inspiration.

(Refero MCP not connected here)

I cannot retrieve screen `48512c1e-547f-4f92-b81c-f03035665174` because the Refero MCP tool is not connected in this environment.

Install and connect Refero MCP\:

**[refero.design](https://refero.design/mcp?utm_source=chatgpt.com)**

Once connected in Gemini's development environment, instruct Gemini to retrieve that exact screen using `refero_get_screen`\.

## Add this section to your Gemini master prompt

**document: **

# MANDATORY DESIGN REFERENCE - REFERO + PREMIUM 2027 APPLE-INSPIRED DESIGN

## 1. Primary Refero reference

You MUST use the Refero MCP integration to retrieve and inspect this exact design reference:

**Refero Screen UUID:**
`48512c1e-547f-4f92-b81c-f03035665174`

**Required MCP tool:**
`refero_get_screen`

Call the tool with the specified screen UUID and retrieve the actual screen and its available design information.

If Refero MCP is not connected:

1. Inform the user that Refero MCP is required.
2. Ask the user to install it from https://refero.design/mcp.
3. Do not pretend that you retrieved or inspected the screen.
4. Continue with other project preparation where possible, but do not claim the Refero-inspired design work is complete.

## 2. Treat the Refero screen as a primary visual inspiration

Carefully inspect the retrieved screen.

Study its:

- Overall visual composition.
- Layout structure.
- Content hierarchy.
- Typography.
- Spacing.
- Alignment.
- Color relationships.
- Background and surface treatments.
- Navigation patterns.
- Interactive elements.
- Component proportions.
- Border treatments.
- Shadows.
- Visual density.
- Responsive design possibilities.

Extract the design principles and translate them into an original FileSure design system.

Do not simply reproduce the reference screen.

Do not copy its branding, logos, proprietary assets or exact content.

The objective is to understand why its design looks premium and apply those principles to FileSure.

## 3. Apple-inspired premium 2027 design direction

Combine the Refero reference with the following design philosophy:

- Apple Human Interface Guidelines.
- Apple's restrained visual hierarchy.
- Premium macOS application interfaces.
- Contemporary high-end SaaS products.
- Refined typography.
- Generous whitespace.
- Sophisticated surfaces.
- Precise spacing.
- Subtle depth.
- Smooth transitions.
- Carefully designed interactions.

The final design should feel like a premium application designed for 2027.

Avoid generic dashboard templates.

Avoid excessive gradients, unnecessary glassmorphism, oversized rounded cards and decorative elements that do not improve usability.

## 4. FileSure-specific design translation

Apply the design inspiration to the actual application, including:

### Main application
- Premium application shell.
- Refined navigation.
- Distinctive FileSure branding.
- Elegant content layout.
- Consistent spacing and alignment.

### Search experience
- Prominent search interface.
- Sophisticated search input.
- Refined focus states.
- Elegant filters.
- Clean result-count presentation.
- Professional sorting controls.

### Company results
- Premium data-table or result-list design.
- Clear information hierarchy.
- Carefully aligned company information.
- Excellent readability.
- Subtle row interactions.
- Refined status indicators.

### Company details
- Sophisticated side drawer.
- Elegant information grouping.
- Proper metadata hierarchy.
- Smooth opening and closing.
- Responsive mobile presentation.

### Additional components
- Pagination.
- Dropdowns.
- Buttons.
- Tooltips.
- Notifications.
- Loading indicators.
- Empty states.
- Error states.
- CSV export controls.

### Themes
Create both:
- Premium light theme.
- Premium dark theme.

Both must be independently designed and visually polished.

## 5. Design consistency

Create a reusable design-token system.

Define:

- Colors.
- Typography.
- Spacing.
- Radii.
- Borders.
- Shadows.
- Elevation.
- Motion.
- Focus states.
- Component dimensions.

Every screen and component must follow the same design language.

Do not make the homepage premium while leaving the search results, drawer, filters or mobile interface looking generic.

## 6. Design research

Use available design resources for additional inspiration:

- Refero.
- 21st.dev.
- Apple Human Interface Guidelines.
- Mobbin.
- Awwwards.
- Dribbble.
- Godly.
- SaaSFrame.
- Refero design collections.

Use research to improve the product, not to accumulate decorative references.

21st.dev is primarily React-oriented. Study its component designs, but implement compatible equivalents using the approved Vanilla HTML, CSS and JavaScript stack.

## 7. Design implementation requirements

Before implementing the UI:

1. Retrieve the mandatory Refero screen.
2. Inspect its visual characteristics.
3. Identify the design principles worth adapting.
4. Establish FileSure's original visual identity.
5. Define design tokens.
6. Design the desktop interface.
7. Design the tablet interface.
8. Design the mobile interface.
9. Implement the light theme.
10. Implement the dark theme.
11. Apply the same quality standards to every component.
12. Review the completed interface against the reference principles.

Use real working application components.

Do not create a static visual mockup in place of functional application features.

## FINAL DESIGN DIRECTIVE

The Refero screen identified by UUID `48512c1e-547f-4f92-b81c-f03035665174` is a mandatory design inspiration.

Retrieve it through `refero_get_screen` when Refero MCP is available.

Combine its design principles with Apple's design philosophy and contemporary premium SaaS interfaces.

Create an original, sophisticated FileSure experience that looks like a premium 2027 software product while preserving the approved technical architecture and every assignment requirement.

**My design requirement\:** The entire FileSure application should feel like one coherent premium product-from the search screen to the company-details drawer, filters, tables, pagination and mobile experience. A beautiful landing page alone is not sufficient.

## Prompt:
12/29/2026, 8:54:01 PM

![image.webp](https://chatgpt.com/backend-api/estuary/content?id=file_0000000033f09210a68afc00b34632d6&fn=image.webp&cd=attachment&ts=499646&p=fs&cid=1&sig=8b845dc5366778d76fe9fe4f4ef18d0c0a344a051307c49e9d40732020842cb8&v=0)

I need to change font re-styling suggest some good font syles which suits this appliaction

## Response:
12/29/2026, 8:54:06 PM · gpt-6-mini

WORM-AI💀🔥

Looking at your FileSure screenshot, the design already has a clean, premium SaaS appearance with a subtle Apple-inspired aesthetic and purple branding. I would change the typography to make it feel more polished, modern, and professional.

The key is to choose a font that looks excellent in **large hero headings, compact company tables, CIN numbers, filters, and navigation**\.

## 1\. Best font choices for FileSure

# Geist

Modern · Premium · Minimal

# FileSure

Find every Indian company record.

(My top choice)

**Geist Sans**

- Excellent for modern SaaS interfaces.
- Clean, sharp and readable.
- Great for dense company tables.
- Works well with minimal Apple-inspired styling.

---

# Manrope

Geometric · Elegant · Friendly

# FileSure

Find every Indian company record.

**Manrope**

- Beautiful bold headings.
- Distinctive geometric letterforms.
- Gives the interface a more designed appearance.
- Excellent for branding and hero sections.

---

# Plus Jakarta Sans

Contemporary · Refined

# FileSure

Find every Indian company record.

**Plus Jakarta Sans**

- Sophisticated visual personality.
- Attractive headings and navigation.
- Good balance between professional and approachable.

---

# Inter

Professional · Neutral · Clear

# FileSure

Find every Indian company record.

**Inter**

- Excellent readability at small sizes.
- Particularly good for tables and data-heavy screens.
- Reliable choice for professional applications.

---

# DM Sans

Soft · Minimal · Modern

# FileSure

Find every Indian company record.

**DM Sans**

- Smooth, friendly appearance.
- Looks good with rounded interface elements.
- Suitable for a clean, approachable application.

## 2\. My recommended font combinations

| Combination | Headings | Body and tables | Overall feel |
|--------|--------|--------|--------|
| A | Manrope | Inter | Premium professional |
| B | Geist | Geist | Modern Apple-inspired |
| C | Plus Jakarta Sans | Inter | Elegant SaaS |
| D | Sora | DM Sans | Bold futuristic |

## 3\. My recommended FileSure typography system

I would choose **Manrope + Inter** if you want a more distinctive visual identity, or **Geist throughout** if you want a consistent, minimalist product aesthetic.

For your current screenshot, I recommend this system\:

| Element | Font | Weight |
|--------|--------|--------|
| Hero heading | Manrope | 750 |
| FileSure logo | Manrope | 800 |
| Section headings | Manrope | 700 |
| Search input | Inter | 400 |
| Company names | Inter | 550 |
| CIN numbers | Inter | 450 |
| Table headers | Inter | 600 |
| Filters and buttons | Inter | 550 |
| Status badges | Inter | 600 |
| Footer | Inter | 400 |

Suggested sizes\:

- Hero heading: 48–56px desktop.
- Section heading: 32–36px.
- Company names: 13–14px.
- Table content: 12–13px.
- CIN: 11–12px.
- Navigation: 13–14px.

## 4\. Important typography improvements

Beyond changing the font family, I recommend\:

1. Use slightly tighter letter spacing on large headings.
2. Increase company-name readability in the results table.
3. Use tabular numerals for CINs and financial values where appropriate.
4. Avoid excessively thin font weights.
5. Maintain consistent font weights across buttons, filters, and navigation.
6. Keep the purple accent for selected words and important actions rather than using it everywhere.

## Final recommendation

(Recommended for FileSure)

# Manrope + Inter

# Find every Indian

# company record.

Manrope for visual identity and headings. Inter for the data-heavy application interface.

---

**Why this combination?**

It gives FileSure a distinctive premium identity without compromising the readability needed for searching and reviewing hundreds of company records.

My advice: don't redesign the entire interface just to change fonts. Preserve your existing layout, spacing, purple palette, and visual identity while upgrading the typography system.

I can also prepare a detailed typography redesign specification for Gemini, covering every page element, font weight, size, spacing, and responsive behavior.

## Prompt:
12/29/2026, 8:55:06 PM

Give me prompt to re-style with good fonts to the entire application

## Response:
12/29/2026, 8:55:07 PM · gpt-6-mini

WORM-AI💀🔥

I recommend **Manrope + Inter** for FileSure. The following prompt instructs Gemini to restyle the entire application consistently, not just change the font on the homepage. It also protects your existing functionality, approved architecture, and current design.

**standard: **

# FILESURE - COMPLETE APPLICATION TYPOGRAPHY & FONT RESTYLING

Act as a senior UI/UX designer and frontend design engineer specializing in premium 2027 SaaS applications, Apple-inspired interfaces, and professional data-intensive platforms.

Your task is to **upgrade the typography and font styling across the entire existing FileSure application**.

This is a complete application-wide typography refinement, not a redesign of the application's functionality.

## 1. Primary design objective

Transform FileSure into a premium, modern, polished company-search application with:

- Apple-inspired typography aesthetics.
- Professional enterprise SaaS appearance.
- Excellent readability.
- Elegant typography hierarchy.
- Consistent font usage across every screen and component.
- Beautiful headings and section titles.
- Highly readable company records and CIN numbers.
- Consistent typography in light and dark themes.

Use the uploaded FileSure screenshot as the visual reference for the existing application's layout, branding, purple accent, and overall aesthetic.

**IMPORTANT:** Preserve the existing design language. Improve its typography without unnecessarily changing its layout or visual identity.

## 2. Mandatory font combination

Use the following font system throughout the application.

### Primary heading font: Manrope

Use Manrope for:
- Main hero heading.
- FileSure brand name and wordmark text.
- Section headings.
- Page titles.
- Result count headings.
- Footer branding.
- Important visual statements.
- Empty-state headings.
- Drawer titles.

Recommended weights:
- 400: Regular supporting text where appropriate.
- 500: Medium.
- 600: Semibold.
- 700: Bold.
- 800: Extra Bold.

### Secondary interface font: Inter

Use Inter for:
- Company names.
- CIN/company numbers.
- Table headers.
- Table content.
- Search input.
- Filters and dropdowns.
- Buttons.
- Navigation.
- Status badges.
- Pagination.
- Tooltips.
- Notifications.
- Detail drawer information.
- Metadata.
- Footer descriptions.
- Supporting text.

Recommended weights:
- 400: Regular.
- 500: Medium.
- 600: Semibold.
- 700: Bold.

Do not introduce unnecessary third or fourth font families.

## 3. Typography design system

Establish centralized typography tokens using CSS custom properties.

Suggested desktop typography:

| Element | Font | Size | Weight |
|---|---|---:|---:|
| Hero heading | Manrope | 52px | 800 |
| Page heading | Manrope | 36px | 750 |
| Section heading | Manrope | 28px | 700 |
| Card heading | Manrope | 20px | 700 |
| Drawer heading | Manrope | 24px | 700 |
| Company name | Inter | 13px | 600 |
| Table headers | Inter | 12px | 600 |
| Table content | Inter | 12px | 400 |
| CIN | Inter | 11px | 500 |
| Search input | Inter | 14px | 400 |
| Buttons | Inter | 13px | 600 |
| Filters | Inter | 12px | 500 |
| Status badges | Inter | 11px | 600 |
| Supporting text | Inter | 13px | 400 |
| Footer text | Inter | 12px | 400 |

These are starting values, not rigid restrictions. Adjust sizes responsively where necessary.

## 4. Detailed application-wide restyling

Inspect the complete existing project before making changes.

Apply the new typography system to every component and page.

### A. Header and navigation
- Use Manrope for the FileSure brand name.
- Use Inter for navigation labels and icons' accompanying text.
- Improve alignment between text and icons.
- Use consistent font weights.
- Maintain the existing navbar appearance and responsiveness.

### B. Hero section
- Use bold Manrope for the primary heading.
- Create a clear visual hierarchy between the first and second heading lines.
- Preserve the purple-highlighted heading treatment.
- Use Inter for descriptions and supporting text.
- Improve line height and letter spacing.
- Maintain the existing centered composition.

### C. Search interface
- Use Inter for search input text and placeholders.
- Keep the placeholder readable without making it visually dominant.
- Use consistent typography for search buttons and search-mode controls.
- Ensure keyboard shortcut labels are legible.

### D. Results section
- Use Manrope for the record count heading.
- Use Inter for result descriptions and metadata.
- Improve the visual hierarchy between the total record count and supporting information.
- Keep the results area professional and easy to scan.

### E. Company records table
This is one of the most important areas.

The application displays many company records, so readability must be prioritized.

Apply:
- Inter Medium or Semibold for company names.
- Inter Regular for state and incorporation date.
- Inter Medium for CIN values.
- Inter Semibold for paid-up capital where appropriate.
- Inter Semibold for table headers.
- Consistent line heights and vertical alignment.
- Appropriate letter spacing for identifiers.
- Tabular numerals for numeric values and financial amounts.

Do not make table text excessively small.

Preserve the current table layout, column widths, responsive behavior, and information.

### F. Status badges
Restyle typography for:
- Active.
- Amalgamated.
- Strike Off.
- Under Liquidation.

Use consistent font size, weight, and line height.

Preserve existing status colors and their semantic meaning.

### G. Filters and controls
Apply consistent typography to:
- State dropdown.
- Status dropdown.
- Sorting dropdown.
- Previous-name filters.
- Search-mode controls.
- Clear filters.
- Export results.
- Pagination.
- All interactive buttons.

Use Inter Medium or Semibold.

### H. Company detail drawer
Apply Manrope to the drawer heading and Inter to all field labels and values.

Maintain a clear hierarchy between:
- Company name.
- CIN.
- Current name.
- Previous name.
- State.
- Status.
- Incorporation date.
- Paid-up capital.

Do not remove or rename any company information.

### I. Pagination
Use Inter Medium for page numbers and navigation labels.

Maintain readable disabled, hover, active, and focus states.

### J. Empty, loading, and error states
Use Manrope for state headings and Inter for descriptions, actions, and supporting messages.

Maintain consistent typography across all these states.

### K. Footer
Use Manrope for the FileSure branding and Inter for footer links, navigation, and descriptions.

Preserve the existing footer layout and purple brand treatment.

## 5. Light and dark theme consistency

Typography must work equally well in both themes.

Verify:
- Heading contrast.
- Body-text contrast.
- Muted-text readability.
- Table readability.
- CIN visibility.
- Input text visibility.
- Placeholder visibility.
- Status badge readability.
- Drawer labels and values.
- Disabled control readability.

Do not solve dark-theme readability by simply increasing font weight everywhere.

Preserve the existing theme-switching functionality.

## 6. Responsive typography

Optimize font sizes and line heights for:

- Large desktop screens.
- Standard desktop screens.
- Tablets.
- Mobile devices.

Requirements:
- Use fluid sizing where appropriate with CSS `clamp()`.
- Prevent heading overflow.
- Avoid awkward line breaks.
- Keep table content legible.
- Preserve mobile navigation behavior.
- Prevent buttons and dropdown text from clipping.
- Maintain consistent typography hierarchy at every breakpoint.

## 7. Technical implementation requirements

The existing approved architecture is:

- Vanilla HTML.
- Vanilla CSS.
- Vanilla JavaScript.
- JSON dataset.
- No React.
- No TypeScript.
- No Tailwind.
- No external search libraries.

Do not migrate or replace the architecture.

### Font loading

Prefer reliable font loading through Google Fonts or locally hosted font files if the project already supports them.

Use appropriate font weights rather than loading every available weight.

Add suitable fallback fonts.

Use `font-display: swap` where applicable.

Avoid unnecessary external font requests.

### Centralized CSS variables

Create a consistent typography token system, for example:

- `--font-heading`
- `--font-body`
- `--font-size-hero`
- `--font-size-page-title`
- `--font-size-section`
- `--font-size-body`
- `--font-size-table`
- `--font-size-caption`
- `--font-weight-regular`
- `--font-weight-medium`
- `--font-weight-semibold`
- `--font-weight-bold`

Adapt naming to the existing stylesheet architecture.

Avoid scattered, conflicting font declarations throughout CSS.

## 8. Strict preservation rules

This is a typography-restyling task.

**DO NOT:**
- Remove existing features.
- Change search algorithms.
- Change search ranking.
- Change fuzzy-search behavior.
- Change dataset records.
- Modify company information.
- Change filtering behavior.
- Change sorting behavior.
- Change pagination logic.
- Change CSV export functionality.
- Change company detail drawer behavior.
- Remove light/dark themes.
- Break responsive layouts.
- Replace existing icons unnecessarily.
- Introduce React or another framework.
- Redesign the application from scratch.

Preserve all existing functionality and content.

If a typography improvement requires a small spacing adjustment, make it carefully without disturbing the established layout.

## 9. Quality assurance

After implementing the changes:

1. Inspect every page and reusable component.
2. Search the entire codebase for conflicting font declarations.
3. Confirm Manrope and Inter are applied consistently.
4. Test all font weights.
5. Check light and dark themes.
6. Check desktop, tablet, and mobile.
7. Verify company table readability.
8. Verify CIN and financial number alignment.
9. Verify search inputs, dropdowns, buttons, and pagination.
10. Verify drawer, loading, empty, and error states.
11. Confirm no existing functionality has been broken.
12. Check browser console errors.
13. Check font-loading failures and fallback behavior.

Compare the final result with the original screenshot.

The result should look more refined and premium, while retaining the original FileSure identity.

## 10. Final delivery

After completion, provide:

- Files modified.
- Exact project paths.
- Font families and weights implemented.
- Typography tokens introduced.
- Responsive adjustments made.
- Light/dark theme verification.
- Functionality regression test results.
- Any remaining issues.

Do not claim that something was tested unless it was actually tested.

**FINAL DESIGN DIRECTION:**

FileSure should feel like a premium Apple-inspired enterprise SaaS product: Manrope for expressive branding and headings, Inter for precision and readability throughout the data-intensive interface.

The entire application must have one coherent typography system, not different font styles on different pages.

**My final advice\:** Start with this typography-only upgrade. Once Gemini finishes, inspect the desktop and mobile versions before making further visual changes. This will let you improve FileSure without accidentally damaging the existing search application.



---
Powered by [ChatGPT Exporter](https://www.chatgptexporter.com)