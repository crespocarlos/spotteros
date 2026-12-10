# Onboarding a friend

The normal way is an invite code. The by-hand route (add the address, they sign in) is in [enrollment.md](enrollment.md).

1. Create the code. It is shown once and stored only as a hash. Check that the host it prints is the database you mean.
   ```bash
   node scripts/admin/invite.ts create --name "Mia Costa" --days 7
   ```
2. Send it privately and tell them to copy and paste it. Mistyped codes count against 5 attempts an hour.
3. They sign in (Google, or an email code to an address they can read), see "This email address isn't on the list", tap **Have an invite code?** and enter it. They are enrolled from the address they signed in with, under the name you gave and a random id.
4. They read and accept the privacy notice, then answer the four onboarding steps. The waiting screen says the first block usually arrives within a day.
5. Their first block comes from the daily run (08:00 UTC). To give it now, look first, then run (`list_users.py` shows ids):
   ```bash
   npm run coach:run -- --user <person> --dry-run
   npm run coach:run -- --user <person>
   ```
   Or Actions, **Generate Monthly Workout**, Run workflow, `user` = their id or its first 8 hex characters. Someone onboarded who still has no block when a run ends appears in the run's issue ("is onboarded but has no schedule").
6. Their time zone is stored the first time the app opens on their phone. The first block starts on their own calendar day.

## Verify

`node scripts/admin/invite.ts list` shows the invite as `used`.

## When it goes wrong

- Locked out ("too many attempts"): `node scripts/admin/invite.ts reset-attempts --email <their address>`.
- Expired or lost: `node scripts/admin/invite.ts revoke <id>` the old one, create a new one.
- They signed in with a different address than you meant: nothing is created beyond the sign-in account, and the code is still unused. Tell them to sign out and use the right address.
- Stuck account (`account_conflict`): [blocked-screens.md](blocked-screens.md).
- Supabase dashboard limits (SMTP, rate limits, CAPTCHA, sign-ups): [security.md](security.md).
