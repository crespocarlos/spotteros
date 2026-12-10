# Exercise guidance

The "How to" sheet on every exercise row. The text lives in `data/exercises.json` (reviewed in the repository, validated, versioned) and is mirrored into the `exercise_guidance` table, which the app reads.

## The `guidance` object

Every `main` and `secondary` entry must have one (`rule guidance-required`); other entries may. Rules and limits are in `scripts/exercises/guidance.ts`, each with a test in `scripts/exercises/guidance.test.ts`.

| Field | Rule |
|---|---|
| `status` | `draft` or `reviewed`; the sheet shows "Written by the app, not yet checked by a coach..." only for `draft` |
| `needs_review` | optional, `true` only: a reviewer must check the `find_it` line (listed in [guidance-review.md](guidance-review.md)); the sheet shows "Check this against your gym" next to it. Not allowed with `reviewed` |
| `reviewed_by`, `reviewed_at` | required when `status` is `reviewed` (a name and a real date, not in the future); not allowed on a draft (`rule reviewed-accountability`) |
| `summary` | at most 120 characters |
| `setup` | 2 to 5 steps of at most 100 |
| `steps` | 3 to 6 steps of at most 140 |
| `mistakes` | 2 to 3 of at most 100 |
| `breathing` | at most 80 |
| `safety` | at most 120; with `contra` tags it must say when to stop (`Stop if ...`, `rule safety-stop`) and name the body area of each tag: lower back or back (lumbar-load), elbow, wrist, shoulder (overhead, shoulder-extension-loaded), knee (deep-knee-flexion) (`rule safety-area`) |
| `find_it` | at most 140: the station, its attachment and its height, with no brand |
| `search_terms` | 1 to 5 of at most 40 |
| `alternatives` | 1 to 4 other bank ids. One needs no equipment at all (`rule bodyweight-alternative`) when the bank has another bodyweight exercise of the same pattern; for the other patterns one needs only portable gear (`rule portable-alternative`: a mat, bands, a strap or a ball). At least one shares no `contra` tag with the exercise (`rule alternative-contra`). The table stores each as `{ id, name }` with the bank's real name |
| `videos` | `[]` or `{ id, title, channel, verified_by, verified_at, start_s? }`; ids are 11 characters and unique per exercise; `verified_at` is a real date (not `2026-02-31`) and not in the future |

Also enforced:

- No medical wording (diagnose, treat, cure, rehab, heal, therapy, prescribe).
- Guidance may not repeat the three-sentence `cues` (`rule no-template-cues`): a summary, setup or step that is a cue sentence, or whose words are 90 percent or more the cues' words. The error names the field.
- Every complete entry is "complete when present": all fields except `needs_review`, `reviewed_by` and `reviewed_at`.
- The bank's `video_id` must be `null` (`rule single-video-source`).

Equipment-free alternatives: the bank has a bodyweight exercise only for horizontal-push, squat, single-leg, calf-raise and hip-abduction-adduction, so those entries need a true bodyweight alternative. For the other patterns (vertical-push, horizontal-pull, vertical-pull, hinge, knee-flexion, and the rest) the rule is `portable-alternative`: a band, strap or mat exercise is accepted (for example `push-up` for a press, `suspension-row` or `band-seated-row` for a pull). That exception follows the bank: add a bodyweight exercise of a pattern and its entries must then point to one.

Videos are added by a person who watched the video, recorded in `verified_by` with the date in `verified_at`. Never use a guessed id, the app or an assistant. The same holds for `status: reviewed`: `reviewed_by` and `reviewed_at`, and no `needs_review` left on the entry.

## From the bank to the phone

1. Edit the bank, run `npm run validate:exercises`.
2. Run `node db/gen-guidance-migration.ts --next`. It writes the next migration:
   - The first one, `006`, creates `exercise_guidance` and inserts every row. A later one upserts only the rows whose hash changed since the previous guidance migration, deletes removed ones by id and gives every other row the new version.
   - It lists a hash per row in its header (`-- row <id> <hash>`), which the next one compares with. Row keys are sorted before hashing, so reordering the JSON changes nothing.
   - It writes nothing when the table already equals the bank, refuses a NUL character in a string, and emits `delete from exercise_guidance;` for an empty bank.
   - `db/tests/guidance.test.ts` fails while table and bank differ. It also parses every entry through the app's `parseGuidance` and fails when a validated field would be dropped (the schema lives in the validator, the generator, `frontend/src/types.ts` and `guidanceGuard.ts`).
