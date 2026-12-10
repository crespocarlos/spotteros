# Secret rotation

Rotate on a schedule (once a year) and **immediately** if a value was pasted somewhere it should not be, a laptop was lost, or someone who had access left. A secret that was in a commit is leaked even after the commit is removed: rotate it.

| Secret | Where it lives | How to rotate | What to check afterwards |
|---|---|---|---|
| `COACH_API_KEY` | GitHub secret; the local `.env` | The provider's console (Anthropic Console, API keys, for Anthropic): create a new key (its own workspace, with the spend limit), update the GitHub secret and `.env`, then delete the old key | Actions, Generate Monthly Workout, Run workflow with `dry_run` ticked (it calls the model once per due person; nobody due makes no call) |
| Supabase database password (`DATABASE_URL`, `DATABASE_URL_DIRECT`, `BACKUP_DATABASE_URL`) | GitHub secrets (`DATABASE_URL`, `BACKUP_DATABASE_URL`, and `DATABASE_URL_DIRECT` in the `production` environment); Netlify (`DATABASE_URL_DIRECT`); the local `.env` | Supabase, Project Settings, Database, reset the password, then paste the new connection strings in **every** place in the first column | the next Netlify build passes its migrate step (or run **Migrate Database**); **Backup Database** and **Generate Monthly Workout** (dry run) pass |
| `DATABASE_CA` | the same places | the CA changes rarely: download the new certificate from Project Settings, Database, SSL | the same runs; without it the connection still works with the certificate unchecked |
| Supabase anon key | Netlify (`VITE_SUPABASE_ANON_KEY`), GitHub secret (`VITE_SUPABASE_ANON_KEY`) | public by design, so rotate only when the project's keys are rotated: Project Settings, API Keys; rebuild the site | **Smoke Check**; sign in on a phone |
| Supabase JWT signing key | Supabase | Project Settings, JWT Keys: rotate the key; everyone is signed out and signs in again | sign in; **Smoke Check** (the JWKS lists the new key) |
| Google OAuth client | Supabase (Authentication, Providers, Google); Netlify `VITE_GOOGLE_CLIENT_ID` | Google Cloud Console, Credentials: create a new client secret; the client ID stays | Google sign-in on a phone |
| Email provider (SMTP) | Supabase, Authentication, Emails, SMTP | new API key at the provider, paste it, then delete the old one | request an email code |
| Backup `age` key | the owner's password manager and offline copy | make a new key pair (`age-keygen`), set the new `BACKUP_AGE_PUBLIC_KEY`, run **Backup Database**, restore that one once. **Keep the old private key** until the last backup encrypted to it has expired (30 days) or you have no need of it | the restore drill in [restore.md](restore.md) |
| `GITHUB_TOKEN` | automatic | nothing to do | |
| A GitHub personal access token you used for dispatches | your account | revoke and create a new one with the least scope | the `gh api .../dispatches` call |

**Order when the database password changes:** change it in Supabase last, after you have the new strings ready in every place, then paste them in quickly; builds started in between fail at the migrate step and can be re-run. A leaked password is rotated first, tidied up after.
**After a rotation** write the date in your own notes; nothing in the repository records it.
