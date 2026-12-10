# Secret rotation

Rotate once a year, and **immediately** when a value was pasted somewhere it should not be, a laptop was lost, or someone with access left. A secret that was in a commit is leaked even after the commit is removed: rotate it.

| Secret | Where it lives | How to rotate | Check afterwards |
|---|---|---|---|
| `COACH_API_KEY` | GitHub secret; local `.env` | Your model provider's console (Anthropic: Console, API keys): create a new key (own workspace, with the spend limit), update the GitHub secret and `.env`, delete the old key. | Actions, Generate Monthly Workout, Run workflow with `dry_run` ticked. It calls the model once per due person; nobody due, no call. |
| Supabase database password (`DATABASE_URL`, `DATABASE_URL_DIRECT`, `BACKUP_DATABASE_URL`) | GitHub secrets (`DATABASE_URL`, `BACKUP_DATABASE_URL`, and `DATABASE_URL_DIRECT` in the `production` environment); Netlify (`DATABASE_URL_DIRECT`); local `.env` | Supabase, Project Settings, Database, reset the password. Paste the new connection strings in **every** place in the previous column. | The next Netlify build passes its migrate step (or run **Migrate Database**). **Backup Database** and **Generate Monthly Workout** (dry run) pass. |
| `DATABASE_CA` | the same places | The CA changes rarely. Download the new certificate from Project Settings, Database, SSL. | The same runs. Without it the connection still works with the certificate unchecked. |
| Supabase anon key | Netlify and GitHub secret, both `VITE_SUPABASE_ANON_KEY` | Public by design: rotate only when the project's keys are rotated (Project Settings, API Keys). Rebuild the site. | **Smoke Check**; sign in on a phone. |
| Supabase JWT signing key | Supabase | Project Settings, JWT Keys: rotate the key. Everyone is signed out and signs in again. | Sign in. **Smoke Check** (the JWKS lists the new key). |
| Google OAuth client | Supabase (Authentication, Providers, Google); Netlify `VITE_GOOGLE_CLIENT_ID` | Google Cloud Console, Credentials: create a new client secret. The client ID stays. | Google sign-in on a phone. |
| Email provider (SMTP) | Supabase, Authentication, Emails, SMTP | New API key at the provider, paste it, delete the old one. | Request an email code. |
| Backup `age` key | the owner's password manager and offline copy | Make a new key pair (`age-keygen`), set the new `BACKUP_AGE_PUBLIC_KEY`, run **Backup Database**, restore that one once. **Keep the old private key** until the last backup encrypted to it has expired (30 days) or you no longer need it. | The restore drill in [restore.md](restore.md). |
| `GITHUB_TOKEN` | automatic | Nothing to do. | |
| A GitHub personal access token used for dispatches | your account | Revoke it and create a new one with the least scope. | The `gh api .../dispatches` call. |

**Database password order:** have the new strings ready for every place, change the password in Supabase last, then paste them in quickly. Builds started in between fail at the migrate step and can be re-run. A leaked password is rotated first and tidied up after.

After a rotation, write the date in your own notes. Nothing in the repository records it.
