# Secret rotation

Rotate once a year, and **immediately** when a value was pasted somewhere it should not be, a laptop was lost, or someone with access left. A secret that was in a commit is leaked even after the commit is removed. Where each secret lives: [security.md](security.md).

| Secret | How to rotate | Check afterwards |
|---|---|---|
| `COACH_API_KEY` | Your model provider's console: create a new key (own workspace, with the spend limit), update the GitHub secret and `.env.production`, delete the old key. | Actions, Generate Training Blocks with `dry_run` ticked. |
| Supabase database password (`DATABASE_URL`, `DATABASE_URL_DIRECT`, `BACKUP_DATABASE_URL`) | Project Settings, Database, reset the password. Paste the new strings in **every** place: GitHub secrets, the `production` environment, the `backup` environment, Netlify, `.env.production`. | The next Netlify build passes its migrate step (or run **Migrate Database**). **Backup Database** and **Generate Training Blocks** (dry run) pass. |
| `DATABASE_CA` (optional) | Public, not secret. The Supabase root is bundled as `lib/db/supabase-root-2021-ca.pem` and expires on the date in its header: replace the file before then (yearly review in [releases.md](releases.md)). `DATABASE_CA`, when set, overrides it: download the new certificate from Project Settings, Database, SSL, and paste it in the same places. | The same runs. A wrong or expired CA fails the connection with a certificate error; there is no unchecked fallback (`DATABASE_TLS=no-verify` only for a non-Supabase host). |
| Supabase anon key (`VITE_SUPABASE_ANON_KEY`, Netlify and GitHub) | Public by design: rotate only when the project's keys are rotated (Project Settings, API Keys). Rebuild the site. | **Smoke Check**; sign in on a phone. |
| Supabase JWT signing key | Project Settings, JWT Keys: rotate. Everyone is signed out. | Sign in. **Smoke Check** (the JWKS lists the new key). |
| Google OAuth client | Google Cloud Console, Credentials: new client secret (the ID stays). Update it in Supabase, Authentication, Providers, Google. | Google sign-in on a phone. |
| Email provider (SMTP) | New API key at the provider, paste it in Supabase, Authentication, Emails, SMTP, delete the old one. | Request an email code. |
| Backup `age` key | Make a new key pair (`age-keygen`), set the new `BACKUP_AGE_PUBLIC_KEY`, run **Backup Database**, restore that one once. **Keep the old private key** until the last backup encrypted to it has expired (30 days by default, `BACKUP_RETENTION_DAYS`). | The restore drill ([restore.md](restore.md)). |
| A GitHub personal access token | Revoke it and create a new one with the least scope. | The call that used it. |

**Database password order:** have the new strings ready for every place, change the password in Supabase last, then paste them in quickly. Builds started in between fail at the migrate step and can be re-run. A leaked password is rotated first and tidied up after.

Write the date in your own notes; nothing in the repository records it.
