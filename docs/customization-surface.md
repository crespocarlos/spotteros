# The customization surface

What a deployment may change without conflicting with a template update. What a template release may change under you, and what it must announce: [compatibility.md](compatibility.md).

## Yours (never conflicts)

| Path | What it is |
|---|---|
| `instance/spotter.config.json` | Name, short name, theme, language, and the operator facts the privacy notice states (model company, host, backups). Keys: [instance/README.md](../instance/README.md). Schema: `instance/spotter.config.schema.json` |
| `instance/logo.svg` | Your logo. The build and the dev server render the icon set and favicon from it into `frontend/.generated/`, which git ignores |
| `instance/icons/` | Optional: a ready-made icon set, for a deployment with no SVG logo. Used as it is instead of rendering |
| `instance/template-version` | The template version you last merged. `npm run upgrade -- --apply` writes and commits it; do not edit it |
| `instance/migrations/` | Optional: your own schema changes, `NNN_description.sql`, applied after the template's. Not ignored: commit them as usual. [runbooks/migrations.md](runbooks/migrations.md#your-own-migrations) |
| `instance/rls-expected.json` | Optional: the policies, grants and functions your own migrations add, in the shape of `EXPECTED` (`db/tests/inventory-lib.ts`), so the access inventory accepts them. Not ignored |
| `instance/exercises.json`, `instance/equipment.json` | Optional overlays on `data/exercises.json` and `data/equipment.json`: entries of your own, and other names, cues, guidance or labels for the template's. Everything reads the merged lists; their database syncs go in `instance/migrations/`. Not ignored. [instance/README.md](../instance/README.md#your-own-exercises-and-equipment) |
| `.env.local`, `.env.production` | Keys, database and Supabase project for the command-line tools: `.env.local` by default, `.env.production` with `--prod`. In production the same names are repository and Netlify variables |
| `docs/drafts/` | Ignored notes |

The template ships `*.example.*` files and does not track these, so a merge never touches them. A migration of your own never goes in `db/migrations/`: the template's next file would take its number. `SURFACE` in `scripts/upgrade.ts` is the list `npm run upgrade` uses; a test keeps this table equal to it.

## What is supported

| Group | What | How |
|---|---|---|
| Configurable | Name, theme, logo, operator facts in the privacy notice, the app's language (one of the template's dictionaries: `en` or `pt-BR`; the Portuguese privacy notice is a draft to have reviewed, [privacy-review.md](privacy-review.md#translations)) | `instance/` ([instance/README.md](../instance/README.md)) |
| Configurable | New exercises and equipment; the name, aliases, cues and guidance of a template exercise; the label and group of a template item | Overlays `instance/exercises.json`, `instance/equipment.json` ([instance/README.md](../instance/README.md#your-own-exercises-and-equipment)) |
| Configurable | Model provider, model, block length, support email, sign-in code length | Variables: `COACH_PROVIDER`, `COACH_MODEL`, `COACH_BLOCK_WEEKS`, `VITE_SUPPORT_EMAIL`, `VITE_OTP_LENGTH` ([self-hosting.md](self-hosting.md#variables)) |
| Patch and expect conflicts | On-screen copy (the dictionaries in `frontend/src/i18n/`), onboarding questions, removing a template exercise or item, or changing what a template exercise trains (pattern, muscles, equipment, roles; an overlay can add your own entry for it instead) | Edit tracked files (`frontend/src/`, `data/exercises.json`, `data/equipment.json`); each template change to the same file can conflict |
| Not supported | A language the template has no dictionary for, translated exercise data (names, notes, cues and guidance, equipment labels: change them with the overlays), translated coach output (the block notes the model writes stay English), translated logs and error reports, lb units, other sign-in providers, hosts other than Netlify, databases other than Supabase | No setting, and the code assumes the one choice |

`operator.hosting` and `operator.database` change the names the notice prints. They do not make another host or database work.

## Supported but shared

Settings you make by variable, not by editing: the variables in [self-hosting.md](self-hosting.md#variables), `ENABLE_SCHEDULED` among them. The Supabase origin in `netlify.toml` `connect-src` (`https://*.supabase.co`) already covers a hosted project; only a custom Supabase domain replaces it, there and in `lib/headers.test.ts` ([runbooks/csp.md](runbooks/csp.md)).

## Everything else is the template's

Editing any other file makes your repository diverge, and each template change to it can conflict. `npm run upgrade` lists, before merging, the files you and the template both changed outside the surface. It turns on `git rerere`, so a conflict you resolve once stays resolved. If you keep needing a change outside the surface, open an issue on the template: a recurring need is a candidate for a new config key.

## Rules for the template

- A new thing a deployment must own goes under `instance/` with an example file and a schema entry, and a `customize` field when the page can edit it. Never edit a tracked file for it.
- A fact the privacy notice states about a deployment is an `operator` key, never a literal in `frontend/src/i18n/en/account.ts` (or another language's copy of it).
- User-facing text lives in the dictionaries (`frontend/src/i18n/`, [i18n.md](i18n.md)); a language other than English enters the terms version's digest like an operator fact.
- The terms version is `TEMPLATE_TERMS_VERSION` plus a digest of the printed operator facts that differ from `DEFAULT_OPERATOR`. A change to the notice's wording, or to a DEFAULT fact, needs a `TEMPLATE_TERMS_VERSION` bump (a changed default would otherwise change what default deployments say with nobody asked, and shift the digests of the others). A new `operator` key with a default every deployment then has needs nothing: only differing facts enter a digest. A new printed fact goes into `printedFacts` (`frontend/operator-config.ts`).
- A change to `instance/spotter.config.schema.json` or to `SURFACE` is a CHANGELOG entry.
- The **Downstream merge** job of CI checks this contract on every pull request: a deployment on the previous release, with its own config, logo and overlays (one exercise's cues, one equipment item), merges the change with no conflict and builds ([runbooks/releases.md](runbooks/releases.md#the-downstream-merge-check)).
