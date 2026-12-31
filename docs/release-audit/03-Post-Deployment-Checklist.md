# 03 - Post-Deployment Checklist

Post-deployment verification against the **live HTTPS production URL** has **not** started because no deployment exists yet. Localhost checks do **not** satisfy these gates.

| ID | Requirement | Status | Verification method | Evidence | Remarks |
| --- | --- | --- | --- | --- | --- |
| `POST-01` | Live homepage `/` opens over HTTPS (`200`) | BLOCKED | Live browser + HTTP headers | No live URL yet | Pending deployment |
| `POST-02` | All `600` records load in live Web Worker | BLOCKED | Live browser UI check | Verified locally only | Pending deployment |
| `POST-03` | Live CIN, current-name, previous-name, partial, and fuzzy searches pass | BLOCKED | Live browser checks | Verified locally only | Test `U84883GJ2013PLC125071`, `u96644tg2011plc145073`, `Manthan Logistics Private Limited`, `Everline Foods Pvt Ltd`, `Aarohan Agroo`, `Manthan Logistcs` |
| `POST-04` | Live state/status filters, combined filters, sorting, and pagination | BLOCKED | Live browser checks | Verified locally only | Pending deployment |
| `POST-05` | Live company details drawer (`7` fields + copy CIN + `Escape`) | BLOCKED | Live browser checks | Verified locally only | Pending deployment |
| `POST-06` | Live CSV export | NOT APPLICABLE | Scope review | Intentionally removed earlier | Confirm rubric requirement before sign-off |
| `POST-07` | Live theme toggle + persistence + reload + deep links (`?q=`, `?cin=`) | BLOCKED | Live browser checks | Verified locally only | Pending deployment |
| `POST-08` | Live custom `404.html` on missing route (`/does-not-exist`) with HTTP `404` & `X-Robots-Tag` | BLOCKED | Live HTTP + browser CSP check | Verified locally against `public/` only | Confirm `0` CSP errors on live `404` |
| `POST-09` | Non-public paths blocked on live CDN (`/tests/`, `/docs/`, `/ai-chats/`, `/css/reset.css`, `/js/app.js`, `/scripts/prepare-public.mjs`, `/Fronend-Server.py`) | BLOCKED | Live HTTP `GET`/`HEAD` probes | Verified locally against `public/` only | Must all return `404` |
| `POST-10` | Security headers present on live HTTPS (`CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `COOP`, `CORP`, `Referrer-Policy`, `Permissions-Policy`) | BLOCKED | Live response headers | Configured in `vercel.json` | Pending deployment |
| `POST-11` | Live performance metrics (load, transfer size, p50/p95/p99, Lighthouse) | BLOCKED | Live Lighthouse / PageSpeed Insights / DevTools | Not yet measurable | Record alongside local baseline |
| `POST-12` | Live mobile responsiveness & cross-browser pass (Edge, Firefox, Safari, Android, iPhone) | BLOCKED | Real devices / browsers | Pending deployment | Local Chrome & Edge headless passed only |
| `POST-13` | Public GitHub repository accessible & README links verified | BLOCKED | Browser check | No public GitHub URL supplied yet | Add live URLs to `README.md` after deploy |
| `POST-14` | Demo video recorded and linked | NOT TESTED | File / URL check | No video file/link exists in workspace | Do not claim recorded until complete |
