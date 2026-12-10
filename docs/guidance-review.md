# Guidance review

The "How to" text for the 64 main and secondary exercises in `data/exercises.json` is a **draft** (`guidance.status: "draft"`, shown in the app as "Written by the app, not yet checked by a coach. Stop and ask someone in the gym if you are unsure."). It was written from the bank's own data (pattern, muscles, equipment, cues, contra tags), not from watching anyone train, and it has no videos. A person who knows the gym and the lifts must review it before it is marked `reviewed`.

## How to review

1. Read each entry's `summary`, `setup`, `steps`, `mistakes`, `breathing` and `safety` for accuracy and for safe wording. The text never gives medical advice: it says "stop if you feel sharp pain" and nothing about treating or diagnosing anything (`npm run validate:exercises` rejects medical words).
2. Check every `find_it` line below against a real gym. Fix the text, delete `needs_review`, and set `status` to `"reviewed"` when the entry is right.
3. Add videos only after watching them: `videos: [{ id, title, channel, verified_by, verified_at }]`. Never guess a video id; `npm run check:videos` asks YouTube whether each id still exists and matches its title.
4. Run `npm run validate:exercises`, then `node db/gen-guidance-migration.ts --next` to ship the change as a new migration (the table must equal the bank).

## Uncertain `find_it` lines (25 of 64), marked `needs_review: true` in the data

The sheet shows "Check this against your gym" next to each of them.

- `assisted-dip` (horizontal-push): "Assisted pull-up and dip machine: a weight stack with a pin, a knee pad or step, and two parallel dip handles above."
  - Why uncertain: Machine layout varies: some gyms have a combined assisted pull-up and dip machine, others a separate dip machine; the pin direction (more weight = more help) is the usual convention.
- `decline-barbell-bench-press` (horizontal-push): "A decline bench with leg pads, usually with a bar on hooks over the chest. Not all gyms have one; ask staff."
  - Why uncertain: Not every gym has a decline bench or a decline bench station with a bar on hooks; the text assumes one.
- `machine-incline-chest-press` (horizontal-push): "Seated press machine whose handles point upward at an angle, or whose seat sets an incline path; check the picture on the frame."
  - Why uncertain: Some machines press only on one angle (flat or incline); the text assumes the handles start above chest height and move up and forward.
- `landmine-press` (vertical-push): "A landmine post or a corner of the rack area where a barbell end sits in a sleeve; plates go on the free end."
  - Why uncertain: Landmine setups differ: a dedicated post, a corner with a bar sleeve, or a rack attachment. The text assumes a bar fixed at one end with plates on the other.
- `machine-shoulder-press-neutral` (vertical-push): "Seated shoulder press machine with handles that face each other; a weight stack with a pin and a seat-height adjuster."
  - Why uncertain: Handle positions differ between machines; the text assumes handles that face each other (neutral grip).
- `machine-shoulder-press-pronated` (vertical-push): "Seated shoulder press machine with straight handles you grip palms forward; a weight stack with a pin and a seat adjuster."
  - Why uncertain: Handle positions differ between machines; the text assumes handles that are gripped palms forward (pronated).
- `landmine-row` (horizontal-pull): "A landmine post or a corner where a barbell end sits in a sleeve; ask for a V-handle or hold the bar end."
  - Why uncertain: Landmine setups differ: a dedicated post, a corner with a bar sleeve, or a rack attachment; the handle (a V-grip or the bar itself) varies.
- `machine-row-neutral-grip` (horizontal-pull): "Seated row machine with a chest pad and handles that face each other, a weight stack with a pin and a seat-height adjuster."
  - Why uncertain: Machine layouts vary (chest pad height, handle types, plate-loaded or stack); the text assumes handles that face each other.
- `machine-row-pronated-grip` (horizontal-pull): "Seated row machine with a chest pad and handles you grip palms down; a weight stack with a pin and a seat adjuster."
  - Why uncertain: Machine layouts vary; the text assumes a seated row machine with a higher handle set gripped palms down that works the upper back more.
- `seated-cable-row-neutral-grip` (horizontal-pull): "Seated cable row station: a low pulley near the floor, foot plates and a seat; attach the V-handle (close neutral grip)."
  - Why uncertain: The attachment is assumed to be a V-handle (close neutral grip) on the low pulley; some gyms keep only a straight bar.
