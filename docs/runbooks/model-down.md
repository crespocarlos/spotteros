# The model is down, and the monthly run's issues

Use this when the `coach-run` issue opens or the model looks down.

## How the run tells you

`generate-workout.yml` runs daily at 08:00 UTC (`npm run coach:run -- --all-expired`). Every run writes a summary on its job page. When anything needs a look, it opens or updates **one** GitHub issue labelled `coach-run` ("Monthly workout run needs attention").

- When the set of reasons changes, it posts a **new comment** (GitHub notifies for a comment, not an edit). Otherwise it edits the body.
- The issue closes only when a **full, real run** (no `user`, no dry run) reports nothing **and** the issue is more than 3 days old, so a clean day after a fallback does not hide it.
- A dry, one-person or `enrich_only` run never edits or closes the issue. It may add a comment starting `manual run:`.
- A run that failed before writing its report (a failed step, the 30-minute timeout) also opens the issue.
- Enriched live schedules (ids, slots and swap options added to a block saved before them, every run after the block step) are listed in the job summary under "Live schedules enriched". A schedule it refused or failed on is an alert line (below), and an `enrich_only` run then ends red.

The issue names people by **short id only** (8 hex characters; `list_users.py --all` maps them).

| Line in the issue | Meaning | What to do |
|---|---|---|
| `<person> failed: no block was saved: ...` | The coach could not make a plan: incomplete profile, history never imported, no valid plan from the model or the fallback, or a database error. | Read the reason. `npm run coach:run -- --user <person> --dry-run` shows it again with the full log (use the right database). Fix the cause, then run for them without `--dry-run`. |
| `<person> skipped: the model is unavailable (...); the current block runs until <date>` | Anthropic was down or erroring. The block still has days left, so nothing was saved and tomorrow's run tries again. | Usually nothing. It opens the issue only when that block ends within 2 days; otherwise it is listed only once something else opens the issue. |
| `<person> has a stored time zone this server does not know` | `preferences.timezone` holds a name Node does not format, so their days count in UTC. | The app sends only names Postgres lists with a `/` (or `UTC`). Clear the value in the SQL editor (`update preferences set timezone = null where ...`); the next launch sets it again. |
| `<person> got a fallback plan (the model did not deliver)` | The model answered badly or not at all, and the run saved the deterministic plan (no coach briefs). | Nothing urgent; the plan is valid. Read the reason. If it repeats for everyone, see below. |
| `<person> is onboarded but has no schedule` | Onboarding finished and there is still no block after the run. | `npm run coach:run -- --user <person>`, or dispatch the workflow with that `user`. |
| `<person> has a live schedule that was not enriched (...): refused: ...` or `failed: ...` | The run could not add ids, slots and swap options to their current block, so it has no swaps until it does. `refused` names why: `history not imported; run backfill:blocks first`, the block row of the title holds other exercises, the schedule names another block, indexes stored on only some exercises, or no block number or dates in the title. | For history: `npm run backfill:blocks -- --user <person> --dry-run`, then without `--dry-run` (right database). For the others, compare the schedule with its `blocks` row. Check with Actions, `enrich_only` and `dry_run`. |
| `the enrichment of live schedules did not run: ...` | The step failed before anyone (the people query, the exercise bank). The blocks saved before it are in the summary. | Read the reason. The next daily run tries again. |
| `the run itself failed: ...` | It stopped before it had a summary: no `DATABASE_URL`, a bad secret, or **more people due than `COACH_MAX_USERS_PER_RUN`** (default 25). | Read the reason. For the limit, find out why so many are due (deleted schedules?) before raising the repository variable. |

Cost and tokens per person are in the job summary. The Anthropic Console has the bill and the spend limit ([security.md](security.md)).

## When the model is down

Signs: several `skipped ... model is unavailable` lines, or `fallback` lines naming an HTTP error, and [status.anthropic.com](https://status.anthropic.com) shows an incident.

- **Do nothing** while everybody's block still has days left. The run is daily. People whose block has ended get the deterministic fallback plan (a valid block with no coach briefs), so nobody is left without a workout.
- To make plans **without** the model on purpose, dry-run first, then run:
  ```bash
  npm run coach:run -- --all-expired --fallback-only --dry-run
  npm run coach:run -- --all-expired --fallback-only
  ```
  It needs no `COACH_API_KEY`. Those plans are not alerts.
- When the model is back, nothing needs redoing: the next block uses it. To upgrade one person's fallback block now, run `npm run coach:run -- --user <person>`. It replaces the live block with a new one, number and all, so do it only when the person has barely started.
- A key that stopped working (401) looks the same: see [secret-rotation.md](secret-rotation.md).
- The workflow's timeout is 30 minutes. A hang ends in a red run and the "stopped before it could write its report" issue.

## Try the alert

Actions, Generate Monthly Workout, Run workflow with `dry_run` ticked and `user` set to an id that does not exist (such as `deadbeef`). The run stops before building anything, so the issue appears with the "run died before its report" reason and no person line, and nothing is saved. A clean full run (not a dry run, no `user`) closes it.
