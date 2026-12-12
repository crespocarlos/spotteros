# Instance configuration

What makes your deployment yours. The build reads `spotter.config.json` when it exists and `spotter.config.example.json` otherwise, so a fresh clone builds with the name "Spotter".

## Edit in a page

```bash
npm run customize
```

Open the printed address (`http://127.0.0.1:<port>/`), set the name, colours and logo, check the preview and press Save. The page applies the build's own checks: a colour that would make text unreadable is refused, with the numbers. Saving writes `instance/spotter.config.json` and `instance/logo.svg`. The page does not edit the `operator` object (below) and keeps the one already in the file.

It listens on localhost only, but another account on the same computer could reach it: run it on a computer you alone use. Stop it with Ctrl+C. If a saved file no longer passes the checks, the page opens with the template's values for that part and says what was wrong. A `spotter.config.json` that is not valid JSON is never written over: the save is refused until you fix or delete the file.

## Edit by hand

```bash
cp instance/spotter.config.example.json instance/spotter.config.json
```

Edit it and rebuild (`npm run build -w frontend`). A wrong value stops the build with a message that names the field.

| Field | Meaning | Limits |
|---|---|---|
| `brand.name` | App, browser tab, installed app name, privacy notice, support emails | 1 to 30 characters, no `<`, `>`, `&` or `"` |
| `brand.shortName` | Label under the home-screen icon | 1 to 12 characters, same characters |

`npm run setup` writes both. Without `--short-name` (or an answer at its prompt), a name of 12 characters or fewer is its own short name, and a longer one gets the leading words that fit in 12 characters ("The Long Lifting Club" becomes "The Long"), or its first 12 characters when the first word alone is longer. Setup prints the result before writing. A short name you give, by flag, prompt or hand, must still be 12 characters or fewer: phones cut the label there.

The template's `.gitignore` lists `spotter.config.json`, so it is never part of the template and an upgrade never touches it. Keep it in your own repository with `git add -f instance/spotter.config.json`. Without it a build uses the template's example name and operator facts, so a Netlify production build stops.

`template-version` works the same way: `npm run upgrade -- --apply` writes the template release you merged there and commits it with the merge ([docs/self-hosting.md](../docs/self-hosting.md), "Updating from the template"). Do not edit it.

## Logo

Put your logo in `instance/logo.svg`. The build and `npm run dev` render five files from it: the home-screen icons (192 and 512 px), a maskable 512 px icon, the 180 px iOS touch icon and `favicon.ico` (16, 32 and 48 px), into `frontend/.generated/`, which git ignores: there is nothing to run and nothing to commit but the logo. Without your file they use `logo.example.svg`. They render again only when the logo or `theme.accent` changed; `npm run icons` renders at once. Keep the logo in your repository with `git add -f instance/logo.svg`.

- Use a square SVG (`viewBox` with equal width and height) drawn with shapes and paths. Scripts, embedded images and links to other files are refused.
- The plain icons are the logo as it is. The maskable icon (Android crops it) and the iOS icon need an opaque square, so the logo is drawn on your `theme.accent` (maskable at 80% size). A transparent logo, or one not in the accent colour, looks best.

**No SVG, only finished icons?** Put the set in `instance/icons/` and keep it with `git add -f instance/icons`. When that folder exists the build copies its files as they are and renders nothing, `logo.svg` included. It must hold these five files, or the build stops and names the missing ones:

| File | Size | Used for |
|---|---|---|
| `favicon.ico` | 16, 32 and 48 px in one file | The browser tab |
| `apple-touch-icon-180x180.png` | 180 px, opaque | The iOS home screen |
| `icon-192x192.png` | 192 px | The Android home screen and install prompt |
| `icon-512x512.png` | 512 px | The splash screen and install dialog |
| `maskable-icon-512x512.png` | 512 px, logo inside the middle 80% | Android's shaped icons |

Any other file in the folder (a set made for an earlier template, with more sizes) is ignored.

A deployment with its own `spotter.config.json` and neither a logo nor that folder shows the example logo; the production build log and `npm run doctor` say so. `frontend/public/` is not served: a file put there never reaches the site. Other static files (such as `.well-known/`) have no home in the template yet.

