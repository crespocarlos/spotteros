/**
 * Controlled vocabulary for data/exercises.json.
 *
 * Muscle tags changed relative to the tags found in older generated blocks:
 *   Abs + Core   -> Abs
 *   Shoulders    -> Front-Delts / Side-Delts / Rear-Delts (pick the one actually trained)
 *   Rhomboids    -> Upper-Back
 * Other historical tags (Chest, Triceps, Biceps, Lats, Glutes, Quads, Lower-Back,
 * Hamstrings, Traps) are unchanged.
 *
 * The semantic tables below exist so that obviously mis-tagged entries fail validation.
 */

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

/** One bank entry as read from JSON: nothing about its shape is known until the validator checks it. */
export type BankEntry = Record<string, unknown>;

const PATTERNS: string[] = [
  'horizontal-push',
  'vertical-push',
  'chest-fly',
  'horizontal-pull',
  'vertical-pull',
  'rear-delt',
  'lateral-delt',
  'squat',
  'hinge',
  'single-leg',
  'knee-extension',
  'knee-flexion',
  'calf-raise',
  'hip-abduction-adduction',
  'elbow-flexion',
  'elbow-extension',
  'core-flexion',
  'core-anti-extension',
  'core-anti-rotation',
  'core-lateral',
  'carry',
];

const MUSCLES: string[] = [
  'Chest',
  'Lats',
  'Upper-Back',
  'Traps',
  'Front-Delts',
  'Side-Delts',
  'Rear-Delts',
  'Biceps',
  'Triceps',
  'Forearms',
  'Quads',
  'Hamstrings',
  'Glutes',
  'Calves',
  'Adductors',
  'Abs',
  'Lower-Back',
];

const ROLES: string[] = ['main', 'secondary', 'accessory', 'isolation', 'core'];

const CONTRA: string[] = ['overhead', 'deep-knee-flexion', 'lumbar-load', 'wrist-load', 'elbow-load', 'shoulder-extension-loaded', 'impact'];

// Equipment keys that can never be an exercise requirement (cardio machines, and the
// "no equipment" marker). A bodyweight exercise uses `equipment: []` or only `floor_mat`.
const NON_REQUIREMENT_EQUIPMENT: string[] = ['treadmill', 'stationary_bike', 'rowing_machine', 'elliptical', 'no_equipment'];

// Muscles allowed as `primary[0]` for each pattern.
const PATTERN_PRIMARY: Record<string, string[]> = {
  'horizontal-push': ['Chest', 'Triceps', 'Front-Delts'],
  'vertical-push': ['Front-Delts', 'Side-Delts', 'Triceps'],
  'chest-fly': ['Chest'],
  'horizontal-pull': ['Lats', 'Upper-Back', 'Traps'],
  'vertical-pull': ['Lats'],
  'rear-delt': ['Rear-Delts', 'Upper-Back'],
  'lateral-delt': ['Side-Delts'],
  squat: ['Quads', 'Glutes'],
  hinge: ['Hamstrings', 'Glutes', 'Lower-Back'],
  'single-leg': ['Quads', 'Glutes', 'Hamstrings'],
  'knee-extension': ['Quads'],
  'knee-flexion': ['Hamstrings'],
  'calf-raise': ['Calves'],
  'hip-abduction-adduction': ['Glutes', 'Adductors'],
  'elbow-flexion': ['Biceps', 'Forearms'],
  'elbow-extension': ['Triceps'],
  'core-flexion': ['Abs'],
  'core-anti-extension': ['Abs'],
  'core-anti-rotation': ['Abs'],
  'core-lateral': ['Abs'],
  carry: ['Forearms', 'Traps', 'Abs', 'Quads', 'Glutes'],
};

// Single-purpose equipment: an entry that requires one of these keys must use one of the
// listed patterns.
const EQUIPMENT_PATTERNS: Record<string, string[]> = {
  leg_curl: ['knee-flexion'],
  leg_extension: ['knee-extension'],
  seated_calf_raise: ['calf-raise'],
  standing_calf_raise: ['calf-raise'],
  adductor_abductor: ['hip-abduction-adduction'],
  glute_kickback: ['hip-abduction-adduction', 'hinge'],
  pec_deck: ['chest-fly', 'rear-delt'],
  ab_wheel: ['core-anti-extension'],
  back_extension_bench: ['hinge', 'core-lateral'],
  hack_squat_machine: ['squat', 'single-leg'],
  leg_press: ['squat', 'single-leg', 'calf-raise'],
  preacher_curl: ['elbow-flexion'],
  t_bar_row: ['horizontal-pull'],
  machine_row: ['horizontal-pull', 'rear-delt'],
  pulldown_machine: ['vertical-pull'],
  machine_shoulder_press: ['vertical-push'],
  chest_press_machine: ['horizontal-push'],
  leg_press_45: ['squat', 'single-leg', 'calf-raise'],
  hip_thrust_machine: ['hinge'],
  lateral_raise_machine: ['lateral-delt'],
  ab_crunch_machine: ['core-flexion'],
  biceps_curl_machine: ['elbow-flexion'],
  triceps_extension_machine: ['elbow-extension'],
  ghd: ['hinge', 'core-flexion', 'knee-flexion'],
  captains_chair: ['core-flexion'],
  sled: ['carry'],
  assisted_pullup_dip: ['vertical-pull', 'horizontal-push', 'elbow-extension'],
};

// Patterns that may have `equipment: []` (no gear at all).
const BODYWEIGHT_PATTERNS: string[] = [
  'horizontal-push',
  'squat',
  'hinge',
  'single-leg',
  'calf-raise',
  'hip-abduction-adduction',
  'core-flexion',
  'core-anti-extension',
  'core-anti-rotation',
  'core-lateral',
];

// Safety-relevant tags that must be present when the rule applies.
const CONTRA_RULES: { name: string; when: (entry: BankEntry) => boolean; require: string }[] = [
  {
    name: 'vertical-push-needs-overhead',
    when: (entry) => entry.pattern === 'vertical-push',
    require: 'overhead',
  },
  {
    name: 'loaded-hinge-needs-lumbar-load',
    when: (entry) => entry.pattern === 'hinge' && Array.isArray(entry.equipment) && (entry.equipment.includes('barbell') || entry.equipment.includes('trap_bar')),
    require: 'lumbar-load',
  },
  {
    name: 'barbell-squat-needs-lumbar-load',
    when: (entry) => entry.pattern === 'squat' && Array.isArray(entry.equipment) && (entry.equipment.includes('barbell') || entry.equipment.includes('squat_rack')),
    require: 'lumbar-load',
  },
  {
    name: 'vertical-pull-needs-overhead',
    when: (entry) => entry.pattern === 'vertical-pull',
    require: 'overhead',
  },
];

export default deepFreeze({
  PATTERNS,
  MUSCLES,
  ROLES,
  CONTRA,
  NON_REQUIREMENT_EQUIPMENT,
  PATTERN_PRIMARY,
  EQUIPMENT_PATTERNS,
  BODYWEIGHT_PATTERNS,
  CONTRA_RULES,
});
