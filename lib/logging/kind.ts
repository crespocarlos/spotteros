// How the sets of an exercise are logged, derived from the data (never from guesses at the name):
//   weight_reps  a load and a number of repetitions (barbell, dumbbell, cable, machine ...)
//   reps         bodyweight: only repetitions (push-up, sit-up, ab wheel rollout, back extension)
//   time         a timed hold: only seconds (plank)
// The coach writes the kind on every exercise of a block (`coach/run/schedule.ts`); the app derives
// it with this same function for a block saved before that, where the bank's equipment is unknown.

/** Equipment that adds no external load: an exercise using only these is bodyweight. */
export const NO_LOAD_EQUIPMENT: readonly string[] = [
  'floor_mat',
  'no_equipment',
  'stability_ball',
  'suspension_trainer',
  'resistance_bands',
  'pullup_dip_station',
  'assisted_pullup_dip',
  'plyo_box',
  'ab_wheel',
  'captains_chair',
  'back_extension_bench',
  'ghd',
  'adjustable_bench',
  'decline_bench',
];

/** Bank exercises held for time (a plank is held, a rocking plank or a hip dip is repeated). */
export const TIMED_EXERCISE_IDS: readonly string[] = ['plank', 'hollow-body-hold', 'low-side-plank'];

export type LoggingKind = 'weight_reps' | 'reps' | 'time';

/** "3 / 30 seconds", "2 / 1 min": the count is a duration. Mirrors `parsePrescription`. */
const DURATION = /^\s*\d{1,2}\s*(?:\/|x|×)\s*\d{1,3}(?:\s*(?:to|-|–|—)\s*\d{1,3})?\s*(?:s|secs?|seconds?|mins?|minutes?)\b/i;

export interface LoggingInput {
  /** The bank's equipment keys; leave out when unknown (a block saved before the coach wrote the kind). */
  equipment?: readonly string[] | undefined;
  id?: string | null | undefined;
  prescription?: string | undefined;
}

export function loggingKind({ equipment, id, prescription }: LoggingInput): LoggingKind {
  if ((id && TIMED_EXERCISE_IDS.includes(id)) || (prescription && DURATION.test(prescription))) return 'time';
  if (equipment?.every((k) => NO_LOAD_EQUIPMENT.includes(k))) return 'reps';
  return 'weight_reps';
}
