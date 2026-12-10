# Error reports from the app

Use this to look at crashes people hit. Look weekly, or after a deploy: reports are not alerts and nothing pages you.

## What is reported

When the app breaks, the error boundary shows "Something went wrong" with a Reload button and the support address. If the person is signed in, the app also sends a short report to `report_error()` (migration `011`). Nothing is sent while signed out.

A report holds:

- the screen (`#/plan`; the server keeps only `#/` and lowercase letters and slashes, anything else is stored as `#/other`);
- the kind of error and the code that failed (`render: TypeError: ...`);
- a short stack of code positions;
- the build id (the deploy's commit).

It never holds anything a person typed. Messages that can quote data are cut to their kind, ids and addresses are blanked, and the two global handlers (`error:`, `reject:`) keep only the error name and the first 80 characters with numbers and quoted strings blanked. Benign network failures, aborted requests and extension errors are not reported.

Limits:

- The same message within 24 hours adds no row: its `count` goes up and `last_seen` moves (`list` shows `3x`).
- 20 **different** messages per person per day. The 21st kind is refused, and the app then stops sending until reload.
- Five per page load.
- Rows not seen for 90 days are deleted when that person next reports (the privacy notice says up to 90 days).

Only the five scopes that go through `logger.error` are reported. `logger.warn` never is. The message reads `scope: Name: detail`.

| Scope | Meaning |
|---|---|
| `reject:` | a promise nobody awaited |
| `error:` | an uncaught exception |
| `render:` | the error boundary caught a render |
| `plan:` | a saved block that would not parse |
| `save:` | a workout that could not be saved |

## Read the reports

```bash
node scripts/admin/errors.ts list --days 7              # newest first: time, person, route, build, message
node scripts/admin/errors.ts list --user 1a2b3c4d       # one person (id, id prefix of 8+ hex characters, or email)
node scripts/admin/errors.ts summary --days 30          # counted: how often, how many people, which builds
```

It only reads and prints the database host first. People appear by short id (8 hex characters). The table has no policy and no grant: only `report_error()` writes it, and only the owner connection reads it.

## Interpret

- A message for one build only: that deploy broke it. The build id is the Netlify commit, so `git show <build>` finds the change. Revert or fix forward.
- `reject:` or `error:` with nothing else: an error no code caught. The stack names where.
- `plan: SyntaxError`: a saved block that is not valid JSON. A `SyntaxError` carries no detail, so this is the whole line. Run `npm run coach:run -- --user <person>` for the person.
- `render: ...`: the screen crashed; the route column says which. The person may have used "Sign out and start fresh" on the crash screen.
- `save: ...`: a finished workout could not be saved. The app keeps it on the device and retries.
- Reports go with the person when they delete their account (the delete sweep reads the catalog).
