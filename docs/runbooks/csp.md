# Content-Security-Policy and the other headers

`netlify.toml` sends these headers on every path (`[[headers]]`, `for = "/*"`). The policy is **enforcing** from the start.

`lib/headers.test.ts` (`npm run test:lib`) parses the file. It fails when a header, directive or origin is missing or too wide, when `connect-src` does not cover the Supabase host in `.env.example`, and, when `frontend/dist/index.html` exists, when the built page has an inline script or handler or lacks the build stamp. `scripts/exercises/csp-embed.test.ts` fails when `frame-src` loses the video embed.

## The policy

```
default-src 'self'
script-src 'self' https://accounts.google.com/gsi/client
style-src 'self' https://accounts.google.com/gsi/style
style-src-attr 'unsafe-inline'
img-src 'self' data: https://*.googleusercontent.com
font-src 'self'
connect-src 'self' https://*.supabase.co https://accounts.google.com/gsi/
frame-src https://www.youtube-nocookie.com https://accounts.google.com/gsi/
worker-src 'self'
manifest-src 'self'
media-src 'none'
object-src 'none'
base-uri 'self'
form-action 'self'
frame-ancestors 'none'
```

| Directive | Why |
|---|---|
| `default-src 'self'` | Anything not listed below comes from the app's own origin. |
| `script-src` | The app's bundles (`/assets/*.js`, `/registerSW.js`, the Workbox files) and the Google Identity Services script (`googleSignIn.ts` loads `https://accounts.google.com/gsi/client`). No `'unsafe-inline'` or `'unsafe-eval'`: `index.html` has an inline `style` attribute only, no inline script or handler (the test checks), and every built script is `src=`. |
| `style-src` | The Tailwind stylesheet (`/assets/*.css`) and the stylesheet Google's button loads (`https://accounts.google.com/gsi/style`). |
| `style-src-attr 'unsafe-inline'` | Style **attributes** only: `<body style="background-color">` in `index.html` and the `style` props Preact sets (progress bars, chart sizes). `style-src` has no `'unsafe-inline'`, so no inline `<style>` element is allowed. |
| `img-src` | The icons (`'self'`), `data:` for inline SVG, and Google profile pictures (`*.googleusercontent.com`) if the Google button shows one. |
| `font-src 'self'` | System fonts only. |
| `connect-src` | `fetch` to Supabase (sign-in at `/auth/v1`, data at `/rest/v1`; no Realtime, so no `wss:`) and to Google (`/gsi/` is the button's own requests). **This is the one origin that belongs to this project**: `https://*.supabase.co` covers `VITE_SUPABASE_URL` (the test checks it against the host in `.env.example`, and in the environment's `VITE_SUPABASE_URL` when set). It is wider than one project: any `*.supabase.co` host is allowed, which matters only for a page already running injected script. With a custom Supabase domain, replace it (see "Edit the policy"). |
| `frame-src` | The video embed (`https://www.youtube-nocookie.com`, the "How to" sheet) and the Google button's iframe (`https://accounts.google.com/gsi/`). Nothing else may be framed. `youtube.com` itself is not needed. |
| `worker-src 'self'` | The service worker (`/sw.js`). |
| `manifest-src 'self'` | `/manifest.webmanifest`. |
| `media-src 'none'` | The app plays no audio or video file. The rest-timer beep is Web Audio, which needs no source; the video is in the iframe. |
| `object-src 'none'` | No plug-ins. |
| `base-uri 'self'`, `form-action 'self'` | An injected `<base>` or `<form>` cannot redirect relative links or a submit. |
| `frame-ancestors 'none'` | Nobody may embed the app in a frame (clickjacking). It replaces `X-Frame-Options: DENY`, which is why that header is not also sent. |

Other headers:

- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`. The video embed needs a referrer; no path or query leaves the site.
- `Permissions-Policy`: denies accelerometer, camera, geolocation, gyroscope, magnetometer, microphone, payment and USB; allows `screen-wake-lock=(self)` (the workout keeps the screen on). Autoplay and fullscreen are not restricted: the video embed uses them.
- `Strict-Transport-Security: max-age=31536000`. There is **no `includeSubDomains`** and no `preload`: a `netlify.app` site's parent domain is not yours, and both are one-way doors. Add `includeSubDomains` only if you own the parent domain and every subdomain serves HTTPS.
- Caching: `/`, `/index.html`, `/sw.js`, `/registerSW.js` and `/manifest.webmanifest` are `no-cache` (they decide which version runs). `/assets/*` is `public, max-age=31536000, immutable` (content-hashed names).

## Edit the policy

1. Edit the `Content-Security-Policy` line in `netlify.toml`. It is one line; Netlify's toml cannot read environment variables.
2. If you add or change an origin, change `REQUIRED_ORIGINS` (or the expected lists) in `lib/headers.test.ts` in the same commit. The test is the list of what the app may talk to.
3. Run `CEBOLA_NO_DOTENV=1 npm run test:lib`, then the checklist below on the deploy.

**Custom Supabase domain:**

1. In `netlify.toml`, in `connect-src` of the `Content-Security-Policy` line, replace `https://*.supabase.co` with `https://<your-domain>` (for example `https://auth.example.com`).
2. Set `REQUIRED_ORIGINS.supabase` in `lib/headers.test.ts` to the same value.
3. Put the new URL in `VITE_SUPABASE_URL` in `.env.example`, so the test compares against it.

## Stage a change without breaking CI

`lib/headers.test.ts` has a constant `CSP_MODE` (`'enforce'` by default). To try a stricter policy first:

1. Rename the key on the policy line to `Content-Security-Policy-Report-Only` and set `CSP_MODE = 'report-only'`.
2. Deploy a branch. The browser reports violations in the console and blocks nothing.
3. Before merging, switch the key and `CSP_MODE` back. The test refuses `report-only` on the main branch (`CONTEXT=production` or `BRANCH=main`).

## The precached document and the build stamp

The service worker precaches `index.html`. A deploy that changes **only** `netlify.toml` (a header-only revert, say) would leave that file byte-identical, so an installed app would keep serving its cached document, with the old scripts and no way to notice. `frontend/vite.config.ts` therefore stamps `index.html` with `<meta name="build" content="<COMMIT_REF>">` (Netlify's commit; the build time when it is not set). Every commit, including a revert, changes the stamp, so the service worker updates on the next visit (installed apps pick it up after the second open, as with any release). The headers apply to every network response; the cached document gets them when it is fetched again.

## Post-deploy checklist

Run it in a normal browser window **and** in the installed PWA (iOS and Android) after every deploy that touches `netlify.toml` or the sign-in, video, export or terms code. Keep the console open: a violation reads `Refused to ... because it violates the following Content Security Policy directive`.

First check the response headers and the build stamp:

```bash
curl -sI https://<site>/ | grep -i -E 'content-security|strict-transport|permissions|referrer|nosniff'
```

The built page must carry `<meta name="build">`.

1. **Google sign-in** (sign out first): the button draws, sign-in completes, no violation.
2. **Email code sign-in**: the code arrives and is accepted, the app opens.
3. **The plan**: Today, Plan and **Progress** load (open the charts and the history). Start a workout: the rest timer beeps and the screen stays on.
4. **Terms gate**: with an account that has not accepted the current version, the card appears (not mid-workout), Continue saves, the plan opens.
5. **Invite redeem**: with a new address and an unused code, "Have an invite code?" accepts it and lands on onboarding.
6. **Export**: Settings, Export my data, in the installed app on iOS and Android. The share sheet or file save works; if not, the text box shows the whole document to copy.
7. **First real delete** (once, on a throwaway account; see [security.md](security.md)): the person is signed out and Authentication, Users no longer lists the account.
8. **Video embed**: open a "How to" with a video and press play, on iOS too. A blank frame means `frame-src`. "Video unavailable" in the player can mean `Referrer-Policy`: the embed needs a referrer, and `strict-origin-when-cross-origin` sends the site's origin to YouTube. Check it first after a header change.
9. **Offline**: reload with the network off; the app opens from the service worker. Back online, reload twice: the new version appears (the `sw.js` headers and the build stamp).
10. **Privacy**: `#/privacy` opens signed out.

## Revert

Fastest: in the Netlify dashboard, Deploys, the last good deploy, **Publish deploy**. No commit needed.

In the repository: rename the key on the policy line to `Content-Security-Policy-Report-Only` and set `CSP_MODE = 'report-only'` in `lib/headers.test.ts`. On main the test still insists on enforcing and fails on purpose: fix the policy and restore the key within the day. The commit changes the build stamp, so installed apps refresh their precached document.
