# Launch checklist

For a new deployment: a fresh Supabase project, no accounts yet. The steps, with what to do and how to check each, are in [../self-hosting.md](../self-hosting.md#steps); tick them off here. Steps 1 to 11 block inviting anyone else.

- [ ] [1. Copy the project](../self-hosting.md#1-copy-the-project)
- [ ] [2. Name it](../self-hosting.md#2-name-it)
- [ ] [3. Create the Supabase project](../self-hosting.md#3-create-the-supabase-project)
- [ ] [4. Migrate](../self-hosting.md#4-migrate)
- [ ] [5. Sign-in](../self-hosting.md#5-sign-in-the-email-code-google-optional), including the **LAUNCH-BLOCKING** Before User Created hook
- [ ] [6. Netlify](../self-hosting.md#6-netlify), including `VITE_SUPPORT_EMAIL` and `VITE_OTP_LENGTH`
- [ ] [7. GitHub](../self-hosting.md#7-github-secrets-variables-environments)
- [ ] [8. The model: a key, or no key](../self-hosting.md#8-the-model-a-key-or-no-key)
- [ ] [9. Review the privacy notice](../self-hosting.md#9-review-the-privacy-notice)
- [ ] [10. Pass the launch gate (`npm run doctor -- --prod --strict`), then invite yourself](../self-hosting.md#10-pass-the-launch-gate-then-invite-yourself)
- [ ] [11. Turn on the automatic jobs](../self-hosting.md#11-turn-on-the-automatic-jobs): `ENABLE_SCHEDULED` last
- [ ] [12. Invite the first friend](../self-hosting.md#12-invite-the-first-friend)

## Soon after

- [ ] **Restore drill** into a throwaway Supabase branch ([restore.md](restore.md)). Then re-read the privacy retention sentence ([../privacy-review.md](../privacy-review.md), "Pending item").
- [ ] **Dependabot** ([github-settings.md](github-settings.md)).
- [ ] **Yearly**: the review list in [releases.md](releases.md).
