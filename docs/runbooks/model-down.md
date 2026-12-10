# "The model is down" and the monthly run's issues

## How the run tells you

`generate-workout.yml` runs daily at 08:00 UTC (`npm run coach:run -- --all-expired`). Every run writes a summary on its job page and, when anything needs a look, opens or updates **one** GitHub issue labelled `coach-run` ("Monthly workout run needs attention"). When the set of reasons changes a **new comment** is posted (GitHub notifies you for a comment, not for an edit); otherwise the body is edited. The issue closes only when a **full, real run** (no `user`, no dry run) reports nothing **and** the issue is more than 3 days old: a clean day right after a fallback does not hide it. A dry, one-person or `enrich_only` run never edits or closes the issue; it may add a comment starting `manual run:`. Enriching live schedules (ids, slots and swap options added to a block saved before them, every run after the block step) is listed in the job summary under "Live schedules enriched"; a schedule it refused or failed on is also an alert line (below), and an `enrich_only` run then ends red. A run that failed before it wrote its report (a failed step, the 30-minute timeout) also opens the issue. The issue names people by **short id only** (8 hex characters; `list_users.py --all` maps them) and says why:

| Line in the issue | Meaning | What to do |
|---|---|---|
| `<person> failed: no block was saved: ...` | the coach could not make a plan: an incomplete profile, history that was never imported, no valid plan from the model or the fallback, a database error | read the reason; `npm run coach:run -- --user <person> --dry-run` shows it again with the full log (use the right database); fix the cause, then run for them without `--dry-run` |
| `<person> skipped: the model is unavailable (...); the current block runs until <date>` | Anthropic was down or erroring; the person's block still has days left, so nothing was saved and tomorrow's run tries again | usually nothing; it clears itself. It opens the issue only when that block ends within 2 days; otherwise it is only listed once something else opens it |
| `<person> has a stored time zone this server does not know` | `preferences.timezone` holds a name Node does not format, so their days are counted in UTC | the app only sends names Postgres lists with a `/` (or `UTC`); clear the value in the SQL editor (`update preferences set timezone = null where ...`) and the next launch sets it again |
| `<person> got a fallback plan (the model did not deliver)` | the model answered badly or not at all and the run saved the deterministic plan (no coach briefs) | nothing urgent; the plan is valid. Read the reason; if it repeats for everyone, see below |
| `<person> is onboarded but has no schedule` | someone finished onboarding and still has no block after the run | `npm run coach:run -- --user <person>`, or dispatch the workflow with that `user` |
| `<person> has a live schedule that was not enriched (...): refused: ...` or `failed: ...` | the run could not add ids, slots and swap options to their current block, so it has no swaps until it does. `refused` names why it was unsafe: `history not imported; run backfill:blocks first`, the block row of the title holds other exercises, the schedule names another block, indexes stored on only some exercises, or no block number or dates in the title | for history: `npm run backfill:blocks -- --user <person> --dry-run`, then without `--dry-run` (the right database); for the others, compare the schedule with its `blocks` row; check with Actions, `enrich_only` and `dry_run` |
| `the enrichment of live schedules did not run: ...` | the step failed before anyone (the people query, the exercise bank); the blocks saved before it are in the summary | read the reason; the next daily run tries again |
| `the run itself failed: ...` | it stopped before it had a summary: no `DATABASE_URL`, a bad secret, or **more people due than `COACH_MAX_USERS_PER_RUN`** (default 25) | read the reason; for the limit, find out why so many are due (deleted schedules?) before raising the repository variable |

Cost and tokens per person are in the job summary; the Anthropic Console has the bill and the spend limit ([security.md](security.md)).

## When the model is down

Signs: several `skipped ... model is unavailable` lines, or `fallback` lines naming an HTTP error, and [status.anthropic.com](https://status.anthropic.com) shows an incident.

- **Do nothing** while everybody's block still has days left. The run is daily; people whose block has ended get the deterministic fallback plan (a valid block with no coach briefs) rather than nothing, so nobody is left without a workout.
- To make plans **without** the model on purpose: `npm run coach:run -- --all-expired --fallback-only` (add `--dry-run` first). It needs no `ANTHROPIC_API_KEY`. Those plans are not alerts (you asked for them).
- When the model is back, there is no need to redo anything: the next block uses it. To upgrade one person's fallback block now, run `npm run coach:run -- --user <person>` (it replaces the live block with a new one, number and all: do it only when the person has barely started).
- A key that stopped working (401) looks the same: check [secret-rotation.md](secret-rotation.md).
- The workflow's own timeout is 30 minutes; a hang ends in a red run and the "stopped before it could write its report" issue.

## Trying the alert

Actions, Generate Monthly Workout, Run workflow with `dry_run` ticked and `user` set to an id that does not exist (such as `deadbeef`): the run stops before it builds anything, so the issue appears with the "run died before its report" reason and no person line, without saving anything. A clean full run (not a dry run, no `user`) closes it.
