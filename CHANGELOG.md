# Changelog

What changed, in plain words, newest first. **This file is for the owner**: friends never see it and the app does not link it. Releases are tags on `main`; how to cut one is in [docs/runbooks/releases.md](docs/runbooks/releases.md). Migration numbers are in brackets: they apply in the first deploy that contains them.

## Unreleased

- A new guide, `docs/maintaining-a-downstream.md`: how a deployment takes template releases (generic changes go to the template first, deployment-only changes stay in `instance/`, how to check an update before merging).

## v0.2.0 (2026-12-10): a choice of model provider

### A choice of model provider

- **Required action before taking this release:** the model key now has one name for every provider, `COACH_API_KEY`, and `ANTHROPIC_API_KEY` is no longer read (no fallback). GitHub cannot rename a secret, so add a new secret named `COACH_API_KEY` with the same key value, then delete `ANTHROPIC_API_KEY`; change the line in your local `.env` the same way. Without it the scheduled run fails at once with "COACH_API_KEY is required" (and opens the alert issue); it does not silently fall back to plain plans. This breaks the configuration surface; while the template is 0.x such a break ships in a minor bump.
- `COACH_PROVIDER=openai-compatible` (with `COACH_API_KEY`, `COACH_BASE_URL` and `COACH_MODEL`) runs the coach against any server that speaks the OpenAI chat-completions protocol, with no new dependency. The default is unchanged: Anthropic with `COACH_API_KEY`. The validators, the retry loop and the fallback apply to every provider; the plan quality was measured on Claude only, and the privacy notice must name the provider you use. See `docs/coach.md` "Other providers".
- The judge eval (`npm run coach:eval -- --judge`) now follows `COACH_PROVIDER` (it asks for its scores through a tool call), and prices for models that are not listed come from `COACH_PRICE_INPUT_PER_MTOK` and `COACH_PRICE_OUTPUT_PER_MTOK`. Judge scores recorded before this change (forced JSON schema, low effort, the SDK's retry) are not strictly comparable to later ones.

## v0.1.0 (2026-12-10): the first template release

The first public tag of the SpotterOS template. Everything below it is the history this release starts from.

### A written customization surface

- `docs/customization-surface.md` lists what a deployment owns (`instance/`, the icons, variables) and what stays the template's. `npm run upgrade` now warns about files you and the template both changed outside that surface, and turns on `git rerere` for the merge so a conflict resolved once is resolved the same way next time.

### A light theme

- `theme.mode: "light"` in `instance/spotter.config.json` (or the Theme choice in `npm run customize`) builds the app with light surfaces, dark text and darker status colours. Every colour pair is checked for contrast at build time and in a test; the accent and background stay yours to choose, and a background that does not suit the theme stops the build with the numbers. One build is one theme (no switch for the visitor's system setting). This deployment sets no mode, so nothing changes by default. The error text for an unsuitable background changed from "too light for the app's text" to "does not suit the dark theme".

### Customize without editing JSON

- `npm run customize` opens a page on your own computer where you set the name, the two colours and the logo, see a live preview and the same colour checks the build uses, and save. It writes `instance/spotter.config.json`, `instance/logo.svg` and the home-screen icons. Nothing leaves your computer and nothing of it reaches the app. See `instance/README.md`.

### The coach's memory, checked

- Audited every signal the coach learns from (ratings, never-again, hard workouts, missed workouts, skipped and stalled exercises, logged sets, swaps). Each already changes the next block; the table in [docs/coach.md](docs/coach.md) names the test for each, and a new end-to-end test covers the one that had none (never-again plus two hard workouts). No behaviour changed.

### An admin page

- A small admin inside the app for whoever runs the deployment: **Settings → Admin** (`#/admin`). See who is on the list (names and last workout, never emails), create and revoke invites (the code is shown once and only a fingerprint is stored), read the app errors of the last week, and remove a person in two steps. It adds about 250 bytes to the app; the page itself loads only when opened. Make yourself an admin with `node scripts/admin/admin.ts grant <you> --yes` (a dry run first without `--yes`); nobody is an admin until then. Migration `016` adds the flag, an `admin_actions` log and the functions; deployed by the next build, nothing changes for anyone who is not an admin. Raw data, deleting and releasing accounts stay in Supabase Studio and the CLIs: [docs/admin.md](docs/admin.md).

### Your own colours

- `instance/spotter.config.json` takes an optional `theme` with `accent` and `appBg`. The build writes them into the stylesheet, so the app, the browser's theme colour and the installed app's splash all use them, and the size budget does not change. An accent that would make button text or links hard to read stops the build with a message. This deployment sets no theme, so nothing here changes.

### Your own logo

- `npm run icons` writes the whole icon set and the favicon from one square SVG (`instance/logo.svg`, else the template's example). It is a development tool: this deployment's current icons are untouched, and the two unused leftovers `icon-192.png` and `icon-512.png` and the old `generate_icons.py` are gone. New development dependency: `@resvg/resvg-js` (MPL-2.0, build-time only).

### Taking updates from the template

- New commands: `npm run doctor` (what is missing in a setup), `npm run upstream:link` (adds the git remote `upstream`) and `npm run upgrade` (previews, and with `--apply` merges, what the template changed; `--bridge` once when the repository shares no history with it). See `docs/self-hosting.md`. This private repository has not been linked to a template yet; that happens when the public repository exists.

### The product name comes from a config file

- The name shown in the app (sign-in heading, browser tab, installed app, privacy notice, support email subject, export file name) is read at build time from `instance/spotter.config.json`. Without that file the build uses the template's default, "Spotter". **This deployment keeps "Cebola Fit"**: `instance/spotter.config.json` is committed here and is never part of the public template.
- New: `docs/self-hosting.md` (with the bring-your-own-key notice for the model), `instance/README.md`, and a new README top section.
- Internal names (`cebola_*` storage keys, `CEBOLA_NO_DOTENV`, the `cebola-backup-` artifact name) are unchanged on purpose, so nobody loses a saved workout or draft.

### Ready to publish: MIT licence, scheduled jobs behind a switch, no personal data in the tree

- **The licence is MIT** and the community files (contributing, code of conduct, issue and PR templates, `THIRD_PARTY.md`) are in. `SECURITY.md` is written for a public, self-hostable project.
- **The scheduled workflows now need `ENABLE_SCHEDULED=true`** (coach run, smoke check, backup, video check). **Set the repository variable before merging, or the daily coach run stops without any alert:** `gh variable set ENABLE_SCHEDULED --body true`. Manual runs need nothing.
- **Your real training history is gone from the tree.** `data/users/` is deleted and the coach tests use synthetic fixtures. The old files stay in git history, so the public repository must be published from a fresh history (a separate step), not by flipping this one public. The originals are kept under the tag `archive/data-users-final`.

### People are identified by an id, the slug is gone

- **The name-derived slug no longer exists** [015]. Every person is identified by a random id (`allowed_users.id`); the slug columns are dropped. Operator commands take `--user <id, the first 8 hex characters, or the email>`, and logs and alerts show the 8-character short id.
- Inviting someone creates their row from the address they sign in with and the name you gave, with no slug. The data export now shows `id` in the account block.
- The one-off Turso copy script, its test and the `@libsql/client` dependency are deleted: the script worked by slug. The Turso runbook stays as history.

### Sheets keep opening after Feedback and How to

- **Sheets that stopped opening: one cause found and fixed.** When the browser closed an open sheet by itself (Android's back gesture closes it without going back a page), the app still thought it was open: after that, Feedback, How to and every other sheet did nothing until a reload. The app now notices, closes the sheet properly with its Back step, and notes it in the browser console (`[sheet]`). This is the one cause that could be reproduced: **tell me if a sheet stops opening again**.
- **Fixed: on iPhone (WebKit) a sheet could open scrolled down** (a How to at its alternatives, or where the last sheet was left), its title out of sight and the drag handle refusing to drag. Every sheet now opens at its top.
- Screen readers now announce each sheet by its title (the exercise name for How to and Feedback).
- On a closed exercise row the Feedback icon now sits right beside "How to", one group at the right edge, and the name gets the space back.

### Feedback on every exercise, and swaps on the current block

- "Options" is now **Feedback**, and every exercise row has it: the word on the open exercise of a workout, a speech-bubble icon beside How to on every other row (Today, before Start, Plan). One tap opens it; the How to also offers it.
- **Swaps reach further**: up to four alternatives, first the same movement (a main lift may swap to a lighter variation), and always one other exercise for the same main muscle when one fits. Each card says "Same movement" or "Same muscles", and each is sized for its own role. Only exercises logged the same way are offered (a barbell lift never turns into a plank).
- **The current block gets swaps too**: the daily run adds ids, slots and alternatives to a live block saved before them (a legacy "Workout N" included), without changing anything else; the coach then also learns from what you did in it. Run it at once with Actions, Generate Monthly Workout, `enrich_only` (tick `dry_run` too for a preview). Until then the sheet says "Alternatives aren't ready for this block yet."
- **Rate and Never again work on an older block**: the app finds the exercise by its name. A name the app does not know says so instead of showing dim buttons; the buttons have full contrast. On a block the daily run has not enriched yet (and whose history holds no row for the exercise), a rating waits for that daily update: the sheet says "You can rate this or leave it out once your plan gets its daily update." and keeps your choice on screen.

### Exercise options: swap, rate, never again (013)

- Every exercise has a Feedback sheet (first called Options): on the open exercise of a workout, and beside Close in its How to.
- **Swap**: replace an exercise for the rest of the block with one of up to three alternatives the coach stored when it built the block (same movement and role, your equipment, no injury conflict). Two taps in a workout; Undo puts the original back. Today and Plan show "Swapped from …". A swap is locked once you have confirmed a set of that exercise. (Wider alternatives and swaps on blocks made before this change: see above.)
- **Rate**: Good, OK or Not for me, with optional reasons and a note. Notes and *Hurts* reach the next block's coach; *Hurts* also leaves the exercise out.
- **Never again**: the exercise is left out of every next block (the coach removes it before choosing, in code). Settings, Excluded exercises lists them with Restore.
- The coach no longer counts a swapped or undone exercise as skipped.

### The coach uses your ratings

- Your newest rating of each exercise now steers the next block: among exercises equally fresh, ones you rated Good come first and Not for me last. Rotation still comes first, so a liked exercise is not repeated more often than before. A Not for me whose only reason is *too easy* counts as OK: the coach adds load instead of changing the exercise.
- A main lift you rated Not for me is no longer kept from block to block. An exercise you rated Not for me is chosen only when no other exercise for that slot fits (one not already in that day, used at most twice that week, and not breaking the block's variety or safety rules); this is checked in code whether the coach's model or its built-in planner chose the exercises.
- The block says when your ratings changed it: "Used your ratings: swapped out …; brought in …" (at most three names, then "and N more"). It names only exercises your ratings really moved: one that left the block, or a liked one that would not have been chosen without your rating.

## v1.0.0 (set the date and tag once the stack of pull requests #49, #50, #51 and the operations one is merged and [docs/runbooks/launch.md](docs/runbooks/launch.md) is done)

### Operations

- The monthly run now tells you when something is wrong: one GitHub issue, naming people by slug, when anyone failed, was skipped (the model was down and their block ends within 2 days), got a fallback plan, has an unknown stored time zone or finished onboarding with no block; a 30-minute timeout on the generator step; a manual run can be limited to one person and never edits or closes the issue. The issue closes itself only after a clean full run once it is 3 days old, and a new comment (so GitHub notifies you) says when the reasons change.
- When the app breaks, people see a "Something went wrong" screen with Reload, a confirmed "Sign out and start fresh" and the support address instead of a blank page, and the app sends a short error report (screen, kind of error, build; never anything typed; the same error counts instead of repeating; kept up to 90 days) that `scripts/admin/errors.ts` lists (011).
- Backups: a weekly `age`-encrypted copy of the database kept for 30 days, checked for the main tables before it is encrypted, with a weekly freshness check and a restore runbook (the restore drill is still to be done). The privacy notice names it.
- A manual **Migrate Database** workflow (from `main` only) can apply migrations before a deploy; the Netlify build still migrates first, and each migration gives up after 5 seconds waiting for a lock.
- Time zones: the app tells the server the phone's time zone, remembered per person (012); a new block, even the first, starts on the person's own calendar day, "who is due" uses it too, and History and the heatmap count their days in it. Unset means UTC as before.
- A daily smoke check asks the live project whether `anon` is still refused everywhere (with the real argument names for each function; a 404 is not a pass) and the JWKS has a key.
- Runbooks for onboarding a friend, removal, secret rotation, "the model is down", what each blocked screen means, GitHub settings, releases and migrations. Documentation brought up to date with the code.
- The privacy notice mentions error reports and the owner's backup, and its version moves to `2026-12`: everyone accepts it once more (people who accepted an older version are told the notice was updated). A test now fails when the notice text changes without a version bump.
- The 192 px and apple-touch icons are no longer precached (about 95 KiB back in the offline budget).

### Group 7: Security, privacy and friends

- Security headers (an enforcing content-security policy, HSTS, no-sniff, cache rules).
- A privacy notice and a health disclaimer, shown before sign-in and accepted once per version (007).
- Settings can export everything stored about you and delete your account (009).
- Invite codes: a one-use, expiring code lets a friend join; failed attempts are limited (008).
- Server-side bounds on what a person can write through the Data API; at most 20 workouts a day (010).
- The monthly run stops above 25 people due and prints what each person cost; licence, security policy, README quickstart; the support address is a build setting.

### Group 6: Exercise guidance

- A "How to" for every main lift: muscles, where to find the equipment, setup, steps, mistakes, breathing, safety, alternatives (006). Drafts to be reviewed by the owner.
- Videos only when verified, opened after a tap in a privacy-friendly embed; otherwise an honest "Search YouTube" button. A weekly check opens an issue when a verified video disappears.

### Group 5.5: Coach quality

- Goal-aware plans, rebalancing, a rewritten prompt and an evaluation harness for the coach.

### Group 5: Sets and statistics

- Log weight and reps per set, with last time's numbers beside the target; one save per workout, safe to retry (005).
- Statistics fixed (local days, streaks of weeks that met the plan, no zero-length workouts in averages) and a Progress screen with a list, calendar, heatmap and real charts.
- The coach reads what you really did.

### Group 4: First run

- A clearer sign-in screen, a four-step onboarding with a saved draft, and an honest waiting screen with back-off and a way out on every blocked screen.

### Group 3: Design and navigation

- One design system (colours, type, spacing, motion), three tabs (Today, Plan, Progress) and a Settings sheet, a recommended-day hero card, sheets you can drag down, animations that respect reduced motion.

### Group 2: Workout flow

- Back asks before ending a workout; a started workout survives a reload; one pinned rest timer with a beep and vibration; Done is instant with a safe retry; the plan opens from the cache before the network answers.

### Group 1: Foundation

- One toolchain (Node 22.18, one lockfile, TypeScript everywhere, Biome), CI in four parallel jobs, a size budget, a slimmer Supabase client and split bundles, generated database types, an expand-only migration rule.

### Before the program

- Multi-user support, the move from Turso to Postgres on Supabase with row-level security, the coach planner and the exercise bank, onboarding and analytics (pull requests #15 to #31).
