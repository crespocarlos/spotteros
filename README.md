# SpotterOS

[![CI](https://github.com/crespocarlos/spotteros/actions/workflows/ci.yml/badge.svg)](https://github.com/crespocarlos/spotteros/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/crespocarlos/spotteros?include_prereleases)](https://github.com/crespocarlos/spotteros/releases)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.18-339933.svg)](.nvmrc)

A working example of an LLM planner with deterministic guardrails, inside a self-hosted fitness PWA you can rebrand and run for a small group.

The coach writes a new training block (4 weeks by default, `COACH_BLOCK_WEEKS`) from each person's history, preferences and session feedback. Code owns every number: sets, reps, rest, volume bands, the phase and the time budget. The model chooses one exercise per slot from a short list of candidates in a curated bank, and writes the day briefs and the block note. Validators reject a plan that breaks a hard rule, a deterministic fallback plans the block when the model fails or no key is set, and an offline eval measures plan quality with no key or database ([docs/coach.md](docs/coach.md), [docs/coach-quality.md](docs/coach-quality.md)).

You host your own copy: your Supabase project, your Netlify site, your model API key. It is built for a handful of people the operator knows, not for a public service.

> **Bring your own key.** The project ships no model key. Create one with your model provider (Anthropic by default, [docs/coach.md](docs/coach.md)) and add it as the `COACH_API_KEY` secret. You pay for the calls, so set a spend limit before you invite anyone. No key at all: the repository variable `COACH_FALLBACK_ONLY=true` runs the coach with its deterministic planner alone ([docs/self-hosting.md](docs/self-hosting.md#no-model-key)).

## Try it in one command

```bash
git clone <this repository> && cd spotteros && npm ci
npm run demo                   # prints http://127.0.0.1:5180/ (another port: npm run demo -- --port <n>)
```

The real app on your machine, signed in as a demo person with a block from the coach's fallback planner and two weeks of logged workouts. No account, no key, no env file, no network: the app talks to the in-memory fake Supabase of the browser tests. Start a workout, log sets, open Progress. A restart starts again; Ctrl-C stops it. It shows your brand when `instance/spotter.config.json` exists.

## Quick start

```bash
git clone <this repository> && cd spotteros
nvm use                        # Node 22.18 or newer (.nvmrc)
npm ci
npm test                       # needs no database, key or env file
npm run coach:generate -- --fallback-only --profile beginner-strength-3d-gym   # a sample plan, no account needed (`-- --profile list` names the others)
npm run setup                  # asks for your app's name and your Supabase values, writes instance/spotter.config.json and .env.local (or .env.production), prints what is left
npm run dev                    # http://localhost:5173
```

A deployment needs a Supabase project, a Netlify site and GitHub Actions, set up in order in [docs/self-hosting.md](docs/self-hosting.md#steps). `npm run setup` does the local part of those steps (the name, the env file, a migrate after you confirm the host, `npm run doctor`) and prints the rest as a numbered checklist; it never replaces an env file and never prints a password or key. `--dry-run` writes nothing. The manual way still works: `cp .env.example .env.local` and fill it in.

**The command-line tools read `.env.local` by default, and your production values only with `--prod`.** Keep a local or development database in `.env.local` and production in `.env.production`; `npm run migrate`, `coach:run` and the admin scripts reach production only when you type `--prod`, and `migrate` also asks for `--yes` before it writes to a database that is not on your machine. A variable already set in your shell wins over both files, so read the host each tool prints before you confirm. A plain `.env` stops every command until you rename it. `SPOTTER_NO_DOTENV=1` makes every command ignore the files.

## Documentation

Stack, commands and conventions: [AGENTS.md](AGENTS.md). Architecture map: [docs/architecture.md](docs/architecture.md). What you can configure, what you can only patch and what is not supported: [docs/customization-surface.md](docs/customization-surface.md#what-is-supported).

| Topic | Where |
|---|---|
| Set up your deployment step by step, every environment variable, operating it | [docs/self-hosting.md](docs/self-hosting.md) |
| Name, colours, logo, operator facts in the privacy notice | [instance/README.md](instance/README.md) |
| Your duties as the data controller: what is stored where, what you decide | [docs/you-are-the-controller.md](docs/you-are-the-controller.md) |
| Launch checklist; all workflows and runbooks | [docs/runbooks/launch.md](docs/runbooks/launch.md), [docs/runbooks/README.md](docs/runbooks/README.md) |
| Sign-in design; Supabase project setup | [docs/auth.md](docs/auth.md), [docs/runbooks/supabase-cutover.md](docs/runbooks/supabase-cutover.md) |
| Row-level security | [docs/rls.md](docs/rls.md) |
| Coach and exercise bank | [docs/coach.md](docs/coach.md) |
| Toolchain, CI, budgets | [docs/toolchain.md](docs/toolchain.md) |
| Phone browser tests | [docs/e2e.md](docs/e2e.md) |
| Response headers and CSP | [docs/runbooks/csp.md](docs/runbooks/csp.md) |
| Migrations | [docs/runbooks/migrations.md](docs/runbooks/migrations.md) |
| Backups and restore | [docs/runbooks/restore.md](docs/runbooks/restore.md) |
| Releases | [docs/runbooks/releases.md](docs/runbooks/releases.md), [CHANGELOG.md](CHANGELOG.md) |
| GitHub repository settings | [docs/runbooks/github-settings.md](docs/runbooks/github-settings.md) |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## License

MIT ([LICENSE](LICENSE)). Third-party licences: [THIRD_PARTY.md](THIRD_PARTY.md).
