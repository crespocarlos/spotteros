# The smoke check

`scripts/smoke.ts` asks the live Supabase project, with only its public URL and anon key, whether the Data API refuses `anon` on every table and on every function except `reserve_invite`, which anon may call before sign-up (401, 403 or code 42501; **404 is not a refusal**, a leaked grant called with wrong arguments also answers it), and whether the JWKS lists a key. It reads and writes nothing, and never reads `.env`.

```bash
VITE_SUPABASE_URL=https://<ref>.supabase.co VITE_SUPABASE_ANON_KEY=<anon key> node scripts/smoke.ts
```

## Schedule

`smoke.yml` runs daily and by hand. A failure opens one issue labelled `smoke`; the next green run closes it. Nothing runs it after a deploy: run it by hand after one that touched the database. Schedule and secrets: [README.md](README.md).

## When it fails

- **`no function <name> matched the arguments (HTTP 404, PGRST202)`**: the function is gone, renamed, or its parameters changed. Update `RPC_ARGS` in `scripts/smoke.ts`; `npm run test:scripts` compares it with the migrated catalog.
- **`<table> is missing from the schema cache`**: a migration did not run, or PostgREST has not reloaded. Reload the schema in the dashboard's API settings, or run `notify pgrst, 'reload schema'`.
- **`anon got HTTP 200`** on a table or function: a grant or policy leaked. Incident:
  1. In the SQL editor, run `revoke all on table public.<table> from anon;` (or `revoke execute on function ... from anon, public;`).
  2. Find the migration that did it and fix it forward.
  3. Run `npm run test:db`; the inventory test names it.
  4. Check the Supabase logs for who read it.
- **`no answer`** or 5xx: Supabase is down or paused (a free project pauses when idle), or the URL secret is wrong. Not a leak.
- **The JWKS has no key**: Supabase signs with the legacy shared secret. Sign-in still works. Expected: asymmetric keys (Project Settings, JWT Keys). Decide whether to migrate or relax the check, and write the decision here.