The renderer is the dev dependency `@resvg/resvg-js`, installed by the same `npm ci` that installs Vite. It runs in the build; nothing from it reaches the app.

## Operator facts in the privacy notice

The privacy notice (`#/privacy`) and the delete sheet state facts about your deployment. They come from the optional `operator` object, so changing provider or backups needs no edit to a tracked file. Leave a key out to keep the template's fact. The notice is still a draft you must review: [docs/privacy-review.md](../docs/privacy-review.md).

```json
{
  "operator": {
    "model": { "company": "Mistral AI" },
    "backups": { "enabled": false }
  }
}
```

| Field | What the notice says with it | Default |
|---|---|---|
| `operator.description` | "`<name>` is ...": who runs the app and for whom. No full stop, up to 160 characters | a small, invite-only training app run by one person for friends |
| `operator.model.company` | The company that runs the AI model and receives people's training answers and notes. Set it when `COACH_PROVIDER` is not `anthropic` (`npm run doctor` fails otherwise) | Anthropic |
| `operator.model.product` | The model's name, in brackets after the company. Left out when you set your own company without it | Claude |
| `operator.hosting` | The company that serves the app | Netlify |
| `operator.database` | The company that hosts the database and the sign-in, and keeps its own backups | Supabase |
| `operator.mailProvider` | The company that sends the sign-in email with custom SMTP. Empty: the sentence is left out | empty |
| `operator.backups.enabled` | `true`: you keep an encrypted weekly backup (`backup.yml`). `false`: the notice and the delete sheet promise no backup of yours | `true` |
| `operator.backups.retentionDays` | How many days a backup copy is kept, 1 to 3650. Printed only with `enabled` true. `backup.yml` keeps it for the GitHub variable `BACKUP_RETENTION_DAYS` (default 30): set both to the same number, at least 10. GitHub keeps an artifact at most 90 days in a public repository and 400 in a private one; `npm run doctor` checks both | 30 |

Names are 1 to 40 characters with no `<`, `>`, `&` or `"`.

**Changing a fact changes the page, with nothing else to do.** Deploy a changed fact and `#/privacy` states it; nobody is asked to accept the notice. A key you leave at its default, or spell out with the default value, changes nothing.

