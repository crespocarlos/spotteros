# Guidance review

The "How to" text of every main and secondary exercise in `data/exercises.json` is a draft (`guidance.status: "draft"`; the app says it was not checked by a coach). It was written from the bank's own data, not from watching anyone train, and has no videos. Someone who knows the gym and the lifts reviews it before an entry is marked `reviewed`. Field rules: [guidance.md](guidance.md).

## Steps

1. Read each entry's `summary`, `setup`, `steps`, `mistakes`, `breathing` and `safety` for accuracy and safe wording. No medical advice: "stop if you feel sharp pain", nothing about treating or diagnosing (`npm run validate:exercises` rejects medical words).
2. Check every `find_it` line against a real gym. List the uncertain ones with `grep -B30 '"needs_review": true' data/exercises.json`, or search for `needs_review`. The sheet shows "Check this against your gym" next to them. When an entry is right, fix the text, delete `needs_review` and set `status` to `"reviewed"` with `reviewed_by` and `reviewed_at`.
3. Add videos only after watching them: `videos: [{ id, title, channel, verified_by, verified_at }]`. Never guess an id.
4. Run `npm run validate:exercises`, then `node db/gen-guidance-migration.ts --next`.

## What to check

- Machine and station layouts: pin direction on assisted machines, handle type (neutral, pronated), landmine posts, hack squat and leg press safety handles, T-bar and GHD stations, suspension anchors, thick loop bands. Layouts vary most between gyms.
- Safety arms and spotters on barbell and rack exercises: the arms sit just above the chest when lying down, so a stuck bar does not land on the lifter. Barbell and Smith entries tell the lifter to wrap the thumbs around the bar.
- Leg presses and hack squat: setup says where the safety handles are and safety says to lock them before getting out.
- Lunges and split squats: light load until balance is steady, no safety-arm sentence.
- Entries tagged `deep-knee-flexion` say "as deep as is comfortable".
- Equipment-free alternatives: where the bank has a bodyweight exercise of the pattern, one alternative needs no equipment (`bodyweight-alternative`); otherwise a portable one is accepted (`portable-alternative`). Check the pairings, for example `push-up` for presses and `band-seated-row` or `suspension-row` for pulls.
- Each entry has an alternative that shares no `contra` tag with it, so someone who must skip the exercise has a swap that avoids the same strain.
- Pull-up and chin-up say to use a step or box and start with the assisted version. Confirm that suits beginners.
- No line or search term names a brand. "Smith machine" and "trap bar" are generic names from the bank's equipment list.
- `glute-ham-raise` is advanced and most gyms do not set up a GHD for beginners. Consider hiding it from first-timers.
