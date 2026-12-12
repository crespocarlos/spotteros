import { loadEquipment } from '../../lib/catalog/load.ts';
import type { Language } from '../../lib/i18n/language.ts';
import type { LoggingKind } from '../../lib/logging/kind.ts';
import { loggingKind } from '../../lib/logging/kind.ts';
import { MACHINE_SEPARATOR } from '../../lib/schedule/machine.ts';
import type { Day, Exercise, Schedule as StoredSchedule } from '../../lib/schedule/types.ts';
import { SCHEDULE_VERSION } from '../../lib/schedule/version.ts';
import { addDays } from '../../lib/util/days.ts';
import { HOLD_SECONDS } from '../config.ts';
import type { RequestReason } from '../history/request.ts';
import { coachWords, dayTitle } from '../i18n/index.ts';
import { adaptReasons, blockReasons } from '../plan/adapt.ts';
import { repRange, restSeconds, skeletonWeeks } from '../plan/phase.ts';
import { slotKey } from '../select/candidates.ts';
import type { SwapContext, SwapMatch, SwapOption } from '../select/swapOptions.ts';
import { swapOptionsFor } from '../select/swapOptions.ts';
import type { AdaptResult, BankEntry, Phase, Plan, Profile, Skeleton, Slot } from '../types.ts';
import { RunError } from '../types.ts';

/** The schedule JSON the app reads (lib/schedule/types.ts), as the coach writes it: each field the app may find absent is set. */
interface ScheduleExercise extends Exercise {
  name: string;
  prescription: string;
  rest: string;
  machine?: string;
  cues?: string;
  youtube_url?: string;
  /** The bank id: what a logged set is keyed by. */
  id: string;
  /** The prescription as numbers; `prescription` stays for blocks the app already holds. */
  sets: number;
  rep_min: number;
  rep_max: number;
  rest_s: number;
  /** The bank's primary muscles. */
  muscle_groups: string[];
  /** How its sets are logged: weight and reps, reps only (bodyweight) or seconds (a hold). */
  logging: LoggingKind;
  /** The bank's secondary muscles; the Progress chart credits them half a set, like the coach. */
  secondary_muscles: string[];
  /** The slot this exercise fills: the same numbers as its `block_exercises` row. A swap addresses the slot by these. */
  day_index: number;
  slot_index: number;
}
/** An alternative of a slot: a schedule exercise and why it is offered ("Same movement", "Same muscles" in the app). */
interface ScheduleOption extends ScheduleExercise {
  match: SwapMatch;
}
/** A schedule exercise of a slot, with the alternatives the app may swap it to (each one carries the slot's indexes). */
interface ScheduleSlotExercise extends ScheduleExercise {
  swapOptions: ScheduleOption[];
}
interface ScheduleDay extends Day {
  title: string;
  coach_brief?: string;
  /** The coach's estimate for the day, from the same model that trims a day to the session length. */
  estimated_minutes: number;
  exercises: ScheduleSlotExercise[];
}
export interface Schedule extends StoredSchedule {
  /** `SCHEDULE_VERSION`: an app that knows only an older version refuses the block instead of misdrawing it. */
  schema_version: number;
  title: string;
  from_date: string;
  to_date: string;
  days: ScheduleDay[];
  coach_note?: string;
  /** `blocks.id` of the saved block; written by `saveBlock`, which knows it only after the insert. */
  block_id?: number;
  /** Why the coach changed the block after the last one, in plain words. Absent when nothing changed. */
  adaptations?: AdaptationReason[];
  /** The 1-based weeks of the block that are lighter (the last week, and the one before it after an early deload). */
  deload_weeks?: number[];
  /** What each week asks, so a lighter week is a prescription and not only a label: sets and load against week 1. */
  week_plan?: WeekEntry[];
  /** What the coach used for this block, shown as "What the coach used for this block". No free text. */
  inputs?: CoachInputs;
  /** The language the block is written in (the deployment's then), absent for English; the app notes a block whose language differs from its own. */
  language?: Exclude<Language, 'en'>;
}
/** A compact summary of what a block was built from. Only answers and numbers the app already holds or the coach derived. */
export interface CoachInputs {
  /** The profile answers the block was planned for; the equipment as a count. */
  profile: Pick<Profile, 'experience' | 'goal' | 'days_min' | 'days_max' | 'session_minutes'> & { equipment_count: number };
  /** Workouts logged over workouts planned in the block that ended (or the last 28 days), two decimals; null with nothing to count. */
  adherence: number | null;
  /** The average of the recent workout effort ratings (1 easy to 5 maximal), one decimal; null without ratings. */
  avg_effort: number | null;
  /** Who chose the exercises: the model, or the deterministic planner (a fallback, or a run without a model). */
  planner: 'model' | 'fallback';
  /** Present when the person asked for this block (`request_new_block`), with the reason they gave. */
  request?: { reason: RequestReason | null };
}
interface WeekEntry {
  week: number;
  kind: 'build' | 'deload';
  sets_multiplier: number;
  load_multiplier: number;
}
interface AdaptationReason {
  code: string;
  text: string;
}

