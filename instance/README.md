# Instance configuration

What makes your deployment yours. The build reads `spotter.config.json` when it exists and `spotter.config.example.json` otherwise, so a fresh clone builds with the name "Spotter".

## Edit in a page

```bash
npm run customize
```

Open the printed address (`http://127.0.0.1:<port>/`), set the name, colours and logo, check the preview and press Save. The page applies the build's own checks: a colour that would make text unreadable is refused, with the numbers. Saving writes `instance/spotter.config.json`, `instance/logo.svg` and the icons in `frontend/public/`.

It listens on localhost only, but another account on the same computer could reach it: run it on a computer you alone use. Stop it with Ctrl+C. If a saved file no longer passes the checks, the page opens with the template's values for that part and says what was wrong.

## Edit by hand

```bash
cp instance/spotter.config.example.json instance/spotter.config.json
```

Edit it and rebuild (`npm run build -w frontend`). A wrong value stops the build with a message that names the field.

| Field | Meaning | Limits |
|---|---|---|
| `brand.name` | App, browser tab, installed app name, privacy notice, support emails | 1 to 30 characters, no `<`, `>`, `&` or `"` |
| `brand.shortName` | Label under the home-screen icon | 1 to 12 characters, same characters |

The template's `.gitignore` lists `spotter.config.json`, so it is never part of the template and an upgrade never touches it. Keep it in your own repository with `git add -f instance/spotter.config.json`.

## Logo

Put your logo in `instance/logo.svg` and run `npm run icons`. It writes the home-screen icons, the iOS touch icons and `favicon.ico` into `frontend/public/`. Commit them. Without your file it uses `logo.example.svg`. Run it again after you change the logo or `theme.accent`. Keep the logo in your repository with `git add -f instance/logo.svg`.

- Use a square SVG (`viewBox` with equal width and height) drawn with shapes and paths. Scripts, embedded images and links to other files are refused.
- The plain icons are the logo as it is. The maskable icons (Android crops them) and the iOS icons need an opaque square, so the logo is drawn on your `theme.accent` (maskable at 80% size). A transparent logo, or one not in the accent colour, looks best.

`npm run icons` needs the dev dependency `@resvg/resvg-js`. Nothing from it reaches the app or the build.

## Colours

The optional `theme` object sets the mode and the two colours a deployment usually owns. Leave a key out to keep the template's value.

```json
{ "theme": { "mode": "light", "accent": "#0f766e", "appBg": "#fafaf9" } }
```

| Field | Meaning | Rule |
|---|---|---|
| `theme.mode` | `"dark"` (default) or `"light"`: the set of surface, text and status colours | One of the two words |
| `theme.accent` | Primary buttons, selected states, links; hover and pressed shades derive from it | Six hex digits. White text on it needs a contrast of at least 4, its hover shade at least 4.5 against the background |
| `theme.appBg` | Page background, browser theme colour, splash. Default `#111318` dark, `#f6f7f9` light | Six hex digits. The faintest text of the theme needs a contrast of at least 4.5 on it |

The build rewrites the colour tokens in `frontend/src/index.css`, so nothing runs in the browser and the bundle does not grow. A colour that fails a contrast rule stops the build with the field and the numbers. Restart `npm run dev` after editing the config.

The light theme's other colours are fixed (`LIGHT_TOKENS` in `frontend/theme-config.ts`, checked by `frontend/src/lightTheme.test.ts`). One build is one theme: there is no switch to the visitor's system theme.
