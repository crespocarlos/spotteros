# You are the controller

When you deploy this template and invite friends, you decide why and how their data is processed. Under the GDPR (and laws like it) that makes you the **data controller**, even for a free app run for a few people. The template's authors are not: they never see your deployment or its data. This page says what that means in practice. It is not legal advice; if the stakes are real for you, ask someone qualified.

## What the app holds, and where

| What | Where |
|---|---|
| Name, email, sign-in, the date each person accepted the notice | Supabase (database and auth), in the region you picked when you created the project (Project Settings, General) |
| Training profile (experience, goal, days, equipment, injuries, free-text notes), blocks, workouts, sets, effort ratings, error reports | Supabase |
| Training answers, notes and a summary of recent workouts, sent to write each block (never the name or email) | Your model provider, through your `COACH_API_KEY` (Anthropic by default, [coach.md](coach.md)) |
| Request details such as IP addresses | Netlify, which serves the app |
| The email with the sign-in code | Supabase's mailer, or your own SMTP provider |
| Your encrypted weekly backup, if you run `backup.yml` | A GitHub Actions artifact in your repository ([runbooks/restore.md](runbooks/restore.md)) |

Injuries and health notes are health data, a special category under the GDPR. The app stores what people choose to type about injuries; it does not store the answer to the health question asked before onboarding (only the accepted notice version is kept).

## What the config states for you

The privacy notice prints your deployment's facts from the `operator` object of `instance/spotter.config.json`: who runs the app, the model company, the host, the database company, the mail provider and your backups ([instance/README.md](../instance/README.md)). A changed fact asks everyone to accept the notice again. The rest of the notice is the template's draft wording; [privacy-review.md](privacy-review.md) is the checklist of every sentence to confirm.

## What you must decide and do

- **A contact address.** Set `VITE_SUPPORT_EMAIL`: the notice, the crash screen and every blocked screen point to it. Answer what arrives.
- **Retention.** Data stays until a person deletes their account, except error reports, removed after 90 days. Decide whether that is right for you, and state any other rule in the notice.
- **Backups.** Either run `backup.yml` and the restore drill, or set `operator.backups.enabled` to `false` so the notice promises no backup of yours ([privacy-review.md](privacy-review.md), "Pending item: the restore drill").
- **Access and export.** People download everything with **Export my data** in Settings (`export_my_data()`). The template has no admin export: if someone cannot sign in, you answer from the database yourself.
- **Deletion.** People delete themselves in Settings (`delete_my_account()`). When they cannot, use `scripts/admin/purge.ts` ([runbooks/people.md](runbooks/people.md)). A deleted person stays in your backups until those expire.
- **Processors and their terms.** Supabase, Netlify, your model provider and any mail provider process data for you. Read each one's data processing agreement (DPA) and data-retention terms, accept the DPA where the provider offers one, and check the model provider's retention for your API organisation.
- **Breaches.** If data leaks, you decide whom to tell and when; [runbooks/security.md](runbooks/security.md) covers rotating keys.

## What the template does not do for you

- It does not make the notice true for your deployment: you review it ([privacy-review.md](privacy-review.md)).
- It does not sign DPAs, pick a data region or answer requests by email.
- It does not check people's age, delete inactive accounts or expire old workouts.
- It gives general training guidance, not medical advice: the health question only tells someone who answers "yes" to check with a doctor first. It never blocks anyone and decides nothing.
- It does not monitor your providers or tell you when their terms change.
