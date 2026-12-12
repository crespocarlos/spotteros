# Releases

A release is a **tag on `main`** plus a GitHub release. [CHANGELOG.md](../../CHANGELOG.md) is the owner-facing record; the app does not link it. Netlify deploys every merge to `main`; the tag marks the ones you want to be able to go back to.

## Versions

`vMAJOR.MINOR.PATCH`. People who build on the template read the tag, not the commits, so the version says what an upgrade asks of them.

- **Major**: a change that breaks an existing `instance/` (a removed or renamed config key, a changed meaning, a new required file), a migration that is not expand-only, or something people must do (a new sign-in method, an export format change).
- **Minor**: something people can see (a screen, a rule); a new config key; a new expand-only migration.
- **Patch**: fixes and operations.

Every change to `instance/spotter.config.schema.json`, to [the customization surface](../customization-surface.md) or to a migration gets its own CHANGELOG line under the release it ships in. While the template is `0.x` or `1.x`, a change that would be Major ships as a minor bump with a "Required action" line in the CHANGELOG, so a `1.x` minor can carry one and `npm run upgrade -- --apply` stops on it whatever the version number ([compatibility.md](../compatibility.md)).

## The CHANGELOG format that `npm run upgrade` reads

- A release is a section headed `## vX.Y.Z (YYYY-MM-DD): <title>`, exactly the tag at the start. Work not yet released sits under `## Unreleased`. `npm run upgrade` prints the sections between a deployment's recorded version and the tag it merges, read from the CHANGELOG.md of that tag; a heading that does not start with `vX.Y.Z` or `Unreleased` is never shown.
- **Required action marker:** a top-level bullet (`- ` or `* `, at the start of the line) whose text starts with `Required action` or `Required actions`, plain, `**bold**` or `__bold__`, with an optional qualifier before the colon: `- **Required action:** ...`, `- **Required action, before you merge this update:** ...`. Any such bullet between a deployment's version and the target stops `npm run upgrade -- --apply` before it merges, until the owner passes `--ack-required`. A line a deployment already merged under `## Unreleased` (through `--to main`) does not stop it again, under Unreleased or under the release that section becomes, as long as the line is unchanged; the same text under an older release does not count. Write one for anything a deployment must do by hand (a renamed secret, a dashboard setting, a file to move), say whether it comes before the merge or after the deploy, and keep it in the release it ships in: an edited line, or one moved to a later release, is shown again to people who already did it. Never move a release tag: `npm run upgrade` refuses a tag that changed since it was fetched. Mention "required action" anywhere else in lower case or inside a sentence, so it does not trip the gate.

## The upgrade notes that `npm run doctor` and `npm run upgrade` read

`scripts/upgrade-notes.json` is the machine-readable half of the CHANGELOG, for variables and secrets only. When a change renames a variable or secret, makes a new one required, or stops reading one, add it to the entry of its release (`"Unreleased"` until you cut it), beside the CHANGELOG line, which still carries the "Required action" marker. An illustration (`NEW_SECRET` is made up; the real file holds no notes now):

```json
{ "notes": [
  { "version": "v0.2.0",
    "renamed":  [{ "from": "ANTHROPIC_API_KEY", "to": "COACH_API_KEY", "where": ["env", "github-secret"] }],
    "required": [{ "name": "NEW_SECRET", "where": ["github-secret"] }],
    "removed":  [{ "name": "NETLIFY_SITE_URL", "where": ["env"] }] }
] }
```

- `where` lists the places it lives: `env` (the env files and shell that the command-line tools read), `github-secret` (a repository or GitHub environment secret), `github-variable`, `netlify`. Names are `UPPER_SNAKE_CASE`, and `renamed`, `required` and `removed` are optional. Any other key or value is refused, with its path, by `scripts/upgrade-notes.ts`.
- `npm run doctor` checks every note itself, in the env and on GitHub (secrets of the repository or its environments, variables). It warns when a renamed name is set under its old name and missing under the new one (naming both and the release), and when a required name is missing (`required NAME`, `github secret NAME`, `github variable NAME`); `--strict` fails on either. A removed name still set is info (`removed NAME`). It never reads Netlify, so a Netlify rename or required name joins the list of names to check there by hand.
- List as `required` only what a deployment cannot run without from the start: doctor `--strict` is the launch gate, and a name that is meant to be set later (like `ENABLE_SCHEDULED`, set last) would fail it.
- `npm run upgrade` lists the notes between the deployment's version and the target, read from the target's file. It is advice, not a second stop.
- `scripts/upgrade-notes.test.ts` fails when an entry's names are missing from its release's CHANGELOG section.

## The downstream merge check

