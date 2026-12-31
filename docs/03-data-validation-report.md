# 03 - Data Validation Report

All statistics below were verified directly against the supplied source CSV (`../companies.csv`) and the runtime JSON file (`data/companies.json`) alongside `js/data/data-validator.js` and `js/search/index-builder.js`.

> **Synthetic data notice:** All `600` records are synthetic assignment records and do not represent verified Ministry of Corporate Affairs (MCA) filings.

## 1. File parity

| File | Size | Rows | Columns / Keys | Validation result |
| --- | ---: | ---: | --- | --- |
| `../companies.csv` | `61,117 B` | `600` | `7` (`company_number`, `name`, `old_name`, `state`, `incorporated`, `status`, `paid_up_capital_inr`) | Source baseline |
| `data/companies.json` | `157,047 B` | `600` | Same `7` exact keys per object | `valid: true`, `0` errors, `0` warnings |

Cell-level comparison between `../companies.csv` and `data/companies.json` confirmed **`0` mismatches**. Note that `data/companies.json` is currently formatted (`157,047 B` uncompressed on disk) rather than minified; over gzip HTTP responses it transfers much smaller.

## 2. Schema and validation rules

`js/data/data-validator.js` enforces the following checks on load inside the Web Worker (and in `tests/test-data-validation.js`):

- Input must be a non-empty JSON array of plain objects.
- Each record must contain exactly the `7` expected keys (`missingFields` and `unexpectedFields` both cause validation failure).
- `company_number`, `name`, `state`, and `status` must be non-empty strings.
- `company_number` must be unique (`duplicateCins = 0`); format is checked against `/^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/` (`invalidCinFormats = 0`, warnings if any).
- `old_name` must be a string (empty string `""` permitted).
- `incorporated` must be a valid calendar date matching `YYYY-MM-DD` (verified round-trip via UTC `Date.toISOString().slice(0, 10)`).
- `paid_up_capital_inr` must be a finite number `>= 0`.
- Exact duplicate records across all 7 fields are rejected (`exactDuplicates = 0`).

## 3. Verified dataset summary

| Metric | Value | Notes |
| --- | ---: | --- |
| Total records | `600` | Matches CSV row count |
| Unique CINs (`company_number`) | `600` | `0` duplicates, `0` invalid formats |
| Exact duplicate records | `0` | Verified across all `7` fields |
| Missing or invalid required fields | `0` | `0` type, date, or capital errors |
| Unique raw current names | `424` | Case-insensitive trim |
| Unique normalized current names | `417` | Lower in index because `Pvt`/`Ltd` fold to `private`/`limited` |
| Repeated current-name groups | `132` | Spanning `308` records |
| Records with `old_name` populated | `90` | `510` blank (`""`); `35` contain `Pvt`/`Ltd` |
| Unique raw previous names | `86` | `84` normalized in index |
| Repeated previous-name groups | `4` | Spanning `8` records (`2` each) |
| Incorporation date range | `1985-01-05` to `2024-12-17` | All valid ISO calendar dates |
| Paid-up capital range (INR) | `200,000` to `49,900,000` | Total sum: `14,282,300,000` INR |
| Non-ASCII characters | `0` | Pure ASCII dataset |
| Formula-injection prefix chars | `0` | No leading `=`, `+`, `-`, `@` values |
| Punctuation in names / old names | `(` and `)` only | No other punctuation characters |

### Top repeated current names

- `5` records each: `devgiri chemicals private limited`, `kaveriya trading private limited`, `manthan logistics private limited`, `vasundhra chemicals private limited`
- `4` records each: `parvatiya trading`, `rangoliya textiles`, `sahyadriya foods`, `yashodeep agro`

### Repeated previous-name groups (`2` records each)

- `aarohan foods pvt ltd`
- `indrayani healthcare private limited`
- `lotusfield healthcare pvt ltd`
- `rangoliya steels private limited`

## 4. State distribution (`10` states)

| State | Count |
| --- | ---: |
| Delhi | `70` |
| Gujarat | `67` |
| Karnataka | `62` |
| Kerala | `52` |
| Maharashtra | `60` |
| Rajasthan | `65` |
| Tamil Nadu | `52` |
| Telangana | `45` |
| Uttar Pradesh | `70` |
| West Bengal | `57` |
| **Total** | **`600`** |

## 5. Status distribution (`4` statuses)

| Status | Count |
| --- | ---: |
| Active | `339` |
| Amalgamated | `91` |
| Strike Off | `85` |
| Under Liquidation | `85` |
| **Total** | **`600`** |

## 6. Verified index statistics (from `SearchEngine.getStats()`)

| Index metric | Count |
| --- | ---: |
| `recordCount` | `600` |
| `uniqueCinCount` | `600` |
| `uniqueCurrentNames` | `417` |
| `uniquePreviousNames` | `84` |
| `populatedOldNames` | `90` |
| `uniqueTokens` | `40` |
| `totalPostings` | `2,684` |
| `prefixEntries` | `271` |
| `fuzzyTerms` | `38` |
| `fuzzyDeleteEntries` | `1,193` |

Note: Because this synthetic dataset has only `40` unique normalized tokens (`38` eligible for fuzzy indexing after excluding `private` and `limited`), fuzzy correction and autocomplete vocabulary reflect those `40` terms.

## 7. Notable assignment & absence checks

- **Assignment prompt examples not in dataset:** `Reliance Industries Limited` and `Relience` do **not** exist in the supplied `companies.csv`. The search engine honestly returns `0` results (`no_results`) rather than inventing fake records.
- **Repeated-name disambiguation:** Searching `Manthan Logistics Private Limited` returns `7` total records (`5` exact tier-`95` matches, plus `1` `Manthan Logistics India Private Limited` and `1` `Manthan Logistics Limited` at tier `65`), ordered deterministically by score and ascending CIN.
- **Current vs previous name precedence:** `Indrayani Steels Limited` returns `2` records: `U80811WB2021PLC107124` (`Indrayani Steels Limited`, score `95`) above `U96644TG2011PLC145073` (`Girnar Trading Limited`, matched via previous name, score `90`).
- **UI quick-suggestion targets:**
  - `Aarohan Agroo` -> `3` typo-tolerant matches (`score 60`), top `U84883GJ2013PLC125071` (`Aarohan Agro Limited`)
  - `Everline Foods Pvt Ltd` -> `1` exact previous-name match (`score 90`, `Quillon Agro India Private Limited`)
  - `U84883GJ2013PLC125071` -> `1` exact CIN match (`score 100`, `Aarohan Agro Limited`)
