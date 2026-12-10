# Phone browser tests (Playwright)

End-to-end tests of the app as a person uses it on a phone. They are **not** part of `npm test` and **not** a required CI job. Run them by hand before a release or after a change to a screen. The unit and component tests stay the gate.

```bash
npm ci
npx playwright install chromium webkit     # once: the two browsers
npm run test:e2e                           # all four phones, about 45 s
npm run test:e2e -- --project=iphone-se e2e/onboarding.spec.ts     # one phone, one file
npm run test:e2e:update                    # clears e2e/screenshots first, then runs everything
npx playwright show-report e2e/report      # the HTML report, with traces of failures
```

On GitHub: Actions, **E2E (phones)**, Run workflow (`.github/workflows/e2e.yml`, manual only). It uploads `e2e/screenshots`, the report and the traces as one artifact.

## Requirements

- Node 22.18+ and the root `npm ci` (`@playwright/test` is a root devDependency; no app code imports it).
- The browsers. `npx playwright install chromium webkit` downloads Chromium (headless shell, about 206 MB on disk) and WebKit (about 82 MB to download, 319 MB on disk) into Playwright's cache: `~/Library/Caches/ms-playwright` on macOS, `~/.cache/ms-playwright` on Linux (`PLAYWRIGHT_BROWSERS_PATH` moves it). On a Linux runner add `--with-deps` for the system libraries.
- No `.env`, no secret, no network. `playwright.config.ts` builds the app (`npm run build -w frontend`, which overwrites `frontend/dist`) with dummy `VITE_*` settings (`https://e2e.supabase.test`, anon key `e2e`, support address `support@example.test`, six-digit codes) and serves it with `vite preview` on `127.0.0.1:4173`. The scripts set `CEBOLA_NO_DOTENV=1`.

## Projects

| Project | Browser | Viewport |
|---|---|---|
| `iphone-se` | WebKit | 375 x 667 |
| `iphone-14` | WebKit | 390 x 844 |
| `pixel-7` | Chromium | 412 x 915 |
| `small-android` | Chromium | 360 x 740 |
| `desktop` | Chromium | 1280 x 800 (only `toast.spec.ts`: the toast and the bars stay in the app column) |

Touch and mobile emulation are on, and so is reduced motion (sheets and tabs settle at once). A test that needs another width calls `page.setViewportSize`: the Schedule step checks 320, 360, 375, 390 and 412, and "at 320 px" tests check the narrowest phone.

## Nothing leaves the machine

`e2e/support/fakeSupabase.ts` registers one route handler on the browser context:

- A request to the dev server continues.
- A request to `e2e.supabase.test` is answered in memory: auth, PostgREST tables and the functions the app calls (`enrollment`, `save_profile`, `log_session`, `last_sets`, `accept_terms`, `set_timezone`, `report_error`, `redeem_invite`, `export_my_data`, `delete_my_account`, and from `013` `rate_exercise`, `exclude_exercise`, `include_exercise`, `swap_exercise`, `unswap_exercise` with the `schedule_swaps` and `exercise_exclusions` reads).
- The Google sign-in script is replaced by a stub button.
- **Every other host is aborted and recorded, and the test fails** (`fake.foreign`).

The session is written to `localStorage` under the real key `sb-e2e-auth-token`, so the app starts signed in. `fake.rpcCalls` and `fake.callsOf(name)` record what the app sent, for assertions on payloads. `fake.offline = true` makes every Supabase request fail like a lost connection.

Service workers are blocked (they would answer before a route handler sees a request), except in `offline.spec.ts`, which waits for the precache and then reloads offline.

## Personas and data

`e2e/support/fixtures.ts` defines the people:

| Persona | State |
|---|---|
| `active` | a 4-day block, 55 workouts over four blocks, terms accepted |
| `long-history` | 12 blocks over 18 months: one paused for 22 days under one title, the current block and block 13 with 12 workouts each |
| `no-history` | no workouts |
| `unenrolled` | not on the list |
| `holding` | waiting for the first block |
| `needs-preferences` | onboarding |
| `needs-terms` | has not accepted the terms |
| `old-block` | a block saved before swap options: no `day_index`, `slot_index` or `swapOptions` |

Every other block carries the slots and up to four stored alternatives per exercise (Plank has none). Dates are relative to today. `openApp({ persona, route, signedIn, storage, mutate })` starts a test. `mutate(world)` changes the data before the app asks for it (a long title, a heavy lift).

## Layout helpers

In `e2e/support/layout.ts`:

- `expectNoHorizontalOverflow`
- `expectNoClipping(locator)`
- `expectTapTargets(page, within?)`: 44 x 44; the seven-cell days control may be 36 px wide, 44 high
- `expectNoTruncation`: an ellipsis or line clamp that cuts text
- `expectTextMin(page, 12)`
- `expectSmallScreenReady`: the first, third and fourth together
- `screenshot(page, name)`: writes `e2e/screenshots/<project>/<name>.png`

Screenshots are git-ignored review artefacts, not baselines.

## Known owner bugs, kept visible

There are none right now. When a known bug is documented before its fix, mark the test `test.fail` (it passes while the bug exists and fails the day it is fixed; then remove the mark) and list it here with the bug.

## Exercise card

`e2e/exercise-card.spec.ts` measures the card's grid per width and kind, focus mode, the pill and its sheet, the swipe with Undo, the floating bars and the page height of an 8-exercise day. Numbers go to `e2e/screenshots/card-metrics/<project>.json`, pictures to `exercise-card-<state>.png`. See [ux/card-variants.md](ux/card-variants.md).

## Exercise options

`e2e/exercise-options.spec.ts` walks the options sheet (swap, rate, never again), Settings' Excluded exercises and the failures, counts the taps of each task and photographs every state as `exercise-options-<state>.png` and `excluded-exercises-<empty|full>.png`. See [ux/exercise-options.md](ux/exercise-options.md).

## Sheets

`e2e/sheets.spec.ts` drives the one sheet the way a person does: How to and Feedback on several rows of Today (before Start and in a workout) and Plan. Each is closed in turn by:

- a close request (what Android's back gesture does to an open dialog: the browser closes it itself, with no history step; the test calls `requestClose`);
- the Close button (the backdrop on Feedback, which has none);
- the backdrop (one tap, once the sheet has finished opening);
- system Back;
- a drag down.

Each runs at a person's pace and as fast as the taps go, with Feedback from inside How to, under reduced motion and with motion on. After every step it checks exactly one open dialog with the row's title (or none), the history depth and the route: one entry per open sheet, none left behind, the workout's entry and record untouched.

## WebKit and `click()`

With Playwright 1.65 (WebKit 2388) a `click()` in the WebKit phone projects fails with "`<html>` intercepts pointer events" although the element is on top. `tap()` works. New specs use `tap()`; so do the shared helpers in `support/flows.ts`.

## Adding a test

Import `test` and `expect` from `./support/test.ts`, open the app with `openApp`, wait on what a person would see, and finish with `expectSmallScreenReady(page)` and `screenshot(page, 'name')`. Keep `await` on a locator rather than a timeout.