- `suspension-row` (horizontal-pull): "Suspension trainer straps hung from a rig or a high anchor in the functional area; adjust the length to your height."
  - Why uncertain: Anchor points differ: a rig with straps at head height, or a strap over a door or a pole. Check the anchor is rated for body weight.
- `t-bar-row` (horizontal-pull): "T-bar row station in the plate-loaded area: a pivoting bar with a handle on one end and plates on the other, sometimes with a chest pad."
  - Why uncertain: T-bar row stations vary: a landmine-style bar with plates, a chest-supported plate-loaded machine, or a free-standing post.
- `assisted-pull-up` (vertical-pull): "Assisted pull-up and dip machine: a weight stack with a pin, a knee pad or step, and a pull-up bar above with a wide and a close grip."
  - Why uncertain: Machine layout varies: kneeling pad or step, pin direction (more weight = more help), and whether the machine is combined with a dip station.
- `band-assisted-pull-up` (vertical-pull): "Pull-up and dip station or a rack bar; thick loop bands hang on a rack or hook near the stretching area."
  - Why uncertain: Assumes a thick loop band that can be hooked over the bar and under a foot or knee; bands vary in strength.
- `close-grip-straight-bar-pulldown` (vertical-pull): "Lat pulldown station with a seat, a thigh pad and a high pulley; use the short straight bar (not the long wide bar)."
  - Why uncertain: Assumes a short straight bar on the high pulley gripped with palms facing you (underhand); some gyms have only a long bar.
- `close-pronated-grip-straight-bar-pulldown` (vertical-pull): "Lat pulldown station with a seat, a thigh pad and a high pulley; use the short straight bar."
  - Why uncertain: Assumes a short straight bar on the high pulley gripped palms forward with a narrow grip.
- `neutral-grip-triangle-pulldown` (vertical-pull): "Lat pulldown station with a seat, a thigh pad and a high pulley; clip a triangle (V) handle from the nearby rack to the pulley."
  - Why uncertain: Assumes a triangle (V) handle on the high pulley; some gyms keep only straight bars.
- `wide-grip-articulated-pulldown` (vertical-pull): "Pulldown machine with two separate arms on a pivot, a seat and a thigh pad; it may be plate-loaded or use a stack."
  - Why uncertain: Assumes a pulldown machine with two moving arms (articulated) and wide handles; designs vary a lot.
- `45-degree-leg-press` (squat): "A large sled machine with a seat tilted back, a foot plate on rails and plates loaded on the sides; safety handles by the seat."
  - Why uncertain: Machines differ in foot plate size, seat angle and where the safety handles and release levers are; the text assumes a sled that moves at about 45 degrees.
- `hack-squat` (squat): "A plate-loaded or stack machine with a sloped back pad, shoulder pads and an angled foot plate; safety handles by the shoulders."
  - Why uncertain: Hack squat machines differ: plate-loaded or stack, pad angle and where the safety release is; the text assumes the shoulder pads and foot plate on a slope.
- `horizontal-leg-press` (squat): "Seated leg press machine with a foot plate that moves horizontally, a weight stack or loaded plates and a seat-position adjuster."
  - Why uncertain: Seat-and-plate setups differ: a seated machine pushing plates horizontally; the text assumes a seat with side handles and adjustable back.
- `machine-hip-thrust` (hinge): "A hip thrust machine: a bench-like seat with a belt or arm that goes across your hips and a foot platform; usually near the leg machines."
  - Why uncertain: Hip thrust machines differ a lot (belt, plate-loaded or stack, pad height); the text assumes a seated or reclined machine with a belt or pad across the hips.
- `barbell-reverse-lunge` (single-leg): "A squat or power rack with the bar at upper-chest height; leave a clear lane behind you."
  - Why uncertain: Rewritten in this review (the safety-arm sentence is gone); check that the rack and the clear lane behind it match the gym.
- `flat-barbell-bench-press` (horizontal-push): "Power rack or bench station, bar on hooks above your chest. Set safety arms just above your chest when lying down, so the bar clears you."
  - Why uncertain: The safety-arm height was wrong in the first draft (below the chest). Check on a real rack that arms just above the chest line clear you at the bottom of the rep and still let you slide out.
