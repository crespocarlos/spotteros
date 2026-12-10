# Instance configuration

This folder holds what makes your deployment yours. The build reads `spotter.config.json` when it exists and `spotter.config.example.json` otherwise, so a fresh clone builds with the name "Spotter".

## Edit in a page

```bash
npm run customize
```

It prints an address such as `http://127.0.0.1:51234/`. Open it, set the name, the accent and background colours and the logo, check the preview and press Save. The page applies the build's own checks: a colour that would make text unreadable is refused, with the numbers. Saving writes `instance/spotter.config.json`, `instance/logo.svg` and the icons in `frontend/public/`.

It listens on your computer only. Another account on the same computer could still reach it, so run it on a computer you alone use. Stop it with Ctrl+C. If a saved file no longer passes the checks, the page opens with the template's values for that part and says what was wrong.

## Edit by hand

```bash
cp instance/spotter.config.example.json instance/spotter.config.json
```

Edit `spotter.config.json` and rebuild (`npm run build -w frontend`). A wrong value stops the build with a message that names the field.

| Field | Meaning | Limits |
|---|---|---|
| `brand.name` | Shown in the app, the browser tab, the installed app name, the privacy notice and support emails | 1 to 30 characters, no `<`, `>`, `&` or `"` |
| `brand.shortName` | The label under the home-screen icon | 1 to 12 characters, same characters |

`spotter.config.json` belongs to your deployment. The template's `.gitignore` lists it, so it is never part of the template. To keep it in your own repository run `git add -f instance/spotter.config.json`. An upgrade from the template never touches it.

## Logo

Put your logo in `instance/logo.svg` and run `npm run icons`. It writes the home-screen icons, the iOS touch icons and `favicon.ico` into `frontend/public/`. Commit them. Without your file it uses the template's `logo.example.svg`.

- Use a square SVG: a `viewBox` with equal width and height (for example `0 0 512 512`), drawn with shapes and paths. Scripts, embedded images and links to other files are refused.
- The logo should fill its square. The plain icons are the logo as it is. The maskable icons (Android crops them to a circle or a rounded shape) and the iOS icons need an opaque square, so the logo is drawn on your `theme.accent` (the maskable ones at 80% size, inside the safe zone). A logo with a transparent background, or one in the accent colour, looks best.
- Run it again after you change the logo or `theme.accent`. Keep `instance/logo.svg` in your own repository with `git add -f instance/logo.svg`; the template's `.gitignore` lists it.

`npm run icons` needs the development dependency `@resvg/resvg-js` (`npm ci` installs it). Nothing from it reaches the app or the build.

## Colours

The optional `theme` object sets the theme mode and the two colours a deployment usually owns. Leave a key out to keep the template's value.

```json
{ "theme": { "mode": "light", "accent": "#0f766e", "appBg": "#fafaf9" } }
```

| Field | Meaning | Rule |
|---|---|---|
| `theme.mode` | `"dark"` (the default) or `"light"`: which set of surface, text and status colours the app is built with | One of the two words |
| `theme.accent` | Primary buttons, selected states, links. The hover and pressed shades are derived from it (lighter on the dark theme, darker on the light one) | Six hex digits. White text on it needs a contrast of at least 4, and its hover shade needs at least 4.5 against the background |
| `theme.appBg` | The page background, the browser's theme colour and the installed app's splash. Without it each theme uses its own (`#111318` dark, `#f6f7f9` light) | Six hex digits. The faintest text of the theme needs a contrast of at least 4.5 on it, so a light colour stops a dark build and a dark colour stops a light one |

The build rewrites the colour tokens in `frontend/src/index.css` while it reads them, so the built stylesheet already holds your colours: nothing runs in the browser and the bundle does not grow. A colour that fails the contrast rule stops the build with the field and the numbers. The dev server reads the config at start, so restart `npm run dev` after editing it.

The light theme's surface, text and status colours are fixed (`LIGHT_TOKENS` in `frontend/theme-config.ts`, checked by `frontend/src/lightTheme.test.ts`). Only the accent and the background are yours. There is no automatic switch to the visitor's system theme: one build is one theme.
