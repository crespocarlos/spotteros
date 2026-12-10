# Security policy

Each person who deploys this project runs their own Supabase project, Netlify site and model provider account. The app holds names, email addresses and training logs.

## Reporting a vulnerability

Report privately with GitHub's "Report a vulnerability" (Security tab of this repository). Do not open a public issue, and do not test against other people's deployments, accounts or data.

Include what you found, the steps to reproduce it and what it lets someone do. This is a one-person project, so replies can take a few days. Fixed reports are credited if you wish.

## Supported versions

Only the current `main` branch. If you run a fork or a deployment, pull the fix and redeploy.

## In scope

- The template code: the web app (`frontend/`), the coach (`coach/`) and the scripts.
- The database as seen through the Supabase Data API: row-level security and the SQL functions in `db/migrations/`. Anything that lets one person read or change another person's data, get past the invite list, or exceed the stated limits.
- The security headers (`netlify.toml`) and the service worker.
- Secrets that should not be in the repository.

## Out of scope

- A deployer's own configuration and keys: a leaked or weak key, a disabled RLS setting, a changed header, an open Supabase signup, a missing spend limit ([docs/runbooks/security.md](docs/runbooks/security.md)).
- Weaknesses of the services the project relies on (Supabase, Netlify, Google, Anthropic, YouTube, GitHub): report those to them.
- Denial of service by sheer volume, and spam.
- Findings that need a rooted device, a malicious browser extension or physical access to an unlocked phone.
- The public anon key in the page source. It is public by design; row-level security bounds it.

## For deployers

Keep your database URL, service role key and model key (`COACH_API_KEY`) out of the repository and the frontend build. Only `VITE_*` variables reach the browser. Incidents, secret rotation and abuse limits: [docs/runbooks/security.md](docs/runbooks/security.md).
