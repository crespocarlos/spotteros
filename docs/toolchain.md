# Toolchain, CI and budgets

How the repository is built, checked and guarded. The working summary is in [AGENTS.md](../AGENTS.md).

## One install, one Node

- One npm workspace (`frontend`) and one root `package-lock.json`: a single `npm ci` installs everything. `coach/`, `lib/`, `db/` and `scripts/` belong to the root package (`"type": "module"`) and have no `package.json` of their own.
- Node **22.18 or newer**, set in `.nvmrc` (22.18.0), `engines.node` and `.npmrc` (`engine-strict=true`). CI reads `.nvmrc` through `node-version-file`; `netlify.toml` sets `NODE_VERSION = "22.18.0"`. 22.18 is the first release that strips TypeScript types by default. Dependabot does not update `.nvmrc`: raise it and `netlify.toml` together by hand.
- The Netlify production command is `npm ci && npm run migrate && npm run build -w frontend`. It builds a static site; there are no functions.

## TypeScript everywhere

- Every source file is ESM `.ts` (no hand-written `.js` outside config files, which `git ls-files '*.js'` proves), run directly by Node type stripping: `.ts` specifiers in imports, `import type` for types, JSON imports with `with { type: 'json' }`, erasable syntax only (no `enum`, no parameter properties).
- `tsconfig.base.json` holds the strict flags: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `isolatedModules`, `noImplicitOverride`, `verbatimModuleSyntax`, `erasableSyntaxOnly`. Five configs extend it, and `npm run typecheck` runs all five, tests included:
  - `tsconfig.json` (lib, db, scripts)
  - `coach/tsconfig.json`
  - `frontend/tsconfig.app.json`
  - `frontend/tsconfig.node.json` (Vite config)
  - `frontend/tsconfig.test.json` (the `node:test` files `frontend/src/**/*.test.ts`: Node types, no DOM; the app project excludes them and does not load Node types)
