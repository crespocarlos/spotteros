# The smoke check

`scripts/smoke.ts` asks the **live** Supabase project, with only its public URL and anon key, two questions. It reads and writes nothing.

1. Does the Data API refuse `anon`? It sends a GET on every table and a POST on every function a person may call (`enrollment` included). Each POST carries a body naming the function's real parameters (`RPC_ARGS` in the script), because PostgREST finds a function by them.
   - 401, 403 or a body with code 42501 is a refusal.
   - **404 is not.** For a function it means PGRST202, "nothing matches", which a leaked grant called with wrong arguments would also answer. For a table of the contract it means the table is missing from the schema cache. A table nobody is meant to reach, such as `_migrations`, may answer 404.
   - Anything else is a failure.
2. Does the JWKS (`/auth/v1/.well-known/jwks.json`) list a key?

```bash
VITE_SUPABASE_URL=https://<ref>.supabase.co VITE_SUPABASE_ANON_KEY=<anon key> node scripts/smoke.ts
```

It refuses to run without both variables and never reads the repository `.env`. The table list comes from the migrations (a test keeps it equal to a freshly migrated database). The function list comes from `EXPECTED` in `db/tests/inventory-lib.ts`.

## Schedule

`smoke.yml` runs daily at 06:15 UTC and by hand. It needs the repository secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the values Netlify builds with). A failure opens one issue labelled `smoke`; the next green run closes it.

It also accepts a `repository_dispatch` of type `deploy`, but nothing sends one (a Netlify deploy hook cannot set GitHub's authorization header). A leak shipped in the morning therefore shows the next morning: run it by hand after every deploy that touched the database.

The `backup-check` job in the same file runs Mondays and opens an issue when the newest backup artifact is over 10 days old.

## When it fails

- **`no function <name> matched the arguments (HTTP 404, PGRST202)`**: the function is gone, renamed, or its parameters changed. Update `RPC_ARGS` in `scripts/smoke.ts`. A test compares it with the migrated catalog, so `npm run test:scripts` already says so.
- **`<table> is missing from the schema cache`**: a migration did not run, or PostgREST has not reloaded. In the Supabase dashboard, API settings, reload the schema, or run `notify pgrst, 'reload schema'`.
- **`anon got HTTP 200` on a table or function**: a grant or policy leaked. Treat it as an incident.
  1. In the Supabase SQL editor, run `revoke all on table public.<table> from anon;` (or `revoke execute on function ... from anon, public;`).
  2. Find the migration that did it and fix it forward.
  3. Run `npm run test:db`; the inventory test names it.
  4. Check the Supabase logs for who read it.
- **`no answer`** or 5xx: Supabase is down or paused (a free project pauses after inactivity), or the URL secret is wrong. Open the dashboard. This is not a leak.
- **The JWKS has no key**: Supabase signs with the legacy shared secret. Sign-in still works. The check exists because the project is expected to use asymmetric keys (Project Settings, JWT Keys). Decide whether to migrate the keys or relax the check, and write the decision here.
