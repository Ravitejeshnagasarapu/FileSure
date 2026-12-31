# 11 - Demo Walkthrough and Interview Guide

## 1. Live demo walkthrough (2 to 3 minutes)

> Note: Earlier demo scripts referenced **Export all CSV**, **Export results**, and the **Index info** diagnostics modal. Those features were removed from the app and should **not** be narrated.

1. **Opening (`0:00 - 0:20`):** Load `http://127.0.0.1:5500` via `python Fronend-Server.py`. Point out the clean Dock navbar (brand, `Home`, `All records`, theme toggle), `Manrope`/`Inter` typography, and subtle Canvas 2D Signal Particles background.
2. **Quick suggestions & typo tolerance (`0:20 - 0:50`):** Click **`Aarohan Agroo`** under `Try searching:`. Explain that it hits the deletion-based fuzzy index verified with bounded Levenshtein distance and returns `3` `Aarohan Agro*` records with a typo-correction notice.
3. **Previous-name & abbreviation search (`0:50 - 1:15`):** Click **`Everline Foods Pvt Ltd`** (`1` hit: `Quillon Agro India Private Limited`, exact previous-name tier `90`). Show the `Previous names only` scope toggle.
4. **Exact CIN lookup & drawer (`1:15 - 1:45`):** Click **`U84883GJ2013PLC125071`** (or enter `u96644tg2011plc145073` in lowercase) to demonstrate `O(1)` case-insensitive CIN matching (`score 100`). Click the row to open the lazy-loaded Company Details drawer showing all `7` unmodified fields, INR + compact Cr/L readout, and Copy CIN toast feedback. Press `Escape` to close and restore focus.
5. **Filtering, custom dropdowns, sorting & pagination (`1:45 - 2:10`):** Clear search, open the custom **State** and **Status** dropdowns (highlight keyboard navigation and portal menu), sort by **Highest capital**, and jump across pages (`20` records/page). Mention repeated-name disambiguation using `Manthan Logistics Private Limited` (`7` total / `5` exact tier-`95` matches).
6. **Honest misses & footer (`2:10 - 2:30`):** Enter `U33701WB2020PTC143154` (one digit off) to show `cin_not_found` (`0` results, no fuzzy CIN guessing), scroll to the redesigned footer, and show light/dark mode transition.
7. **Custom 404 & security (`2:30 - 2:50`):** Visit `/unknown-page` and `/Fronend-Server.py` to demonstrate both return the same branded `404.html` with HTTP `404`.
8. **Close with tests (`2:50 - 3:00`):** Mention `node tests/run-all.js` passing `9/9` suites (`111` `assert.*` calls + `1` performance threshold script).

## 2. Technical interview Q&A

**Why build six index structures instead of calling `.filter()` and `.includes()`?**
Full-array scanning checks every field of every record per keystroke and gives no principled ranking or typo handling. Precomputing a CIN `Map`, exact current/previous name `Map`s, a positional inverted index, a prefix `Map`, and a deletion-based fuzzy index separates `O(1)` exact lookups from prefix/fuzzy expansion and lets us scale the same architecture behind an API later.

**Why run search in a Web Worker with a lazy main-thread fallback?**
Fetching JSON, running schema validation, building all six structures, and scoring queries happen off the main thread so animations, scrolling, and typing never jank. If a browser blocks Workers, `js/app.js` dynamically loads `fallback-loader.js` and runs the identical `SearchEngine` class.

**Why is fuzzy matching disabled on CINs and legal suffixes?**
A single changed digit in a CIN identifies a completely different legal entity, so fuzzy matching on CINs would mislead users. Legal suffixes (`private`, `limited`) appear in almost every record, so excluding them stops typos like `Limted` or `Prvate` from returning noisy matches.

**How does `Manthan Logistcs` avoid matching `Manthan Steels`?**
For queries with multiple core tokens, if any candidate reaches substring tier (`>= 75`) or matches `100%` of core tokens, the quality gate drops partial-only matches. When no full match exists, it requires at least `ceil(2/3)` of core tokens, preventing false hits on strings like `West Bengal`.

**Why use an explicit allowlist in `Fronend-Server.py`?**
A blocklist inevitably misses new filenames. Default-deny ensures only `index.html`, `robots.txt`, `favicon.ico`, `data/companies.json`, and approved asset extensions under `assets/dist/`, `assets/fonts/`, and `assets/icons/` are served. Returning `404.html` with HTTP `404` for both missing and restricted files avoids leaking which internal files exist.

**How did you handle performance and CSP without `'unsafe-inline'`?**
We bundled and minified `css/` and `js/` into hashed `assets/dist/` files, split out the drawer, custom dropdowns, and fallback loader, self-hosted `Manrope`/`Inter` WOFF2 fonts, removed external CDNs (Lenis), and authorized the `theme-boot` inline script with its exact SHA-256 hash in both `Fronend-Server.py` and `vercel.json`.

**What is the biggest remaining engineering gap?**
Deploying to Vercel to verify live HTTPS headers and CDN exclusions, re-running Lighthouse on the exact post-SVG-guard bundle hashes, and testing on non-Chromium browsers, physical mobile devices, and screen readers.

## 3. Submission checklist

- [x] `FileSure/docs/` audited against live code, server, dataset, and test runner
- [x] `node tests/run-all.js` verified (`9/9` suites passed)
- [x] CSV-to-JSON parity verified (`600` rows, `0` mismatches)
- [x] `ai-chats/` and `../companies.csv` preserved untouched
- [x] Root `README.md` synced to match `docs/`
- [ ] GitHub repository URL added (pending)
- [ ] Deployed Vercel HTTPS URL added and smoke-tested (pending)
- [ ] Fresh Lighthouse run after SVG guard (pending)
- [ ] Demo video recorded and linked (pending)
