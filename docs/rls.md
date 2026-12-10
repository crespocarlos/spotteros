# Row-level security and the direct client

The frontend calls Supabase directly with the signed-in person's token, and Postgres decides what that person may see and change. The Netlify functions that used to sit in between (they connected as the database owner, which bypasses RLS) are gone. Only `db/migrate.ts`, the admin scripts and the coach CLIs use the owner connection now.

Supabase serves `public` through its Data API and the anon key is public. The design is safe because of four properties, each tested by `npm run test:db` (`db/tests/`):

- RLS is on for every table.
- Policies exist only for `authenticated`.
- `anon` holds no privilege on any table, sequence or function.
- Every `SECURITY DEFINER` function fixes `search_path = ''` and has `EXECUTE` revoked from `public` and `anon`.

`db/tests/inventory-lib.ts` reads the catalogs (`pg_class`, `pg_policies`, `has_*_privilege`, `pg_proc.proconfig` and `proacl`). `EXPECTED` there is the contract: a migration that adds a table, grant or function without updating it fails the suite.

| Table | `authenticated` may | Policy (all `to authenticated`, `(select auth.uid())` evaluated once) |
|---|---|---|
| `sessions` | `SELECT`, `INSERT`; `UPDATE (effort)` only | own rows (`user_id = auth.uid()`) and an enrolled person; the update also needs `logged_at` within 24 hours; `workout` and `day` not empty, `effort` 1 to 5 (checks, `NOT VALID` so history is not rescanned); the server sets owner and time (`user_id` defaults to `auth.uid()`, a `BEFORE INSERT` trigger overwrites `logged_at` and clamps `duration_seconds` for the Data API roles only) |
| `session_sets` (`005`) | `SELECT`, `INSERT` | own rows and an enrolled person; the insert also needs a session of the same person; bounds are checks (weight 0 to 1000 kg, reps 0 to 100, rpe 1 to 10, set index 1 to 50), `(session_id, exercise_key, set_index)` is unique and the rows cascade with their session; a `BEFORE INSERT` trigger (Data API roles only) allows a set only while its session is under 24 hours old and at most 400 sets per session; no update, no delete |
| `schedules`, `preferences` | `SELECT` | own row and an enrolled person; writes only through `save_profile()` |
| `exercise_guidance` (`006`) | `SELECT` | an enrolled person (`is_enrolled()`); every row is the same for everybody (the how-to text of the bank); no insert, update or delete: only a migration writes it (`db/gen-guidance-migration.ts`) |
| `exercise_feedback`, `exercise_exclusions`, `schedule_swaps` (`013`) | `SELECT` | own rows of an enrolled person (`user_id = (select auth.uid()) and public.is_enrolled()`); no write grant: only the five functions below write them. `exercise_feedback` is append-only (rating -1/0/1, `reasons` a JSON array of `hurts`, `no_equipment`, `too_hard`, `too_easy`, `dont_like`, `unclear`, note at most 500 characters); `exercise_exclusions` holds one row per person and exercise id with the stored name and reason `asked` or `hurts`; `schedule_swaps` is append-only (a swap is ended, never deleted) with at most one open row per person, block, day and slot (partial unique index). `block_id` columns have no foreign key |
| `allowed_users`, `schedule_history`, `blocks`, `block_exercises`, `session_notes`, `equipment_catalog`, `_migrations`, `invites` (`008`), `invite_attempts` (`008`), `client_errors` (`011`) | nothing | none (RLS on, no grant); only the owner connection (scripts) and `SECURITY DEFINER` functions touch them |

## Functions

`authenticated` can execute these functions in `public`: `enrollment`, `save_profile`, `log_session`, `last_sets`, `accept_terms`, `export_my_data`, `delete_my_account`, `redeem_invite`, `report_error`, `set_timezone`, `rate_exercise`, `exclude_exercise`, `include_exercise`, `swap_exercise`, `unswap_exercise`, `is_admin` and the seven `admin_*` functions of `016`. Each `admin_*` function refuses a non-admin itself with `forbidden` ([admin.md](admin.md)). The inventory in `db/tests/inventory-lib.ts` is the contract.

