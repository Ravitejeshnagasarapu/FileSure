# 06 - Performance and Lighthouse Results

## 1. Built runtime assets (`assets/dist/` and `assets/fonts/`)

The browser loads hashed, minified bundles referenced by `index.html` and `404.html` rather than unbundled `css/` and `js/` source files.

| Asset | Size (uncompressed) | Loaded |
| --- | ---: | --- |
| `assets/dist/styles.8b014d90.min.css` | `55,844 B` | Render-blocking stylesheet on `index.html` and `404.html` |
| `assets/dist/app.6a6770f9.min.js` | `56,745 B` | ES module on `index.html` |
| `assets/dist/search-worker.998a6d62.min.js` | `25,478 B` | Off-thread module Web Worker |
| `assets/dist/search-fallback.546dd3e3.min.js` | `24,818 B` | Lazy fallback only if Worker fails |
| `assets/dist/custom-select.257962d0.min.js` | `12,022 B` | Lazy-loaded (`250 ms` timer + `requestIdleCallback`, or toolbar intent) |
| `assets/dist/company-drawer.99a63edb.min.js` | `9,394 B` | Lazy-loaded on drawer open or `?cin=` |
| `assets/dist/drawer.c3714ce3.min.css` | `7,576 B` | Lazy-loaded with company drawer |
| `assets/dist/theme-toggle.68f74a72.min.js` | `8,926 B` | `defer` script on both pages |
| `assets/dist/error-404.1bcfcbb7.min.js` | `5,438 B` | `404.html` only |
| `assets/dist/error-404.da5cfac6.min.css` | `4,801 B` | `404.html` only |
| `assets/dist/filesure-logo.346fba64.svg` | `2,270 B` | Header and footer brand/wordmark |
| `assets/dist/filesure-icon.c834012d.svg` | `322 B` | Favicon |
| `assets/fonts/inter-latin.woff2` | `48,368 B` | Preloaded self-hosted variable font |
| `assets/fonts/manrope-latin.woff2` | `24,532 B` | Preloaded self-hosted variable font |

## 2. Implemented optimizations

1. **Off-thread search engine:** Loading, schema validation, index construction, querying, and autocomplete suggestions run inside `search-worker.*.min.js` so initial paint and typing stay unblocked.
2. **Code splitting:** Company drawer JS/CSS, custom dropdown JS, and main-thread fallback JS are excluded from initial critical path execution.
3. **Zero external CDN requests:** Fonts (`Inter`, `Manrope`) are self-hosted WOFF2; Lenis and external font stylesheets were removed.
4. **Inlined CSP-hashed `theme-boot`:** Eliminates render-blocking theme boot fetch and prevents light/dark flash on first paint.
5. **Forced-reflow elimination:** Replaced synchronous layout reads during scroll/resize with `IntersectionObserver` on `#results-toolbar` and `requestAnimationFrame`-gated checks.
6. **Footer containment:** `.site-footer` uses `content-visibility: auto` and `contain-intrinsic-size: auto 560px`.
7. **Canvas 2D optimization:** `signal-particles.js` batches drawing into `8` `ctx.fill()` calls, caps DPR at `1.5`, pauses when the drawer is open or tab is hidden, and staggers resize redraws (`60 ms`).
8. **Browser `bfcache` enabled:** `Fronend-Server.py` development mode uses `Cache-Control: no-cache, must-revalidate` instead of `no-store` on HTML responses.
9. **Build artifact hygiene:** Gzip + weak SHA-256 `ETag` + `304` handling locally; 1-year `immutable` caching for hashed assets and fonts in production mode and `vercel.json`.

## 3. Recorded Lighthouse `13.9.1` results (historical local runs)

Raw JSON/HTML reports from these runs were generated in a workspace scratch folder outside `FileSure/docs/` (no `docs/lighthouse-reports/` directory is committed inside this repository). Each figure below is the **median** across `n = 3` runs per profile in Lighthouse CLI `13.9.1`:

