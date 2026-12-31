# 02 - Deployment Checklist

Deployment status as of `2026-12-31`: **Not yet deployed** (awaiting explicit approval, Git repository initialization/push, and Vercel access).

| ID | Requirement | Status | Verification method | Evidence | Remarks |
| --- | --- | --- | --- | --- | --- |
| `DEP-01` | Pre-deployment release approval granted | BLOCKED | User confirmation | Not yet granted | Do not deploy until approved |
| `DEP-02` | Git commit hash recorded and pushed to GitHub | BLOCKED | `git rev-parse HEAD` | No `.git/` inside `FileSure/` | Record exact SHA before deploying |
| `DEP-03` | Vercel project imported with Root Directory = `FileSure` | BLOCKED | Vercel dashboard / CLI | No Vercel CLI installed; no project linked | Required so root `vercel.json` applies |
| `DEP-04` | `vercel.json` `buildCommand` executes `node scripts/prepare-public.mjs` | NOT TESTED | Vercel build log | Verified locally (`20` files staged cleanly) | Pending live Vercel build log |
| `DEP-05` | `outputDirectory` resolved to `public` (not `.`) | NOT TESTED | Vercel build settings | Configured in `vercel.json` | Confirm dashboard does not override to `.` |
| `DEP-06` | Deployment timestamp, environment, ID, and live URL recorded | BLOCKED | Vercel deployment output | Pending deployment | Do not fabricate URL or deployment ID |
| `DEP-07` | Production domain HTTPS certificate active | BLOCKED | Browser / `curl -I` over HTTPS | Pending deployment | HSTS header configured (`max-age=63072000`) |
| `DEP-08` | Rollback target (previous deployment) confirmed | NOT APPLICABLE | Vercel deployments list | First production deployment | Applicable starting with deployment #2 |
| `DEP-09` | Zero build-time CSP or missing-asset errors | PASS | Local `node scripts/prepare-public.mjs` | Build gate enforces CSP hash match and HTML asset presence | Re-verify in live Vercel build log |