- `enrollment()` (`004`, replaced in `005`, `007`, `013` and `015`): returns the `get-enrollment-state` body. Identity comes only from `auth.uid()`, `auth.users` and `auth.identities`.
  - On the first call of a person on the list it binds `allowed_users.user_id`, creates the empty `preferences` row and, for a row on an older id, moves `sessions, schedules, schedule_history, preferences, blocks, session_notes, session_sets, exercise_feedback, exercise_exclusions, schedule_swaps` to the new id in the same transaction. The list is inside the function; a test fails if a table with a `user_id` column is missing from it.
  - The bind needs `email_confirmed_at`, a provider of `google` or `email` and, for Google, the identity's `email_verified`. Otherwise it answers `{ error: "email_not_verified" }`.
  - A row that already moved once and is bound to another id answers `{ error: "account_conflict" }`. Nothing is written in a refused case.
- `save_profile(mode, profile)` (`003`): the caller is `auth.uid()`. It validates exactly like `parseProfile` (a test runs thousands of mutated profiles through both and compares the field errors), then writes the typed columns as `profileWrite` did. Returns `{ ok: true }` or `{ ok: false, error, fields? }` (`invalid_profile`, `not_enrolled`, `removed`, `not_found`, `invalid_mode`).
- `is_enrolled()` (`002`): used by the policies, because `authenticated` cannot read `allowed_users`.
- `log_session(payload jsonb)` (`005`, `SECURITY INVOKER`, `search_path = ''`, execute for `authenticated`): writes a session and its sets in one transaction and returns `{ id, created }`. `payload` has `client_id` (uuid, required), `workout`, `day`, and optionally `duration_seconds`, `started_at`, `block_id`, `exercise_end_at`, `exercises_done`, `sets[]` (`exercise_key`, `set_index`, `weight_kg`, `reps`, `rpe`). It is idempotent on `(user_id, client_id)`: a second call returns the first session with `created: false` and writes nothing. Any bad value raises and the session goes with it. Invoker rights keep the policies, the triggers and the 24-hour window in force.
- `last_sets(keys text[])` (`005`, `SECURITY INVOKER`, execute for `authenticated`): for each of at most 100 exercise keys, the sets of the latest session (by `logged_at`) that has any, using `distinct on` under RLS. It is a function because PostgREST returns at most 1000 rows per request.
- `accept_terms(version text)` (`007`, `SECURITY DEFINER`): records `allowed_users.terms_version` (a `YYYY-MM` string, enforced by a check), `terms_at` (the latest) and `terms_first_at` (the first) for the caller's own row. Returns `{ ok, error? }` (`invalid_version`, `not_enrolled`, `removed`, `older_version` when it would lower the stored version, as values). `enrollment()` was replaced once in `007` to add `termsVersion` to its state body when one was accepted (absent before, so older answers are unchanged).
- `export_my_data()` (`009`, `SECURITY DEFINER`): one jsonb document with the account row (`id`, not the `slug` dropped in `015`) and, per table that has a `user_id` column (read from the catalog), the caller's rows, plus the `block_exercises` of their blocks. It also lists the redeemed invite (name and date only).
- `delete_my_account()` (`009`, `SECURITY DEFINER`): deletes the caller's rows in one transaction, then the `auth.users` row inside an exception block.
  - Order: any table found later with a `user_id` first, then `block_exercises`, `session_sets`, `sessions`, `session_notes`, `blocks`, `schedule_history`, `schedules`, `preferences`, `invite_attempts`, the invite the person redeemed, `allowed_users`. A test fails when a table with a `user_id` column is missing from this order.
  - Returns `{ ok, auth_deleted, auth_error?, deleted }`. `auth_deleted: false` means the data is gone but Supabase refused the owner the auth delete (`auth_error` has the SQL state and message). `scripts/admin/purge.ts` retries it, and the dashboard is the real fallback. That the owner can delete from `auth.users` is an assumption to verify on the real project ([runbooks/security.md](runbooks/security.md)).
