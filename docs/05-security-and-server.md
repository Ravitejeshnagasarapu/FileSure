# 05 - Security and Server Configuration

## 1. Filename note

The Python server file on disk is named **`Fronend-Server.py`** (missing the letter `t`). Earlier prompts and notes occasionally refer to `Frontend_Server.py`; all commands and references in this documentation use the exact file present on disk.

## 2. Local server (`Fronend-Server.py`)

`Fronend-Server.py` is a Python 3 standard-library `ThreadingHTTPServer` designed to serve only approved public frontend files while failing closed for everything else.

### Default settings and CLI flags

| Flag | Default | Purpose |
| --- | --- | --- |
| `--host` | `127.0.0.1` | Bind address |
| `--port` | `5500` | Listen port |
| `--dir` | Auto-detect (`PROJECT_ROOT` with `index.html`) | Frontend root directory |
| `--cache-seconds` | `0` | `0` enables development mode (`no-cache, must-revalidate` for `bfcache`); `> 0` enables immutable 1-year caching for hashed assets and WOFF2 fonts |
| `--verbose` | `False` | Logs HTTP requests |
| `--quiet` | `False` | Suppresses startup/shutdown banner |
| `--open` | `False` | Opens default browser |
| `--spa` / `--no-spa` | Disabled (`--no-spa`) | Keeps `404.html` active for unknown routes (note: `spa_fallback` flag is accepted and logged, while `handle_read_request` currently serves `404.html` for all non-allowlisted paths) |

### Explicit default-deny allowlist

Only these paths are publicly readable:

- **Exact files (`PUBLIC_EXACT_FILES`):** `index.html`, `robots.txt`, `favicon.ico` (if present), and `data/companies.json`.
- **Health endpoint:** `/healthz` returns `200 OK` JSON (`{"status":"ok","service":"filesure-frontend"}`) with `Cache-Control: no-store`.
- **Prefixed directories (`PUBLIC_PREFIX_ALLOWLIST`):**
  - `assets/dist/` (`.css`, `.js`, `.mjs`, `.svg`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.avif`, `.ico`)
  - `assets/fonts/` (`.woff2`, `.woff`)
  - `assets/icons/` (`.svg`, `.png`, `.webp`, `.avif`, `.ico`)

Blocked explicitly (and implicitly by default-deny):
- Directories: `ai-chats`, `docs`, `tests`, `scripts`, `__pycache__`, `node_modules`, `.git`, plus any dot-prefixed segment.
- Files: `readme.md`, `license`, `vercel.json`, `package.json`, `package-lock.json`, `requirements.txt`, `config.json`, `database.csv`, `404.html`, `.env`, `.vercelignore`, `.gitignore` (direct `/404.html` access returns the `404` page with HTTP `404`).
- Extensions: `.py`, `.pyc`, `.pyo`, `.sh`, `.bat`, `.ps1`, `.pem`, `.key`, `.crt`, `.ts`, `.tsx`, `.jsx`, `.env`, `.log`, `.bak`, `.sql`, `.sqlite`, `.db`, `.toml`, `.yaml`, `.yml`, `.ini`, `.conf`, `.lock`, `.md`, `.csv`.
- Source directories `css/` and `js/` are **not** in the allowlist and return custom `404.html` locally.

### Path traversal and error-handling defenses

1. **Multi-pass decoding (`decode_and_normalize_path`):** Rejects null bytes, CR/LF, invalid `%` escapes, UTF-8 decoding errors, backslashes, colons, `//`, `.` / `..`, dot-prefixed names, trailing dots/spaces, and decodes percent-encoding up to `3` passes (rejecting remaining `%` after pass 3 to block multi-encoded traversal).
2. **Filesystem boundary & case check (`resolve_path`):** Resolves candidates with `Path.resolve(strict=False)`, verifies `relative_to(self.root)`, re-runs `is_public_resource()` on the resolved POSIX path, and requires case-insensitive match with the normalized request path.
3. **Unified `404` response (`serve_not_found_page`):** Nonexistent, restricted, hidden, directory, and traversal URLs all return `404.html` with HTTP `404 Not Found`, `Content-Type: text/html; charset=utf-8`, exact `Content-Length`, `X-Robots-Tag: noindex, nofollow`, and `Cache-Control: no-cache, must-revalidate` on both `GET` and `HEAD`. This avoids leaking a `403` vs `404` existence side-channel. If `404.html` cannot be read, a minimal static HTML fallback is served.
4. **Method restriction:** Only `GET`, `HEAD`, and `OPTIONS` (`204`) are allowed; `POST`, `PUT`, `DELETE`, and `PATCH` return `405 Method Not Allowed` with `Allow: GET, HEAD, OPTIONS`.
5. **No stack traces or directory listings:** Server header is masked to `FileSure-Frontend` (`sys_version = ""`).

### Compression, ETags, and caching

- Text/SVG/JSON assets `>= 512` bytes are gzip-compressed (`compresslevel=6`) and cached in memory (`_GZIP_CACHE`, capped at `256` entries) with weak SHA-256 `ETag` (`W/"<16 hex>"`) and `If-None-Match` -> `304 Not Modified` support.
- Development mode (`--cache-seconds 0`) uses `Cache-Control: no-cache, must-revalidate` on HTML/assets (preserving browser `bfcache`), while `/healthz`, `OPTIONS`, and `405`/plain errors keep `no-store`.
- Production mode (`--cache-seconds > 0`) serves hashed files (`HASH_PATTERN`) and `assets/fonts/*.woff2` as `public, max-age=31536000, immutable`.

## 3. HTTP security headers (`Fronend-Server.py` vs `vercel.json`)

| Header | `Fronend-Server.py` | `vercel.json` |
| --- | --- | --- |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'sha256-TwRvekTo8ljhv5VVOv+an1XfsEFgIT5h7PZIiiPTrEc='; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'` | Same policy plus `upgrade-insecure-requests` |
| `Strict-Transport-Security` | Not sent (HTTP localhost) | `max-age=63072000; includeSubDomains; preload` |
| `X-Content-Type-Options` | `nosniff` | `nosniff` |
| `X-Frame-Options` | `DENY` | `DENY` |
| `Cross-Origin-Opener-Policy` | `same-origin` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` | `same-origin` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | `camera=(), microphone=(), geolocation=()` |
| `X-Robots-Tag` on `404` | `noindex, nofollow` | `noindex, nofollow` on `/404(\.html)?` |

If `js/theme-boot.js` or its minified inline snippet in `index.html` / `404.html` ever changes, the SHA-256 hash inside **both** `Fronend-Server.py` and `vercel.json` must be updated together or browsers will block the inline theme boot script.

## 4. Local server vs Vercel static hosting

Both local hosting (`Fronend-Server.py`) and Vercel production builds (`vercel.json` `buildCommand: "node scripts/prepare-public.mjs"`, `outputDirectory: "public"`) enforce the same explicit public allowlist:

- `scripts/prepare-public.mjs` stages **only** `index.html`, `404.html`, `robots.txt`, `data/companies.json`, and allowed extensions under `assets/dist/`, `assets/fonts/`, and `assets/icons/` into gitignored `public/`, failing the build if an inline executable script SHA-256 hash mismatches `vercel.json` CSP or if any HTML asset reference is missing.
- `.vercelignore` excludes `Fronend-Server.py`, `docs/`, `tests/`, `ai-chats/`, `css/`, `js/`, `data/README.md`, `public/`, `__pycache__/`, `*.py[cod]`, `README.md`, `LICENSE`, `.git`, `.gitignore`, `.env`, `.env.*`, `.vscode/`, `.idea/`, `*.log`, `*.tmp`, `.DS_Store`, and `Thumbs.db` (keeping `scripts/` available so Vercel CLI builds can execute `buildCommand`, while `outputDirectory: "public"` prevents `scripts/` from ever being published).
- `robots.txt` contains only `User-agent: *` and `Allow: /` (no sitemap exists, and internal folder names are omitted; `robots.txt` is not a security control, while `404.html` carries `noindex, nofollow` and `X-Robots-Tag`).

| Resource | Local `Fronend-Server.py` | Vercel (`outputDirectory: "public"`) |
| --- | --- | --- |
| `Fronend-Server.py`, `docs/`, `tests/`, `ai-chats/`, `scripts/`, `README.md`, `LICENSE`, `css/`, `js/`, `data/README.md` | Blocked (`404.html`) | Excluded from `public/` (not published) |
| `assets/dist/*`, `assets/fonts/*`, `assets/icons/*`, `data/companies.json`, `index.html`, `robots.txt` | Served (`200`) | Published in `public/` (`200`) |
| `404.html` (missing routes) | Served with HTTP `404` | Served from `public/404.html` with HTTP `404` |
| `/healthz` | `200 JSON` | Not implemented on Vercel static hosting |

## 5. Client-side DOM hygiene

Static scanning of `FileSure/js/` confirmed:
- `0` occurrences of `innerHTML`, `outerHTML`, or `document.write`
- `0` inline `style=` attributes in `index.html` and `404.html`
- All dataset strings render via `textContent` and DOM element builders
- SVG `contextmenu` and `dragstart` events are blocked by `js/ui/svg-context-guard.js` (note: client-side deterrent only, not copy protection against DevTools or direct SVG URL downloads)
