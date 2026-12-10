# GitHub settings

Settings that live in the GitHub UI, not in the repository. Set them once and re-check after a transfer or a new fork. None can be tested from the repository.

## Branch protection (Settings, Branches, rule for `main`)

- [ ] **Require a pull request before merging.** Zero approvals is fine for a one-person project; the point is that CI runs first.
- [ ] **Require status checks to pass**: the four jobs of `ci.yml` (test, typecheck and lint, build and budget, UI tests; names are in the file). Require branches to be up to date.
- [ ] **Block force pushes** and **deletion** of `main`.
- [ ] Do not allow bypassing the rule. You can still merge once the checks are green.
- The Netlify **production branch** is `main` (Netlify, Site settings, Build and deploy). Branch deploys and previews are off (`netlify.toml`).

## Secret scanning and security (Settings, Code security)

- [ ] **Secret scanning** on, and **push protection** on (a push containing a key is refused).
- [ ] **Dependabot alerts** and **Dependabot security updates** on. `.github/dependabot.yml` already opens weekly version updates (npm grouped, GitHub Actions).
- [ ] **Private vulnerability reporting** on (`SECURITY.md` asks people to use it or the support address).
- [ ] Code scanning is optional.

## Actions (Settings, Actions)

- [ ] General: workflow permissions **read repository contents only** by default. Each workflow asks for what it needs (`issues: write` for the run, backup, smoke and video issues). "Allow GitHub Actions to create and approve pull requests" off.
- [ ] Allow actions from GitHub and from **pinned** SHAs only (`scripts/workflows.test.ts` fails on an unpinned action).
- [ ] Environment **`production`** (Settings, Environments): required reviewers = you, deployment branches = `main` only, secrets `DATABASE_URL_DIRECT` and `DATABASE_CA` (used by `migrate.yml`). The workflow also refuses any ref but `main` (`if: github.ref == 'refs/heads/main'`, no `ref` input), so a forgotten branch rule is not the only guard. Read what is on `main` before you approve a run: the approval shows the run, not the code.
- [ ] Environment **`backup`** (home of `BACKUP_DATABASE_URL`; `backup.yml` uses `environment: backup`): deployment branches = `main` only, **no required reviewers** (a scheduled job cannot wait for an approval). The owner-level database URL is then unreadable by a workflow file on any other branch.
- [ ] Repository secrets: `COACH_API_KEY`, `DATABASE_URL`, `DATABASE_CA`, `BACKUP_AGE_PUBLIC_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. In the `backup` environment: `BACKUP_DATABASE_URL` (no `sslmode=`; the job refuses one). Optional variable: `COACH_MAX_USERS_PER_RUN`.
- [ ] Before the first backup run, verify the pinned `upload-artifact` SHA. A wrong one fails the backup at "Set up job", before any issue can open.
  ```bash
  gh api repos/actions/upload-artifact/git/ref/tags/v4.6.2 --jq .object.sha
  ```
  It must print `ea165f8d65b6e75b540449e92b4886f43607fa02`.
- [ ] Artifact and log retention: keep the default. The backup sets its own 30 days.

## Dependabot pull requests

Triage **after your launch changes are merged**, **one pull request at a time, CI green**. Merging dependency PRs while other changes are in flight causes `package-lock.json` conflicts. The `vite` group has no `update-types` filter, so a major would ride in the same PR as safe minors; `dependabot.yml` therefore ignores the three majors below.

Merge in this order, safest first:

1. GitHub Actions bumps (`actions/checkout`, `actions/setup-node`). The workflow test checks every `uses:` is still pinned by SHA with a version comment. Merge when CI is green.
2. The `@supabase/*` group. Check `npm run test:frontend` and the bundle: `npm run build -w frontend && npm run check:budget`.
3. The Anthropic SDK (`@anthropic-ai/sdk`). The coach tests use an injected client, so also run one `coach:generate --fallback-only` locally.
4. Every other patch or minor.
5. **TypeScript last, and alone.** A minor can change what `npm run typecheck` reports; merging it alone names the cause of a break.

Never merge these until you choose to migrate on purpose (ignored in `.github/dependabot.yml`):

- `@types/node` **26**. The runtime is Node 22; `@types/node` is `^24`, the line that matches what the toolchain strips and runs.
- **vite 8**. The PWA plugin, the Preact preset and the Tailwind plugin must support it first.
- **preact 11**. A major framework change: it needs its own migration and a look at the bundle budget.

If Dependabot opens one anyway, comment exactly `@dependabot ignore this major version` on that pull request (a plain sentence is not a command) and close it. The pull requests #32 to #41 were not mapped to packages: match them by title.

## Releases

Tags and the changelog: [releases.md](releases.md).