- `is_admin()`, `admin_people()`, `admin_invites()`, `admin_create_invite(invitee, days)`, `admin_revoke_invite(invite_id)`, `admin_errors(days)`, `admin_activity()`, `admin_remove_person(person, dry_run)` (`016`, `SECURITY DEFINER`, `search_path = ''`): the in-app admin.
  - Every `admin_*` starts with the internal `require_admin()` (no grant), which raises 42501 `forbidden` for anyone who is not an enrolled, not removed admin.
  - Only `scripts/admin/admin.ts` sets `allowed_users.is_admin` (no policy, no grant, no function writes it).
  - No email is returned. A created invite's code is returned once and only its hash is stored (20 an hour per admin).
  - `admin_remove_person` is a dry run by default, sets `removed_at`, and refuses admins.
  - Every change is logged in `admin_actions` (RLS on, no grant). Its column is `admin_id`, not `user_id`, so `delete_my_account()` does not sweep it.
- `redeem_invite(code text)` (`008`, `SECURITY DEFINER`): consumes a hashed (sha256), expiring, one-use code with one `update ... where used_at is null and revoked_at is null and expires_at > now returning`. It creates the caller's `allowed_users` row (bound, from the confirmed, trimmed, lower-case address and the name; the row gets a random `id`; the reply is `{ ok, name }`, no slug since `015`) and the empty `preferences` row.
  - Errors are values, so a failed attempt is counted in `invite_attempts`: `invalid_code`, `too_many_attempts`, `already_enrolled`, `removed`, `email_not_verified`.
  - `too_many_attempts` means 5 failures an hour by the same sign-in account or the same normalised address (lower case, `+tag` removed, Gmail dots removed, via the internal `normalise_email`).
  - The count of failures by everyone is alert-only (a WARNING at 500 an hour, never a refusal).
  - `invite_attempts` has a `user_id` column that `enrollment()` deliberately does not move (a one-hour rate-limit log).
- `report_error(payload jsonb)` (`011`, `SECURITY DEFINER`): the only way to write `client_errors` (no grant, no policy).
  - Answers as values: `not_signed_in`, `not_enrolled`, `invalid`, `rate_limited`.
  - Keeps `route` (200), `message` (300), `stack` (1000) and `build` (64) cut to size, refuses a payload over 4096 bytes, and counts 20 reports per person in the last 24 hours under a per-person advisory lock.
  - The table has a `user_id`, so the export and delete sweeps pick it up from the catalog (tested). It is not remapped when an account moves (a short log, `NOT_REMAPPED` in `db/tests/enrollment.test.ts`).
  - Read it with `scripts/admin/errors.ts` ([runbooks/errors.md](runbooks/errors.md)).
- The exercise choice functions (`013`, `SECURITY DEFINER`, `search_path = ''`, only `auth.uid()`, execute for `authenticated` only). Each answers `{ ok, error? }` and writes nothing when it refuses. The caller must be signed in (`not_signed_in`) and enrolled (`not_enrolled`). `rate_exercise` and `exclude_exercise` also need the exercise id to be one of theirs, else `unknown_exercise`. The internal `exercise_choice_name` takes the first name it finds, in this order: a slot of their current schedule, a stored `swapOptions` entry of it, any of their `block_exercises` (named from the newest `schedule_history` that lists it, else the id), one of their exclusions (the stored name).
  - `rate_exercise(exercise_id, rating, reasons, note)` appends a feedback row (`invalid_rating`, `invalid_reasons`, `note_too_long`). The reason `hurts` also inserts an exclusion (reason `hurts`) and answers `excluded: true`.
  - `exclude_exercise(exercise_id)` and `include_exercise(exercise_id)` add or remove the caller's exclusion, idempotently. An exclusion stores the name `exercise_choice_name` found. `include_exercise` accepts any id (removing nothing is fine).
  - `swap_exercise(block_id, day_index, slot_index, exercise_id)` succeeds only when all of these hold:
    - `block_id` equals the `block_id` of the caller's `schedules.content` (`no_schedule`, `no_block` for a schedule without one, `stale_block`).
    - The slot exists in that content by its `day_index` and `slot_index` (`no_slot`).
    - The slot has stored options (`no_alternatives`) and the id is one of them (`not_an_option`).
    - The id is not excluded (`excluded`) and not already on that day, chosen or swapped in (`already_on_day`).

    It ends the slot's open swap and inserts the new one in one transaction (`from_exercise_id` is always the saved exercise). Swapping to the replacement already in place answers ok and writes nothing.
  - `unswap_exercise(block_id, day_index, slot_index)` goes back to the saved exercise. It ends the open swap (none open is fine) under the same per-person advisory lock as `swap_exercise`, and refuses with `already_on_day` when another slot of that day currently holds the slot's saved exercise.
  - `enrollment()` was re-created from its `007` body with the three tables added to the tables it moves. `export_my_data()` and `delete_my_account()` find them from the catalog.
