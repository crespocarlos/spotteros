# Releases

A release is a **tag on `main`** and a GitHub release, so "what changed since last month" has an answer. [CHANGELOG.md](../../CHANGELOG.md) is the owner-facing record (friends never see it and the app does not link it); Netlify deploys every merge to `main` anyway, the tag marks the ones you want to be able to go back to.

Versions are `vMAJOR.MINOR.PATCH`: **minor** for something people can see (a screen, a rule), **patch** for fixes and operations, **major** when people must do something (a new sign-in method, an export format change). `v1.0.0` covers Groups 1 to 8 of the production program: when the stack is merged and the launch checklist ([launch.md](launch.md)) is done, set the date in the changelog heading and tag.

**Template releases (SpotterOS).** People who build on the template read the tag, not the commits, so the version says what an upgrade asks of them. **Major**: a change to the customization surface that breaks an existing `instance/` (a removed or renamed config key, a changed meaning, a new required file) or a migration that is not expand-only. **Minor**: a new config key, screen or rule; a new migration (expand-only). **Patch**: fixes and operations. Every change to `instance/spotter.config.schema.json`, to [the customization surface](../customization-surface.md) or to a migration gets its own CHANGELOG line, under the heading of the release it ships in. The template stays `0.x` until the launch checklist below is done for the owner's own deployment; then `v1.0.0`. While it is `0.x`, a change that would be Major ships as a minor bump, with a "Required action" line in the CHANGELOG; from `1.0.0` it is a major bump.

1. On `main`, up to date, gates green (`CEBOLA_NO_DOTENV=1 npm test && npx biome ci . && npm run knip`), **Smoke Check** and the last **Backup Database** green.
2. Tag and release: `git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z`, then `gh release create vX.Y.Z --notes-file <the section of CHANGELOG.md>`. (Settings shows `frontend/package.json`'s version, which is `0.0.0`: bump it in an ordinary pull request only if you want Settings to show the release.)
3. After the deploy, run **Smoke Check** (Actions, Run workflow): nothing runs it by itself after a deploy.

**Going back**: Netlify, Deploys, publish an older deploy. The database only moves forward: migrations are expand-only so the older frontend keeps working, but do not run a contract migration in a release you may roll back ([migrations.md](migrations.md)).

## Yearly review

Things that expire without anyone touching the code. Put the date you did each in the line.

- [ ] **Node LTS, April 2027**: Node 22 leaves LTS then. Move `.nvmrc`, `netlify.toml` (`NODE_VERSION`), the `engines` fields and the `setup-node` inputs together, in one pull request.
- [ ] **`PG_MAJOR` in `backup.yml`** against the Postgres major Supabase runs (Project Settings, Database): `pg_dump` must be at least the server's, or the backup fails the week Supabase upgrades.
- [ ] **The Supabase CA** (`DATABASE_CA`): check its expiry date and replace the secret (GitHub and, for the build, Netlify) before it passes.
- [ ] **The `age` key**: both offline copies of the private key still exist and still open a recent backup (the restore drill, [restore.md](restore.md)).
- [ ] **Dependabot majors**: re-read the `ignore` entries in `.github/dependabot.yml` (vite, preact, `@types/node`) and the Tailwind and Supabase majors: migrate on purpose, or keep ignoring.
- [ ] Rotate the secrets you decided to rotate yearly ([secret-rotation.md](secret-rotation.md)).