- `glute-ham-raise` (knee-flexion): "Glute-ham developer (GHD): a bench-like frame with a foot plate and a thigh pad, sometimes a back extension station that can switch."
  - Why uncertain: GHD stations differ in how the foot plate and pad adjust; this is an advanced exercise that most gyms do not set up for beginners.

## Other things a reviewer should know

- **Equipment-free alternatives.** Where the bank has a bodyweight exercise of the pattern (horizontal-push, squat, single-leg) the validator requires one alternative that needs no equipment at all (`bodyweight-alternative`). For the other patterns it accepts a portable one (`portable-alternative`: a mat, bands, a suspension strap or a stability ball): `push-up` for the vertical presses (a horizontal press that also works the shoulders and triceps), and `band-seated-row` or `suspension-row` for the pulls. Check those pairings. The sheet says "These train similar muscles in a different way." under Alternatives.
- **Contra tags of alternatives.** Each entry has at least one alternative sharing none of its `contra` tags, so a person who must skip the exercise has a swap that avoids the same strain.
- **Bodyweight pulls.** Pull-up and chin-up say to "use a step or box" and to start with the assisted version; confirm the wording suits beginners.
- **Barbell and rack exercises** mention safety arms and spotters. Confirm the wording matches what the gym provides.
- **Brands.** No line names a brand of machine; no search term uses a brand either. "Smith machine" and "trap bar" are generic equipment names from the bank's own equipment list.

## Safety lines changed in the review round (read each at the gym)

These were rewritten after the first draft; each is plain text in `data/exercises.json`. Confirm the wording matches how the gym's equipment works.

- **Flat barbell bench press:** `find_it` now says to set the safety arms just ABOVE the chest when lying down, so the bar clears you (the draft said "just below chest height", which would let a stuck bar land on the lifter). The Smith bench and incline entries already said "safety stops just above your chest".
- **Barbell benches (flat, incline, close grip, decline):** the safety line starts "Only press when a spotter or safety arms are set" and names the shoulder (close grip: shoulder, elbow or wrist).
- **Thumbs:** "Wrap your thumbs around the bar." is a setup step of the bench, Smith bench and incline, overhead press (barbell and Smith), bent-over and Smith row, rack pull, and the barbell and Smith Romanian deadlift entries. Not added to trap bar, landmine or dumbbell entries.
- **45-degree leg press, horizontal leg press, hack squat:** setup says "Know where the safety handles are before you start", safety says "When the set is done, lock the safety handles again before you get out." (the first draft only said to keep them "ready"). The repeated "Do not lock your knees hard" step is gone from the two leg presses (it stays in mistakes). The sentence is split between setup and safety because a safety line is capped at 120 characters and must also say when to stop and name the knee and back.
- **Barbell reverse lunge, Smith split squat:** the safety-arm sentence is gone (a lunge does not land the bar on the arms); both say to use a light load until balance is steady. The barbell lunge setup reads "Unrack, walk back two steps, feet hip width apart."
- **Depth:** every entry tagged `deep-knee-flexion` now says "as deep as is comfortable" instead of "as deep as you can".
- **Standing dumbbell shoulder press:** the safety line now names the back as well as the shoulder (`lumbar-load`).
- **Alternatives:** 13 squat, lunge and split-squat entries gained an alternative with no `deep-knee-flexion` tag (`goblet-box-squat`, `box-step-up`), and `push-up` gained `tempo-push-up` (a second bodyweight option). Check each is something the gym or home setup allows.

## The seven riskiest `find_it` lines (check these first)

A friend can act on these, and the layout varies most between gyms. All are `needs_review`:

1. `decline-barbell-bench-press`: assumes a decline bench with leg pads and a bar on hooks. Many gyms have none.
2. `landmine-press` and `landmine-row`: assume a landmine post or a corner sleeve and a V-handle.
3. `glute-ham-raise`: advanced; most gyms do not set up a GHD for beginners (consider hiding it from first-timers).
4. `45-degree-leg-press`, `hack-squat` and `horizontal-leg-press`: where the safety handles and release levers are is machine specific.
5. `suspension-row`: the anchor point and "check the anchor is rated for body weight".
6. `band-assisted-pull-up`: a thick loop band over the bar, and checking it for cracks.
7. `flat-barbell-bench-press`: the safety-arm height described above.
