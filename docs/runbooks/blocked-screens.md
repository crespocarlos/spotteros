# Blocked screens

What each blocked screen means. The screens are in `frontend/src/screens/*` and `frontend/src/ui/StatusScreen.tsx`; the routing between them is the ladder in `frontend/src/App.tsx`. The "Email support" link uses `VITE_SUPPORT_EMAIL`.

| The person sees | What happened | The person does | You do |
|---|---|---|---|
| "This email address isn't on the list" / "<brand> is invite-only" (**NotEnrolled**) | The address has no `allowed_users` row. | Enter an invite code under "Have an invite code?", or sign in with the invited address. | [onboarding-a-friend.md](onboarding-a-friend.md). Check the address you invited. |
| "Your email address has not been confirmed yet" (**EmailNotVerified**) | The provider says the address is unconfirmed, so nothing was bound. | Follow the confirmation email, or use an email code. | Nothing. "Confirm email" is on on purpose. |
| "This email is already linked to a different sign-in method" (**AccountConflict**) | The address already moved to another sign-in account once. | Sign in the way they did the first time. | If they cannot: `node scripts/admin/release.ts <id\|id-prefix\|email>` (dry run, then `--yes`). The next sign-in binds the new account. |
| "This account has been deactivated" (**Removed**) | `removed_at` is set. | Write to you. | [removal.md](removal.md) |
| "Can't reach the server" (**ConnectionError**), "Sign-in is unavailable" (**AuthUnavailable**), "Your preferences did not load" (**PreferencesError**), "Couldn't load your block" (**ScheduleError, load failed**) | No answer, or a 5xx. The session is kept. | Retry. | If everyone has it, check the Supabase status page and dashboard (a free project pauses when idle). |
| "Your block isn't ready yet" (**ScheduleError, not ready**), "We're building your first block" (**PreferencesHolding**) | Onboarded, and the daily run has not built the first block. The "error" and "taking longer" versions mean the check could not reach the server or the block is late. | Wait, or sign out. | `npm run coach:run -- --user <person>`. See [model-down.md](model-down.md). |
| "Your current block has no workouts" (**ScheduleError, empty**) | The saved schedule has no days. | Reload, then write to you. | `npm run coach:run -- --user <person>` replaces it. Find out how it was empty. |
| The privacy-notice card (**TermsGate**) | They have not accepted this `TERMS_VERSION`. | Read and continue. | Nothing. |
| "Something went wrong" with Reload (**Crash**) | The app threw. | Reload; write to you if it repeats. | [errors.md](errors.md) |
| "This part could not be loaded" | A code chunk could not be fetched: offline, or a stale build after a deploy. | Reload. | Nothing. |