/** Equipment key to display label, from the equipment list (`data/equipment.json` with `instance/equipment.json` applied). */
export function loadEquipmentLabels(): Record<string, string> {
  return Object.fromEntries(loadEquipment().map((i) => [i.key, i.label]));
}

/** `4 / 6 to 8`, or `4 / 8` when the range is one number; `3 / 20 to 40 seconds` for a hold. */
export function formatPrescription(sets: number, repMin: number, repMax: number, unit?: 'seconds'): string {
  const range = repMin === repMax ? `${repMin}` : `${repMin} to ${repMax}`;
  return `${sets} / ${range}${unit ? ` ${unit}` : ''}`;
}

/** One bank entry as a schedule exercise of a slot: the slot's prescription (a hold's in seconds), its indexes and the bank's details. */
function scheduleExercise(entry: BankEntry, slot: Slot, dayIndex: number, phase: Skeleton['phase'], equipmentLabels: Readonly<Record<string, string>>): ScheduleExercise {
  const machine = entry.equipment.map((k) => equipmentLabels[k] ?? k).join(MACHINE_SEPARATOR);
  const logging = loggingKind({ equipment: entry.equipment, id: entry.id });
  // A hold is counted in seconds, so the role's rep range is replaced by the hold range.
  const [low, high] = logging === 'time' ? HOLD_SECONDS[phase === 'intensity' ? 'intensity' : 'default'] : [slot.repMin, slot.repMax];
  const out: ScheduleExercise = {
    name: entry.name,
    prescription: formatPrescription(slot.sets, low, high, logging === 'time' ? 'seconds' : undefined),
    rest: `${slot.restSeconds}s`,
    id: entry.id,
    sets: slot.sets,
    rep_min: low,
    rep_max: high,
    rest_s: slot.restSeconds,
    muscle_groups: [...entry.primary],
    secondary_muscles: [...entry.secondary],
    logging,
    day_index: dayIndex,
    slot_index: slot.slot,
  };
  if (machine) out.machine = machine;
  if (entry.cues) out.cues = entry.cues;
  if (entry.video_id) out.youtube_url = `https://www.youtube.com/watch?v=${entry.video_id}`;
  return out;
}

/**
 * A swap option as a schedule exercise of its slot: the slot's indexes and set count, sized by the option's own role
 * (`SwapOption.role`) with the coach's rep range and rest for the phase and the person's goal and session length, and
 * why it is offered (`match`).
 */
function optionExercise({
  option,
  slot,
  dayIndex,
  phase,
  profile,
  equipmentLabels,
}: {
  option: SwapOption;
  slot: Pick<Slot, 'slot' | 'sets'>;
  dayIndex: number;
  phase: Phase;
  profile: Pick<Profile, 'goal' | 'session_minutes'>;
  equipmentLabels: Readonly<Record<string, string>>;
}): ScheduleOption {
  const [repMin, repMax] = repRange(option.role, phase, profile.goal);
  const sized: Slot = {
    slot: slot.slot,
    sets: slot.sets,
    role: option.role,
    pattern: option.entry.pattern,
    repMin,
    repMax,
    restSeconds: restSeconds(option.role, phase, profile.goal, profile.session_minutes),
    rotation: 'rotate',
  };
  return { ...scheduleExercise(option.entry, sized, dayIndex, phase, equipmentLabels), match: option.match };
}

/** The title of block `n`. The app keys device storage and `sessions.workout` by it; `titleNumber` reads it back. */
const blockTitle = (n: number): string => `Workout ${n}`;

