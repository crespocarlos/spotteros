# Error reports from the app

When the app breaks, the error boundary shows "Something went wrong" with a Reload button and the support address, and the app sends a short **error report** to `report_error()` (migration `011`) if the person is signed in. Nothing is sent while signed out. A report holds the screen (`#/plan`; the server keeps only `#/` and lowercase letters and slashes, anything else is stored as `#/other`), the kind of error and the code that failed (`render: TypeError: ...`), a short stack of code positions, and the build id (the deploy's commit). It never holds anything a person typed: messages that can quote data are cut to their kind, ids and addresses are blanked, and the two global handlers (`error:`, `reject:`) keep only the error name and the first 80 characters with numbers and quoted strings blanked. Benign network failures, aborted requests and extension errors are not reported at all.

The same message again within 24 hours does not add a row: its `count` goes up and `last_seen` moves (`list` shows `3x`). The cap is 20 **different** messages per person per day (the 21st kind is refused as a value; the app then stops sending until reload), and five per page load are sent. Rows not seen for 90 days are deleted when that person next reports (the privacy notice says up to 90 days).

Only the five scopes that go through `logger.error` are reported, and `logger.warn` never is: `reject:` (a promise nobody awaited), `error:` (an uncaught exception), `render:` (the error boundary caught a render), `plan:` (a saved block that would not parse) and `save:` (a workout that could not be saved). The message reads `scope: Name: detail`.

```bash
node scripts/admin/errors.ts list --days 7              # newest first: time, person, route, build, message
node scripts/admin/errors.ts list --user 1a2b3c4d       # one person (id, id prefix of 8+ hex characters, or email)
node scripts/admin/errors.ts summary --days 30          # the same error counted: how often, how many people, which builds
```

It only reads, and prints the database host first. A person is shown by short id (8 hex characters). The table has no policy and no grant: only `report_error()` writes it, only the owner connection reads it.

- A message that appears for one build only: that deploy broke it; the build id is the Netlify commit, so `git show <build>` finds the change. Revert or fix forward.
- `reject:` or `error:` with nothing else: an error no code caught (a promise or a handler). The stack names where.
- `plan: SyntaxError`: a saved block that is not valid JSON (a `SyntaxError` carries no detail, so this is the whole line); run `npm run coach:run -- --user <person>` for the person.
- `render: ...`: the screen crashed; the route column says which. The person may have used "Sign out and start fresh" on the crash screen.
- `save: ...`: a finished workout could not be saved; the app keeps it on the device and retries.
- Reports go with the person when they delete their account (the delete sweep reads the catalog).
- Reports are not alerts: nothing pages you. Look weekly, or after a deploy.
