# Onboarding a friend

The normal way is an invite code; the by-hand route (add the address, they sign in) is in [enrollment.md](enrollment.md).

1. **Create the code** (it is shown once and stored only as a hash): `node scripts/admin/invite.ts create --name "Mia Costa" --days 7`. Check the host it prints is the database you mean.
2. **Send it privately** and tell them to copy and paste it. Mistyped codes count against 5 attempts an hour.
3. **They sign in** (Google, or an email code to an address they can read), see "This email address isn't on the list", tap **Have an invite code?** and enter it. They are enrolled from the address they signed in with, and the name you gave, under a random id.
4. **They read and accept the privacy notice**, then answer the four onboarding steps. The waiting screen says the first block usually arrives within a day.
5. **Their first block.** The daily run (08:00 UTC) builds it. To give it now: `npm run coach:run -- --user <person> --dry-run` to look, then without `--dry-run`; or Actions, **Generate Monthly Workout**, Run workflow, `user` = their id or its first 8 hex characters (`list_users.py` shows them). Someone onboarded who still has no block when a run ends shows up in the run's issue ("is onboarded but has no schedule").
6. **Their time zone** is stored the first time the app opens on their phone; the first block starts on their own calendar day.
7. **Check**: `node scripts/admin/invite.ts list` shows the invite as `used`.

**It went wrong**

- Locked out ("too many attempts"): `node scripts/admin/invite.ts reset-attempts --email <their address>`.
- "Expired" or lost: `invite.ts revoke <id>` the old one, create a new one.
- They signed in with another address than the one you meant: nothing is created for the wrong one beyond the sign-in account; the code is still unused. Tell them to sign out and use the right address.
- A stuck account (`account_conflict`): [blocked-screens.md](blocked-screens.md).
- Supabase's dashboard limits (SMTP, rate limits, CAPTCHA, sign-ups): the list is in [security.md](security.md).
