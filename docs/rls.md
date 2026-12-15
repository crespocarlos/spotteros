# Row-level security and the direct client

The frontend calls Supabase directly with the signed-in person's token and Postgres decides what that person may see and change. Only `db/migrate.ts`, the admin scripts and the coach CLIs use the owner connection, which bypasses RLS.

The Data API serves `public` and the anon key is public, so safety rests on these properties, each tested by `npm run test:db`:

- RLS is on for every table.
- Policies exist only for `authenticated`.
- `anon` holds no privilege on any table or sequence, and may execute one function: `reserve_invite(code, email)` (`EXPECTED.anonFunctions`). It runs on the sign-in screen before the person has an account, so it cannot require a session; see Functions.
- Every `SECURITY DEFINER` function fixes `search_path = ''` and has `EXECUTE` revoked from `public` and `anon`, except that one.
- `supabase_auth_admin`, the role Supabase Auth runs its hooks as, may execute only `hook_before_user_created(event)` (`EXPECTED.authAdminFunctions`).

`db/rls-contract.ts` reads the catalogs; its `EXPECTED`, plus a deployment's own `instance/rls-expected.json` (add-only: never a template table or function), is the contract. A migration that adds a table, grant or function without updating it fails the suite. The policies and grants themselves are in `db/migrations/` and a deployment's `instance/migrations/` ([runbooks/migrations.md](runbooks/migrations.md#your-own-migrations)).

## Access by table

| Table | `authenticated` may | Rule |
|---|---|---|
| `sessions` | `SELECT`, `INSERT`; `UPDATE (effort)` | Own rows of an enrolled person. The effort update needs `logged_at` within 24 hours. A `BEFORE INSERT` trigger (Data API roles only) sets `logged_at`, clamps `duration_seconds` and limits a person to 20 sessions in 24 hours. Past sessions from an import come only through `import_sessions()`, which marks them in `imported_from`. |
| `session_sets` | `SELECT`, `INSERT` | Own rows, and the session must be the same person's, under 24 hours old, at most 400 sets. No update or delete. |
| `schedules`, `preferences` | `SELECT` | Own row. Writes only through `save_profile()`, `set_timezone()`, `set_weight_unit()` and `request_new_block()`. |
| `exercise_guidance` | `SELECT` | Any enrolled person. Only a migration writes it (`db/gen-guidance-migration.ts`). |
| `exercise_feedback`, `exercise_exclusions`, `schedule_swaps` | `SELECT` | Own rows of an enrolled person. Written only by the exercise choice functions below. `exercise_feedback` and `schedule_swaps` are append-only. |
| every other table (`allowed_users`, `schedule_history`, `blocks`, `block_exercises`, `session_notes`, `equipment_catalog`, `invites`, `invite_attempts`, `invite_reservations`, `client_errors`, `admin_actions`, `_migrations`) | nothing | RLS on, no grant. Only the owner connection and `SECURITY DEFINER` functions touch them. |

Check constraints on length and range are `NOT VALID`, so history is not rescanned.

## Functions

The functions `authenticated` may execute are listed in `EXPECTED`. Rules that are not obvious from the SQL:

- **`enrollment()`**: identity comes only from `auth.uid()`, `auth.users` and `auth.identities`. Binding rules: [auth.md](auth.md). The tables it moves to a new id are listed inside the function; a test fails if a table with a `user_id` column is missing.
- **`save_profile(mode, profile)`**: validates exactly like `parseProfile`. A test runs thousands of mutated profiles through both and compares the field errors.
- **`is_enrolled()`**: used by the policies, because `authenticated` cannot read `allowed_users`.
- **`log_session(payload)`**: `SECURITY INVOKER`, so the policies, triggers and the 24-hour window stay in force. Idempotent on `(user_id, client_id)`: a repeat returns the first session with `created: false` and writes nothing. Any bad value raises and the session goes with it.
- **`import_sessions(payload)`**: past sessions from a Strong or Hevy CSV (Settings, Import workouts). `SECURITY DEFINER`, because the insert trigger would set every `logged_at` to now and refuse sets on a session older than 24 hours; so it applies the rules itself: rows only for `auth.uid()` of an enrolled person (a `user_id` in the payload is ignored), `logged_at`/`started_at` in the app's ISO format from 2000 to a day ahead, the table checks on every field, at most 100 sessions per call and 400 sets per session, and at most 5000 imported sessions per person (`too_many`, nothing written). Idempotent on `(user_id, client_id)` like `log_session`: the app derives the client id from the file's workout start and name, so a second import of the same file returns `existing` and writes nothing. Any bad value raises and the whole call is rolled back.
- **`remove_imported_sessions(source)`**: undoes the imports from one app (`strong` or `hevy`). `SECURITY DEFINER`, because `authenticated` holds no `DELETE` on `sessions`: it deletes only the caller's sessions with that `imported_from`, for an enrolled person; their sets go by the `on delete cascade` of `session_sets.session_id`. Sessions logged in the app and the other source's imports stay. Returns `{ ok, removed }`, or `invalid` for any other source.
- **`request_new_block(reason)`** and **`block_request_status()`**: ask for a new block from Plan ([coach.md](coach.md), "Asking for a new block"). `SECURITY DEFINER`, because the request is a column of `preferences` (read through its select policy, never writable by `authenticated`) and the budget counts `blocks` rows the app cannot read. For `auth.uid()` only. `reason` is null or a code (`too_hard`, `too_easy`, `wrong_equipment`, `other`), never free text. Errors are values: `not_signed_in`, `not_enrolled`, `removed`, `invalid`, `no_block` (no schedule yet), `already_requested` (one open at a time), `limit_reached` (2 fulfilled in 30 days); nothing is written on a refusal, and the `preferences` row is locked so two calls at once cannot both pass. The status answers `{ ok, open, requested_at, reason, left, limit }` and writes nothing. The coach's save clears the request.
- **`last_sets(keys)`**: the sets of the latest session that has any, for at most 100 keys. A function because PostgREST returns at most 1000 rows per request.
- **`accept_terms(version)`**: records the version (`YYYY-MM`, or `YYYY-MM.<8 hex>` when the deployment's notice facts differ from the template's) and refuses one of an earlier month (`older_version`). Within a month the submitted version is stored. Kept for compatibility (expand-only): the app no longer calls it.
- **`export_my_data()`**: one jsonb document of the caller's rows in every table with a `user_id` column (read from the catalog), plus the `block_exercises` of their blocks.
- **`delete_my_account()`**: deletes the caller's rows in one transaction in a fixed order, then the `auth.users` row inside an exception block. A test fails when a table with a `user_id` column is missing from the order. Returns `{ ok, auth_deleted, auth_error?, deleted }`. `auth_deleted: false` means the data is gone but the auth delete was refused; `scripts/admin/purge.ts` retries it. Not yet tried against the real Supabase project: [runbooks/security.md](runbooks/security.md).
- **`admin_*`, `is_admin()`**: see [admin.md](admin.md). `admin_actions` has `admin_id`, not `user_id`, so `delete_my_account()` does not sweep it.
- **`redeem_invite(code)`**: consumes a hashed, expiring, one-use code in one conditional update and creates the caller's `allowed_users` and `preferences` rows. Errors are values, so failures are counted in `invite_attempts`. Five failures an hour by the same account or the same normalised address (lower case, `+tag` and Gmail dots removed) give `too_many_attempts`. The global failure count only alerts (WARNING at 500 an hour). `enrollment()` deliberately does not move `invite_attempts`.
- **`reserve_invite(code, email)`**: the only function `anon` may execute. It checks the code (not used, expired or revoked) and stores the lowercased address in `invite_reservations` for one hour; it never consumes the code. It answers `{ ok }` or `{ ok: false, error }` with `invalid_code`, `too_many_attempts` or `invalid_email` (no `@`, over 320 characters). There is no per-address limit and no attempt log: a 128-bit code cannot be guessed, and a limit keyed on an address a stranger can type would let them lock that address out. It never reads or writes `invite_attempts`, so it cannot touch `redeem_invite`'s budget. An anonymous call writes only a reservation for a valid code, plus the cleanup below. At most five addresses per code in total while the invite is open, expired reservations included (`too_many_attempts` after that). What anon learns: whether a code is valid, which is useless to guess.
- **`hook_before_user_created(event)`**: the Supabase Before User Created hook, executable only by `supabase_auth_admin`. `{}` lets the account be created when `event.user.email` (lowercased) has an `allowed_users` row that is not removed, or a reservation that has not expired whose invite is still open; otherwise `{ error: { http_code: 403, message } }`. The message equals `INVITE_REQUIRED_MESSAGE` in `lib/auth/inviteOnly.ts`, which the app's error mapper recognises (a test checks both). The owner turns it on in the dashboard ([runbooks/launch.md](runbooks/launch.md)).
- **Reservation retention**: the trigger `invites_close_reservations` deletes an invite's reservations when it is used (`redeem_invite`) or revoked, and `allowed_users_drop_reservation` deletes the one for a person's address when their row is deleted (`delete_my_account`, purge). `reserve_invite` deletes, as it goes, reservations whose invite has expired. The reservations of an open invite stay until it closes, expired or not, so the cap of five holds for the invite's whole life. Both trigger functions are internal (no EXECUTE for anyone).
- **`report_error(payload)`**: the only way to write `client_errors`. Cuts fields to size, refuses over 4096 bytes, allows 20 reports per person per 24 hours under a per-person advisory lock. Read it with `scripts/admin/errors.ts` ([runbooks/errors.md](runbooks/errors.md)). Not remapped when an account moves.
- **Exercise choice functions** (`rate_exercise`, `exclude_exercise`, `include_exercise`, `swap_exercise`, `unswap_exercise`): `auth.uid()` only. Each answers `{ ok, error? }` and writes nothing on refusal. `swap_exercise` succeeds only for the current block, an existing slot, one of the slot's stored options, an id not excluded and not already on that day. Behavior and error names: [ux/exercise-options.md](ux/exercise-options.md).
- **`set_timezone(tz)`**: stores `preferences.timezone` after checking the name against `pg_timezone_names`.
- **`set_weight_unit(unit)`**: stores `preferences.weight_unit` (`kg`, the default, or `lb`) for an enrolled caller who has a `preferences` row. Errors are values: `not_signed_in`, `not_enrolled`, `invalid`, `not_found`. The app reads the column through `preferences_select_own`; no grant lets it write the table.
- Internal, executable by the owner only: `validate_profile`, `jsonb_compact_bytes`, `profile_whole`, `profile_check_list`, `profile_is_blank`, `require_admin`, `block_request_limit` (the new-block budget, one number), and the trigger functions.

`equipment_catalog` holds the equipment keys `save_profile` accepts. After editing `data/equipment.json`, run `node db/gen-equipment-migration.ts --next` and apply it. A test fails while the two differ.

## Tests

`makeScratchDb()` (`db/testing/scratch.ts`) installs a stub of the Supabase pieces the migrations need (`db/testing/auth-stub.ts`). `makeScratchDb({ auth: "full" })` adds `auth.users` and `auth.identities` and the foreign key `allowed_users.user_id`.

`asUser(db, id, fn)`, `asNobody` and `asAnon` run `fn` in one transaction under `SET LOCAL ROLE` with JWT claims, as PostgREST does. Assert an expected failure on the whole call, because an error aborts the transaction. PGlite has one connection, so model a race with two calls back to back.

## Rollout

1. Back up the database. Run `node db/migrate.ts --prod --yes` (the production build runs it too). Migrations are expand-only ([runbooks/migrations.md](runbooks/migrations.md#expand-deploy-contract)).
2. Check the Data API with the anon key: `GET <SUPABASE_URL>/rest/v1/sessions` returns an empty list or a permission error, never rows, and `POST /rest/v1/rpc/enrollment` is refused. With your own token, `GET /rest/v1/sessions` returns only your rows.
3. Deploy the frontend (the Netlify build).

Rollback: revert the frontend merge and redeploy. The migrations are additive and can stay.
