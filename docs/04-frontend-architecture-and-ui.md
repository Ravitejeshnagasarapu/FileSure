# 04 - Frontend Architecture and UI

## 1. Page structure and entry points

FileSure ships two HTML documents backed by hashed assets in `assets/dist/`:

- **`index.html`** (`17,195 B`): Relative `./assets/dist/...` and `./assets/fonts/...` paths; declares metadata pointers (`filesure-worker`, `filesure-fallback`, `filesure-drawer-css`, `filesure-drawer-js`, `filesure-select-js`) so `js/app.js` can lazy-load hashed chunks without hardcoding filenames in JS.
- **`404.html`** (`5,064 B`): Root-relative `/assets/dist/...` and `/assets/fonts/...` paths so nested invalid URLs (such as `/a/b/c`) still load styles, fonts, icons, and scripts cleanly; sets `<meta name="robots" content="noindex, nofollow">`.

Both pages mount:
- Fixed `<canvas class="signal-particles-canvas" id="particle-canvas" aria-hidden="true">` behind content.
- Skip link (`.skip-link`) targeting `#search-input` on `index.html` and `#error-title` on `404.html`.
- Floating Dock header (`.dock-nav`) with the SVG FileSure logo, `Home`, `All records`, and the `<theme-toggle>` Web Component.

## 2. CSS and JavaScript organization

### Source stylesheets (`css/`, `13` files)

- Foundation: `reset.css`, `variables.css`, `themes.css`, `typography.css`, `animations.css`
- Layout & UI: `layout.css`, `components.css`, `search.css`, `tables.css`, `dropdown.css`, `responsive.css`
- Split / page-specific: `drawer.css` (lazy-loaded on first drawer open or `?cin=`), `error-404.css` (`404.html` only)

### Source modules (`js/`, `32` files)

- Entry & theme: `app.js`, `pages/not-found.js`, `theme-boot.js`, `theme-toggle.js`
- Data: `data/data-loader.js`, `data/data-validator.js`
- Search & worker: `workers/search-worker.js`, `search/` (`11` modules)
- Features: `features/company-drawer.js`, `features/filters.js`, `features/pagination.js`, `features/sorting.js`
- UI: `ui/custom-select.js`, `ui/events.js`, `ui/formatters.js`, `ui/loading-states.js`, `ui/notifications.js`, `ui/renderer.js`, `ui/scroll-effects.js`, `ui/search-suggestions.js`, `ui/signal-particles.js`, `ui/svg-context-guard.js`

## 3. Major UI components

### Dock navigation (`index.html`, `404.html`, `js/app.js`)
Contains only the FileSure brand link, `Home`, `All records`, and `<theme-toggle>`. Active state syncs using an `IntersectionObserver` on `#results-toolbar` (avoiding scroll-time layout thrashing) combined with active scope/status filter state.

### Search workspace and `Try searching:` bar
- Scope switch bar toggles between `All companies` and `Previous names only` with a smooth sliding indicator.
- Search form (`role="search"`) features a `role="combobox"` text input, inline three-ring ripple loader (`#search-pending`) while debouncing, `/` shortcut badge, clear button, submit button, and live autocomplete suggestions dropdown (`#suggestions-dropdown`).
- `js/ui/search-suggestions.js` renders `Try searching:` with three clickable pill buttons stored in `DEFAULT_SEARCH_SUGGESTIONS`: `Aarohan Agroo`, `Everline Foods Pvt Ltd`, and `U84883GJ2013PLC125071`. Clicking a pill populates `#search-input` and executes the standard search flow immediately.

### Results, filters, quick tabs, and active chips
- Summary header (`aria-live="polite"`) highlights the matched count first, plus range, match-tier badge, latency text, and typo-correction notice.
- Quick tabs render view shortcuts built dynamically from dataset counts (`All`, `Previous names`, and status counts).
- Native `<select>` controls (`#state-filter`, `#status-filter`, `#sort-select`) remain in the DOM as the semantic source of truth and are progressively enhanced by `js/ui/custom-select.js` (lazy-loaded on `requestIdleCallback` after `250 ms`, or immediately on toolbar `pointerenter`/`focusin`).
- **Custom dropdown portal:** Renders menus into `document.body` (`position: fixed`, `z-index: 90`) to avoid clipping inside overflow containers, flips upward automatically when space below is tight, enforces single-open coordination, shows a checkmark icon on the selected item, highlights active tint only when `selectedIndex > 0`, and supports `ArrowDown`, `ArrowUp`, `Home`, `End`, `Enter`, `Space`, document-level `Escape`, `Tab`, and type-ahead selection.

### Company details drawer (`js/features/company-drawer.js`, `css/drawer.css`)
- Lazy-loaded on the first result click or when `?cin=` matches a record.
- Displays all seven original fields unmodified, exact INR plus compact Cr/L readout, CIN copy button with toast feedback, `document.title` and `<meta name="description">` sync while open, background Particle pause, focus trap, scroll lock, and restoration of focus to the trigger element on close.