| Build snapshot | Profile (`n=3`) | Perf | A11y | BP | SEO | FCP | LCP | TBT | CLS | SI | Transfer |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `baseline` | `home-desktop` | `97` | `100` | `100` | `100` | `628 ms` | `1,180 ms` | `0 ms` | `0.005` | `819 ms` | `594,741 B` |
| `baseline` | `home-mobile` | `81` | `100` | `100` | `100` | `1,665 ms` | `5,061 ms` | `56 ms` | `0` | `2,325 ms` | `594,682 B` |
| `final-v7` | `home-desktop` | `100` | `100` | `100` | `100` | `207 ms` | `207 ms` | `0 ms` | `0` | `428 ms` | `131,569 B` |
| `final-v7` | `home-mobile` | `100` | `100` | `100` | `100` | `762 ms` | `762 ms` | `58 ms` | `0` | `1,405 ms` | `131,569 B` |
| `final-v7` | `search-desktop` | `100` | `100` | `100` | `100` | `206 ms` | `206 ms` | `0 ms` | `0` | `571 ms` | `131,569 B` |
| `final-v7` | `search-mobile` | `100` | `100` | `100` | `100` | `760 ms` | `1,126 ms` | `51 ms` | `0` | `1,628 ms` | `131,569 B` |
| `final-v7-profile` | `profile-desktop` | `100` | `100` | `100` | `100` | `205 ms` | `205 ms` | `0 ms` | `0.0004` | `566 ms` | `137,538 B` |
| `final-v7-profile` | `profile-mobile` | `99` | `100` | `100` | `100` | `1,128 ms` | `1,128 ms` | `109 ms` | `0` | `1,931 ms` | `137,538 B` |
| `dropdown-v2` | `home-desktop` | `100` | `100` | `100` | `100` | `206 ms` | `206 ms` | `0 ms` | `0` | `427 ms` | `136,747 B` |
| `dropdown-v2` | `home-mobile` | `100` | `100` | `100` | `100` | `756 ms` | `756 ms` | `46 ms` | `0` | `1,305 ms` | `136,747 B` |
| `footer-cv` | `home-desktop` | `100` | `100` | `100` | `100` | `207 ms` | `207 ms` | `0 ms` | `0` | `436 ms` | `137,642 B` |
| `footer-cv` | `home-mobile` | `93` | `100` | `100` | `100` | `767 ms` | `767 ms` | `328 ms` | `0` | `1,883 ms` | `137,642 B` |

Single-run `final-v7-dev` (`--cache-seconds 0`) also recorded `home-desktop: 100/100/100/100 (FCP/LCP 206 ms, TBT 0 ms, CLS 0)` and `home-mobile: 100/100/100/100 (FCP/LCP 756 ms, TBT 87 ms, CLS 0)`.

## 4. Honest caveats and unverified items

- **Post-SVG-guard build not yet re-audited:** The `footer-cv` run above reflects the build immediately before adding `js/ui/svg-context-guard.js` (`+933 B`). No fresh Lighthouse run has been executed against the exact current bundle hashes (`app.6a6770f9.min.js`, `error-404.1bcfcbb7.min.js`, `styles.8b014d90.min.css`).
- **Mobile TBT variance:** Simulated mobile throttling caused `home-mobile` TBT to swing between `46 ms` (`dropdown-v2`, Perf `100`) and `328 ms` (`footer-cv`, Perf `93`, runs `93/97/90`). Do not describe mobile Performance as guaranteed `100/100` on every run.
- **INP is a field metric:** Lighthouse CLI reports `interaction-to-next-paint` as `null` in lab mode; real-user INP cannot be claimed until collected from deployed traffic.
- **Localhost vs production network:** Lab scores measured local HTTP (`127.0.0.1`) and will differ slightly over real mobile networks and TLS handshakes after deployment.
