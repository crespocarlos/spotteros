import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import preact from '@preact/preset-vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, normalizePath, type Rollup } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { loadEquipment } from '../lib/catalog/load.ts'
import { loadValidBank } from '../scripts/exercises/validate.ts'
import { ensureIcons, ICONS_DIR, iconSource, refuseLeftoverPublic } from '../scripts/icons.ts'
import { loadInstance } from './brand-config'
import { exampleConfigRefusal, launchWarnings } from './build-warnings'
import { i18nLanguage } from './i18n-language'
import { noticeDigest } from './operator-config'
import { googleClientId } from './src/googleClientId'
import { applyTheme, tokenOverrides } from './theme-config'
import { SUPABASE_CHUNK } from './vendor-chunks'

// Vendor chunks: the framework and the Supabase auth and data clients. A named chunk keeps them
// cacheable across app releases. `workbox-window` (the service worker registration loads it with a
// dynamic import) gets a stable name so `lazy-chunks.json` can list it. `scripts/check-budget.ts` measures
// the Supabase chunk (its name is `vendor-chunks.ts`): a build without VITE_SUPABASE_* keeps only helpers in it
// (no client) and is refused.
const vendorChunk = (id: string): string | undefined => {
  if (!id.includes('node_modules')) return undefined
  if (/node_modules\/(preact|@preact)\//.test(id)) return 'preact'
  if (/node_modules\/@supabase\//.test(id)) return SUPABASE_CHUNK
  if (/node_modules\/workbox-window\//.test(id)) return 'workbox-window'
  return undefined
}

// A dictionary file several lazy chunks share (`session`, `onboarding`, `account`; docs/i18n.md) becomes a chunk of
// its own, which Rollup names after the file: `i18n-<file>-<hash>.js`, the same in every language, so
// `lazy-chunks.json` lists it once. Only a chunk that holds nothing but one dictionary gets the prefix: anything
// else joining it changes its name, and `check:budget` fails on the unlisted chunk. (A `manualChunks` name would
// pull `brand.ts` and `format.ts` out of the entry into chunks of their own.)
const DICTIONARY = /\/src\/i18n\/[^/]+\/[^/]+\.ts$/
const chunkFileName = (chunk: Rollup.PreRenderedChunk): string =>
  chunk.moduleIds.length === 1 && DICTIONARY.test(normalizePath(chunk.moduleIds[0] ?? ''))
    ? 'assets/i18n-[name]-[hash].js'
    : 'assets/[name]-[hash].js'

const readNames = (file: string): string[] =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))

// The chunks loaded on demand, kept out of the entry (the first-run form, the Progress tab with its
// calendar and hand-built SVG charts, the sets panel, the exercise-id map old blocks need). `Select` is
// the one small component the first-run form and Progress share. Progress is ONE chunk on purpose: a
// second lazy import inside it would split the code they share into a chunk named after one of its
// modules, which would be precached by accident.
// The list is `lazy-chunks.json`, which `scripts/check-budget.ts` reads too: a built chunk that is neither
// precached nor listed there fails the budget check.
const LAZY_CHUNK_NAMES = readNames('./lazy-chunks.json')
// The lazy chunks a workout or its error path needs with no connection, on a device that may never have
// opened them online: the set editor, the how-to and the crash screen; and what the entry used to draw
// offline (Plan's coach card, sign-in, Settings, the effort rating). They stay out of the entry but are
// precached; `scripts/check-budget.ts` fails the build when one of them is missing from the precache.
const OFFLINE_CHUNK_NAMES = readNames('./offline-chunks.json')
// The rest: not precached, cached when first used.
const ON_DEMAND_CHUNK_NAMES = LAZY_CHUNK_NAMES.filter((name) => !OFFLINE_CHUNK_NAMES.includes(name))
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The deployment's config, checked as a whole (`instance/spotter.config.json`, else the example beside it;
// instance/README.md): the brand, the theme with its contrast rules and the operator facts. `npm run doctor` runs
// the same function, so it accepts exactly what this build accepts.
const { brand, theme, operator, language } = loadInstance(new URL('../instance/', import.meta.url))

// The dictionaries: the app imports `src/i18n/en/<area>`, and a build in another language gets
// `src/i18n/<language>/<area>` in its place (i18n-language.ts; docs/i18n.md). The tests get English.
const I18N_DIR = normalizePath(fileURLToPath(new URL('./src/i18n/', import.meta.url)))

// The equipment list the first-run form shows: `data/equipment.json` with the deployment's `instance/equipment.json`
// applied (lib/catalog/load.ts, the loader the coach and the database syncs use). A broken overlay stops the build here,
// and so does an `instance/exercises.json` the coach would refuse: the merged bank is checked as validate:exercises does.
const EQUIPMENT_JSON = normalizePath(
  fileURLToPath(new URL('../data/equipment.json', import.meta.url)),
)
const equipment = loadEquipment()
loadValidBank()

// The one background colour: `--color-app-bg` in src/index.css. The page, the manifest and the
// `theme-color` meta need a literal value, so they read it from there instead of repeating it.
// The deployment's own `theme.appBg` replaces it (and the other colour tokens are rewritten, see `theme-tokens`).
const appBg =
  tokenOverrides(theme)['--color-app-bg'] ??
  /--color-app-bg:\s*(#[0-9a-fA-F]{6})\s*;/.exec(
    readFileSync(new URL('./src/index.css', import.meta.url), 'utf8'),
  )?.[1]
if (!appBg) throw new Error('--color-app-bg is missing from src/index.css')

// `operator` holds the facts the privacy notice states (who runs the app, which companies handle the data). The
// `google-sign-in` plugin below puts their digest, with Google sign-in, in the terms version (`noticeDigest`,
// operator-config.ts), so a changed fact asks people to accept the notice again.

// The icon set and favicon are made from the deployment's logo (or copied from its ready-made `instance/icons/`)
// into an ignored folder that is this build's public directory, so the dev server and the build serve them at `/`
// and no tracked file changes with the logo. Nothing is made when the folder is up to date (scripts/icons.ts).
// Files left in the old `frontend/public/` stop the build: they would no longer be served.
refuseLeftoverPublic()
ensureIcons()
// No own config: the build reads the template's example (said in the build log; a Netlify production build stops).
const exampleConfig = !existsSync(new URL('../instance/spotter.config.json', import.meta.url))
// A deployment (it has its own config) whose icons would be the template's example logo: said in the build log.
const exampleIcons = !exampleConfig && iconSource() === 'example'

// Shown in Settings; the one place the number lives is this package's own version.
const appVersion = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string
  }
).version