### Footer (`index.html`, `css/layout.css`, `js/ui/events.js`)
- Redesigned footer uses `content-visibility: auto` (`contain-intrinsic-size: auto 560px`) for faster initial rendering.
- Includes horizon glow rim, FileSure tagline, `Start searching` CTA, three navigation columns (**Explore**: `All companies`, `Previous names`, `Typo-tolerant example`; **Statuses**: `Active`, `Amalgamated`, `Strike Off`, `Under Liquidation`; **Quick Lookup**: `Aarohan Agroo`, `Everline Foods Pvt Ltd`, `U84883GJ2013PLC125071`), monumental SVG wordmark, and minimal bottom strip.
- Clicking **Quick Lookup** clears stale `state`, `status`, and `onlyWithOldName` filters before executing the query so previous filters never hide expected matches.

### Signal Particles background (`js/ui/signal-particles.js`)
- Lightweight Canvas 2D renderer (zero WebGL / Three.js dependency in the app).
- Batches particle rendering into `8` `ctx.fill()` calls, caps DPR at `1.5`, staggers resize redraws (`60 ms`), pauses while the company drawer is open or document is hidden, and respects `prefers-reduced-motion`.

## 4. States handled

- **Loading / indexing:** Skeleton placeholder rows (`aria-busy="true"`), summary `"Loading dataset..."`, controls disabled, command-bar indexing beam, and inline ripple indicator (`#search-pending`).
- **Empty / no results:** Distinct copy for `cin_not_found`, filtered-out matches, and general `no_results`, with action buttons to clear filters or try grounded example queries.
- **Error state:** Failed dataset fetch or schema validation displays `"Dataset failed to load"`, an error toast notification, and a retry action that re-runs `loadAndBootstrap()`.
- **Toast notifications:** `aria-live="polite"` region (`#toast-container`) for CIN copy success/failure and dataset validation warnings.
- **Custom 404:** `404.html` renders the error card with `Go to Homepage` (`/`) and `Go Back` (referrer-checked `history.back()` with `/` fallback).

## 5. Themes, typography, and SVG guard

### Themes (`css/themes.css`, `js/theme-boot.js`, `js/theme-toggle.js`)
- **Dark theme (default):** Ground `#0a0a0a`, surface `rgba(14, 14, 18, 0.9)`, primary ink `#FFFFFF`, FileSure Orchid accent `#C583D5` / `#E2B3F0`, dark-surface status badges.
- **Light theme:** Ground `#eef1f6`, surface `rgba(255, 255, 255, 0.94)`, primary ink `#0B0A10`, FileSure Orchid accent `#8A439B` / `#6E2F7E`, high-contrast light-surface status badges.
- **Flash prevention:** `theme-boot` is minified inline into `<head>` on both HTML pages and whitelisted via strict CSP SHA-256 hash (`'sha256-TwRvekTo8ljhv5VVOv+an1XfsEFgIT5h7PZIiiPTrEc='`).
- **Toggle:** Custom `<theme-toggle>` Web Component (Shadow DOM) flips `data-theme`, updates `localStorage('filesure-theme')`, dispatches `themechange`, and runs a View Transitions `spread` clip-path animation (skipped under `prefers-reduced-motion`).

### Typography (`css/typography.css`, `assets/fonts/`)
- **Headings / brand:** `Manrope` variable WOFF2 (`400..800`, `24,532 B`, `font-display: swap`).
- **Interface / tables / CINs:** `Inter` variable WOFF2 (`400..700`, `48,368 B`, `font-display: swap`), with `font-variant-numeric: tabular-nums` (`.tabular`) for figures, dates, and CINs.
- Both fonts are self-hosted and preloaded with `crossorigin` in `<head>`.

### SVG right-click and drag guard (`js/ui/svg-context-guard.js`, `css/reset.css`)
- Installs one idempotent delegated listener for `contextmenu` and `dragstart` on `document`.
- Uses `event.composedPath()` to catch inline `<svg>`, `<img>` with `.svg` or `data:image/svg+xml`, `<object>`/`<embed>` SVG types, dynamically inserted SVGs, and the `<theme-toggle>` Shadow DOM `<svg>`.
- Leaves non-SVG images, text, inputs, buttons, and normal left-click/keyboard behavior unaffected.

## 6. Keyboard shortcuts and accessibility

| Input | Behavior |
| --- | --- |
| `/` (outside inputs, drawer closed) | Focuses `#search-input` |
| `ArrowDown` / `ArrowUp` in search | Cycles live autocomplete suggestions |
| `Enter` in search | Executes highlighted suggestion or submits immediate search |
| `Escape` in dropdowns / drawer | Closes open custom select menu, suggestions dropdown, or company drawer |
| `ArrowDown` / `ArrowUp` / `Home` / `End` / `Enter` / `Space` / `Tab` | Full keyboard control in `CustomSelect` menus |

- Uses semantic landmarks (`header`, `nav`, `main`, `footer`, `aside[role="dialog"]`), screen-reader labels (`.sr-only`), `aria-live` summary and toast regions, visible focus rings, and `prefers-reduced-motion` support.
- **Verification note:** Accessibility was audited with Lighthouse `13.9.1` (`100/100` in recorded runs) and headless Chromium CDP keyboard checks. Manual testing with NVDA, VoiceOver, TalkBack, Firefox, Safari, Edge, and physical mobile devices has **not** been performed.
