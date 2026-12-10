# Blocked screens

What each blocked screen means. Every screen gives the person one next step and, where listed, you one.

| The person sees | What happened | The person does | You do |
|---|---|---|---|
| "This email address isn't on the list" / "<brand> is invite-only" (**NotEnrolled**) | They signed in with an address that has no `allowed_users` row. | Enter an invite code under "Have an invite code?", or sign in with the address you invited. | [onboarding-a-friend.md](onboarding-a-friend.md). Check the address you invited; it may differ. |
| "Your email address has not been confirmed yet" (**EmailNotVerified**) | The provider says the address is not confirmed, so nothing was bound. | Follow the confirmation email, or sign out and use an email code. | Nothing. Supabase "Confirm email" is on on purpose. |
| "This email is already linked to a different sign-in method" (**AccountConflict**) | The address already moved to another sign-in account once. | Sign out and sign in the way they did the first time (Google or email code). | If they truly cannot, run `node scripts/admin/release.ts <id\|id-prefix\|email>` (dry run, then `--yes`). The next sign-in binds the new account. |
| "This account has been deactivated" (**Removed**) | `removed_at` is set. | Write to you. | [removal.md](removal.md) |
| "Can't reach the server" (**ConnectionError**) | The request got no answer: offline, or Supabase is down. | Retry. | If everyone has it, check the Supabase status page and dashboard (a free project pauses when idle). |
| "Sign-in is unavailable" (**AuthUnavailable**) | The sign-in service answered 5xx. The session is kept. | Retry in a moment. | Same as above. |
| "Your preferences did not load" (**PreferencesError**) | The profile read failed. | Retry. | Same as above. |
| "Your block isn't ready yet" (**ScheduleError, not ready**) | They are onboarded and the daily run has not built their first block. | Check again later; the first block arrives within a day. | Run `coach:run --user <person>` for them. See [model-down.md](model-down.md). |
| "Couldn't load your block" (**ScheduleError, load failed**) | The plan read failed. | Retry. | Same as "Can't reach the server". |
| "Your current block has no workouts" (**ScheduleError, empty**) | The saved schedule has no days. | Reload, then write to you. | `npm run coach:run -- --user <person>` replaces it. Find out how it was empty. |
| "We're building your first block" (**PreferencesHolding**) | The profile is saved, no block yet. It checks with back-off and says how long it usually takes. | Wait, edit their answers, or sign out. | Same as "isn't ready". The "error" and "taking longer" versions mean the check could not reach the server for a long time or the block is late: run it for them. |
| The privacy-notice card (**TermsGate**) | They have not accepted this version of the notice. | Read and continue. | Nothing. It appears once per `TERMS_VERSION`. |
| "Something went wrong" with Reload (**Crash**, the error boundary) | The app itself threw. | Reload; write to you if it repeats. | [errors.md](errors.md) |
| "This part could not be loaded" with Try again or Reload | A code chunk could not be fetched: offline, or a stale build after a deploy. | Reload. | Nothing. |

Screens with the `Email support` link use the address in `VITE_SUPPORT_EMAIL` (set in Netlify); without it the link is left out. The screens are in `frontend/src/screens/*` and `frontend/src/ui/StatusScreen.tsx`. The routing between them is the ladder in `frontend/src/App.tsx`.
