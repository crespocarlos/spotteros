# Maintaining a downstream

How to keep a deployment (a repository made from this template, such as the owner's own app) in step with the template, so an update is a merge with nothing to resolve. The template is the one place shared code changes.

## Rules

1. **A change every deployment would want goes to the template first.** Make it in a checkout of the template, merge it there through a pull request with CI, then take it into the deployment with `npm run upgrade`. Never fix the same thing in both.
2. **A change only this deployment wants goes in its own files**: `instance/` (name, theme, logo), the icons it generated, `.env`, and the repository, Netlify and Supabase variables. The list is [the customization surface](customization-surface.md). The template never tracks these, so a merge never touches them.
3. **Do not edit shared files in the deployment.** They diverge from the template and conflict on the next update. If you keep needing one, open an issue on the template: a recurring need is a candidate for a new config key.

Before a pull request in a deployment, ask whether it belongs upstream. If yes, it goes there first.

## Take a template release

```bash
git checkout -b chore/upgrade-<tag>
npm run upgrade               # preview: new commits, files that run with your secrets, files you changed outside the surface
npm run upgrade -- --apply    # merge upstream/main (git rerere on, so a conflict you resolve once stays resolved)
npm ci && npm run doctor && npm test
```

Push and open the pull request. Read the preview first: it names the changes that run with your credentials (the workflows, the build) and warns about any file you and the template both changed outside the surface.

Release notes are in [CHANGELOG.md](../CHANGELOG.md). Do a line headed "Required action" **before** the merge reaches production (for example a renamed secret). The next build applies a new migration. The template adds columns and tables in one release and removes them in a later one ([migrations](runbooks/migrations.md)), so the old and new code both run against the new schema.

A repository with no shared history with the template needs `npm run upgrade -- --bridge --yes` once. Never run it twice.

## Check an update before you merge

An update is safe to merge when:

- the merge reports 0 conflicts, or the conflicts are only in `frontend/public/` (keep your version: `git checkout --ours frontend/public`);
- `npx biome ci .`, `npm run typecheck`, `npm test` and `npm run build -w frontend && npm run check:budget` pass;
- the deploy preview of the pull request looks like production: the brand name, the colours, the icons and the home screen entry. A deployment with its own theme compares the preview to the production page side by side.

Check the preview by eye. No test sees a deploy.

## Releases

The template tags `main` (`vMAJOR.MINOR.PATCH`) and writes release notes in its CHANGELOG ([release rules](runbooks/releases.md)). A deployment merges `upstream/main`, so it may merge every tag or skip some and merge later.

## Drill

After the first public release, run one update end to end: add a one-line docs change to the template, tag a patch release, take it into the deployment on a branch, and confirm the merge has 0 conflicts and the deploy preview matches production. Record the outcome in the deployment's own notes.