- `set_timezone(tz text)` (`012`, `SECURITY DEFINER`): stores `preferences.timezone` for the caller after checking the name against `pg_timezone_names` (at most 64 characters). Answers `{ ok, timezone }` or `{ ok: false, error: invalid | not_found | not_signed_in }`. The column is part of the `select` on `preferences`, so the app needs no new read, and `enrollment()` and `save_profile()` do not touch it.
- Bounds (`010`): `sessions.workout` and `day` at most 200 characters, `exercise_end_at` and `exercises_done` at most 8192 bytes, `started_at` at most 40 characters (checks, `NOT VALID`). `duration_seconds` is clamped to 86400, and a person gets at most 20 sessions in 24 hours (in `sessions_before_insert`, under a per-person `pg_advisory_xact_lock`, for `anon` and `authenticated` only). A retry of an existing `client_id` is not counted, so `log_session` stays idempotent.
- Internal, executable by nobody but the owner: `validate_profile`, `jsonb_compact_bytes`, `profile_whole`, `profile_check_list`, `profile_is_blank`, `sessions_before_insert` and `session_sets_before_insert` (triggers).

`equipment_catalog` holds the equipment keys `save_profile` accepts. `data/equipment.json` is the source. After editing it, run `node db/gen-equipment-migration.ts --next` (writes the next numbered migration that syncs the table) and apply it. A test fails while the two differ.

## Tests

`makeScratchDb()` (`db/testing/scratch.ts`) always installs a stub of the Supabase pieces the migrations need (`db/testing/auth-stub.ts`): the roles `anon` and `authenticated`, `auth.uid()` and `auth.jwt()` reading `request.jwt.claims`, and the default privileges a fresh Supabase project grants. `makeScratchDb({ auth: "full" })` adds `auth.users` and `auth.identities` and so the foreign key `allowed_users.user_id` to `auth.users`. The older tests use the default, whose fixtures use ids that are not auth users.

`asUser(db, id, fn)`, `asNobody` and `asAnon` run `fn` in one transaction under `SET LOCAL ROLE` with the JWT claims set, as PostgREST does. Assert an expected failure on the whole call, because an error aborts the transaction. PGlite has a single connection, so model a race with two calls back to back.

## Rollout

1. Back up the database. Run `node db/migrate.ts` (the production build also runs it, as `npm run migrate`). From migration `005` on every migration is expand-only (see [toolchain.md](toolchain.md)). The first rollout added migrations `002` to `004`.
2. Check the Data API with the anon key: `GET <SUPABASE_URL>/rest/v1/sessions` returns an empty list or a permission error, never rows, and `POST /rest/v1/rpc/enrollment` is refused. With your own token, `GET /rest/v1/sessions` returns only your rows.
3. Before merging, confirm every enrolled person has loaded the direct-client build (the one that no longer calls `/.netlify/functions`). A phone still on the cached older app gets 404s once the functions are gone.
4. Deploy the frontend (the Netlify build).

## Rollback

Revert the frontend merge and the housekeeping PR that deleted the Netlify functions, then redeploy. With the functions gone, a cached pre-RLS client gets a 404 on `/.netlify/functions/*`, so reverting the frontend alone does not bring it back. The migrations are additive and can stay. The foreign key and the check constraints are `NOT VALID`, and the `sessions` trigger leaves the owner connection untouched.
