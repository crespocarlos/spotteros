# Content-Security-Policy and the other headers

`netlify.toml` sends the headers below on every path (`[[headers]]`, `for = "/*"`). The policy is **enforcing** from the start. `lib/headers.test.ts` (run by `npm run test:lib`) parses the file and fails when a header, a directive or an origin is missing or too wide, when `connect-src` does not cover the Supabase host in `.env.example`, and, when `frontend/dist/index.html` exists, when the built page has an inline script or handler or lacks the build stamp; `scripts/exercises/csp-embed.test.ts` fails when `frame-src` loses the video embed.

## The policy, directive by directive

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
| `default-src 'self'` | Everything not listed below comes from the app's own origin. |
| `script-src` | The app's bundles (`/assets/*.js`, `/registerSW.js`, the Workbox files) and the Google Identity Services script (`googleSignIn.ts` loads `https://accounts.google.com/gsi/client`). No `'unsafe-inline'` and no `'unsafe-eval'`: `index.html` has an inline `style` attribute only, no inline script or handler (the test checks), and the built page's scripts are all `src=`. |
| `style-src` | The Tailwind stylesheet (`/assets/*.css`) and the stylesheet Google's button loads (`https://accounts.google.com/gsi/style`). |
| `style-src-attr 'unsafe-inline'` | Style **attributes** only: the `<body style="background-color">` in `index.html` and the `style` props Preact sets (progress bars, chart sizes). `style-src` itself has no `'unsafe-inline'`, so no inline `<style>` element is allowed. |
| `img-src` | The icons (`'self'`), `data:` for inline SVG, and Google profile pictures (`*.googleusercontent.com`) if the Google button shows one. |
| `font-src 'self'` | The app uses system fonts; nothing external. |
| `connect-src` | `fetch` to Supabase (sign-in at `/auth/v1`, data at `/rest/v1`; Realtime is not used, so no `wss:`) and to Google (`/gsi/` is the button's own requests). **This is the one origin that belongs to this project**: `https://*.supabase.co` covers the project URL in `VITE_SUPABASE_URL` (the headers test checks that it covers the host in `.env.example`, and in the environment's `VITE_SUPABASE_URL` when set). It is wider than one project: any `*.supabase.co` host is allowed, which only matters for a page that already runs injected script. With a custom Supabase domain, replace it (see "Editing"). |
| `frame-src` | The video embed (`https://www.youtube-nocookie.com`, the "How to" sheet) and the Google button's iframe (`https://accounts.google.com/gsi/`). Nothing else may be framed. `youtube.com` itself is not needed. |
| `worker-src 'self'` | The service worker (`/sw.js`). |
| `manifest-src 'self'` | `/manifest.webmanifest`. |
| `media-src 'none'` | The app plays no audio or video file (the rest-timer beep is Web Audio, which needs no source; the video is in the iframe). |
| `object-src 'none'` | No plug-ins. |
| `base-uri 'self'`, `form-action 'self'` | An injected `<base>` or `<form>` cannot redirect where relative links or a submit go. |
| `frame-ancestors 'none'` | Nobody may embed Cebola Fit in a frame (clickjacking). It is the header equivalent of `X-Frame-Options: DENY`, which is why that header is not also sent. |

The other headers:

- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin` (the video embed needs a referrer, and no path or query leaves the site).
- `Permissions-Policy`: denies accelerometer, camera, geolocation, gyroscope, magnetometer, microphone, payment and USB; allows `screen-wake-lock=(self)` (the workout keeps the screen on). Autoplay and fullscreen are not restricted: the video embed uses them.
- `Strict-Transport-Security: max-age=31536000`. There is **no `includeSubDomains`** and no `preload`: a `netlify.app` site's parent domain is not yours, and both are one-way doors. Add `includeSubDomains` only if you own the parent domain and every subdomain of it serves HTTPS.
- Caching: `/`, `/index.html`, `/sw.js`, `/registerSW.js` and `/manifest.webmanifest` are `no-cache` (they decide which version runs); `/assets/*` is `public, max-age=31536000, immutable` (content-hashed names).

## Editing the policy

1. Edit the `Content-Security-Policy` line in `netlify.toml` (one line; Netlify's toml cannot read environment variables).
2. If you add or change an origin, change `REQUIRED_ORIGINS`/the expected lists in `lib/headers.test.ts` in the same commit: the test is the list of what the app is allowed to talk to.
3. `CEBOLA_NO_DOTENV=1 npm run test:lib`, then run the checklist below on the deploy.

**Custom Supabase domain** (the one-line edit): in `netlify.toml`, in the `connect-src` of the `Content-Security-Policy` line, replace `https://*.supabase.co` by `https://<your-domain>` (for example `https://auth.example.com`), and set `REQUIRED_ORIGINS.supabase` in `lib/headers.test.ts` to the same value. Put the new URL in `VITE_SUPABASE_URL` in `.env.example` so the test compares against it.

## Staging a change without breaking CI

`lib/headers.test.ts` has a constant `CSP_MODE` (`'enforce'` by default). To try a stricter policy first, rename the key on the policy line to `Content-Security-Policy-Report-Only`, set `CSP_MODE = 'report-only'` and deploy a branch: the browser reports violations in the console and blocks nothing. The test refuses `report-only` on the main branch (`CONTEXT=production` or `BRANCH=main`), so it cannot be merged by accident: switch the key and `CSP_MODE` back to enforcing first.

## The precached document and the build stamp

The service worker precaches `index.html`. A deploy that changes **only** `netlify.toml` (a header-only revert, say) would leave that file byte-identical, so an installed app would keep serving the document it already has, with the old scripts and no way to notice. The build therefore stamps `index.html` with `<meta name="build" content="<COMMIT_REF>">` (Netlify's commit; the time of the build when it is not set), through `frontend/vite.config.ts`. Every commit, including a revert, changes the stamp, so the precached document changes and the service worker updates on the next visit (installed apps pick it up after the second open, as with any release). Note the headers themselves apply to every network response, the cached document included only when it is fetched again.

## Post-deploy checklist

Run it in a normal browser window **and** in the installed PWA (on iOS and on Android), right after every deploy that touches `netlify.toml` or the sign-in, video, export or terms code. Keep the console open; a violation reads `Refused to ... because it violates the following Content Security Policy directive`. Check the response headers once (`curl -sI https://<site>/ | grep -i -E 'content-security|strict-transport|permissions|referrer|nosniff'`) and that the built page carries `<meta name="build">`.

1. **Sign in with Google** (sign out first): the Google button draws, the sign-in completes, no violation.
2. **Sign in with an email code**: the code arrives, the code is accepted, the app opens.
3. **The plan**: Today, Plan and **Progress** load (open the charts and the history); start a workout; the rest timer beeps; the screen stays on.
4. **The terms gate**: with an account that has not accepted the current version, the card appears (not in the middle of a workout), Continue saves, and the plan opens.
5. **Invite redeem**: with a new address and an unused code, "Have an invite code?" accepts it and lands on onboarding.
6. **Export**: Settings, Export my data, in the installed app on iOS and on Android: the share sheet or the file save works; if it does not, the text box shows the whole document to copy.
7. **First real delete** (once, on a throwaway account; see [security.md](security.md)): the person is signed out and Authentication, Users no longer lists the account.
8. **A video embed**: open a "How to" with a video and press play, **on iOS** too: the player appears and plays (a blank frame means `frame-src`; a "video unavailable" message in the player can mean the `Referrer-Policy`, see below).
9. **Referrer-Policy**: the embed needs a referrer. `strict-origin-when-cross-origin` sends the site's origin to YouTube; if a video says it cannot be played after a header change, check this first.
10. **Offline**: reload with the network off: the app opens from the service worker. Back online, reload twice: the new version appears (the `sw.js` headers and the build stamp).
11. **Privacy**: `#/privacy` opens signed out.

## The one-line revert

Fastest: in the Netlify dashboard, **Deploys, the last good deploy, Publish deploy** (no commit needed).

In the repository: rename the key on the policy line from `Content-Security-Policy` to `Content-Security-Policy-Report-Only` and set `CSP_MODE = 'report-only'` in `lib/headers.test.ts` (the test accepts either key; on the main branch it still insists on enforcing, so on main it will fail on purpose: treat that as the reminder to fix the policy and put the key back within the day). The commit changes the build stamp, so installed apps refresh their precached document too.
