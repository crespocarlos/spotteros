# Error reports from the app

Crashes people hit. Look weekly, or after a deploy: reports are not alerts and nothing pages you.

## What is reported

A signed-in person whose app breaks sends a short report to `report_error()` (migration `011`). Nothing is sent while signed out. A report holds the screen (the server keeps only `#/` and lowercase letters and slashes, else `#/other`), the error kind and failing code, a short stack of code positions, and the build id (the deploy's commit). It never holds anything a person typed: messages that can quote data are cut to their kind, ids and addresses are blanked, and the global handlers keep only the error name and the first 80 characters with numbers and quoted strings blanked. Benign network failures, aborted requests and extension errors are not reported.

Limits:

- The same message within 24 hours adds no row: `count` goes up and `last_seen` moves.
- 20 different messages per person per day; the app then stops sending until reload.
- Five per page load.
- Rows not seen for 90 days are deleted when that person next reports (the privacy notice says up to 90 days).

Only `logger.error` scopes are reported, as `scope: Name: detail`:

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
node scripts/admin/errors.ts summary --days 30          # how often, how many people, which builds
```

Read only; it prints the database host first. Only `report_error()` writes the table and only the owner connection reads it.

## Interpret

- One build only: that deploy broke it. `git show <build>` finds the change. Revert or fix forward.
- `reject:` or `error:` with nothing else: an error no code caught. The stack names where.
- `plan: SyntaxError`: a saved block that is not valid JSON. Run `npm run coach:run -- --user <person>`.
- `render: ...`: the screen crashed; the route column says which.
- `save: ...`: a finished workout could not be saved. The app keeps it on the device and retries.
- Reports go with the person when they delete their account.