The **Downstream merge** job of CI (`scripts/ci/downstream-sim.ts`) runs on every pull request and every push to `main` of the template repository only; in a deployment it does not run, and the script is not meant for deployments. It plays a deployment on the previous release: it checks out the newest `vX.Y.Z` tag before the commit in a temporary worktree, commits its own `instance/spotter.config.json` (another name, a light theme, other operator facts), an `instance/logo.svg`, an `instance/exercises.json` that overrides one exercise's cues and an `instance/equipment.json` that adds one item, then merges the commit with `git merge --no-edit`. It passes when the merge has no conflict and leaves the `instance/` files as the deployment wrote them, and on the merged tree: `npm ci`; both catalog generators with `--next`, as `npm run upgrade` tells a deployment, then the deploy guard `npm run migrate` applies (`node db/catalog-sync.ts`); the frontend build, which must list the deployment's item; the bundle budget; the exercise bank check; and `npm run doctor` (no environment file, no GitHub sign-in: warnings only), showing the deployment's name and logo. A template edit to the overridden exercise in `data/exercises.json` merges cleanly: the override lives in `instance/`. It is evidence for the file-level contract and the build from the previous release only: not for data migrations, an `instance/icons/` set, renamed secrets or variables, or a deployment several releases behind. It skips (exit 0) with no tag before the commit, and fails at once when the commit tracks a file of the surface (such as `instance/spotter.config.json`).

Run it yourself: `SPOTTER_NO_DOTENV=1 node scripts/ci/downstream-sim.ts [--tag vX.Y.Z] [--keep]`. It merges the committed `HEAD`, not your uncommitted edits; `--keep` leaves the worktree for a look.

When it fails, the log names the step:

- **A conflict on an `instance/` file** (`a file a deployment owns`): the change tracks or edits a file of [the customization surface](../customization-surface.md). That breaks the downstream contract: every deployment would conflict. Move the change to an example file, a schema entry or a default, never the owned file.
- **The merge changed an owned file without a conflict, or a catalog sync, the deploy guard, the build, budget, bank check or doctor failed on the merged tree**: a deployment's config, logo or overlays no longer build with the change (for example the template removed or renamed `SIM_EXERCISE_ID`, which the override names, or took the key of `SIM_ITEM`). Treat it as Major ([Versions](#versions)) with a "Required action" line, or make the change accept what deployments already have.

## Cut a release

1. On `main`, up to date, run the gates: `SPOTTER_NO_DOTENV=1 npm test && npx biome ci . && npm run knip`. **Smoke Check**, the last **Backup Database** and the **Downstream merge** job of `main`'s CI must be green.
2. Rename `## Unreleased` to `## vX.Y.Z (YYYY-MM-DD): <title>` in a pull request, and start a new empty `## Unreleased` above it. In the same pull request, change an `"Unreleased"` entry of `scripts/upgrade-notes.json` to `"vX.Y.Z"`, and check that every renamed, newly required or removed variable or secret of the release has its entry ([the upgrade notes](#the-upgrade-notes-that-npm-run-doctor-and-npm-run-upgrade-read)). The tag must contain this CHANGELOG: `npm run upgrade` reads the notes from the tagged commit. Tag and release on `main` (a tag elsewhere is not a release: the tool takes only tags in the history of the template's `main`):
   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z
   gh release create vX.Y.Z --notes-file <the section of CHANGELOG.md>
   ```
   Settings shows `frontend/package.json`'s version; bump it in an ordinary pull request only if you want Settings to show the release.
3. After the deploy, run **Smoke Check**. Nothing runs it automatically after a deploy.

## Go back

Netlify, Deploys, publish an older deploy. The database only moves forward. Migrations are expand-only, so the older frontend keeps working; do not run a contract migration in a release you may roll back ([migrations.md](migrations.md)).

Going back to a build before migration 019 (invite first) while the Before User Created hook is on: turn the hook off first (Supabase, Authentication, Hooks). That build has no invite field on the sign-in screen, so with the hook on no new invitee could create an account. Turn it on again when you deploy 019 or later ([../self-hosting.md](../self-hosting.md#5-sign-in-the-email-code-google-optional), step 5).

## Yearly review

Things that expire without anyone touching the code. Put the date you did each on its line.

- [ ] **Node LTS, April 2027**: Node 22 leaves LTS. Move `.nvmrc`, `netlify.toml` (`NODE_VERSION`), the `engines` fields and the `setup-node` inputs together, in one pull request.
- [ ] **`PG_MAJOR` in `backup.yml`** (or the repository variable `BACKUP_PG_MAJOR`, which replaces it) against the Postgres major Supabase runs (Project Settings, Database). `pg_dump` must be at least the server's, or the backup fails the week Supabase upgrades.
- [ ] **The Supabase CA**: the bundled root `lib/db/supabase-root-2021-ca.pem` expires **2031-04-26**. Before then, replace the file with the root Supabase publishes (Project Settings, Database, SSL), update the fingerprint and expiry in its header, and check **Backup Database** and **Generate Training Blocks** (dry run). If you set `DATABASE_CA`, check its expiry too and replace the secret (GitHub and Netlify) before it passes.
- [ ] **The `age` key**: both offline copies still exist and still open a recent backup ([restore.md](restore.md)).
- [ ] **Dependabot majors**: re-read the `ignore` entries in `.github/dependabot.yml` and the Tailwind and Supabase majors.
- [ ] Rotate the secrets you rotate yearly ([secret-rotation.md](secret-rotation.md)).
