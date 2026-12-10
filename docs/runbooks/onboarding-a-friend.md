# Onboarding a friend

The normal way is an invite code. The by-hand route is in [enrollment.md](enrollment.md). Invite rules and limits: [security.md](security.md).

1. Create the code. It is shown once and stored only as a hash. Check that the database host it prints is the one you mean.
   ```bash
   node scripts/admin/invite.ts create --name "Mia Costa" --days 7
   ```
2. Send it privately. Tell them to copy and paste it: mistyped codes count against 5 attempts an hour.
3. They sign in (Google, or an email code), see "This email address isn't on the list", tap **Have an invite code?** and enter it. They are enrolled from the address they signed in with, under the name you gave.
4. They accept the privacy notice and answer the onboarding steps.
5. The first block comes from the daily run. To give it now:
   ```bash
   npm run coach:run -- --user <person> --dry-run
   npm run coach:run -- --user <person>
   ```
   Or Actions, **Generate Monthly Workout**, Run workflow, `user` = their id or its first 8 hex characters. Someone onboarded with no block after a run appears in the run's issue.

## Verify

`node scripts/admin/invite.ts list` shows the invite as `used`.

## When it goes wrong

- Locked out ("too many attempts"): `node scripts/admin/invite.ts reset-attempts --email <their address>`.
- Expired or lost: `node scripts/admin/invite.ts revoke <id>`, then create a new one.
- Signed in with a different address than you meant: nothing is created beyond the sign-in account and the code is unused. Tell them to sign out and use the right address.
- Stuck account (`account_conflict`): [blocked-screens.md](blocked-screens.md).
