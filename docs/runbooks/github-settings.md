# GitHub settings

Settings that live in the GitHub UI, not in the repository. Set them once and re-check after a transfer or a new fork.

## Branch protection (Settings, Branches, rule for `main`)

- [ ] Require a pull request before merging. Zero approvals is fine for one person; CI runs first.
- [ ] Require the four jobs of `ci.yml` to pass, and branches to be up to date.
- [ ] Block force pushes and deletion of `main`. Do not allow bypassing.
- The Netlify production branch is `main`. Branch deploys and previews are off (`netlify.toml`).

## Security (Settings, Code security)

- [ ] Secret scanning and push protection on.
- [ ] Dependabot alerts on. In the template, security updates on too (`.github/dependabot.yml` opens the weekly version updates). In a deployment, security updates off: the **Dependabot scope** workflow closes every Dependabot pull request there, and the fix arrives with an upgrade ([maintaining-a-downstream.md](../maintaining-a-downstream.md#dependency-updates)).
- [ ] Private vulnerability reporting on (`SECURITY.md` points to it).

## Actions (Settings, Actions)

- [ ] Workflow permissions: read repository contents only. Each workflow asks for what it needs. "Allow GitHub Actions to create and approve pull requests" off.
- [ ] Allow actions from GitHub and from pinned SHAs only (`scripts/workflows.test.ts` fails on an unpinned action).
- [ ] Environment `production`: required reviewers = you, deployment branches = `main` only, secrets `DATABASE_URL_DIRECT` and `DATABASE_CA` (optional) (`migrate.yml`). The workflow also refuses any ref but `main`. Read what is on `main` before you approve a run: the approval shows the run, not the code.
- [ ] Environment `backup`: deployment branches = `main` only, **no required reviewers** (a scheduled job cannot wait for approval). Secret `BACKUP_DATABASE_URL`: no `sslmode=`, the job refuses one. A workflow file on another branch cannot read it.
- [ ] Repository secrets: `COACH_API_KEY`, `DATABASE_URL`, `DATABASE_CA` (optional), `BACKUP_AGE_PUBLIC_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Optional variables: `COACH_MAX_USERS_PER_RUN`, `ENABLE_SCHEDULED` ([README.md](README.md)).
- [ ] Verify the pinned `upload-artifact` SHA before the first backup run ([restore.md](restore.md)).

Where each secret is used: [security.md](security.md), "Where the secrets live".

## Dependabot pull requests

Triage after launch changes are merged, one pull request at a time, CI green. Parallel dependency PRs cause `package-lock.json` conflicts. Order:

1. GitHub Actions bumps. The workflow test checks each `uses:` is still pinned by SHA with a version comment.
2. The `@supabase/*` group: `npm run test:frontend`, then `npm run build -w frontend && npm run check:budget`.
3. `@anthropic-ai/sdk`: the coach tests inject a client, so also run one `coach:generate --fallback-only` locally.
4. Every other patch or minor.
5. TypeScript last, and alone: a minor can change what `npm run typecheck` reports.

`.github/dependabot.yml` ignores these majors until you migrate on purpose:

- `@types/node` 26: the runtime is Node 22 and `@types/node` is `^24`.
- vite 8: the PWA, Preact preset and Tailwind plugins must support it first.
- preact 11: needs its own migration and a bundle-budget check.

If Dependabot opens one anyway, comment exactly `@dependabot ignore this major version` on it and close it.