3. The table is read-only for an enrolled person (RLS, [rls.md](rls.md)). Every row carries the same `content_version` (a hash of all the guidance). The app takes the version from the rows it downloaded.
4. `data.ts` `loadGuidance()` asks for one `content_version` and downloads the rows only when it differs from the copy on the device.
   - The copy is `cebola_guidance_cache` in `localStorage`, with a `schema` number: a copy with another schema is ignored. It is marked `partial` when a row did not parse, so the next visit downloads again. Sign-out removes it with the rest of `clearUserData`.
   - It answers from the copy when offline or when the server fails. Calls made while a load is running share it, and the parsed copy is kept in memory.
   - The sheet's load is best-effort and does not go through `handleFailure`: it only says what it could not show.
   - The guidance sheet and its text are a lazy chunk (`GuidanceSheet`), not precached. Opening "How to" once with a connection makes it work offline afterwards.
5. A schedule exercise carries its bank `id`. A block saved before that is resolved by name through `frontend/src/generated/exercise-ids.json`.
   - An exercise with no guidance row shows its cues and equipment label, with a line saying why: "needs a connection the first time" (offline, nothing cached) or "not available yet for this exercise". While asking with nothing cached, the sheet shows "Loading how to…" instead of the cues.
   - A schedule exercise's own `youtube_url` (written before verified videos existed) is a legacy fallback, shown as "Open on YouTube (not checked)".
   - Each alternative that has guidance is a button that opens that exercise's sheet.

## Videos

- A verified video loads nothing from YouTube until the person taps "Play video". The one-line note before it says that YouTube may set cookies and see the IP address. The embed is `https://www.youtube-nocookie.com/embed/<id>?rel=0`. "Open on YouTube" opens a new tab (`target="_blank" rel="noopener noreferrer"`). Nothing in the app navigates the installed window away (a test fails on a `_self` target).
- With no verified video the button reads "Search YouTube" and the line under it says it is a search for "<name> <main equipment>", not a checked video.
- `frontend/src/utils/youtube.ts` accepts only `https` links to YouTube hosts (`youtube.com`, `www.`, `m.`, `music.`, `youtu.be`).
- `npm run check:videos` (`scripts/exercises/check-videos.ts`) asks YouTube's public oEmbed endpoint about every verified id. It exits 1 when a video is removed (404), private or not embeddable (401, 403), or its live title no longer matches the `title` a person recorded (equal after normalising, or at least 60 percent of its words).
  - A lookup that fails on the network, with 429 or with 5xx is retried 3 times (1, 2, 4 seconds). If it still fails, the video is printed as a warning, "could not check", and the run stays green.
  - Text from YouTube is stripped of backticks, `@` and line breaks and cut to 100 characters before it enters the report.
  - `.github/workflows/videos.yml` runs it every Monday and needs no secret. While a video fails it opens or updates one issue labelled `video-check` (with a code fence longer than any backtick run in the report), and it closes the issue when none fails.
- Removing a bad video: the app shows a video until the next migration reaches the table. Remove it from the entry in `data/exercises.json`, then run `npm run validate:exercises` and `node db/gen-guidance-migration.ts --next` (a hotfix migration of one row). Merge it to the production branch. The Netlify build migrates before the deploy, and the sheet downloads the new row on its next visit (a new `content_version`). Nothing else removes a video from the table.

## Content Security Policy origins

`netlify.toml` sends an enforcing CSP ([runbooks/csp.md](runbooks/csp.md)). The video needs:

- `frame-src https://www.youtube-nocookie.com` (the embed; nothing else frames YouTube).
- No `img-src` or `script-src` entry for YouTube from this feature (the embed's own scripts run inside the iframe).
- No directive for links that open YouTube in a new tab.

Check a video embed in the post-deploy list. `youtube.com` itself is not needed in `frame-src`. `scripts/exercises/csp-embed.test.ts` fails when `netlify.toml` has a Content-Security-Policy without `frame-src https://www.youtube-nocookie.com`. `lib/headers.test.ts` fails if the policy is ever removed.