- `exactOptionalPropertyTypes`: an optional property does not accept an explicit `undefined`. Write `x?: T | undefined` when a caller may pass `undefined` (a prop forwarded from another optional value, an option read from a map).
- A non-null `!` in a source file needs a comment saying why it is safe (Biome's `noNonNullAssertion` is a warning there). Test files may use `!` freely.
- `lib/db/types.ts` is generated. `npm run gen:types` migrates a scratch PGlite database and writes the row types (pg output types: `bigint` and `numeric` are `string`, JSON in text columns is `string`). `npm run gen:types -- --check` (part of `npm test`) fails when the committed file is stale.

## Two code styles, one Biome

`biome.json` at the root covers every package: recommended rules plus the `a11y` group, import organising, floating and misused promise rules, `noExplicitAny`. Two formats avoid reflowing thousands of lines: `frontend/` uses no semicolons at width 100; `coach/`, `lib/`, `db/` and `scripts/` use semicolons at width 200. The husky hook (`.husky/pre-commit`) runs lint-staged, which runs `biome check --write` on staged files in every package.

## Tests

| Command | Runs |
|---|---|
| `npm test` | `test:node`, `test:ui`, `typecheck`, with `CEBOLA_NO_DOTENV=1` |
| `npm run test:node` | `check:suites`, `gen:types --check`, `test:db`, `test:lib`, `test:scripts`, `test:coach`, `test:frontend` (Node's built-in runner, PGlite, no database or key) |
| `npm run test:ui` | Vitest with happy-dom and `@testing-library/preact` (`frontend/src/**/*.test.tsx`; own `frontend/vitest.config.ts` so the PWA and Tailwind plugins stay out) |
| `npm run check:suites` | fails when a `test:*` glob matches no file (`node --test` exits 0 on an empty match) or when a `node --test` script is not run by name from `test:node` (`test:exercises` was removed for that reason: `test:scripts` already globs `scripts/exercises/`) |

## Expand-only migrations

Migrations run in the Netlify build before the frontend is built, so the schema is always ahead of the app and the previous frontend must keep working against it. `db/tests/expand-only.test.ts` rejects, in every migration numbered above `004`: `DROP`, `RENAME`, `ALTER COLUMN ... TYPE`, `ADD COLUMN ... NOT NULL` without a default and `SET NOT NULL`. A file containing `-- approved-destructive: <reason>` is exempt.

The scan ignores comments, strings, quoted identifiers and dollar-quoted function bodies. It is one left-to-right pass, so an apostrophe in a comment cannot hide a later `DROP`. A `DO $$ ... $$` block is code and is scanned. Remove something in a later migration, after the frontend that stopped using it has shipped.

## Frontend bundle

- `frontend/src/supabase.ts` builds the client from `@supabase/auth-js` (`GoTrueClient`, `storageKey` `sb-<project-ref>-auth-token`, `persistSession`, `autoRefreshToken`, no URL detection) and `@supabase/postgrest-js` (a `fetch` that awaits the current session and sets `apikey` and `Authorization`). It exports the repo-owned `DataClient` type that `auth.ts` and `data.ts` use. It replaced `supabase-js` (about 30 kB gzip instead of 60).
- The error reporter and the time-zone sync are one lazy chunk, `clientOps` (`frontend/src/clientOps.ts`, with the pure `errorReport.ts`). The crash screen is another (`Crash`). The entry holds only the `logger`, the `ErrorBoundary` class, the two global listeners in `main.tsx` and one effect in `App.tsx`.
- Every lazy chunk is named in `frontend/lazy-chunks.json` (`vite.config.ts` and `scripts/check-budget.ts` read it). The precache is the shell only (about 199 KiB of the 400 KiB cap since the two home-screen icons left it). Run `npm run check:budget` after every change to the entry and keep new code lazy by default.
- The Progress tab (summary, workout list, calendar, heatmap and the hand-built SVG charts: one chunk, `StatsBody`) and the onboarding form are lazy chunks. `utils/lazyComponent.tsx` shows a skeleton and, on a failed load, an error fallback with a retry. Progress says it needs a connection the first time and offers the retry in place. After a failed retry, or for a chunk-load or MIME error, the button becomes Reload; `main.tsx` also reloads once per session on `vite:preloadError`. Chart.js is gone. Vendor chunks: `preact`, `supabase` (`vite.config.ts`). `build.target` is `es2022` and `safari16`.

### Precache

- **Precached:** the built JS, CSS and HTML, the web manifest and the favicon (`includeAssets` in `vite.config.ts`).
- **Not precached:** every PNG icon, 192 px and apple-touch 180 px included, and every lazy chunk. The OS reads the icons at install time and the sign-in screen's logo needs the network once. The icons are 8-bit palette PNGs, and `frontend/src/manifestIcons.test.ts` checks every manifest icon exists in `public/`.
- **The rule:** the precache holds the app shell and what Today needs (the entry chunk with Today, the plan and the sheets, the vendor chunks `preact` and `supabase`, the CSS, `index.html`), so the app opens and shows the saved block offline. A chunk reached only from a second screen or a one-off flow is lazy, is named in `LAZY_CHUNK_NAMES`, and is cached on first use by a `CacheFirst` runtime route (`lazy-chunks`, 16 entries; hashed names never go stale). Offline, a lazy screen never opened on the device needs the network once.
- `LAZY_CHUNK_NAMES` in `vite.config.ts` feeds `globIgnores`:

| Chunk | Holds |
|---|---|
| `OnboardingForm-*` | the first-run and Preferences form |
| `StatsBody-*` | the Progress tab with its charts |
| `SetsPanel-*` | the sets of an exercise (loaded when a workout starts, so it is cached before it is needed) |
| `exercise-ids-*` | the generated name-to-id map that only blocks saved before ids need (loaded at Start; new blocks carry `id`) |
| `Select-*` | the small component the first-run form and Progress share |

- A chunk that two lazy chunks share is named after one of its modules, so list it too. Watch the `dist/assets` listing when adding code.
- `scripts/check-budget.ts` fails the build when `index.html`, the entry script, its modulepreloads or its stylesheets are missing from the precache (unit-tested in `check-budget.test.ts`).

### Budget

`npm run build -w frontend && npm run check:budget` (`scripts/check-budget.ts`) enforces two limits and prints both numbers:

- initial JavaScript (the entry HTML's module script and its modulepreloads, gzipped): at most 90 kB;
- the real total of every file the generated `sw.js` precaches, uncompressed: at most 400 KiB.

Last measured: 52.84 kB and 198.53 KiB. It also prints the five largest precached files (the entry chunk, the `supabase` vendor chunk, the CSS, `preact` and the favicon). About 201 KiB of headroom remains; keep new frontend code lazy anyway. A production build without `VITE_SUPPORT_EMAIL` prints a `!!! WARNING` (`frontend/build-warnings.ts`) and still builds. Cut something rather than raise a limit.

## CI and dependencies

- `.github/workflows/ci.yml` runs four parallel jobs, each with a timeout: `test` (`test:node`), `typecheck-lint` (`typecheck`, `biome ci .`, `knip`, and `npm audit --omit=dev` as a report that never fails the job), `build` (frontend build and `check:budget`) and `ui` (`test:ui`). It uses no secrets. `generate-workout.yml` has `timeout-minutes: 30`.
- The other workflows, with triggers, permissions and secrets, are in [runbooks/README.md](runbooks/README.md). `scripts/workflows.test.ts` fails when an action is not pinned by SHA, a job has no timeout, an input or secret is interpolated into a shell script, or the backup, migration, smoke or monthly-run promises stop holding.
- Every action is pinned by full commit SHA with the tag in a trailing comment (`actions/checkout` v6.1.0, `actions/setup-node` v6.5.0, `actions/upload-artifact` v4.6.2). Verify a SHA against its tag before changing it. `.github/dependabot.yml` updates npm weekly (groups: biome; vite and its plugins; supabase; tailwind; testing) and github-actions weekly.
- `npm run knip` (`knip.jsonc`) fails on an unused dependency, file or export. Test files count as entries, so an export used only by a test is fine, and one nothing imports loses its `export`. Two ignores, each commented in the config: the generated `lib/db/types.ts` and the `tailwindcss` dependency (imported from CSS).

## Known dependency advisories

Last reviewed when `frontend/` still had its own lockfile: no high advisory, 4 moderate in `glob` and `minimatch` (GHSA-3g3m-2fjr-6pw4, GHSA-g3hv-75wg-m249), reached through `workbox-build` from `vite-plugin-pwa`. The only offered fix, `npm audit fix --force`, installs `vite-plugin-pwa@1.1.0`, a breaking change to the PWA build. They run only while `vite build` generates the service worker, with our own glob patterns over our own `dist/`, never in the shipped app. The CI audit step reports the current state on every run. Revisit when `vite-plugin-pwa` ships a release that depends on a patched `workbox-build`.
