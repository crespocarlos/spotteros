# Maintaining a downstream

How to keep a deployment (a repository made from this template, such as the owner's own app) in step with the template, so an update is a merge with nothing to resolve. The deployment is a downstream: the template is the one place shared code changes.

## The three rules

1. **A change that every deployment would want goes to the template first.** Make it in a checkout of the template, merge it there through a pull request with CI, then take it into the deployment with `npm run upgrade` (below). Never fix the same thing separately in both.
2. **A change only this deployment wants goes in its own files**: `instance/` (name, theme, logo), the icons it generated, `.env` and the repository, Netlify and Supabase variables. The full list is [the customization surface](customization-surface.md); the template never tracks these, so a merge never touches them.
3. **No edits to shared files in the deployment.** A shared file edited in the deployment diverges from the template and conflicts on the next update. When you keep needing one, open an issue on the template: a recurring need is a candidate for a new config key.

Before opening a pull request in a deployment, ask: does this belong upstream? If yes, it does not go here first.

## Taking a template release

```bash
git checkout -b chore/upgrade-<tag>
npm run upgrade               # preview: the new commits, the files that run with your secrets, the files you changed outside the surface
npm run upgrade -- --apply    # merge upstream/main (git rerere on, so a conflict you resolve once stays resolved)
npm ci && npm run doctor && npm test
```

Then push and open the pull request. Read the preview first: it names the changes that run with your credentials (the workflows, the build) and warns about any file you and the template both changed outside the surface. Release notes are in [CHANGELOG.md](../CHANGELOG.md); a line headed "Required action" there must be done **before** the merge reaches production (for example a renamed secret). A new migration is applied by the next build, and the template only adds columns and tables in one release and removes them in a later one ([migrations](runbooks/migrations.md)), so the old and new code both run against the new schema.

The one exception: a repository with no shared history with the template needs `npm run upgrade -- --bridge --yes` once. Never run it twice.

## Checking an update before you merge it

An update is safe to merge when:

- the merge reports 0 conflicts, or the conflicts are only in `frontend/public/` (keep your version: `git checkout --ours frontend/public`);
- `npx biome ci .`, `npm run typecheck`, `npm test` and `npm run build -w frontend && npm run check:budget` pass;
- the deploy preview of the pull request looks as the production site does: the brand name, the colours, the icons and the home screen entry. A deployment that has its own theme compares the preview to the production page side by side.

Do the preview check by eye; no test sees a deploy.

## Releases

The template tags `main` (`vMAJOR.MINOR.PATCH`) and writes the release notes in its CHANGELOG ([release rules](runbooks/releases.md)). A deployment may merge every tag or skip some: it merges `upstream/main`, so skipping a tag only means merging later.

## Drill

After the first public release, run one update end to end as a drill: add a one-line docs change to the template, tag a patch release, take it into the deployment on a branch, and confirm the merge has 0 conflicts and the deploy preview matches production. Record the outcome in the deployment's own notes.
