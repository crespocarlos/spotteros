# Privacy notice: review before it is final

`frontend/src/i18n/en/account.ts` holds the text at `#/privacy` (its privacy notice section) and the text the terms gate asks people to accept (its terms gate section) ([i18n.md](i18n.md) for a build in another language). It is a draft written from what the code does. The owner reads every sentence, because it is a promise to friends. Not legal advice.

The facts about your deployment are configuration, not text to edit: who runs the app, the model company, the host, the database company, the mail provider and your backups come from the `operator` object of `instance/spotter.config.json` ([instance/README.md](../instance/README.md)). Every other sentence is the template's wording in `account.ts`; changing one is an edit to a tracked file ([customization-surface.md](customization-surface.md)).

People are asked to accept again, on their next visit, when the version of the build differs from the one they accepted. The version is the template's month (`TEMPLATE_TERMS_VERSION` in `frontend/src/constants/copy.ts`, moved for a change to the wording) and, when an operator fact the notice prints differs from the template's, a fingerprint of those facts. Nothing is set by hand: deploying a changed fact asks everyone.

## What to confirm

- [ ] Contact. `VITE_SUPPORT_EMAIL` at build time; while unset the page says "Ask the person who invited you". Set it in Netlify before calling the notice final.
- [ ] Supabase region. The text does not name it. Check Project Settings, General, and add it if it matters to your friends.
- [ ] Who runs it. The first sentence says the app is "a small, invite-only training app run by one person for friends". Set `operator.description` if that is not you.
- [ ] Model company. The notice names `operator.model.company` (Anthropic by default) as the company that receives the profile answers (experience, goal, days, equipment, injuries, free-text notes), recent workout facts and session notes. Not the name or email (`coach/model/prompt.ts` builds the message; re-read it if the prompt changes). It must be the company `COACH_PROVIDER` sends to: `npm run doctor` fails when the provider is not `anthropic` and the notice still names Anthropic (`operator.model.company`). Check that company's current data-retention terms for the API key's organisation.
- [ ] Retention sentence. The notice and the delete sheet say one sentence, built from `operator.database` and `operator.backups` (`deletionRetention` in `frontend/src/i18n/en/account.ts`). By default it says the database company keeps its own backups and the owner keeps an encrypted weekly backup for 30 days. If you do not run `backup.yml`, set `operator.backups.enabled` to `false`: the sentence then promises no backup of yours. If you keep copies for another number of days, set `operator.backups.retentionDays` and the repository variable `BACKUP_RETENTION_DAYS` to that number (`npm run doctor` compares them). Check what your Supabase plan keeps (Project Settings, Database, Backups).
- [ ] Sign-in email provider. With custom SMTP, set `operator.mailProvider` to its name. Empty means the built-in Supabase mailer.
- [ ] Google. With `VITE_GOOGLE_CLIENT_ID` set, the text says Google is contacted when the sign-in screen opens, to draw the button (`googleSignIn.ts`); without it, Google sign-in is off and the notice leaves Google out. Re-check if that screen changes.
- [ ] Netlify logs. The text says Netlify sees technical details of each request, such as the IP address. Check the site's log retention.
- [ ] No analytics or advertising. True today. Keep it true or change the text.
- [ ] YouTube. The no-cookie embed is contacted only after a tap on play (`GuidanceSheet`).
- [ ] Age. The app is invite-only for adults you know and the notice does not mention age. Add a line if that is wrong.
- [ ] Medical disclaimer. Same wording as the sign-in and onboarding line (`disclaimer` in `i18n/en/session.ts`) plus the line beside every coach note (`coachDisclaimer`). Have someone who would know read it.
- [ ] Health question. The terms screen asks one yes/no question (`screeningQuestion` in `i18n/en/account.ts`); a "yes" shows `screeningAdvice` and needs the "I understand" tick (`screeningAck`) before Continue. It never blocks. The answer is never stored or sent, and the notice says so; only the accepted version is kept. Have someone who would know read the question too.
- [ ] Export and delete. Run both on a throwaway account ([runbooks/security.md](runbooks/security.md)), including the export from the installed app on iOS and Android.
- [ ] Terms gate. People who used the app before the notice see one card once, after any workout in progress ends. Someone who accepted an older version sees "We updated the privacy notice. Please read and continue."
- [ ] Error reports. The notice says the app may send a short report (screen, kind of error, app version, never anything typed), at most 20 different errors a day, kept up to 90 days and removed with the account. True of `report_error()` and `frontend/src/errorReport.ts`; re-read both if either changes.
- [ ] Time zone. The phone's time zone name is stored with the profile. The notice's list does not name it; add "your time zone" if you want it listed.
- [ ] New block requests. "Ask for a new block" stores when the person asked and an optional reason code (too hard, too easy, wrong equipment, other; never free text) on the profile row, then on the block that answers it, and the next coach run sends the model one line saying the person asked and why. Each block also stores a summary of what it was built from (profile answers without injuries or notes, rounded adherence and effort, model or standard planner) in the schedule, shown on Plan. All of it is exported and deleted with the account. The notice's list of what the model company receives does not name the request; add it if you want it listed (a wording change asks everyone to accept again).

## Translations

**DRAFT: the Brazilian Portuguese notice (the privacy notice and terms gate sections of `frontend/src/i18n/pt-BR/account.ts`, `disclaimer` in `pt-BR/session.ts` and `coachDisclaimer` in `pt-BR/app.ts`) is a faithful translation of the English one, not reviewed by a lawyer.** A deployment with `"language": "pt-BR"` shows it, and people accept it, in place of the English text. Before launch, the operator has it reviewed legally for the people it serves (in Brazil, against the LGPD), then works through the list above in Portuguese: the operator facts are the same configuration, printed inside the translated sentences. `npm run doctor` prints an `info` line as a reminder whenever `language` is not `en`.

- [ ] The pt-BR notice and terms gate reviewed by someone qualified, every sentence. A change made after review is an edit to the tracked file and needs a `TEMPLATE_TERMS_VERSION` bump, as in English.

## Pending item: the restore drill

With `operator.backups.enabled` left at `true`, the retention sentence names the owner's weekly backup (`backup.yml`), but no backup has been restored yet. Before inviting friends, run the first backup and the drill ([runbooks/restore.md](runbooks/restore.md)), or set `operator.backups.enabled` to `false`. Then:

1. Check what your Supabase plan keeps and that the sentence is still true.
2. The sentence gives no number of days for Supabase's own backups. Saying one is a change to the template's wording (`deletionRetention`), not a config key.
3. Record the drill date here. Drill done: not yet.
