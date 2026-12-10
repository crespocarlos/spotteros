# Exercise guidance

The "How to" sheet on every exercise row. The text lives in `data/exercises.json` (reviewed in the repo, validated, versioned) and is mirrored into the `exercise_guidance` table, which the app reads. Review process: [guidance-review.md](guidance-review.md).

## The `guidance` object

Every `main` and `secondary` entry must have one (`rule guidance-required`). Field limits and rules are in `scripts/exercises/guidance.ts`, each with a test in `scripts/exercises/guidance.test.ts`. Rules that need explaining:

- `status` is `draft` or `reviewed`. `reviewed_by` and `reviewed_at` (a name and a real, non-future date) are required when reviewed and not allowed on a draft.
- `needs_review: true` marks a `find_it` line a reviewer must check. Not allowed with `reviewed`.
- `safety` with `contra` tags must say when to stop (`Stop if ...`, `rule safety-stop`) and name the body area of each tag (`rule safety-area`).
- `alternatives` are 1 to 4 other bank ids, stored as `{ id, name }`. One needs no equipment when the bank has another bodyweight exercise of the same pattern (`rule bodyweight-alternative`); for other patterns one needs only portable gear (`rule portable-alternative`). At least one shares no `contra` tag with the exercise (`rule alternative-contra`). Adding a bodyweight exercise of a pattern makes its entries point to one.
- `videos` are `[]` or `{ id, title, channel, verified_by, verified_at, start_s? }`. The bank's `video_id` must be `null` (`rule single-video-source`).
- No medical wording (diagnose, treat, cure, rehab, heal, therapy, prescribe).
- Guidance may not repeat the three-sentence `cues` (`rule no-template-cues`).

A person who watched the video records it in `verified_by` and `verified_at`. Never use a guessed id, the app or an assistant. The same holds for `status: reviewed`.

## From the bank to the phone

1. Edit the bank, run `npm run validate:exercises`.
2. Run `node db/gen-guidance-migration.ts --next`. It writes the next migration: the first creates `exercise_guidance`; later ones upsert only rows whose hash changed (hashes are listed in the header as `-- row <id> <hash>`), delete removed ones and give every row the new `content_version`. It writes nothing when the table already equals the bank.
3. `db/tests/guidance.test.ts` fails while table and bank differ, and when a validated field would be dropped by the app's `parseGuidance` (the schema lives in the validator, the generator, `frontend/src/types.ts` and `guidanceGuard.ts`).
4. The table is read-only for an enrolled person ([rls.md](rls.md)). `data.ts` `loadGuidance()` asks for one `content_version` and downloads the rows only when it differs from the device copy (`spotter_guidance_cache`, with a `schema` number; marked `partial` when a row did not parse). It answers from the copy offline or on a server failure. The load is best effort and does not go through `handleFailure`.
5. The sheet is a lazy chunk (`GuidanceSheet`), not precached. Open "How to" once online and it works offline.
6. A schedule exercise carries its bank `id`; a block saved before that is resolved by name through `frontend/src/generated/exercise-ids.json`. With no guidance row the sheet shows the cues and says why. A legacy `youtube_url` shows as "Open on YouTube (not checked)".

## Videos

- Nothing loads from YouTube until the person taps "Play video". The embed is `https://www.youtube-nocookie.com/embed/<id>?rel=0`. "Open on YouTube" opens a new tab (`target="_blank" rel="noopener noreferrer"`); nothing navigates the installed window away (a test fails on `_self`).
- With no verified video the button reads "Search YouTube" and says it is a search, not a checked video.
- `frontend/src/utils/youtube.ts` accepts only `https` links to YouTube hosts.
- `npm run check:videos` (`scripts/exercises/check-videos.ts`) asks YouTube's oEmbed about every verified id. It exits 1 when a video is removed, private, not embeddable, or its live title no longer matches the recorded one. A lookup that keeps failing on the network, 429 or 5xx is a warning, not a failure. `.github/workflows/videos.yml` runs it every Monday, needs no secret and opens or updates one `video-check` issue.
- Removing a bad video: delete it from the entry in `data/exercises.json`, run `npm run validate:exercises` and `node db/gen-guidance-migration.ts --next`, and merge to the production branch. The Netlify build migrates before the deploy and the sheet downloads the new row on its next visit.

## Content Security Policy

`netlify.toml` needs `frame-src https://www.youtube-nocookie.com` for the embed and nothing else for this feature ([runbooks/csp.md](runbooks/csp.md)). `scripts/exercises/csp-embed.test.ts` and `lib/headers.test.ts` fail if it goes missing. Check a video embed in the post-deploy list.
