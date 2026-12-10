# Security policy

This is a public, self-hostable project. Each person who deploys it runs their own Supabase project, Netlify site and Anthropic account. The app holds names, email addresses and training logs, so a vulnerability report is welcome and taken seriously.

## Reporting a vulnerability

Report it **privately**: use GitHub's "Report a vulnerability" (Security tab of this repository). Do not open a public issue, and do not test against other people's deployments, accounts or data.

Include what you found, the steps to reproduce it, and what it lets someone do. This is a one-person project, so replies can take a few days. Fixed reports are credited if you wish.

## Supported versions

Only the current `main` branch. There are no older releases to patch. If you run a fork or a deployment, pull the fix and redeploy.

## In scope

- The template code in this repository: the web app (`frontend/`), the coach (`coach/`) and the scripts.
- The database as seen through the Supabase Data API: row-level security, the SQL functions in `db/migrations/` (`enrollment`, `save_profile`, `log_session`, `accept_terms`, `export_my_data`, `delete_my_account`, `redeem_invite`, ...), and anything that lets one person read or change another person's data, get past the invite list, or exceed the stated limits.
- The security headers (`netlify.toml`) and the service worker.
- Secrets that should not be in the repository.

## Out of scope

- A deployer's own configuration and keys: a leaked or weak key, a disabled RLS setting, a changed header, an open Supabase signup, a spend limit not set. See [docs/runbooks/security.md](docs/runbooks/security.md) for what a deployer should check.
- Weaknesses of the services the project relies on (Supabase, Netlify, Google, Anthropic, YouTube, GitHub): report those to them.
- Denial of service by sheer volume, and spam.
- Findings that need a rooted device, a malicious browser extension or physical access to an unlocked phone.
- The public anon key in the page source: it is public by design, and everything it can do is bounded by row-level security.

## For deployers

Keep your database URL, service role key and Anthropic key out of the repository and out of the frontend build. Only the `VITE_*` variables reach the browser. Incidents, secret rotation and abuse limits: [docs/runbooks/security.md](docs/runbooks/security.md).
