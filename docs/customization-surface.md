# The customization surface

What a deployment may change without ever conflicting with a template update, and what it may not.

## Yours to change (never conflicts)

| Path | What it is |
|---|---|
| `instance/spotter.config.json` | Name, short name, theme (`mode`, `accent`, `appBg`). Schema: `instance/spotter.config.schema.json` |
| `instance/logo.svg` | Your logo; `npm run icons` (or `npm run customize`) renders the icon set from it |
| `.env`, repository and Netlify variables | Keys, database, Supabase project, support address |
| `docs/drafts/` | Ignored notes |

The template does not track these (it ships `*.example.*` files), so a merge never touches them. `npm run customize` edits them through the build's own checks.

## Yours to change, but tracked by the template (can conflict)

`frontend/public/` holds the icon set and favicon. `npm run icons` (or `npm run customize`) regenerates it from your logo and you commit the result, but the template tracks its own icons there too, so a template change to them conflicts. Resolve it by keeping your version (`git checkout --ours frontend/public`).

## Supported but shared

Settings in the template's own files that the deployment sets by variable, not by editing: the variables in `AGENTS.md` ("Environment variables"), the `ENABLE_SCHEDULED` repository variable, the Supabase origin in `netlify.toml` `connect-src` (one line; `lib/headers.test.ts` checks it).

## Everything else is the template's

Editing any other file makes your repository diverge. It works (this is a fork you merge), but each template change to the same file can conflict. `npm run upgrade` lists, before merging, the files that you and the template both changed outside the surface, and it turns on `git rerere` for the merge, so a conflict you resolve once is resolved the same way next time.

If you keep needing a change outside the surface, open an issue on the template: a recurring need is a candidate for a new config key, not for a long-lived patch.

## Rules for the template

- A new thing a deployment must own goes under `instance/` with an example file, a schema entry and a `customize` field, never as an edit to a tracked file.
- Any change to `instance/spotter.config.schema.json` or to this list is a CHANGELOG entry.
