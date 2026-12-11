# Releases

A release is a **tag on `main`** plus a GitHub release. [CHANGELOG.md](../../CHANGELOG.md) is the owner-facing record; the app does not link it. Netlify deploys every merge to `main`; the tag marks the ones you want to be able to go back to.

## Versions

`vMAJOR.MINOR.PATCH`. People who build on the template read the tag, not the commits, so the version says what an upgrade asks of them.

- **Major**: a change that breaks an existing `instance/` (a removed or renamed config key, a changed meaning, a new required file), a migration that is not expand-only, or something people must do (a new sign-in method, an export format change).
- **Minor**: something people can see (a screen, a rule); a new config key; a new expand-only migration.
- **Patch**: fixes and operations.

Every change to `instance/spotter.config.schema.json`, to [the customization surface](../customization-surface.md) or to a migration gets its own CHANGELOG line under the release it ships in. While the template is `0.x`, a change that would be Major ships as a minor bump with a "Required action" line in the CHANGELOG.

## Cut a release

1. On `main`, up to date, run the gates: `SPOTTER_NO_DOTENV=1 npm test && npx biome ci . && npm run knip`. **Smoke Check** and the last **Backup Database** must be green.
2. Tag and release:
   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z
   gh release create vX.Y.Z --notes-file <the section of CHANGELOG.md>
   ```
   Settings shows `frontend/package.json`'s version; bump it in an ordinary pull request only if you want Settings to show the release.
3. After the deploy, run **Smoke Check**. Nothing runs it automatically after a deploy.

## Go back

Netlify, Deploys, publish an older deploy. The database only moves forward. Migrations are expand-only, so the older frontend keeps working; do not run a contract migration in a release you may roll back ([migrations.md](migrations.md)).

Going back to a build before migration 019 (invite first) while the Before User Created hook is on: turn the hook off first (Supabase, Authentication, Hooks). That build has no invite field on the sign-in screen, so with the hook on no new invitee could create an account. Turn it on again when you deploy 019 or later ([launch.md](launch.md), item 7).

## Yearly review

Things that expire without anyone touching the code. Put the date you did each on its line.

- [ ] **Node LTS, April 2027**: Node 22 leaves LTS. Move `.nvmrc`, `netlify.toml` (`NODE_VERSION`), the `engines` fields and the `setup-node` inputs together, in one pull request.
- [ ] **`PG_MAJOR` in `backup.yml`** against the Postgres major Supabase runs (Project Settings, Database). `pg_dump` must be at least the server's, or the backup fails the week Supabase upgrades.
- [ ] **The Supabase CA**: the bundled root `lib/db/supabase-root-2021-ca.pem` expires **2031-04-26**. Before then, replace the file with the root Supabase publishes (Project Settings, Database, SSL), update the fingerprint and expiry in its header, and check **Backup Database** and **Generate Training Blocks** (dry run). If you set `DATABASE_CA`, check its expiry too and replace the secret (GitHub and Netlify) before it passes.
- [ ] **The `age` key**: both offline copies still exist and still open a recent backup ([restore.md](restore.md)).
- [ ] **Dependabot majors**: re-read the `ignore` entries in `.github/dependabot.yml` and the Tailwind and Supabase majors.
- [ ] Rotate the secrets you rotate yearly ([secret-rotation.md](secret-rotation.md)).
