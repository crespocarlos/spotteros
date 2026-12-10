# Self-hosting

You run your own copy: your database, your site, your model key. Nothing here talks to anyone else's deployment. Plan on an afternoon the first time.

## You need

| Service | For | Cost |
|---|---|---|
| [Supabase](https://supabase.com) | the database and sign-in | free tier is enough to start |
| [Netlify](https://www.netlify.com) | serving the app (static build) | free tier is enough to start |
| [Anthropic](https://console.anthropic.com) | the model that writes each plan | **you pay per call; set a spend limit first** |
| [Google Cloud](https://console.cloud.google.com) (optional) | "Sign in with Google"; the email code works without it | free |
| GitHub | the Actions that run the coach, the smoke check and the backup | free for a private repository within the monthly minutes |

**Bring your own key.** The project ships no model key and no shared account. The coach calls Anthropic with your key (`COACH_API_KEY`), and the people you invite send their training answers and notes to Anthropic through your account (the privacy notice says so). Another provider that speaks the OpenAI protocol is possible (`COACH_PROVIDER`, [coach.md](coach.md) "Other providers"), but then the privacy notice must name that provider instead. One plan per person per month is the normal load. A manual `npm run coach:run -- --user <person> --fallback-only` writes a plan with no model call, with plainer plans. The scheduled **Generate Monthly Workout** workflow has no such mode: it needs the key, and without it the run fails and opens an alert issue.

## Steps

1. **Copy the project.** Use this repository as a template (or fork it) and clone your copy. To take later changes from the template, see [Updating from the template](#updating-from-the-template).
2. **Name it.** `cp instance/spotter.config.example.json instance/spotter.config.json`, edit `brand.name` and `brand.shortName` ([instance/README.md](../instance/README.md)). Keep that file in your own repository.
3. **Supabase.** Create a project, enable the Google and Email providers, set the Email OTP length, and collect the URL, the anon key and the two database URLs. [runbooks/supabase-cutover.md](runbooks/supabase-cutover.md) lists every setting.
4. **Netlify.** Connect your repository. The build command is in `netlify.toml`; it migrates the database, then builds. Set the variables from the table in [AGENTS.md](../AGENTS.md) (`DATABASE_URL_DIRECT`, the three `VITE_*` values, `VITE_SUPPORT_EMAIL`, `VITE_OTP_LENGTH`). In `netlify.toml`, change the Supabase origin in the `connect-src` directive to yours: [runbooks/csp.md](runbooks/csp.md).
5. **GitHub.** Add the secrets `COACH_API_KEY` (your model key) and `DATABASE_URL` (the transaction pooler URL), and the variables from [runbooks/launch.md](runbooks/launch.md). Scheduled workflows stay off until you set the repository variable `ENABLE_SCHEDULED` to `true`: do it last, once a manual run of **Generate Monthly Workout** with `dry_run` works.
6. **Invite yourself.** `node scripts/admin/invite.ts create --name "Your Name"`, sign in, enter the code, finish onboarding. [runbooks/launch.md](runbooks/launch.md) has the full first-time checklist, including the backup and the restore drill.

## Updating from the template

```bash
npm run upstream:link              # once: adds the git remote "upstream" (the template's GitHub address, or pass your own)
npm run upgrade                    # fetches and previews: new commits, new migrations; changes nothing
npm run upgrade -- --apply         # merges upstream/main (a merge commit; on a conflict it lists the files and how to abort)
npm ci && npm run doctor && npm test    # then push; your build applies any new migrations before the frontend deploys
```

- Your `instance/spotter.config.json` is not part of the template, so it never conflicts. Everything else you changed can.
- **A repository made with "Use this template"** (or from a history-free copy) shares no history with the template, so a plain merge would conflict on every file. Run `npm run upgrade -- --bridge` once, right after you create it: it lists how many files differ from the template and, with `--yes`, records the template's current `main` as merged and keeps every file of yours. Anything the template has and you lack at that moment is never merged later, and a later template edit to a file you removed conflicts, so bridge early and on the branch you deploy from. Never bridge a second time: if `upgrade` says there is no shared history after you bridged, the template rewrote its history; read `git log upstream/main` and merge by hand. A fork of the template shares history and needs no bridge.
- `upstream` is code you will run with your secrets (`npm ci`, your CI, your production build). Link only a template you trust; the preview lists any changed `package.json`, workflow, `netlify.toml` or hook file, and you should read those diffs before `--apply`. The tool follows the template's `main` branch and refuses a shallow clone.
- The routine for keeping a deployment in step (what goes to the template first, what stays in `instance/`, how to check an update before merging) is [maintaining-a-downstream.md](maintaining-a-downstream.md).
- A migration is never edited after it is applied. If the preview warns that the template changed a migration you already have, read the diff before you merge.
- `npm run doctor` lists what is missing in your setup (variables, the instance config, the template remote). It prints names, never values.

## You are the operator

- The privacy notice and the terms text in `frontend/src/content/privacy.ts` are a **draft template**, not legal advice. Review every sentence against how you run it ([privacy-review.md](privacy-review.md)) before you invite anyone, and bump `TERMS_VERSION` when you change it.
- Your database URL, service keys and Anthropic key never go in the repository or in a `VITE_*` variable: those reach the browser.
- Security reports about the template go to this repository's private reporting ([SECURITY.md](../SECURITY.md)); problems in your own deployment are yours to fix ([runbooks/security.md](runbooks/security.md)).
