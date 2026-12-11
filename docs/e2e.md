# Phone browser tests (Playwright)

End-to-end tests of the app as a person uses it on a phone. Not part of `npm test`, not a required CI job. Run them by hand before a release or after a change to a screen.

```bash
npm ci
npx playwright install chromium webkit     # once
npm run test:e2e                           # all projects
npm run test:e2e -- --project=iphone-se e2e/onboarding.spec.ts     # one phone, one file
npm run test:e2e:update                    # clears e2e/screenshots first, then runs everything
npx playwright show-report e2e/report      # HTML report with traces of failures
```

On GitHub: Actions, "E2E (phones)", Run workflow (`.github/workflows/e2e.yml`, manual only). It uploads screenshots, the report and traces as one artifact. On a Linux runner add `--with-deps` to the browser install.

## Setup

No env file, no secret, no network. `playwright.config.ts` builds the app (`npm run build -w frontend`, which overwrites `frontend/dist`) with dummy `VITE_*` settings and serves it with `vite preview` on `127.0.0.1:4173`. The scripts set `SPOTTER_NO_DOTENV=1`. Projects (browser and viewport) are defined in `playwright.config.ts`; touch, mobile emulation and reduced motion are on. A test that needs another width calls `page.setViewportSize`.

## Nothing leaves the machine

`e2e/support/fakeSupabase.ts` registers one route handler on the browser context:

- Requests to the dev server continue.
- Requests to `e2e.supabase.test` are answered in memory: auth, PostgREST tables and the functions the app calls.
- The Google sign-in script is replaced by a stub button.
- Every other host is aborted and recorded, and the test fails (`fake.foreign`).

The session sits in `localStorage` under `sb-e2e-auth-token`, so the app starts signed in. `fake.rpcCalls` and `fake.callsOf(name)` record what the app sent. `fake.offline = true` fails every Supabase request like a lost connection. Service workers are blocked (they would answer before the route handler), except in `offline.spec.ts`.

## Personas and helpers

`e2e/support/fixtures.ts` defines the personas (`active`, `long-history`, `no-history`, `unenrolled`, `holding`, `needs-preferences`, `needs-terms`, `old-block`). Dates are relative to today. `openApp({ persona, route, signedIn, storage, mutate })` starts a test; `mutate(world)` changes the data before the app asks for it.

`e2e/support/layout.ts` has the layout checks (`expectNoHorizontalOverflow`, `expectNoClipping`, `expectTapTargets` at 44 x 44, `expectNoTruncation`, `expectTextMin`, `expectSmallScreenReady`) and `screenshot(page, name)`, which writes git-ignored review pictures to `e2e/screenshots/<project>/<name>.png`. They are not baselines.

## Specs worth knowing

- `exercise-card.spec.ts`: the card's grid, focus mode, pill and sheet, swipe with Undo ([ux/card-variants.md](ux/card-variants.md)).
- `exercise-options.spec.ts`: swap, rate, never again, Excluded exercises, tap counts ([ux/exercise-options.md](ux/exercise-options.md)).
- `sheets.spec.ts`: the one sheet closed by a close request, the Close button, the backdrop, system Back and a drag down, at a slow and a fast pace, with and without motion. After every step it checks exactly one open dialog (or none), one history entry per open sheet, and the workout's entry and record untouched.

## WebKit and `click()`

With Playwright 1.65 a `click()` in the WebKit projects fails with "`<html>` intercepts pointer events" although the element is on top. Use `tap()`, as the helpers in `support/flows.ts` do.

## Adding a test

Import `test` and `expect` from `./support/test.ts`, open the app with `openApp`, wait on what a person would see, and finish with `expectSmallScreenReady(page)` and `screenshot(page, 'name')`. Await a locator, not a timeout. A bug documented before its fix gets `test.fail`; remove the mark when it is fixed.
