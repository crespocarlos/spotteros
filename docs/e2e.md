# Phone browser tests (Playwright)

End-to-end tests of the app as a person uses it on a phone. Not part of `npm test`. CI runs one project on every pull request; run the rest by hand before a release or after a change to a screen.

```bash
npm ci
npx playwright install chromium webkit     # once
npm run test:e2e                           # all projects
npm run test:e2e -- --project=iphone-se e2e/onboarding.spec.ts     # one phone, one file
npm run test:e2e:update                    # clears e2e/screenshots first, then runs everything
npx playwright show-report e2e/report      # HTML report with traces of failures
```

## What CI runs

| Where | When | Projects | Backend | Artifact |
|---|---|---|---|---|
| `e2e` job of `ci.yml` | every pull request and push to `main` | `small-android` (Chromium, 360 x 740) | the fake Supabase | screenshots, report and traces, only on failure |
| `e2e.yml`, "E2E (phones)" | manual (Actions, Run workflow) | all five, WebKit included | the fake Supabase | screenshots, report and traces, always |
| `e2e-supabase.yml`, "E2E (local Supabase)" | manual | one flow, 360 x 740 Chromium | a real local Supabase | report and traces, only on failure |

The pull-request job runs the same command as `npm run test:e2e -- --project=small-android`: the narrowest phone, in the browser that installs fastest. A layout bug that shows only in WebKit or on a wider phone is caught by the manual run. On a Linux runner add `--with-deps` to the browser install.

## Against a local Supabase

`e2e/local-supabase/first-sign-in.spec.ts` runs with its own config, `playwright.local-supabase.config.ts`, against the real services of the Supabase CLI's local stack (Docker). Nothing is faked: GoTrue mails the code to the local Mailpit and the spec reads it there, `enrollment()` binds the person enrolled by `people.ts enroll`, onboarding calls `save_profile`, and a reload must come back to the waiting screen, so the session, the grants and the row-level security policies of the migrations all worked. The workflow then checks with `people.ts list` that the row is bound. The build has no Google client id, so the sign-in screen shows no Google button; any request outside the app and the local API fails the test.

The local stack is set up by `e2e/local-supabase/supabase/config.jsonc`: as production, "Confirm email" on and a template that carries `{{ .Token }}` ([runbooks/supabase-cutover.md](runbooks/supabase-cutover.md)). The schema comes from the repo's own runner, not the CLI. The global setup (`e2e/local-supabase/global-setup.ts`) refuses an API or Mailpit URL that is not `127.0.0.1` or `localhost`, before any test runs. It then asks for codes for a throwaway address until one arrives with a code: the auth server fetches the templates from the gateway at start, often before the gateway listens, and sends the default email (a link, no code) until it fetches again.

On GitHub: Actions, "E2E (local Supabase)", Run workflow. It needs no secret: the keys are the well-known local defaults `supabase status` prints. By hand, with Docker running:

```bash
export SPOTTER_NO_DOTENV=1 E2E_EMAIL=e2e@example.test
npx supabase@3.6.0 start --workdir e2e/local-supabase --exclude realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
npx supabase@3.6.0 status --workdir e2e/local-supabase -o env     # DB_URL, API_URL, ANON_KEY, MAILPIT_URL
export DATABASE_URL=<DB_URL> DATABASE_URL_DIRECT=<DB_URL> E2E_SUPABASE_URL=<API_URL> E2E_SUPABASE_ANON_KEY=<ANON_KEY> E2E_MAILPIT_URL=<MAILPIT_URL>
npm run migrate
node scripts/admin/people.ts enroll --name "E2E Person" --email "$E2E_EMAIL"
npx playwright test --config playwright.local-supabase.config.ts
npx supabase@3.6.0 stop --workdir e2e/local-supabase --no-backup     # a rerun needs a fresh database
```

The build is served on `127.0.0.1:4174`. The spec is a first sign-in: a second run against the same database finds the person already set up and fails.

## Setup

