# Maintaining a downstream

How to keep a deployment (a repository made from this template) in step with the template, so an update is a merge with nothing to resolve.

## Rules

1. **A change every deployment would want goes to the template first.** Merge it there through a pull request with CI, then take it into the deployment with `npm run upgrade`. Never fix the same thing in both.
2. **A change only this deployment wants goes in its own files**: `instance/spotter.config.json`, `instance/logo.svg` (or `instance/icons/`), `.env.local` and `.env.production`, and the repository, Netlify and Supabase variables ([customization surface](customization-surface.md)). The template never tracks these.
3. **Do not edit shared files in the deployment.** They conflict on the next update. If you keep needing one, open an issue on the template: a recurring need is a candidate for a new config key.

## Take a template release

On a branch, preview with `npm run upgrade`, merge with `npm run upgrade -- --apply`, check and open a pull request: the commands, the preview, Required actions, the bridge and when it is safe to merge are in [self-hosting.md](self-hosting.md#updating-from-the-template).

## Dependency updates

**The template owns dependency bumps; a deployment takes them with `npm run upgrade`.** Both repositories carry the same `.github/dependabot.yml`, and Dependabot has no setting that limits it to one repository, so it opens the same bump pull requests in both. A bump merged in the deployment then conflicts with the template's on the next upgrade, at least in `package-lock.json`.

- In a deployment, the **Dependabot scope** workflow (`.github/workflows/dependabot-scope.yml`) closes each pull request Dependabot opens, with a comment pointing here. In the template it does not run: the job checks the template's numeric repository id, which a rename or transfer keeps.
- Keep Dependabot alerts on, and security updates off (they would be closed too): an alert tells you about an advisory, and the template's bump reaches you with the next upgrade.
- To take a fix before the template has it, reopen the closed pull request and merge it: the workflow acts only when one is opened. Expect a conflict in `package-lock.json` on the next upgrade; take the template's side and run `npm ci`.
