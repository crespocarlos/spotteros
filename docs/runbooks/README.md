# Runbooks

**Launching for the first time? Start with [launch.md](launch.md)**: one page, in order.

What the owner does, by situation. Every command here that writes (`migrate`, `coach:run`, the admin scripts, `pg_restore`) acts on the database named by `DATABASE_URL`: the repository `.env` is **production**. Read the host the script prints before you confirm anything, and use `CEBOLA_NO_DOTENV=1` when you only want to look.

| When | Runbook |
|---|---|
| First time, before inviting anyone | [launch.md](launch.md) |
| You want to invite, see who is on the list or remove someone without a terminal | [../admin.md](../admin.md) (the in-app admin; `scripts/admin/admin.ts` makes an admin) |
| A friend wants in | [onboarding-a-friend.md](onboarding-a-friend.md) (invite codes), [enrollment.md](enrollment.md) (the by-hand route and the states) |
| Someone leaves, or asks to be erased | [removal.md](removal.md) |
| A screen says "can't", "not on the list", "deactivated"... | [blocked-screens.md](blocked-screens.md) |
| The monthly run opened an issue, or the model is down | [model-down.md](model-down.md) |
| The app crashed for someone | [errors.md](errors.md) |
| A migration is ready, or failed in the build | [migrations.md](migrations.md) |
| Backups, or you need the data back | [restore.md](restore.md) |
| The smoke check failed | [smoke.md](smoke.md) |
| A key leaked, or on a schedule | [secret-rotation.md](secret-rotation.md) |
| Cutting a release | [releases.md](releases.md) |
| Setting up the GitHub repository | [github-settings.md](github-settings.md) |
| Security headers, privacy, invites, the delete function | [csp.md](csp.md), [security.md](security.md) |
| Setting up Supabase, or the history of the one-off Turso move (its script is deleted) | [supabase-cutover.md](supabase-cutover.md), [turso-cutover.md](turso-cutover.md) |

## The automatic jobs

The scheduled runs of `generate-workout.yml`, `smoke.yml`, `backup.yml` and `videos.yml` are off until the repository variable `ENABLE_SCHEDULED` is `true` (Settings, Secrets and variables, Actions, Variables; or `gh variable set ENABLE_SCHEDULED --body true`). A fork or template copy has none of the secrets, so it would fail every day and open issues. Manual runs (and the smoke `repository_dispatch`) need no variable.

| Workflow | When | What it does | Secrets |
|---|---|---|---|
| `ci.yml` | every pull request and push | tests, typecheck and lint, build and budget, component tests | none |
| `generate-workout.yml` | daily 08:00 UTC; manual (`dry_run`, `user`, `enrich_only`) | builds a block for everyone whose block ended or ends tomorrow, then adds ids, slots and swap options to live schedules saved before them (`enrich_only`: that step alone, never touching the issue); opens one issue (label `coach-run`) when anyone failed, was skipped, got a fallback plan, has no schedule or has a live schedule that was not enriched | `ANTHROPIC_API_KEY`, `DATABASE_URL`, `DATABASE_CA` |
| `videos.yml` | Mondays 07:00 UTC; manual | checks the verified exercise videos; opens an issue (`video-check`) when one is gone | none |
| `smoke.yml` | daily 06:15 UTC and by hand (a `repository_dispatch` `deploy` also works, but nothing sends it); Mondays 06:20 UTC the `backup-check` job | checks that `anon` is refused everywhere and the JWKS has a key; issue label `smoke`. `backup-check`: issue (label `backup`) when the newest `cebola-backup-*` artifact is over 10 days old | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| `backup.yml` | Sundays 03:30 UTC; manual; environment `backup` | `pg_dump` checked with `pg_restore --list`, encrypted with `age`, kept 30 days; issue label `backup` on failure | `BACKUP_DATABASE_URL` (environment `backup`), `DATABASE_CA`, `BACKUP_AGE_PUBLIC_KEY` |
| `e2e.yml` | manual only | the phone browser tests ([e2e.md](../e2e.md)) on GitHub's runner; uploads the screenshots and the report as an artifact | none |
| `migrate.yml` | manual only, from `main` only, environment `production` | `node db/migrate.ts` before the deploy | `DATABASE_URL_DIRECT`, `DATABASE_CA` (environment secrets) |

A red run sends GitHub's own email to the repository owner; the issues above are the durable record.
