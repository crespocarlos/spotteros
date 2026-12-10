# Contributing

Thanks for helping. This is a small project, so keep changes small too. The working guide is [AGENTS.md](AGENTS.md): stack, commands, conventions and where things live.

## Run it

Node 22.18 or newer is required (`.nvmrc`).

```bash
npm ci
npm run dev        # Vite dev server on :5173
```

Tests and checks need no database and no API key:

```bash
npm test                                            # node suites, UI tests, typecheck
npx biome ci .                                      # lint and format (npm run check fixes)
npm run knip                                        # unused files, exports, dependencies
npm run build -w frontend && npm run check:budget   # build, then the size budget
```

Run the first three before you open a PR. Run the build check if you touch `frontend/`.

## Rules that matter

- Style is set by Biome. Do not add ESLint or Prettier.
- Migrations are expand-only: add a new file in `db/migrations/`, never edit an applied one, and do not drop, rename or retype a column. See `docs/runbooks/migrations.md`.
- A new table needs row-level security, a policy and a line in `db/tests/inventory-lib.ts`.
- The frontend entry is at its size budget. Put new code in a lazy chunk.
- Do not commit secrets or a `.env` file.

## Pull requests

- One concern per PR.
- Add or update a test for a behaviour change.
- Say what changed and how you checked it.

## Reporting bugs

Open an issue with the bug report form. Give the steps, what you expected and what happened. For a security problem do not open an issue: follow [SECURITY.md](SECURITY.md).

By contributing you agree that your work is released under the [MIT licence](LICENSE).
