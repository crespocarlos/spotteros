# Contributing

Keep changes small. [AGENTS.md](AGENTS.md) is the working guide (stack, commands, conventions).

## Run it

Node 22.22.1 or newer (`.nvmrc`). Tests and checks need no database and no API key.

```bash
npm ci
npm run dev                                         # Vite dev server on :5173
npm test                                            # node suites, UI tests, typecheck
npx biome ci .                                      # lint and format (npm run check fixes)
npm run knip                                        # unused files, exports, dependencies
npm run build -w frontend && npm run check:budget   # run if you touch frontend/
```

The budget check needs a build with the Supabase client: with no `.env.local`, build with placeholders (`VITE_SUPABASE_URL=https://x.supabase.co VITE_SUPABASE_ANON_KEY=x`), as CI does ([docs/toolchain.md](docs/toolchain.md#budget)).

Run the first three checks before you open a PR.

## Rules

- Biome sets the style. Do not add ESLint or Prettier.
- Migrations are expand-only: add a new file in `db/migrations/`, never edit an applied one, do not drop, rename or retype a column ([docs/runbooks/migrations.md](docs/runbooks/migrations.md#expand-deploy-contract)).
- A new table needs row-level security, a policy and a line in `db/rls-contract.ts`.
- The frontend has a size budget (`npm run check:budget`). New code goes in the entry; a lazy chunk is only for a large, rarely opened screen ([docs/toolchain.md](docs/toolchain.md#budget)).
- Do not commit secrets or an env file (`.env.local`, `.env.production`).

## Pull requests

One concern per PR. Add or update a test for a behaviour change. Say what changed and how you checked it.

## Bugs

Open an issue with the bug report form. For a security problem follow [SECURITY.md](SECURITY.md) instead.

By contributing you agree that your work is released under the [MIT licence](LICENSE).
