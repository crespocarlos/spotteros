# Content-Security-Policy and the other headers

`netlify.toml` sends the headers on every path (`[[headers]]`, `for = "/*"`). The policy is enforcing. Read the policy itself there.

`lib/headers.test.ts` (`npm run test:lib`) parses the file. It fails when a header, directive or origin is missing or too wide, when `connect-src` does not cover the Supabase host in `.env.example`, and, when `frontend/dist/index.html` exists, when the built page has an inline script or handler or lacks the build stamp. It also fails when `frame-src` loses the video embed, or when the embed origin in the code differs from it.

## Why it is shaped this way

- `script-src` has no `'unsafe-inline'` or `'unsafe-eval'`. `index.html` has an inline `style` attribute only, no inline script or handler.
- `style-src-attr 'unsafe-inline'` covers style **attributes** only (the body background, Preact `style` props). `style-src` allows no inline `<style>` element.
- `connect-src` holds the one origin that belongs to this project: `https://*.supabase.co`. It is wider than one project; that matters only to a page already running injected script. No Realtime, so no `wss:`.
- `frame-src` allows the video embed (`youtube-nocookie.com`) and the Google button's iframe. Nothing else may be framed.
- `frame-ancestors 'none'` replaces `X-Frame-Options`, so that header is not also sent.
- `media-src 'none'`: the rest-timer beep is Web Audio and the video is in the iframe.

Other headers:

- `Referrer-Policy: strict-origin-when-cross-origin`. The video embed needs a referrer; no path or query leaves the site.
- `Permissions-Policy` allows `screen-wake-lock=(self)` (the workout keeps the screen on). Autoplay and fullscreen are not restricted: the video embed uses them.
- `Strict-Transport-Security` has **no `includeSubDomains`** and no `preload`: a `netlify.app` site's parent domain is not yours, and both are one-way doors. Add `includeSubDomains` only if you own the parent domain and every subdomain serves HTTPS.
- `/`, `/index.html`, `/sw.js` and `/manifest.webmanifest` are `no-cache` (they decide which version runs). `/assets/*` is immutable (content-hashed names).

## Edit the policy

1. Edit the `Content-Security-Policy` line in `netlify.toml`. It is one line; Netlify's toml cannot read environment variables.
2. If you add or change an origin, change `REQUIRED_ORIGINS` (or the expected lists) in `lib/headers.test.ts` in the same commit.
3. Run `SPOTTER_NO_DOTENV=1 npm run test:lib`, then the checklist below on the deploy.

**Custom Supabase domain:** in `connect-src` replace `https://*.supabase.co` with `https://<your-domain>`; set `REQUIRED_ORIGINS.supabase` in `lib/headers.test.ts` to the same value; put the new URL in `VITE_SUPABASE_URL` in `.env.example`.

## Stage a change without breaking CI

1. Rename the key on the policy line to `Content-Security-Policy-Report-Only` and set `CSP_MODE = 'report-only'` in `lib/headers.test.ts`.
2. Deploy a branch. The browser reports violations in the console and blocks nothing.
3. Before merging, switch both back. The test refuses `report-only` on the main branch (`CONTEXT=production` or `BRANCH=main`).

## The build stamp

The service worker precaches `index.html`. A deploy that changes only `netlify.toml` would leave that file identical, and an installed app would keep serving its cached document. `frontend/vite.config.ts` therefore stamps it with `<meta name="build" content="<COMMIT_REF>">`, so every commit, including a revert, updates the service worker. An open app installs the new one in the background and switches to it when no workout is running and the app goes to the background, or at the next start after it was closed ([toolchain.md](../toolchain.md), "Updates").

## Post-deploy checklist

Run it in a normal browser window **and** in the installed PWA (iOS and Android) after every deploy that touches `netlify.toml` or the sign-in, video, export or terms code. Keep the console open: a violation reads `Refused to ... because it violates the following Content Security Policy directive`.

```bash
curl -sI https://<site>/ | grep -i -E 'content-security|strict-transport|permissions|referrer|nosniff'
```

The built page must carry `<meta name="build">`.

1. **Google sign-in**, when `VITE_GOOGLE_CLIENT_ID` is set (sign out first): the button draws, sign-in completes.
2. **Email code sign-in**: the code arrives and is accepted.
3. **The plan**: Today, Plan and Progress load. Start a workout: the rest timer beeps and the screen stays on.
4. **Terms gate**: with an account that has not accepted the current version, the card appears (not mid-workout) and Continue saves.
5. **Invite redeem**: a new address and an unused code reach onboarding.
6. **Export**: Settings, Export my data, on iOS and Android. If the share sheet or file save fails, the text box shows the document to copy.
7. **First real delete** (once, on a throwaway account; [security.md](security.md)).
8. **Video embed**: open a "How to" and press play, on iOS too. A blank frame means `frame-src`. "Video unavailable" can mean `Referrer-Policy`; check it first after a header change.
9. **Offline**: reload with the network off; the app opens. Back online, reload, then switch to another app or tab and back (no workout running): the new version appears.
10. **Privacy**: `#/privacy` opens signed out.

## Revert

Fastest: Netlify, Deploys, the last good deploy, **Publish deploy**. No commit needed.

In the repository, the report-only key fails the test on main on purpose: fix the policy and restore the key within the day.
