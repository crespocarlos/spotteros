# The model is down, and the block run's issues

Use this when the `coach-run` issue opens or the model looks down.

## How the run tells you

`generate-workout.yml` runs `npm run coach:run -- --all-expired` daily and writes a summary on its job page. When anything needs a look, it opens or updates **one** issue labelled `coach-run` ("Training block run needs attention").

- When the set of reasons changes it posts a **new comment** (GitHub notifies for a comment, not an edit). Otherwise it edits the body.
- The issue closes only when a **full, real run** (no `user`, no dry run) reports nothing and the issue is more than 3 days old.
- A dry, one-person or `enrich_only` run never edits or closes the issue; it may add a comment starting `manual run:`.
- A run that failed before writing its report (a failed step, the 30-minute step timeout) also opens the issue. A slow model no longer reaches that timeout: the run stops starting people once `COACH_TIME_BUDGET_MINUTES` (default 25) cannot cover one more, and lists the rest under "Deferred to the next run (time budget)". If the timeout still hits, the variable was set at or above the step's `timeout-minutes`: lower it.
- Enriched live schedules are listed in the job summary under "Live schedules enriched".

People appear by short id only (`node scripts/admin/people.ts list --all` maps them). The log, the summary and the issue are public on a public repository, so they carry no email, profile note, exercise of a person, database error text or model API response text: a model error is its HTTP status and the provider's error code, such as `model API returned 529 (overloaded_error)`. A failure reason is one of: `database error <SQLSTATE> (<class>)`, `system error <code>`, `no valid plan (<rules>)`, one of the run's own messages naming the short id (such as `"<person>" has no saved training profile`), or `unexpected error (<type>)`. On your machine the run also prints the full error and the model API's own message.

| Line in the issue | Meaning | What to do |
|---|---|---|
| `<person> failed: no block was saved: ...` | No plan: incomplete profile, `no valid plan (<rules>)` from the model or the fallback, a database or system error, or an `unexpected error (<type>)`. | `npm run coach:run -- --user <person> --dry-run` on your machine (right database) prints the full error after `in full:`; the Actions log never does. Fix the cause, then run without `--dry-run`. |
| `<person> skipped: the model is unavailable (...); the current block runs until <date>` | The model was down. The block has days left, so nothing was saved and tomorrow's run tries again. | Usually nothing. It opens the issue only when that block ends within 2 days. |
| `<person> was deferred to the next run: the time budget ran out before them: ...` | The model was slow and the run's time budget could not cover this person, so they were never started. They keep their block and are first in line tomorrow. It opens the issue only when their block ends today or earlier (they were due on the previous run too). | Usually nothing. If it repeats, the model is slow or too many people fall due on one day: dispatch the workflow with that `user`, or raise `COACH_TIME_BUDGET_MINUTES` together with the step's `timeout-minutes`. |
| `<person> has a stored time zone this server does not know` | `preferences.timezone` holds a name Node does not format, so their days count in UTC. | Clear it in the SQL editor (`update preferences set timezone = null where ...`); the next launch sets it again. |
| `<person> got a fallback plan (the model did not deliver)` | The run saved the deterministic plan (no coach briefs). | Nothing urgent; the plan is valid. If it repeats for everyone, see below. |
| `<person> is onboarded but has no schedule` | No block after the run. | `npm run coach:run -- --user <person>`, or dispatch the workflow with that `user`. |
| `<person> has a live schedule that was not enriched (...): refused: ...` or `failed: ...` | The run could not add ids, slots and swap options, so the block has no swaps. `refused` names why, for example `block 27 holds other exercises than the saved schedule`. | Compare the schedule with its `blocks` row. Check with the workflow's `enrich_only` and `dry_run`. |
| `the enrichment of live schedules did not run: ...` | The step failed before anyone. | Read the reason. The next daily run tries again. |
| `the run itself failed: ...` | No `DATABASE_URL`, a bad secret, or **more people due than `COACH_MAX_USERS_PER_RUN`**. | Read the reason. For the limit, find out why so many are due (deleted schedules?) before raising the variable. |

Cost per person is in the job summary. Spend limit: [security.md](security.md).

## When the model is down

Signs: several `skipped ... model is unavailable` lines, or `fallback` lines naming an HTTP error, and [status.anthropic.com](https://status.anthropic.com) shows an incident.

- **Do nothing** while everybody's block still has days left. People whose block has ended get the deterministic fallback plan, so nobody is left without a workout.
- To make plans without the model on purpose (no `COACH_API_KEY` needed):
  ```bash
  npm run coach:run -- --all-expired --fallback-only --dry-run
  npm run coach:run -- --all-expired --fallback-only
  ```
- When the model is back nothing needs redoing. `npm run coach:run -- --user <person>` upgrades one fallback block now, but replaces the live block with a new one, number and all: do it only when the person has barely started.
- A key that stopped working (401) looks the same: [secret-rotation.md](secret-rotation.md).

## Try the alert

Actions, Generate Training Blocks, Run workflow with `dry_run` ticked and `user` set to an id that does not exist (such as `deadbeef`). The run stops before building anything and the issue appears with the "run died before its report" reason. A clean full run closes it.
