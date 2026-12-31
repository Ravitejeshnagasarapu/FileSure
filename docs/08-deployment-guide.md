# 08 - Deployment Guide

This document consolidates pre-deployment, deployment, and post-deployment procedures for FileSure.

## 1. Local development server

Run FileSure through `Fronend-Server.py` rather than opening `index.html` via `file://` (ES modules, `fetch('./data/companies.json')`, and module Web Workers require HTTP):

```bash
cd FileSure
python Fronend-Server.py
```

- Application: `http://127.0.0.1:5500`
- Health check: `http://127.0.0.1:5500/healthz`
- Production-like caching locally: `python Fronend-Server.py --cache-seconds 3600`

Avoid `python -m http.server` for testing security or custom `404.html` behavior, because Python's built-in handler serves directory listings and exposes internal files (`docs/`, `Fronend-Server.py`, `vercel.json`).

## 2. Asset build status

There is **no `package.json` or committed build script** inside `FileSure/`. Both `index.html` and `404.html` serve pre-built hashed bundles committed under `assets/dist/`.

If you edit any file under `css/` or `js/`, you must rebuild the corresponding hashed bundles into `assets/dist/` (for example with `esbuild`), update the references inside `index.html` and `404.html` (including `<meta name="filesure-*">` tags), and delete superseded hashed files. If you modify `js/theme-boot.js` or its inline `<head>` snippet, recompute its SHA-256 hash and update both `Fronend-Server.py` and `vercel.json`.

## 3. Pre-deployment checklist

- [ ] Run `node tests/run-all.js` and confirm `12/12` suites pass (`0` failed).
- [ ] Run `node scripts/prepare-public.mjs` and confirm `public/` builds cleanly with only allowlisted files (zero CSP hash mismatches, zero missing assets).
- [ ] Confirm `data/companies.json` matches the intended source dataset (`600` rows, `0` validation warnings).
- [ ] Confirm `index.html` and `404.html` reference only existing filenames inside `assets/dist/` and `assets/fonts/`.
- [ ] Confirm CSP SHA-256 hash matches the exact inline `theme-boot` script in both HTML files (`'sha256-TwRvekTo8ljhv5VVOv+an1XfsEFgIT5h7PZIiiPTrEc='`).
- [ ] Confirm `robots.txt` (`Allow: /`) is present and `404.html` carries `noindex, nofollow`.
- [ ] Confirm no secrets, `.env` files, or local scratch artifacts are tracked in Git.

## 4. Vercel static deployment

The repository includes `vercel.json` (`version: 2`, `buildCommand: "node scripts/prepare-public.mjs"`, `outputDirectory: "public"`, `cleanUrls: true`, `trailingSlash: false`) and `.vercelignore`.

1. Push the repository containing `FileSure/` to GitHub (**repository URL: pending**).
2. Import the project in Vercel and set **Root Directory** to `FileSure` (or `.` if `FileSure/` contents sit at repo root).
3. Leave Vercel to use `vercel.json` settings (`buildCommand`: `node scripts/prepare-public.mjs`, `outputDirectory`: `public`). Do not override Output Directory to `.`.
4. Deploy (**live Vercel URL: pending**). Vercel serves only the staged `public/` directory, resolves `public/404.html` with HTTP `404` for unknown routes, and applies `vercel.json` security/cache headers. `tests/`, `docs/`, `ai-chats/`, `css/`, `js/`, `scripts/`, `Fronend-Server.py`, `README.md`, and `data/README.md` remain in GitHub and are never published.

### Required public files on host

- `index.html`, `404.html`, `robots.txt`
- `data/companies.json`
- `assets/dist/*`
- `assets/fonts/inter-latin.woff2`, `assets/fonts/manrope-latin.woff2`
- `assets/icons/*` (kept for icon assets; HTML links hashed copies in `assets/dist/`)

## 5. Post-deployment smoke checks

Execute against the deployed HTTPS URL after launch:

- [ ] Homepage `/` returns HTTP `200`, renders hero, Dock nav, `Try searching:` pills, and loads `600` records without console or CSP errors.
- [ ] Unknown route (e.g. `/does-not-exist`) and nested route (`/a/b/c`) return HTTP `404` with `404.html` styled cleanly and `X-Robots-Tag: noindex, nofollow`.
- [ ] `Go to Homepage` returns to `/`; `Go Back` returns to the previous page or falls back to `/`.
- [ ] Search checks pass: `Aarohan Agroo` (`3` matches), `Everline Foods Pvt Ltd` (`1` previous-name match), `U84883GJ2013PLC125071` (`1` exact CIN), `Manthan Logistics Private Limited` (`7` total / `5` exact).
- [ ] Filters (`State`, `Status`), custom dropdown keyboard navigation, sorting, pagination (`20/page`), and company details drawer (all `7` fields + copy CIN) work.
- [ ] Light/dark theme toggle persists across reload.
- [ ] Security headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `COOP`, `CORP`, `Referrer-Policy`, `Permissions-Policy`) appear in response headers.
- [ ] Check `?q=Everline` and `?cin=U84883GJ2013PLC125071` deep links.
- [ ] Run Lighthouse CLI / PageSpeed Insights on the live HTTPS URL (remember lab `INP` is `null`; collect real-user metrics separately if needed).
- [ ] Spot-check Firefox, Safari, Edge, and physical mobile devices.
