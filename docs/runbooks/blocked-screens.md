# What each blocked screen means

Every screen below has one next step for the person and, where it says so, one for you.

| The person sees | What happened | What the person does | What you do |
|---|---|---|---|
| "This email address isn't on the list" / "Cebola Fit is invite-only" (**NotEnrolled**) | they signed in with an address that has no `allowed_users` row | enter an invite code under "Have an invite code?", or sign in with the address you invited | [onboarding-a-friend.md](onboarding-a-friend.md); check the address you invited, it may be a different one |
| "Your email address has not been confirmed yet" (**EmailNotVerified**) | the sign-in provider says the address is not confirmed, so nothing was bound | follow the confirmation email, or sign out and use an email code | nothing; Supabase "Confirm email" is on on purpose |
| "This email is already linked to a different sign-in method" (**AccountConflict**) | the address already moved to another sign-in account once | sign out, sign in the way they did the first time (Google or email code) | if they truly cannot: `node scripts/admin/release.ts <id|id-prefix|email>` (dry run, then `--yes`); the next sign-in binds the new account |
| "This account has been deactivated" (**Removed**) | `removed_at` is set | write to you | [removal.md](removal.md) |
| "Can't reach the server" (**ConnectionError**) | the request never got an answer: offline, or Supabase is down | Retry | if everyone has it, check the Supabase status page and the dashboard (a free project pauses when idle) |
| "Sign-in is unavailable" (**AuthUnavailable**) | the sign-in service answered 5xx; the session is kept | Retry in a moment | the same |
| "Your preferences did not load" (**PreferencesError**) | the profile read failed | Retry | the same |
| "Your block isn't ready yet" (**ScheduleError, not ready**) | they are onboarded and the daily run has not built their first block | Check again later; the first block arrives within a day | run `coach:run --user <person>` for them; see [model-down.md](model-down.md) |
| "Couldn't load your block" (**ScheduleError, load failed**) | the plan read failed | Retry | the same as "can't reach" |
| "Your current block has no workouts" (**ScheduleError, empty**) | the saved schedule has no days | Reload, then write to you | `npm run coach:run -- --user <person>` replaces it; find out how it was empty |
| The waiting screen ("We're building your first block") (**PreferencesHolding**) | the profile is saved, no block yet; it checks with back-off and says how long it usually takes | wait, edit their answers, or sign out | the same as "isn't ready"; the "error" and "taking longer" versions mean the check could not reach the server for a long time or the block is late: run it for them |
| The privacy-notice card (**TermsGate**) | they have not accepted this version of the notice | read and continue | nothing; it appears once per `TERMS_VERSION` |
| "Something went wrong" with Reload (**Crash**, the error boundary) | the app itself threw | Reload; write to you if it repeats | [errors.md](errors.md) |
| "This part could not be loaded" with Try again or Reload | a code chunk could not be fetched: offline, or a stale build after a deploy | Reload | nothing |

Screens with the `Email support` link use the address in `VITE_SUPPORT_EMAIL` (set in Netlify); without it the link is left out. The screens are `frontend/src/screens/*` and `frontend/src/ui/StatusScreen.tsx`; the routing between them is the ladder in `frontend/src/App.tsx`.
