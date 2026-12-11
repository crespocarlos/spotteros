# Error reports from the app

Crashes people hit. Look weekly, or after a deploy: reports are not alerts and nothing pages you. What a report holds: the privacy notice and `report_error()` (`db/migrations/000_schema_v1.sql`).

```bash
node scripts/admin/errors.ts list --days 7              # newest first: time, person, route, build, message
node scripts/admin/errors.ts list --user 1a2b3c4d       # one person (id, id prefix of 8+ hex characters, or email)
node scripts/admin/errors.ts summary --days 30          # how often, how many people, which builds
```

Read only; prints the database host first. The same message within 24 hours adds no row (`count` and `last_seen` move). Rows not seen for 90 days are deleted, and with the person's account.

## Interpret

- One build only: that deploy broke it. `git show <build>` finds the change. Revert or fix forward.
- `reject:` or `error:` with nothing else: an error no code caught. The stack names where.
- `plan: SyntaxError`: a saved block that is not valid JSON. Run `npm run coach:run -- --user <person>`.
- `render: ...`: the screen crashed; the route column says which.
- `save: ...`: a finished workout could not be saved. The app keeps it on the device and retries.
