# 10 - Bug Tracking and Limitations

## 1. Recorded issues and fixes

| ID | Area | Issue | Resolution | Status |
| --- | --- | --- | --- | --- |
| `FS-001` | Search engine | Legal suffixes (`limited`, `private`) could trigger fuzzy matches for generic typos (`Limted`, `Prvate`) | Added `NON_FUZZY_SUFFIXES` exclusion inside `FuzzyIndex.build` / `lookup` and core-token checks | Fixed |
| `FS-002` | Search engine | Two-word non-company queries (e.g., `West Bengal`) risked partial single-token matches | Added `Math.ceil((coreTokens.length * 2) / 3)` core-token quality gate when no full core match exists | Fixed |
| `FS-003` | Search engine | `Manthan Logistcs` could pull unrelated `Manthan Steels` noise | Filtered out partial-only candidates once full core-token or substring tier matches exist | Fixed |
| `FS-004` | Search UI / Navbar | Navbar active highlight desynced while scrolling between hero and directory | Replaced brittle scroll math with `IntersectionObserver` on `#results-toolbar` paired with filter/scope state | Fixed |
| `FS-005` | Performance / `bfcache` | `Fronend-Server.py` returned `Cache-Control: no-store` in dev mode, blocking browser back/forward cache | Switched dev HTML/asset headers to `no-cache, must-revalidate` (`no-store` kept for `/healthz`, `OPTIONS`, errors) | Fixed |
| `FS-006` | Performance / Reflow | Synchronous layout reads during scroll, scope-indicator sync, and drawer focus caused forced reflows | Moved updates behind `IntersectionObserver`, `requestAnimationFrame`, and `focus({ preventScroll: true })` | Fixed |
| `FS-007` | Custom dropdowns | `Escape` did not close portal menu reliably from outside the menu subtree; `Sort: Relevance` appeared tinted as an active filter | Moved `Escape` handler to `document` and applied active tint only when `selectedIndex > 0` | Fixed |
| `FS-008` | Footer Quick Lookup | Clicking a footer `Quick Lookup` query while a status/state/scope filter was active preserved stale filters and hid expected results | Cleared `state`, `status`, and `onlyWithOldName` inside `onFooterQuery` (and `typo`) before running search | Fixed |
| `FS-009` | Server security | Python default handler returned generic text errors and exposed repo files (`docs/`, `Fronend-Server.py`, etc.) | Implemented explicit public allowlist, 3-pass traversal decoding, symlink/case boundary check, and unified `404.html` on `GET`/`HEAD` | Fixed |
| `FS-010` | SVG guard | Right-clicking or dragging inline, image, dynamic, or Shadow DOM SVGs exposed context menus / ghost drags | Added single delegated `contextmenu` + `dragstart` guard using `event.composedPath()` plus CSS drag/select suppression | Fixed |
| `FS-011` | `Fronend-Server.py` | Console reconfiguration helper could clash if invoked inconsistently | Guarded `reconfigure()` cleanly for `utf-8` with `errors="replace"` | Fixed |
| `FS-012` | `404.html` / CSP | External editor formatting expanded inline `theme-boot` script in `404.html`, breaking CSP SHA-256 match | Restored canonical single-line minified `theme-boot` script in `404.html` and added build-time CSP verification in `scripts/prepare-public.mjs` | Fixed |
| `FS-013` | Vercel deployment | Static output `.` plus incomplete `.vercelignore` risked publishing `css/`, `js/`, `data/README.md` (and on Git builds, non-public files) | Added `scripts/prepare-public.mjs` staging allowlisted files into gitignored `public/`, wired `buildCommand` + `outputDirectory: "public"` in `vercel.json`, and updated `.vercelignore` + `.gitignore` | Fixed |
| `FS-014` | Documentation / config hygiene | Root `README.md` drifted from live implementation; `robots.txt` listed internal directory names; `404.html` and `Fronend-Server.py` differed in formatting/EOL | Synchronized root `README.md`, `data/README.md`, `ai-chats/README.md`, and `docs/`; simplified `robots.txt` to avoid disclosing non-public folder names; harmonized `404.html` to 2-space HTML5 and `Fronend-Server.py` to LF; expanded `.gitignore` and `.vercelignore` | Fixed |

## 2. Known repository discrepancies

- **Server filename:** On disk the server script is named `Fronend-Server.py` (missing `t`), whereas several task prompts referred to `Frontend_Server.py`. Renaming requires updating `.vercelignore`, scripts, and docs together.
- **`--spa` flag mismatch:** `Fronend-Server.py` parses `--spa` and prints `SPA Routing: Enabled`, but `handle_read_request()` currently ignores `self.spa_fallback` and always returns `404.html` for non-allowlisted paths.
- **License holder:** `LICENSE` uses `MIT License` with `Copyright (c) 2026 FileSure`; confirm or update the copyright holder name before publishing under a personal GitHub account if needed.

## 3. Functional & verification limitations

1. **Synthetic dataset only:** `600` records, `40` unique normalized tokens (`38` fuzzy-eligible). Not authoritative MCA data; no `Reliance` records exist.
2. **Client-side only:** No backend API, authentication, multi-user sync, or server-side search.
3. **No runtime build config in repo:** `FileSure/` has no `package.json`; rebuilding `assets/dist/` requires an external bundler (such as `esbuild`).
4. **No live `docs/lighthouse-reports/` folder:** Historical Lighthouse JSON/HTML artifacts live in a local scratch folder outside the repo.
5. **Post-SVG-guard Lighthouse re-run pending:** Latest bundle hashes (`app.6a6770f9.min.js`, `error-404.1bcfcbb7.min.js`, `styles.8b014d90.min.css`) have not been re-audited in Lighthouse CLI.
6. **Untested environments:** Firefox, Safari, Edge, physical mobile phones, screen readers (NVDA/VoiceOver/TalkBack), and live deployed Vercel URL have not been tested yet.
7. **SVG guard scope:** Preventing `contextmenu` and `dragstart` is a UI deterrent, not DRM; direct SVG URLs remain fetchable because the browser needs them to render logos and icons.