No env file, no secret, no network. `playwright.config.ts` builds the app (`npm run build -w frontend`, which overwrites `frontend/dist`) with dummy `VITE_*` settings and serves it with `vite preview` on `127.0.0.1:4173`. The scripts set `SPOTTER_NO_DOTENV=1`. Projects (browser and viewport) are defined in `playwright.config.ts`; touch, mobile emulation and reduced motion are on. A test that needs another width calls `page.setViewportSize`.

## Nothing leaves the machine

`e2e/support/fakeSupabase.ts` registers one route handler on the browser context:

- Requests to the dev server continue.
- Requests to `e2e.supabase.test` are answered in memory: auth, PostgREST tables and the functions the app calls.
- The Google sign-in script is replaced by a stub button.
- Every other host is aborted and recorded, and the test fails (`fake.foreign`).
- A function not in `FAKE_RPCS`, a call whose keys are not exactly the ones `FAKE_RPCS` lists for it, and a table not in `FAKE_TABLES` are answered 404 as PostgREST does (`PGRST202`, `PGRST205`), recorded, and the test fails (`fake.unmatched`).

The session sits in `localStorage` under `sb-e2e-auth-token`, so the app starts signed in. `fake.rpcCalls` and `fake.callsOf(name)` record what the app sent. `fake.offline = true` fails every Supabase request like a lost connection. Service workers are blocked (they would answer before the route handler), except in `offline.spec.ts`.

The functions and tables the fake answers are listed in `FAKE_RPCS` (with the argument names the app sends) and `FAKE_TABLES`; tsc keeps its handlers equal to them, and the fake refuses a call the app makes with other keys, so the browser tests check the app's calls against the lists. `db/tests/fake-supabase.test.ts` (`npm run test:db`) checks the lists against the migrated database: every function exists, `authenticated` may call it and the listed arguments are exactly its parameters without a default (the fake treats each listed one as required); every table exists with each column the fake returns for the `active` persona; and `enrollment()` answers what the fake does for the `active`, `holding`, `needs-preferences` and `unenrolled` personas. It does not check the other functions' answers, the refusals the fake imitates, or the rows the fake writes. A new function or table in the fake joins its list.

## Personas and helpers

`e2e/support/fixtures.ts` defines the personas (`active`, `long-history`, `no-history`, `unenrolled`, `holding`, `needs-preferences`, `old-block`). Dates are relative to today. `openApp({ persona, route, signedIn, storage, mutate })` starts a test; `mutate(world)` changes the data before the app asks for it.

`e2e/support/layout.ts` has the layout checks (`expectNoHorizontalOverflow`, `expectNoClipping`, `expectTapTargets` at 44 x 44, `expectNoTruncation`, `expectTextMin`, `expectSmallScreenReady`) and `screenshot(page, name)`, which writes git-ignored review pictures to `e2e/screenshots/<project>/<name>.png`. They are not baselines.

## Specs worth knowing

- `exercise-card.spec.ts`: the card's grid, focus mode, pill and sheet, swipe with Undo ([ux/card-variants.md](ux/card-variants.md)).
- `exercise-options.spec.ts`: swap, rate, never again, Excluded exercises, tap counts ([ux/exercise-options.md](ux/exercise-options.md)).
- `sheets.spec.ts`: the one sheet closed by a close request, the Close button, the backdrop, system Back and a drag down, at a slow and a fast pace, with and without motion. After every step it checks exactly one open dialog (or none), one history entry per open sheet, and the workout's entry and record untouched.

## WebKit and `click()`

With Playwright 1.65 a `click()` in the WebKit projects fails with "`<html>` intercepts pointer events" although the element is on top. Use `tap()`, as the helpers in `support/flows.ts` do.

## Adding a test

Import `test` and `expect` from `./support/test.ts`, open the app with `openApp`, wait on what a person would see, and finish with `expectSmallScreenReady(page)` and `screenshot(page, 'name')`. Await a locator, not a timeout. A bug documented before its fix gets `test.fail`; remove the mark when it is fixed.
