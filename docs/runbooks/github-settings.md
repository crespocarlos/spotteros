# GitHub settings

Settings that live in the GitHub UI, not in the repository. Do them once; re-check after a transfer or a new fork. None of them can be tested here.

## Branch protection (Settings, Branches, rule for `main`)

- [ ] **Require a pull request before merging** (at least 0 approvals is fine for a one-person project; the point is that CI runs first).
- [ ] **Require status checks to pass**: the four jobs of `ci.yml` (test, typecheck and lint, build and budget, UI tests; their names are in the file). Require branches to be up to date.
- [ ] **Block force pushes** and **deletion** of `main`.
- [ ] Do not allow bypassing the rule (you can still merge once the checks are green).
- The Netlify **production branch** is `main` (Netlify, Site settings, Build and deploy). Branch deploys and previews are off (`netlify.toml`).

## Secret scanning and security (Settings, Code security)

- [ ] **Secret scanning** on, and **push protection** on (a push containing a key is refused).
- [ ] **Dependabot alerts** on, and **Dependabot security updates** on. `.github/dependabot.yml` already opens weekly version updates (npm grouped, GitHub Actions).
- [ ] **Private vulnerability reporting** on (`SECURITY.md` asks people to use it or the support address).
- [ ] Code scanning is optional.

## Actions (Settings, Actions)

- [ ] General: workflow permissions **read repository contents only** by default (each workflow asks for what it needs: `issues: write` for the run, backup, smoke and video issues). "Allow GitHub Actions to create and approve pull requests" off.
- [ ] Allow actions from GitHub and from **pinned** SHAs only (`scripts/workflows.test.ts` fails when a workflow uses an unpinned action).
- [ ] Environment **`production`** (Settings, Environments): required reviewers = you, deployment branches = `main` only, secrets `DATABASE_URL_DIRECT` and `DATABASE_CA` (used by `migrate.yml`). The workflow itself also refuses any ref but `main` (`if: github.ref == 'refs/heads/main'`, no `ref` input), so a forgotten branch rule is not the only guard. Read what is on `main` before you approve a run: the approval shows the run, not the code.
- [ ] Environment **`backup`** (recommended home of `BACKUP_DATABASE_URL`; `backup.yml` uses `environment: backup`): deployment branches = `main` only, **no required reviewers** (a scheduled job cannot wait for an approval). The owner-level database URL is then not readable by a workflow file on any other branch.
- [ ] Repository secrets: `ANTHROPIC_API_KEY`, `DATABASE_URL`, `DATABASE_CA`, `BACKUP_AGE_PUBLIC_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. In the `backup` environment: `BACKUP_DATABASE_URL` (no `sslmode=` in it; the job refuses one). Variable (optional): `COACH_MAX_USERS_PER_RUN`.
- [ ] Before merging the operations PR, verify the pinned `upload-artifact` SHA (a wrong one fails the backup at "Set up job", before any issue can open): `gh api repos/actions/upload-artifact/git/ref/tags/v4.6.2 --jq .object.sha` must print `ea165f8d65b6e75b540449e92b4886f43607fa02`.
- [ ] Artifact and log retention: the default is fine; the backup sets its own 30 days.

## Dependabot pull requests: triage

Do this **after the stack is merged** (#49, #50, #51 and the operations PR), **one pull request at a time, CI green**: merging dependency PRs while the stack is in flight causes `package-lock.json` conflicts. The `vite` group has no `update-types` filter, so a major rides in the same PR as safe minors; `dependabot.yml` therefore ignores the three majors below, and you merge what is left.

Order, safest first:

1. The GitHub Actions bumps (`actions/checkout`, `actions/setup-node`): the workflow test checks every `uses:` is still pinned by SHA with a version comment; merge when CI is green.
2. The `@supabase/*` group (check `npm run test:frontend` and the bundle: `npm run build -w frontend && npm run check:budget`).
3. The Anthropic SDK (`@anthropic-ai/sdk`; the coach tests use an injected client, so also run one `coach:generate --fallback-only` locally).
4. Everything else that is a patch or minor.
5. **TypeScript last, and alone**: a minor can change what `npm run typecheck` reports; merge it by itself so a break names its cause.

Never merge, until you choose to migrate on purpose (these are ignored in `.github/dependabot.yml`):

- `@types/node` **26** (the runtime is Node 22; `@types/node` is `^24`, the line that matches what the toolchain strips and runs),
- **vite 8** (the PWA plugin, the Preact preset and the Tailwind plugin must support it first),
- **preact 11** (a major framework change: needs its own migration and a look at the bundle budget).

If Dependabot opens one anyway, comment exactly `@dependabot ignore this major version` on that pull request (a plain sentence is not a command) and close it. I could not map the pull request numbers (#32 to #41) to packages from here: match them by title.

## Releases

Tags and the changelog: [releases.md](releases.md).