/** The block number a schedule title names (`Workout N`, surrounding space ignored), or null when it names none. */
export function titleNumber(title: string): number | null {
  const n = /^Workout (\d+)$/.exec(title.trim())?.[1];
  return n === undefined ? null : Number(n);
}

/**
 * The plan as the schedule the app reads. The schedule carries the week-1 prescription of the
 * skeleton. Every exercise carries its slot's `day_index` and `slot_index` and `swapOptions`: the
 * alternatives of `swapOptionsFor` when `swap` is given (an empty list without it). Throws when a slot
 * has no exercise or when two exercises of a day share a name.
 */
export function planToSchedule({
  skeleton,
  plan,
  bank,
  equipmentLabels,
  fromDate,
  adjustments,
  swap,
  inputs,
  language,
}: {
  skeleton: Skeleton;
  plan: Plan;
  bank: readonly BankEntry[];
  equipmentLabels: Readonly<Record<string, string>>;
  fromDate: string;
  /** What `adapt` asked for this block; its reasons are stored on the schedule. */
  adjustments?: AdaptResult | undefined;
  /** The filters the swap options are chosen with; without it no slot stores an alternative. */
  swap?: SwapContext | undefined;
  /** What the block was built from (`BuiltBlock.inputs`), stored as `inputs`. */
  inputs?: CoachInputs | undefined;
  /**
   * The language of the day titles and reasons, stamped as `language` unless English. A run passes `deploymentLanguage()`;
   * the bank and the plan's briefs and note come in it already. Required, so a test that means English says so.
   */
  language: Language;
}): Schedule {
  const words = coachWords(language);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const options = swap ? swapOptionsFor({ skeleton, plan, bank, context: swap }) : {};
  const days: ScheduleDay[] = skeleton.days.map((day) => {
    const names = new Set<string>();
    const exercises = day.slots.map((slot): ScheduleSlotExercise => {
      const id = plan.slots.find((p) => p.day === day.index && p.slot === slot.slot)?.exerciseId;
      // Indexes only: the message can reach the public run log and alert, so it names no exercise or day title.
      if (!id) throw new RunError(`day ${day.index} slot ${slot.slot} has no exercise in the plan`);
      const entry = byId.get(id);
      if (!entry) throw new RunError(`day ${day.index} slot ${slot.slot} names an exercise that is not in the bank`);
      if (names.has(entry.name)) throw new RunError(`day ${day.index} slot ${slot.slot} repeats an exercise of the same day`);
      names.add(entry.name);
      const alternatives = swap
        ? (options[slotKey(day.index, slot.slot)] ?? []).map((option) => optionExercise({ option, slot, dayIndex: day.index, phase: skeleton.phase, profile: swap.profile, equipmentLabels }))
        : [];
      return { ...scheduleExercise(entry, slot, day.index, skeleton.phase, equipmentLabels), swapOptions: alternatives };
    });
    const brief = plan.briefs?.[day.index];
    return { title: dayTitle(day.title, words), ...(brief ? { coach_brief: brief } : {}), estimated_minutes: day.estimatedMinutes, exercises };
  });
  const schedule: Schedule = {
    schema_version: SCHEDULE_VERSION,
    title: blockTitle(skeleton.blockNumber),
    from_date: fromDate,
    // The block runs weeks x 7 days, both ends inclusive.
    to_date: addDays(fromDate, skeletonWeeks(skeleton) * 7 - 1),
    days,
  };
  if (plan.note) schedule.coach_note = plan.note;
  const deloadWeeks = skeleton.weeks.filter((w) => w.kind === 'deload').map((w) => w.week);
  if (deloadWeeks.length > 0) schedule.deload_weeks = deloadWeeks;
  if (skeleton.weeks.length > 0) schedule.week_plan = skeleton.weeks.map((w) => ({ week: w.week, kind: w.kind, sets_multiplier: w.setsMultiplier, load_multiplier: w.loadMultiplier }));
  const reasons = [...(adjustments ? adaptReasons(adjustments, bank, skeleton.applied, deloadWeeks, words) : []), ...blockReasons(skeleton, words)];
  if (reasons.length > 0) schedule.adaptations = reasons;
  if (inputs) schedule.inputs = inputs;
  // Absent means English (blocks saved before the stamp too), so an English deployment stores what it always did.
  if (language !== 'en') schedule.language = language;
  return schedule;
}
