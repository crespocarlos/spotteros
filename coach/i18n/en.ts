// The coach's words that reach the schedule the person reads: the day titles, the "What changed" reasons and the
// equipment-gap line. One export per message, as in the app's dictionaries (docs/i18n.md); each other language has a
// file of the same shape beside this one, ending with a Parity line. The model writes the briefs and the note itself,
// in the language the prompt asks for (`languageSection`, coach/model/prompt.ts). Owner-facing text (warnings, flags,
// the run log) stays English.

/** The day titles of the splits (coach/plan/split.ts), by the English name before the letter ("Upper" of "Upper A"). */
export const dayTitles = {
  'Full Body': 'Full Body',
  Upper: 'Upper',
  Lower: 'Lower',
  Push: 'Push',
  Pull: 'Pull',
  Legs: 'Legs',
  Bonus: 'Bonus',
};

// What `adapt` changed (`adaptReasons`, coach/plan/adapt.ts).
export const dropBonusDay = 'You made fewer than 7 in 10 of the planned workouts last block, so this block has one training day less.';
export const earlyDeload = (early: number, last: number) => `Your last two workouts felt very hard, so this block has a lighter week ${early} as well as week ${last}.`;
export const shorterSessions = 'Your workouts ran longer than your workout length setting, so one accessory exercise was removed from each day.';
export const extraSets = (n: number) => `Your workouts felt easy, so there ${n === 1 ? 'is 1 more set' : `are ${n} more sets`} in total across your accessory exercises.`;
/** `names` is a list of exercise names, already joined. */
export const excluded = (names: string) => `Left out because you asked: ${names}.`;
export const skipped = (names: string) => `You skipped these often, so they were replaced where possible: ${names}.`;
export const rotated = (names: string) => `Your best set has not improved over your recent build weeks on these, so they were swapped for variations: ${names}.`;
/** One part of the ratings line: `names` the exercises shown (empty when none is), `more` how many it left out. */
export const swappedOut = (names: string, more: number) => (names === '' ? `swapped out ${more} other${more === 1 ? '' : 's'}` : `swapped out ${names}${more > 0 ? ` and ${more} more` : ''}`);
export const broughtIn = (names: string, more: number) => (names === '' ? `brought in ${more} other${more === 1 ? '' : 's'}` : `brought in ${names}${more > 0 ? ` and ${more} more` : ''}`);
/** `parts` are `swappedOut` and `broughtIn`, already joined. */
export const ratingsUsed = (parts: readonly string[]) => `Used your ratings: ${parts.join('; ')}.`;

// What the finished block tells the person (`blockReasons`, coach/plan/adapt.ts).
/** `tenths`: the share of a full week's sets in week 1, in tenths. */
export const returningLighter = (tenths: number) => `You have been away, so week 1 is lighter: the sets listed are about ${tenths} in 10 of a full week, so add a set where it feels easy from week 2.`;
/** What a missing movement costs, and one thing that would fix it, by gap (`EQUIPMENT_GAPS`). */
export const gaps = {
  pull: { noun: 'pulling exercise', suggestion: 'add a pull-up bar or a towel row' },
  rearDelt: { noun: 'rear shoulder exercise', suggestion: 'add a resistance band or a pair of light dumbbells' },
  biceps: { noun: 'biceps exercise', suggestion: 'add a resistance band or a pair of dumbbells' },
  hamstring: { noun: 'hamstring exercise', suggestion: 'add a resistance band or a pair of dumbbells' },
  press: { noun: 'pressing exercise', suggestion: 'add a pair of dumbbells or a resistance band' },
  leg: { noun: 'leg exercise', suggestion: 'add a pair of dumbbells or a resistance band' },
};
/** A missing movement no gap names, from its pattern id ("calf-raise"). */
export const patternGap = (pattern: string) => `${pattern.replace(/-/g, ' ')} exercise`;
export const defaultSuggestion = 'add a pair of dumbbells or a resistance band';
export const equipmentGap = (nouns: readonly string[], suggestion: string) =>
  `Your equipment has no ${nouns.length <= 1 ? (nouns[0] ?? '') : `${nouns.slice(0, -1).join(', ')} or ${nouns[nouns.length - 1]}`}: ${suggestion}.`;
export const shorterSessionsLimit = 'Some workouts run longer than your workout length setting; trim sets if you are short on time.';
/** The lighter weeks, in order; `lessWeight` when they also ask for less load. */
export const deloadWeek = (weeks: readonly number[], lessWeight: boolean) =>
  `${weeks.length === 1 ? `Week ${weeks[0]} lists` : `Weeks ${weeks.slice(0, -1).join(', ')} and ${weeks[weeks.length - 1]} list`} fewer sets${lessWeight ? '; use a little less weight' : ''}.`;