`operator.hosting` and `operator.database` only change the names printed. The app still needs Netlify and Supabase ([docs/customization-surface.md](../docs/customization-surface.md)). The notice also names Google (the sign-in button) and YouTube (exercise videos), with no key here: Google is named only when the build has a `VITE_GOOGLE_CLIENT_ID` ([docs/auth.md](../docs/auth.md#google-sign-in-is-optional)), and the videos have no switch.

## Language

The optional `language` key sets the language of the whole app: every screen and the privacy notice at build time, the exercise and equipment catalogue, and what the coach writes in each new block:

```json
{
  "language": "pt-BR"
}
```

The accepted codes are the ones the template has dictionaries for: `en` (the default) and `pt-BR` (Brazilian Portuguese). The Portuguese privacy notice is a draft translation: have it reviewed legally before launch ([docs/privacy-review.md](../docs/privacy-review.md#translations); `npm run doctor` reminds you). The notice prints `operator.description` as written: with `pt-BR`, write it in Portuguese (for example `"um pequeno app de treino, só por convite, mantido por uma pessoa para os amigos"`), or the default English phrase lands inside a Portuguese sentence. The catalogue comes from the template's translation (`data/i18n/pt-BR/`); your overlays below apply on top of it and still win. A language change needs a guidance sync of yours (`node db/gen-guidance-migration.ts --next`; `npm run migrate` refuses until it is written), and a person's current block keeps its language until their next one. The steps, and how a language is added: [docs/i18n.md](../docs/i18n.md#switching-a-deployments-language).

## Your own migrations

A schema change of your own goes in `instance/migrations/NNN_description.sql`, numbered from `001` in your own sequence. `npm run migrate` and the Netlify build apply them after every template migration and record them as `instance/NNN_description.sql`, so they never collide with the template's numbers. Unlike the files above, the template does not ignore this folder: commit them with a plain `git add`. Never put one in `db/migrations/`: the template's next migration would take the same number and the build would refuse both. The grants and policies of your tables go in `instance/rls-expected.json`; run `npm run test:db` before pushing. Rules and moving an existing one: [docs/runbooks/migrations.md](../docs/runbooks/migrations.md#your-own-migrations).

## Your own exercises and equipment

Two optional overlays change the template's exercise bank (`data/exercises.json`) and equipment list (`data/equipment.json`) without editing them, so an upgrade never conflicts on them. Everything reads the merged lists: the coach, `npm run validate:exercises`, the first-run equipment form (at build time) and the database syncs. Commit them with a plain `git add`: the template does not ignore them.

```json
{
  "add": [{ "id": "wall-pull-up", "name": "Climbing Wall Pull-up", "...": "every field of a data/exercises.json entry" }],
  "override": { "goblet-squat": { "cues": "Hold the bell at your chest. Sit between your heels." } }
}
```

| File | `add` | `override` may set |
|---|---|---|
| `instance/exercises.json` | Whole entries in the format of `data/exercises.json`, with ids the template does not use | `name`, `aliases`, `cues`, `guidance` (the whole object) |
| `instance/equipment.json` | `{ "key", "label", "category" }`, the key in lower case with underscores; a new category is a new group at the end of the form | `label`, `category` |

- An override replaces the fields it lists and keeps the rest of the template's entry. Every other field (an exercise's pattern, muscles, equipment or roles; an item's key) is refused: add an entry with its own id instead. A template entry cannot be removed.
- The overlay is checked strictly: an unknown key, an override of an id the template does not have, an added id the template already has or that is added twice, a field of the wrong type. The message names the file and the entry. The merged bank must then pass `npm run validate:exercises`; the coach runs the same check before every plan and stops with its message.
- After editing either file, run `npm run validate:exercises`, then `node db/gen-guidance-migration.ts --next` (exercises) or `node db/gen-equipment-migration.ts --next` (equipment). With an overlay they write the sync into `instance/migrations/`, not `db/migrations/`, and only when the database would differ: labels and cues live only in the app and the coach, so they need none. While a sync is still to write, `npm run migrate` (and so the Netlify build) refuses before applying anything and names the command; `node db/catalog-sync.ts` runs the same check, and `npm run doctor` and `npm run test:db` report it. Restart `npm run dev` to see a change in the form.
- **After an upgrade that brings a template sync** (a new `db/migrations/*_guidance_sync.sql` or `*_equipment_catalog.sql`), run the same `--next` again before you deploy: on your database the template's sync runs after yours and sets the table back to the template's lists. `npm run upgrade` reminds you, and the deploy is refused until you do. Details: [docs/runbooks/migrations.md](../docs/runbooks/migrations.md#your-own-migrations).
- Blocks saved before the coach wrote exercise ids find their exercise by the template's names (`frontend/src/generated/exercise-ids.json`, which stays the template's); a renamed exercise keeps working there.

## Colours

The optional `theme` object sets the mode and the two colours a deployment usually owns. Leave a key out to keep the template's value.

```json
{ "theme": { "mode": "light", "accent": "#0f766e", "appBg": "#fafaf9" } }
```

| Field | Meaning | Rule |
|---|---|---|
| `theme.mode` | `"dark"` (default) or `"light"`: the set of surface, text and status colours | One of the two words |
| `theme.accent` | Primary buttons, selected states, links; hover and pressed shades derive from it | Six hex digits. White text on it should have a contrast of at least 4, its hover shade at least 4.5 against the background (a warning otherwise) |
| `theme.appBg` | Page background, browser theme colour, splash. Default `#111318` dark, `#f6f7f9` light | Six hex digits. The faintest text of the theme should have a contrast of at least 4.5 on it (a warning otherwise) |

The build rewrites the colour tokens in `frontend/src/index.css`, so nothing runs in the browser and the bundle does not grow. A colour that fails a contrast rule is used as given: the build prints a `!!! WARNING` with the field, the numbers and the nearest colour that passes, and `npm run doctor` reports the same line as a warning (so `--strict` fails on it). A value that is not six hex digits still stops the build. Restart `npm run dev` after editing the config.

The light theme's other colours are fixed (`LIGHT_TOKENS` in `frontend/theme-config.ts`, checked by `frontend/src/lightTheme.test.ts`). One build is one theme: there is no switch to the visitor's system theme.
