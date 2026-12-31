# 01 - Application Specification

## 1. Purpose

FileSure is a client-side Indian company search application designed around fast, deterministic lookup across a synthetic `600`-record dataset (`data/companies.json`). Users can search by current company name, previous company name, CIN, abbreviated legal suffixes (`Pvt`/`Ltd`), partial phrases, different word orders, and single- or double-character spelling mistakes on core name tokens.

## 2. Technology stack

| Layer | Implementation |
| --- | --- |
| Entry documents | Semantic HTML5 (`index.html` and `404.html`) |
| Source styling | `13` modular CSS3 stylesheets under `css/` using CSS custom properties |
| Source logic | `32` vanilla ES modules under `js/` (zero UI frameworks, zero runtime npm dependencies) |
| Production assets | Hashed, minified bundles in `assets/dist/` (plus SVG logo/icon copies) |
| Fonts | Self-hosted variable WOFF2 files: `assets/fonts/manrope-latin.woff2` and `assets/fonts/inter-latin.woff2` |
| Dataset | Static JSON (`data/companies.json`, `157,047` bytes) derived from supplied `../companies.csv` (`61,117` bytes) |
| Search execution | Dedicated module Web Worker (`js/workers/search-worker.js`) with lazy main-thread fallback (`js/search/fallback-loader.js`) |
| Theme persistence | `localStorage` key `filesure-theme` with `prefers-color-scheme` fallback |
| Local server | Python 3 standard-library HTTP server (`Fronend-Server.py`, default port `5500`) |
| Automated tests | Node.js built-in `assert` suites executed via `node tests/run-all.js` |
| Deployment config | Vercel static hosting (`vercel.json` and `.vercelignore`) |

No React, Next.js, TypeScript, Tailwind CSS, Fuse.js, Lenis, backend API, database, authentication layer, or repository `package.json` is used.

## 3. Core implemented features

| Feature | Summary | Primary implementation |
| --- | --- | --- |
| Hybrid indexed search | Exact CIN hash map, exact current/previous name maps, inverted token postings with positions, prefix index (`2..14`), and deletion-based fuzzy index with bounded Levenshtein verification | `js/search/*` |
| Off-thread indexing | Fetches, validates, indexes, searches, and generates live suggestions inside a Web Worker; falls back to main thread if `Worker` is unavailable or fails | `js/workers/search-worker.js`, `js/search/fallback-loader.js` |
| Scope switcher | `All companies` vs `Previous names only` pill control with sliding indicator synced to search results and quick tabs | `index.html`, `js/app.js`, `css/search.css` |
| Live search input | `180 ms` typing debounce, immediate run on submit/clear/suggestion/chip, query-version stale guard, inline ripple pending indicator, `/` focus shortcut, and keyboard-navigable autocomplete dropdown | `js/search/search-controller.js`, `js/app.js` |
| Quick suggestions | Centered `Try searching:` pill bar with `Aarohan Agroo`, `Everline Foods Pvt Ltd`, and `U84883GJ2013PLC125071` triggering live searches | `js/ui/search-suggestions.js` |
| Independent & combined filters | Dynamic `State` and `Status` dropdowns plus quick-view tabs (`All`, `Previous names`, and status tabs) and removable active-filter chips | `js/features/filters.js`, `js/ui/custom-select.js`, `js/ui/renderer.js` |
| Sorting | `6` modes over the full filtered result set before pagination: Relevance, Company name (A to Z), Newest first, Oldest first, Highest capital, Lowest capital | `js/features/sorting.js` |
| Pagination | `20` records per page with compact windowing and ellipses, resetting to page `1` when query or filter criteria change | `js/features/pagination.js` |
| Lazy company details drawer | Loads `drawer.*.min.css` and `company-drawer.*.min.js` on demand; displays all seven original fields unmodified, exact INR plus compact Cr/L readout, copy-CIN button, focus trap, scroll lock, and `Escape`/backdrop close | `js/features/company-drawer.js`, `css/drawer.css` |
| Deep-link URL parameters | Supports `?q=<query>` (populates search, runs immediately, scrolls to results) and `?cin=<cin>` (runs search and opens details drawer for the first match) | `js/app.js` (`_applyInitialUrlState`) |
| Light and dark themes | Default dark ground (`#0a0a0a`) and light ground (`#eef1f6`) with FileSure Orchid accents, CSP-hashed inline `theme-boot` script, and Shadow DOM `<theme-toggle>` with View Transitions spread animation | `js/theme-boot.js`, `js/theme-toggle.js`, `css/themes.css` |
| Redesigned footer | Horizon glow header, `Start searching` CTA, `Explore` / `Statuses` / `Quick Lookup` columns (clearing stale filters before applying), and monumental SVG wordmark | `index.html`, `css/layout.css`, `js/ui/events.js` |
| Custom 404 page | Branded responsive `404.html` with `noindex, nofollow`, `Go to Homepage` (`/`), `Go Back` (safe referrer fallback), Dock nav, theme toggle, and Signal Particles background | `404.html`, `css/error-404.css`, `js/pages/not-found.js` |
| SVG context-menu and drag guard | Single delegated `contextmenu` and `dragstart` listener using `event.composedPath()` plus CSS drag/selection blocking on SVGs across both pages | `js/ui/svg-context-guard.js`, `css/reset.css` |
| Secure local server | Explicit public allowlist, multi-pass traversal decoding, symlink/case checks, gzip + ETag + `bfcache`-safe dev headers, and unified `404.html` responses on `GET` and `HEAD` | `Fronend-Server.py` |

## 4. Result fields and detail fields

Every result row shows six summary fields:

1. Company name (`name`), plus a subtle previous-name clue when matched via `old_name`
2. Company number / CIN (`company_number`)
3. State (`state`)
4. Company status (`status`)
5. Incorporation date (`incorporated`, formatted with `Intl.DateTimeFormat('en-IN')` in UTC)
6. Paid-up capital (`paid_up_capital_inr`, exact INR and compact Cr/L label)

Opening a row displays all seven unmodified source fields in the details drawer:

1. `company_number`
2. `name`
3. `old_name` (`None recorded` display fallback when empty)
4. `state`
5. `incorporated`
6. `status`
7. `paid_up_capital_inr`

## 5. Removed features and explicit non-goals

Earlier iterations included items that were intentionally removed from the live application:

- **CSV export removed:** No `Export all CSV`, `Export results`, or CSV generator/escaping module exists in the app, and `tests/test-csv-export.js` was removed.
- **Live Index Diagnostics modal removed:** No `Index info` button or diagnostics modal exists in the navbar or UI.
- **Lenis smooth scroll removed:** Native browser scrolling is used; no `unpkg.com` CDN requests remain.
- **Navbar Search button and `Previous names` nav link removed:** The Dock navbar contains only the FileSure brand link, `Home`, `All records`, and the `<theme-toggle>` control.
- **Disclaimer / shortcut banner removed from UI:** Synthetic dataset disclosure remains in documentation rather than as a permanent app banner.
- **Non-goals for this release:** No backend API, database, user accounts, server-side pagination, live MCA registry integration, director search, or `Reliance` mock data.