// Stamped into index.html (a `<meta name="build">`): a deploy that only changes the response headers
// would otherwise leave the precached index.html byte-identical, and the installed app would keep the
// document it already has. Netlify sets COMMIT_REF; locally the time of the build stands in.
const buildStamp = process.env.COMMIT_REF?.trim() || new Date().toISOString()

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __BRAND__: JSON.stringify(brand),
    __OPERATOR__: JSON.stringify(operator.facts),
    __LANGUAGE__: JSON.stringify(language),
  },
  publicDir: fileURLToPath(ICONS_DIR),
  // The env files sit at the repository root (see .env.example): the dev server reads .env.local, a local
  // `vite build` reads .env.local and then .env.production, which wins. Only VITE_-prefixed names reach the
  // bundle, so the server-side secrets in the same files stay out of it.
  envDir: '..',
  build: {
    // iOS 16 is the oldest Safari the app supports.
    target: ['es2022', 'safari16'],
    rollupOptions: { output: { manualChunks: vendorChunk, chunkFileNames: chunkFileName } },
  },
  plugins: [
    {
      // Node needs `{ with: { type: 'json' } }` on a JSON import (the data tests run under Node), but the dev server
      // serves JSON as JavaScript, and a browser then refuses a dynamic import that asks for a JSON module ("Expected
      // a JSON module script"). Vite already drops the attribute from static imports; this drops it from dynamic ones.
      name: 'dev-json-import',
      apply: 'serve',
      enforce: 'pre',
      transform: (code, id) =>
        /\.tsx?$/.test(id) && !id.includes('node_modules')
          ? code.replace(
              /(import\(\s*['"][^'"]+\.json['"])\s*,\s*\{\s*with:\s*\{\s*type:\s*['"]json['"]\s*\}\s*\}\s*\)/g,
              '$1)',
            )
          : null,
    },
    {
      // Rewrites the colour tokens of `src/index.css` to the deployment's `theme` while the CSS is read, so the
      // built stylesheet already holds them: no inline style (the CSP forbids it), no runtime code, no bytes.
      // Keep this ahead of `tailwindcss()` in the plugins array: once Tailwind has consumed the CSS the rewrite
      // would silently stop applying.
      name: 'theme-tokens',
      enforce: 'pre',
      transform: (code, id) =>
        id.split('?')[0]?.endsWith('/src/index.css') ? applyTheme(code, theme) : null,
    },
    {
      // Google sign-in is on when the build has a client id (src/googleSignInOn.ts): a build without one leaves the
      // Google code out and its notice leaves Google out. `__NOTICE_DIGEST__` (`noticeDigest`) is the terms version's
      // digest: the operator facts and this switch. Read from the env the app's `import.meta.env` comes from.
      name: 'google-sign-in',
      config: (_config, { mode }) => {
        const env = {
          ...loadEnv(mode, fileURLToPath(new URL('..', import.meta.url)), 'VITE_'),
          ...process.env,
        }
        const google = googleClientId(env.VITE_GOOGLE_CLIENT_ID) !== ''
        return {
          define: {
            __GOOGLE_SIGN_IN__: JSON.stringify(google),
            __NOTICE_DIGEST__: JSON.stringify(noticeDigest(operator.facts, google, language)),
          },
        }
      },
    },
    {
      // Serves the merged equipment list in place of `data/equipment.json`, which `src/constants/equipment.ts` imports,
      // so the app ships the deployment's list with no generated file and the Node tests still read the template's.
      name: 'instance-equipment',
      enforce: 'pre',
      load: (id) =>
        normalizePath(id.split('?')[0] ?? '') === EQUIPMENT_JSON ? JSON.stringify(equipment) : null,
    },
    // Serves `src/i18n/<language>/<area>` wherever the app imports `src/i18n/en/<area>`. A missing file stops the
    // build: a language ships every area (the `Messages` type and i18n/parity.test.ts check them).
    i18nLanguage(I18N_DIR, language),
    {
      // The page's language: `<html lang>`, and the manifest's `lang` below.
      name: 'html-lang',
      transformIndexHtml: (html) => html.replace('<html lang="en">', `<html lang="${language}">`),
    },
    {
      name: 'app-bg',
      transformIndexHtml: (html) => html.replaceAll('__APP_BG__', appBg),
    },
    {
      name: 'brand-name',
      transformIndexHtml: (html) => html.replaceAll('__BRAND_NAME__', () => brand.name),
    },
    {
      // A production build without VITE_SUPPORT_EMAIL still builds (a person can use the app), but says so loudly
      // in the Netlify log: the support links and the crash screen's contact line would be missing. A Netlify
      // production build without its own config stops (`exampleConfigRefusal`); any other build only warns.
      name: 'launch-warnings',
      apply: 'build',
      configResolved(config) {
        if (config.mode !== 'production') return
        const env = { ...loadEnv(config.mode, config.envDir, 'VITE_'), ...process.env }
        const refusal = exampleConfigRefusal(env, exampleConfig)
        if (refusal !== null) throw new Error(refusal)
        for (const line of launchWarnings(env, exampleIcons, exampleConfig)) console.warn(line)
      },
    },
    {
      name: 'build-stamp',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { name: 'build', content: buildStamp }, injectTo: 'head' },
      ],
    },
    tailwindcss(),
    preact(),
    VitePWA({
      // A new deploy's worker installs and waits instead of taking over at once: src/main.tsx registers it
      // (`virtual:pwa-register`, so no registerSW.js is injected) and src/updateGate.ts lets it take over, with a
      // reload, only when no workout is running, no sheet or form is open and the page is off screen. Until then
      // the running page keeps its own version's precache (docs/toolchain.md, "Updates").
      registerType: 'prompt',
      injectRegister: false,
      // Precached besides the code: the favicon only. The home-screen icons (the 192 px icon, the 180 px
      // apple-touch icon and the larger manifest icons) are read by the OS at install time, so they stay out of
      // the precache (about 95 KiB of the 400 KiB budget, see docs/toolchain.md and scripts/check-budget.ts); they
      // are served from the generated public directory and the manifest below lists them (scripts/icons.test.ts
      // fails when it names a file the generator does not produce).
      includeManifestIcons: false,
      includeAssets: ['favicon.ico'],
      manifest: {
        name: brand.name,
        short_name: brand.shortName,
        lang: language,
        display: 'standalone',
        background_color: appBg,
        theme_color: appBg,
        icons: [
          {
            src: '/icon-72x72.png',
            sizes: '72x72',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-96x96.png',
            sizes: '96x96',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-128x128.png',
            sizes: '128x128',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-144x144.png',
            sizes: '144x144',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-152x152.png',
            sizes: '152x152',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/maskable-icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icon-384x384.png',
            sizes: '384x384',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/maskable-icon-384x384.png',
            sizes: '384x384',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html}'],
        // Precached: the shell (the entry, the vendor chunks, the CSS) and what Today needs, so the app
        // opens and shows the saved block offline, plus the workout's lazy chunks (`OFFLINE_CHUNK_NAMES`),
        // so a workout started offline can log sets, open the how-to and show the crash screen. Every
        // other lazy chunk (a route or a sheet that is not the first screen) stays out and is cached when
        // it is first used, below. When a lazy chunk is added, it is named in `lazy-chunks.json`, and in
        // `offline-chunks.json` too if a workout needs it; scripts/check-budget.ts fails the build if the
        // shell or a listed offline chunk stops being precached (docs/toolchain.md).
        globIgnores: ON_DEMAND_CHUNK_NAMES.map((name) => `assets/${name}-*.js`),
        // First load: the page that installed the worker is controlled at once, so the lazy chunks it
        // opens before any reload are cached too. On a later deploy this changes nothing: the new worker
        // only activates when updateGate.ts says so.
        clientsClaim: true,
        // Lazy chunks have content-hashed names, so a cached one never goes stale: cache on first use.
        // This is code only; nothing from Supabase is cached (see below).
        runtimeCaching: [
          {
            urlPattern: new RegExp(
              `/assets/(?:${ON_DEMAND_CHUNK_NAMES.map(escapeRegExp).join('|')})-[^/]+\\.js$`,
            ),
            handler: 'CacheFirst',
            options: {
              cacheName: 'lazy-chunks',
              expiration: { maxEntries: ON_DEMAND_CHUNK_NAMES.length },
            },
          },
        ],
        // No runtime caching of data: the app talks to Supabase, and a cached Supabase response is keyed by
        // URL, not by person. The last schedule is kept in localStorage under the person's own id
        // (see src/data.ts), which is cleared on sign-out and when a different person signs in.
      },
    }),
  ],
})
