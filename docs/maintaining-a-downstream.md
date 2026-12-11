# Maintaining a downstream

How to keep a deployment (a repository made from this template) in step with the template, so an update is a merge with nothing to resolve.

## Rules

1. **A change every deployment would want goes to the template first.** Merge it there through a pull request with CI, then take it into the deployment with `npm run upgrade`. Never fix the same thing in both.
2. **A change only this deployment wants goes in its own files**: `instance/spotter.config.json`, `instance/logo.svg` (or `instance/icons/`), `.env.local` and `.env.production`, and the repository, Netlify and Supabase variables ([customization surface](customization-surface.md)). The template never tracks these.
3. **Do not edit shared files in the deployment.** They conflict on the next update. If you keep needing one, open an issue on the template: a recurring need is a candidate for a new config key.

## Take a template release

```bash
git checkout -b chore/upgrade-<tag>
npm run upgrade               # preview of the latest release (or --to <tag>): changelog since your version, required actions, where each changed file runs with your secrets, files you changed outside the surface
npm run upgrade -- --apply    # merge that tag (git rerere on, so a conflict you resolve once stays resolved) and record it in instance/template-version
npm ci && npm run doctor && npm test
```

Push and open the pull request. Read the preview first: it groups every changed file by where it runs with your secrets (npm ci, workflows, the build, migrations, the coach and tools, the app) and warns about any file you and the template both changed outside the surface.

The preview prints the [CHANGELOG.md](../CHANGELOG.md) sections since your version. Do a line headed "Required action" **before** the merge reaches production (for example a renamed secret): `--apply` stops on one until you add `--ack-required`. The next build applies a new migration. The template adds columns and tables in one release and removes them in a later one ([migrations](runbooks/migrations.md)), so old and new code both run against the new schema. What a release may change and what it must announce: [compatibility.md](compatibility.md).

## Dependency updates

**The template owns dependency bumps; a deployment takes them with `npm run upgrade`.** Both repositories carry the same `.github/dependabot.yml`, and Dependabot has no setting that limits it to one repository, so it opens the same bump pull requests in both. A bump merged in the deployment then conflicts with the template's on the next upgrade, at least in `package-lock.json`.

- In a deployment, the **Dependabot scope** workflow (`.github/workflows/dependabot-scope.yml`) closes each pull request Dependabot opens, with a comment pointing here. In the template it does not run: the job checks the template's numeric repository id, which a rename or transfer keeps.
- Keep Dependabot alerts on, and security updates off (they would be closed too): an alert tells you about an advisory, and the template's bump reaches you with the next upgrade.
- To take a fix before the template has it, reopen the closed pull request and merge it: the workflow acts only when one is opened. Expect a conflict in `package-lock.json` on the next upgrade; take the template's side and run `npm ci`.

A repository with no shared history with the template needs `npm run upgrade -- --bridge --yes` once. Never run it twice.

## Check an update before you merge

Safe to merge when:

- the merge reports 0 conflicts;
- `npx biome ci .`, `npm run typecheck`, `npm test` and `npm run build -w frontend && npm run check:budget` pass;
- the deploy preview looks like production: brand name, colours, icons, home screen entry. No test sees a deploy, so compare by eye.

The template tags `main` (`vMAJOR.MINOR.PATCH`; [release rules](runbooks/releases.md)). A deployment may merge every tag or skip some; `npm run upgrade` refuses only a tag older than `instance/template-version`.
