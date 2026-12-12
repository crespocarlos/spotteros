# Compatibility promise

What a template release may change under a deployment, and what it must announce. The version rules are in [runbooks/releases.md](runbooks/releases.md#versions): while the template is `0.x` or `1.x`, a breaking change ships as a **minor** bump with a line headed **Required action** in [CHANGELOG.md](../CHANGELOG.md). A patch never needs an action.

So a `1.x` minor can carry a Required action, and the version number alone is not the signal. The gate is the upgrade: `npm run upgrade -- --apply` stops on every Required action bullet between your version and the target until you pass `--ack-required` ([releases.md](runbooks/releases.md), "The CHANGELOG format that `npm run upgrade` reads"). Each row below says what enforces the promise, or that it is a policy.

| Area | A release may, with no action | Needs Required action and a minor | Enforced by |
|---|---|---|---|
| `instance/` config and files | Add an optional key with a default; add an optional file | Remove or rename a key, change a key's meaning, require a new key or file | The build refuses an unknown key (`parseBrand`, `parseTheme`, `parseOperator` in `loadInstance`), so a removed key fails loudly. The **Downstream merge** CI job builds the previous release's deployment with the change ([releases.md](runbooks/releases.md#the-downstream-merge-check)). `SURFACE` and its test (`scripts/update-path.test.ts`) keep the owned files untracked |
| Privacy notice | Change its wording with a `TEMPLATE_TERMS_VERSION` bump (everyone accepts again) | Nothing: no deployment action | `frontend/src/termsText.test.tsx` fails on a changed notice without a bump |
| Environment variable names | Add an optional variable | Rename or remove one, or make one required | Policy. `npm run doctor` names the GitHub secrets each workflow needs (`WORKFLOW_NEEDS`, checked against the workflows by `scripts/workflows.test.ts`), so a renamed secret shows as missing |
| Database | Add tables, nullable or defaulted columns, functions (expand-only) | A contract migration (drop, rename, type change), and only in a later release than the expand | `db/tests/expand-only.test.ts` refuses a destructive statement without `-- approved-destructive: <reason>`; `npm run upgrade` blocks a merge that would leave `db/migrations/` the runner refuses, and warns when the template changed a migration you have ([runbooks/migrations.md](runbooks/migrations.md)) |
| Schedule JSON (`schedules.content`) | Add an optional field an older app can ignore | Only when deployments must do something (see below) | `SCHEDULE_VERSION` and `parseSchedule` (below) |
| npm script names, CLI commands and flags | Add a script, command or flag | Rename or remove one, or change what an existing flag does | Policy. Nothing tests the names |
| Workflow file names, job names, secrets | Add a workflow, or an optional secret or variable | Rename a workflow file or a required secret, add a required secret, rename a job that branch protection requires | Policy, with the doctor check above for secrets |

**Not promised:** internal module paths and exports, function signatures, file layout outside the [customization surface](customization-surface.md), test helpers, log and alert wording, on-screen copy (a deployment that patches copy expects conflicts), and the coach's choice of exercises. Edits to those files are yours to reconcile on the next upgrade.

## Schedule versions

The coach writes `schema_version` on every schedule it saves (`SCHEDULE_VERSION` in `lib/schedule/version.ts`, written by `planToSchedule` in `coach/run/schedule.ts`, fallback plans included). The app reads it in one place, `parseSchedule` (`frontend/src/utils/scheduleGuard.ts`):

- **Missing**: version 0, the shape of blocks saved before versioning. The app reads it as before, detecting optional fields one by one (`effectiveKind` and friends).
- **Up to `SCHEDULE_VERSION`**: read normally.
- **Newer**: the app is older than its data (a Netlify rollback, or a phone that has not updated). It shows "This version of the app can't show your block." with Reload, instead of drawing the block wrongly.

Five SQL functions also read `schedules.content`, directly or through `exercise_choice_name`, with jsonpath and without looking at `schema_version` (`db/migrations/000_schema_v1.sql`; no later migration redefines them):

| Function | Keys it reads |
|---|---|
| `exercise_choice_name` | `days[].exercises[].id` and `.name`, `days[].exercises[].swapOptions[].id` and `.name`; the same exercise keys in `schedule_history.content` |
| `rate_exercise` | `block_id`, and the keys of `exercise_choice_name` |
| `exclude_exercise` | the keys of `exercise_choice_name` |
| `swap_exercise` | `block_id` (a number), `days[].exercises[].day_index`, `.slot_index`, `.id`, `.swapOptions[].id` |
| `unswap_exercise` | `block_id`, `days[].exercises[].day_index`, `.slot_index`, `.id` |

A change to any of these keys also needs a migration that redefines the functions, still reading the shape of every saved block, shipped with the writer.

Bump `SCHEDULE_VERSION` when an app that knows only the current version would draw a block wrongly or lose data: a field removed, renamed, or with a new meaning or unit, or a new field the app must understand to show the block correctly. Adding an optional field an older app can ignore is not a bump. A bump ships the reader and the writer in one release, and the reader keeps reading every older version: saved blocks and `schedule_history` stay as written. It gets a CHANGELOG line; it gets a Required action only when deployments must do something, for example deploy the frontend before the next coach run.
