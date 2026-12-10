# Maintaining a downstream

How to keep a deployment (a repository made from this template) in step with the template, so an update is a merge with nothing to resolve.

## Rules

1. **A change every deployment would want goes to the template first.** Merge it there through a pull request with CI, then take it into the deployment with `npm run upgrade`. Never fix the same thing in both.
2. **A change only this deployment wants goes in its own files**: `instance/`, the icons it generated, `.env`, and the repository, Netlify and Supabase variables ([customization surface](customization-surface.md)). The template never tracks these.
3. **Do not edit shared files in the deployment.** They conflict on the next update. If you keep needing one, open an issue on the template: a recurring need is a candidate for a new config key.

## Take a template release

```bash
git checkout -b chore/upgrade-<tag>
npm run upgrade               # preview: new commits, files that run with your secrets, files you changed outside the surface
npm run upgrade -- --apply    # merge upstream/main (git rerere on, so a conflict you resolve once stays resolved)
npm ci && npm run doctor && npm test
```

Push and open the pull request. Read the preview first: it names the changes that run with your credentials (workflows, the build) and warns about any file you and the template both changed outside the surface.

Release notes are in [CHANGELOG.md](../CHANGELOG.md). Do a line headed "Required action" **before** the merge reaches production (for example a renamed secret). The next build applies a new migration. The template adds columns and tables in one release and removes them in a later one ([migrations](runbooks/migrations.md)), so old and new code both run against the new schema.

A repository with no shared history with the template needs `npm run upgrade -- --bridge --yes` once. Never run it twice.

## Check an update before you merge

Safe to merge when:

- the merge reports 0 conflicts, or the conflicts are only in `frontend/public/` (keep yours: `git checkout --ours frontend/public`);
- `npx biome ci .`, `npm run typecheck`, `npm test` and `npm run build -w frontend && npm run check:budget` pass;
- the deploy preview looks like production: brand name, colours, icons, home screen entry. No test sees a deploy, so compare by eye.

The template tags `main` (`vMAJOR.MINOR.PATCH`; [release rules](runbooks/releases.md)). A deployment may merge every tag or skip some.
