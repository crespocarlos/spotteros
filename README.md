# SpotterOS

[![CI](https://github.com/crespocarlos/spotteros/actions/workflows/ci.yml/badge.svg)](https://github.com/crespocarlos/spotteros/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/crespocarlos/spotteros?include_prereleases)](https://github.com/crespocarlos/spotteros/releases)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.18-339933.svg)](.nvmrc)

A self-hosted fitness PWA with an AI workout planner. The coach writes a new training block (4 weeks by default, `COACH_BLOCK_WEEKS`) from each person's history, preferences and session feedback. You host your own copy: your Supabase project, your Netlify site, your model API key.

> **Bring your own key.** The project ships no model key. Create one with your model provider (Anthropic by default, [docs/coach.md](docs/coach.md)) and add it as the `COACH_API_KEY` secret. You pay for the calls, so set a spend limit before you invite anyone. Without a key only a manual `coach:run -- --fallback-only` works; the scheduled workflow needs it.

## Quick start

```bash
git clone <this repository> && cd spotteros
nvm use                        # Node 22.18 or newer (.nvmrc)
npm ci
npm test                       # needs no database, key or .env
npm run coach:generate -- --fallback-only --profile beginner-strength-3d-gym   # a sample plan, no account needed (`-- --profile list` names the others)
cp .env.example .env           # fill the three VITE_* lines to run against your own Supabase project
npm run dev                    # http://localhost:5173
```

The app needs a Supabase project ([docs/runbooks/supabase-cutover.md](docs/runbooks/supabase-cutover.md)) and, for plans, `COACH_API_KEY`.

**The `.env` you create holds your real, production values.** The command-line tools read it from any directory, so do not run `npm run migrate`, `coach:run` or the admin scripts unless you mean to change production. `SPOTTER_NO_DOTENV=1` makes every command ignore the file.

## Documentation

Stack, commands and conventions: [AGENTS.md](AGENTS.md). Architecture map: [docs/architecture.md](docs/architecture.md). What you can configure, what you can only patch and what is not supported: [docs/customization-surface.md](docs/customization-surface.md#what-is-supported).

| Topic | Where |
|---|---|
| Set up your deployment, environment variables, operating it | [docs/self-hosting.md](docs/self-hosting.md) |
| Name, colours, logo, operator facts in the privacy notice | [instance/README.md](instance/README.md) |
| First launch; all workflows and runbooks | [docs/runbooks/launch.md](docs/runbooks/launch.md), [docs/runbooks/README.md](docs/runbooks/README.md) |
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
