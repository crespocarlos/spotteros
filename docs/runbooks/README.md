# Runbooks

What the owner does, by situation. First launch: [launch.md](launch.md).

Every command that writes (`migrate`, `coach:run`, the admin scripts, `pg_restore`) acts on the database it is given: the env file's `DATABASE_URL` (`migrate`: `DATABASE_URL_DIRECT`, else `DATABASE_URL`), or the URL you pass `pg_restore`. Read the host the script prints before you confirm; production needs `--prod` ([how the tools read variables](../self-hosting.md#how-the-command-line-tools-read-variables)).

| When | Runbook |
|---|---|
| First time, before inviting anyone | [launch.md](launch.md) |
| Invite, list or remove people without a terminal | [../admin.md](../admin.md) |
| A friend wants in, a screen says "not on the list" or "deactivated", someone leaves or asks to be erased | [people.md](people.md) |
| The block run opened an issue, or the model is down | [model-down.md](model-down.md) |
| The app crashed for someone | [errors.md](errors.md) |
| A migration is ready, or failed in the build | [migrations.md](migrations.md) |
| Backups, or you need the data back | [restore.md](restore.md) |
| The smoke check failed | [smoke.md](smoke.md) |
| A key leaked, or scheduled rotation | [secret-rotation.md](secret-rotation.md) |
| Cutting a release | [releases.md](releases.md) |
| Setting up the GitHub repository | [github-settings.md](github-settings.md) |
| Security headers, privacy, invites, the delete function | [csp.md](csp.md), [security.md](security.md) |
| Setting up Supabase | [supabase-cutover.md](supabase-cutover.md) |

## Automatic jobs

The scheduled runs of `generate-workout.yml`, `smoke.yml`, `backup.yml` and `template-update.yml` stay off until the repository variable `ENABLE_SCHEDULED` is `true` (`gh variable set ENABLE_SCHEDULED --body true`). A fork has none of the secrets, so the jobs would fail daily and open issues. Manual runs need no variable.

| Workflow | When | Secrets | Runbook |
|---|---|---|---|
| `ci.yml` | every pull request and push | none | |
| `dependabot-scope.yml` | a pull request Dependabot opens, in a deployment only: closes it | none | [maintaining-a-downstream.md](../maintaining-a-downstream.md#dependency-updates) |
| `generate-workout.yml` | daily 08:00 UTC; with the variable `COACH_FIRST_BLOCK_RUN=true` also first blocks, or a block requested in the last 3 hours (`--new-only`), at :10 and :40 except 07:00 to 08:59 UTC (about 1,320 billed minutes a month); manual (`dry_run`, `user`) | `COACH_API_KEY`, `DATABASE_URL`, `DATABASE_CA` | [model-down.md](model-down.md) |
| `smoke.yml` | daily 06:15 UTC; manual. Mondays 06:20 UTC: `backup-check` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | [smoke.md](smoke.md) |
| `backup.yml` | Sundays 03:30 UTC; manual; environment `backup` | `BACKUP_DATABASE_URL`, `DATABASE_CA`, `BACKUP_AGE_PUBLIC_KEY` | [restore.md](restore.md) |
| `template-update.yml` | Mondays 07:23 UTC; manual (`to`); in a deployment only: opens a template update pull request (`npm run upgrade -- --pr`) | `TEMPLATE_UPDATE_TOKEN` (optional) | [self-hosting.md](../self-hosting.md#updating-from-the-template) |
| `e2e.yml` | manual | none | [e2e.md](../e2e.md) |
| `e2e-supabase.yml` | manual; a local Supabase on the runner | none | [e2e.md](../e2e.md) |
| `migrate.yml` | manual, `main` only, environment `production` | `DATABASE_URL_DIRECT`, `DATABASE_CA` | [migrations.md](migrations.md) |

A red run emails the repository owner. The issues the jobs open are the durable record.
