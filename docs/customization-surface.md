# The customization surface

What a deployment may change without conflicting with a template update.

## Yours (never conflicts)

| Path | What it is |
|---|---|
| `instance/spotter.config.json` | Name, short name, theme. Schema: `instance/spotter.config.schema.json` |
| `instance/logo.svg` | Your logo; `npm run icons` (or `npm run customize`) renders the icon set from it |
| `.env`, repository and Netlify variables | Keys, database, Supabase project, support address |
| `docs/drafts/` | Ignored notes |

The template ships `*.example.*` files and does not track these, so a merge never touches them.

## Yours, but tracked by the template (can conflict)

`frontend/public/` holds the icon set and favicon, regenerated from your logo; you commit the result. The template tracks its own icons there, so a template change conflicts. Keep yours: `git checkout --ours frontend/public`.

## Supported but shared

Settings you make by variable, not by editing: the variables in [AGENTS.md](../AGENTS.md#environment-variables) and `ENABLE_SCHEDULED`. The Supabase origin in `netlify.toml` `connect-src` (`https://*.supabase.co`) already covers a hosted project; only a custom Supabase domain replaces it, there and in `lib/headers.test.ts` ([runbooks/csp.md](runbooks/csp.md)).

## Everything else is the template's

Editing any other file makes your repository diverge, and each template change to it can conflict. `npm run upgrade` lists, before merging, the files you and the template both changed outside the surface. It turns on `git rerere`, so a conflict you resolve once stays resolved. If you keep needing a change outside the surface, open an issue on the template: a recurring need is a candidate for a new config key.

## Rules for the template

- A new thing a deployment must own goes under `instance/` with an example file, a schema entry and a `customize` field. Never edit a tracked file for it.
- A change to `instance/spotter.config.schema.json` or to this list is a CHANGELOG entry.
