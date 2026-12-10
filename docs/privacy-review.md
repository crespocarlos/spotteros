# Privacy notice: review before it is final

`frontend/src/content/privacy.ts` holds the text the app shows at `#/privacy` (before and after sign-in) and the terms gate asks people to accept. It is a **draft written from what the code does**; the owner must read every sentence, because it is a promise to friends. Nothing here is legal advice.

When the text changes in a way people must see again, change `TERMS_VERSION` in `frontend/src/constants/copy.ts`: everyone is asked again on their next visit (the version they accepted is `allowed_users.terms_version`, set by `accept_terms`).

## What to confirm

- [ ] **Who runs it and where to write.** The contact is `VITE_SUPPORT_EMAIL` at build time (the page shows "Ask the person who invited you" while it is unset). Set it in Netlify before telling anyone the notice is final.
- [ ] **Supabase region.** The text says Supabase hosts the database and sign-in but not where. Check the project region (Project Settings, General) and add it if it matters to your friends (EU or US).
- [ ] **Anthropic receives:** the profile answers (experience, goal, days, equipment, injuries and the free-text notes), the facts about recent workouts, and the session notes. It does **not** receive the name or email (`coach/model/prompt.ts` builds the message; re-read it if the prompt changes). Check Anthropic's current data-retention terms for the API key's organisation and add a sentence if you want to state them.
- [ ] **Retention sentence.** The notice and the delete sheet both say, from one constant (`DELETION_RETENTION` in `constants/copy.ts`; a test keeps this line equal to it): Supabase keeps its own backups of the database, and the owner keeps an encrypted weekly backup for 30 days; copies of deleted data may remain there for a limited time set by Supabase's plan and, in the owner's backup, for up to 30 days. Check what your Supabase plan really keeps (Project Settings, Database, Backups) and that the sentence is still true. The owner's own weekly backup job exists (`backup.yml`, kept 30 days) and the sentence now names it, but its restore drill has **not** been exercised: see the pending item below.
- [ ] **Sign-in email provider.** If the project uses custom SMTP (Authentication, Emails, SMTP settings), set `MAIL_PROVIDER` in `constants/copy.ts` to the provider's name: the notice then adds "The sign-in email is sent through <provider>." under "Who else handles it". Empty means the built-in Supabase mailer.
- [ ] **Google.** The text says Google is contacted when the sign-in screen opens, to draw the Google button, whichever way the person signs in (`googleSignIn.ts` loads the script on that screen). Re-check it if that screen changes.
- [ ] **Netlify** logs: the text says it "sees technical details of each request, such as your IP address". Check the site's log retention in Netlify.
- [ ] **No analytics or advertising**: true today (no tracking code). Keep it true or change the text.
- [ ] **YouTube**: the no-cookie embed is contacted only after a tap on play (`GuidanceSheet`). Confirm it still holds after any change to that screen.
- [ ] **Children and age**: the app is invite-only for adults you know; the notice does not mention age. Add a line if that is wrong.
- [ ] **Medical disclaimer**: wording is the same as the sign-in and onboarding line (`DISCLAIMER`) plus the line beside every coach note (`COACH_DISCLAIMER`). Have it read by someone who would know.
- [ ] **Export and delete**: the text promises both in Settings. Run both once on a throwaway account (docs/runbooks/security.md) before the notice is final, including the export from the installed app on iOS and on Android (the share sheet or the text box must give you the file).
- [ ] **Terms gate for existing friends.** Everyone who was using the app before the notice existed sees one card ("We added a privacy notice and a health disclaimer. Please read and continue.") once, after any workout in progress ends. Someone who accepted an older version sees "We updated the privacy notice. Please read and continue." instead.

## Pending item: the restore drill (the owner's call)

The sentence now names the owner's 30-day weekly backup because the job exists (`backup.yml`), but nobody has restored one yet, so the claim "an encrypted weekly backup" is only as good as the first drill. Before inviting friends, run the drill ([runbooks/restore.md](runbooks/restore.md)) and the first backup. Then:

1. Check what your Supabase plan really keeps (Project Settings, Database, Backups) and that the sentence is still true.
2. If the plan keeps backups for a known number of days, say it: change `DELETION_RETENTION` in `frontend/src/constants/copy.ts`, the checklist line above and the test expectation together (`copyDocs.test.ts` keeps the three equal, and `termsText.test.tsx` will ask for a `TERMS_VERSION` bump).
3. Write the date of the drill and any change here. Drill done: not yet.

## Added with the error reports (Group 8)

- [ ] **Error reports.** The notice says the app may send a short error report (the screen, the kind of error, the app version, never anything typed), at most 20 different errors a day, kept with the account for up to 90 days (`report_error` deletes that person's older rows on each call) and removed when it is deleted. "Never anything typed" is enforced in `errorReport.ts` (the global handlers keep only the error name and 80 characters with numbers and quoted strings blanked) and the route is allow-listed in SQL. It is true of `report_error()` (migration `011`) and `frontend/src/errorReport.ts`; re-read both if either changes. The notice version moved to `2026-12` for this reason (everyone sees the card once more).
- [ ] **Time zone.** The phone's time zone name (for example `Europe/Lisbon`) is stored with the profile so a block starts on the right day. The notice's list of what is stored does not name it; add "your time zone" to the profile line if you want it listed.
