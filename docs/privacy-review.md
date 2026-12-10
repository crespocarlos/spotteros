# Privacy notice: review before it is final

`frontend/src/content/privacy.ts` holds the text at `#/privacy` and the text the terms gate asks people to accept. It is a draft written from what the code does. The owner reads every sentence, because it is a promise to friends. Not legal advice.

When a change must be seen again, bump `TERMS_VERSION` in `frontend/src/constants/copy.ts`. Everyone is asked on their next visit.

## What to confirm

- [ ] Contact. `VITE_SUPPORT_EMAIL` at build time; while unset the page says "Ask the person who invited you". Set it in Netlify before calling the notice final.
- [ ] Supabase region. The text does not name it. Check Project Settings, General, and add it if it matters to your friends.
- [ ] Anthropic receives the profile answers (experience, goal, days, equipment, injuries, free-text notes), recent workout facts and session notes. Not the name or email (`coach/model/prompt.ts` builds the message; re-read it if the prompt changes). Check Anthropic's current data-retention terms for the API key's organisation.
- [ ] Retention sentence. The notice and the delete sheet say, from one constant (`DELETION_RETENTION` in `constants/copy.ts`; a test keeps this line equal to it): Supabase keeps its own backups of the database, and the owner keeps an encrypted weekly backup for 30 days; copies of deleted data may remain there for a limited time set by Supabase's plan and, in the owner's backup, for up to 30 days. Check what your Supabase plan keeps (Project Settings, Database, Backups).
- [ ] Sign-in email provider. With custom SMTP, set `MAIL_PROVIDER` in `constants/copy.ts` to its name. Empty means the built-in Supabase mailer.
- [ ] Google. The text says Google is contacted when the sign-in screen opens, to draw the button (`googleSignIn.ts`). Re-check if that screen changes.
- [ ] Netlify logs. The text says Netlify sees technical details of each request, such as the IP address. Check the site's log retention.
- [ ] No analytics or advertising. True today. Keep it true or change the text.
- [ ] YouTube. The no-cookie embed is contacted only after a tap on play (`GuidanceSheet`).
- [ ] Age. The app is invite-only for adults you know and the notice does not mention age. Add a line if that is wrong.
- [ ] Medical disclaimer. Same wording as the sign-in and onboarding line (`DISCLAIMER`) plus the line beside every coach note (`COACH_DISCLAIMER`). Have someone who would know read it.
- [ ] Export and delete. Run both on a throwaway account ([runbooks/security.md](runbooks/security.md)), including the export from the installed app on iOS and Android.
- [ ] Terms gate. People who used the app before the notice see one card once, after any workout in progress ends. Someone who accepted an older version sees "We updated the privacy notice. Please read and continue."
- [ ] Error reports. The notice says the app may send a short report (screen, kind of error, app version, never anything typed), at most 20 different errors a day, kept up to 90 days and removed with the account. True of `report_error()` and `frontend/src/errorReport.ts`; re-read both if either changes.
- [ ] Time zone. The phone's time zone name is stored with the profile. The notice's list does not name it; add "your time zone" if you want it listed.

## Pending item: the restore drill

The retention sentence names the owner's 30-day weekly backup (`backup.yml`), but no backup has been restored yet. Before inviting friends, run the first backup and the drill ([runbooks/restore.md](runbooks/restore.md)). Then:

1. Check what your Supabase plan keeps and that the sentence is still true.
2. If the plan keeps backups for a known number of days, say it. Change `DELETION_RETENTION`, the checklist line above and the test expectation together (`copyDocs.test.ts` keeps them equal; `termsText.test.tsx` will ask for a `TERMS_VERSION` bump).
3. Record the drill date here. Drill done: not yet.
