# Releases

A release is a **tag on `main`** plus a GitHub release. [CHANGELOG.md](../../CHANGELOG.md) is the owner-facing record: friends never see it and the app does not link it. Netlify deploys every merge to `main` anyway; the tag marks the ones you want to be able to go back to.

## Versions

`vMAJOR.MINOR.PATCH`:

- **Minor**: something people can see (a screen, a rule).
- **Patch**: fixes and operations.
- **Major**: people must do something (a new sign-in method, an export format change).

`v1.0.0` covers Groups 1 to 8 of the production program. When the stack is merged and the launch checklist ([launch.md](launch.md)) is done, set the date in the changelog heading and tag.

**Template releases (SpotterOS).** People who build on the template read the tag, not the commits, so the version says what an upgrade asks of them.

- **Major**: a change to the customization surface that breaks an existing `instance/` (a removed or renamed config key, a changed meaning, a new required file), or a migration that is not expand-only.
- **Minor**: a new config key, screen or rule; a new expand-only migration.
- **Patch**: fixes and operations.

Every change to `instance/spotter.config.schema.json`, to [the customization surface](../customization-surface.md) or to a migration gets its own CHANGELOG line, under the heading of the release it ships in. The template stays `0.x` until the launch checklist is done for the owner's own deployment; then `v1.0.0`. While it is `0.x`, a change that would be Major ships as a minor bump with a "Required action" line in the CHANGELOG. From `1.0.0` it is a major bump.

## Cut a release

1. On `main`, up to date, run the gates: `CEBOLA_NO_DOTENV=1 npm test && npx biome ci . && npm run knip`. **Smoke Check** and the last **Backup Database** must be green.
2. Tag and release:
   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z
   gh release create vX.Y.Z --notes-file <the section of CHANGELOG.md>
   ```
   Settings shows `frontend/package.json`'s version, which is `0.0.0`. Bump it in an ordinary pull request only if you want Settings to show the release.
3. After the deploy, run **Smoke Check** (Actions, Run workflow). Nothing runs it automatically after a deploy.

## Go back

Netlify, Deploys, publish an older deploy. The database only moves forward. Migrations are expand-only, so the older frontend keeps working, but do not run a contract migration in a release you may roll back ([migrations.md](migrations.md)).

## Yearly review

Things that expire without anyone touching the code. Put the date you did each on its line.

- [ ] **Node LTS, April 2027**: Node 22 leaves LTS. Move `.nvmrc`, `netlify.toml` (`NODE_VERSION`), the `engines` fields and the `setup-node` inputs together, in one pull request.
- [ ] **`PG_MAJOR` in `backup.yml`** against the Postgres major Supabase runs (Project Settings, Database). `pg_dump` must be at least the server's, or the backup fails the week Supabase upgrades.
- [ ] **The Supabase CA** (`DATABASE_CA`): check its expiry and replace the secret (GitHub and, for the build, Netlify) before it passes.
- [ ] **The `age` key**: both offline copies of the private key still exist and still open a recent backup (the restore drill, [restore.md](restore.md)).
- [ ] **Dependabot majors**: re-read the `ignore` entries in `.github/dependabot.yml` (vite, preact, `@types/node`) and the Tailwind and Supabase majors. Migrate on purpose, or keep ignoring.
- [ ] Rotate the secrets you decided to rotate yearly ([secret-rotation.md](secret-rotation.md)).
