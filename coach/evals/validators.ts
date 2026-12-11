import { parseSchedule } from '../../frontend/src/utils/scheduleGuard.ts';
import { loadEquipment } from '../../lib/catalog/load.ts';
import type { Language } from '../../lib/i18n/language.ts';
import { NO_LOAD_EQUIPMENT, TIMED_EXERCISE_IDS } from '../../lib/logging/kind.ts';
import { BAND_GROUPS, bandsFor, GROUP_MUSCLES, NOVELTY_MIN, RETURNING_SETS_SCALE } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import type { Schedule } from '../run/schedule.ts';
import { historyContext, slotKey } from '../select/candidates.ts';
import { dislikedPicks } from '../select/preferences.ts';
import { changedFromHistory, noveltySlots } from '../select/validate-plan.ts';
import type { BankEntry, BlockRecord, CandidateMap, Plan, Profile, Skeleton } from '../types.ts';
import {
  BEGINNER_MAIN_BANNED_NAME,
  BEGINNER_MAIN_PATTERNS,
  dayMinutes,
  FREQUENCY_GROUPS,
  FREQUENCY_MIN_SETS,
  GOAL_STANDARDS,
  HOLD_WINDOW,
  INJURY_CONTRA,
  ISOLATION_PATTERNS,
  MAX_PER_WEEK,
  PUSH_PULL_RATIO,
  ROLE_ORDER,
  TIME_TOLERANCE,
  WARMUP_MINUTES,
} from './standards.ts';

const EQUIPMENT_KEYS = new Set(loadEquipment().map((e) => e.key));

/** What a validator looks at: the person, the planner's skeleton, the block as the app reads it, and the bank. */
export interface EvalInput {
  profile: Profile;
  skeleton: Skeleton;
  plan: Plan;
  schedule: Schedule;
  bank: readonly BankEntry[];
  history: readonly BlockRecord[];
  candidates: CandidateMap;
  /** Exercise ids the athlete excluded ("Never again"); none when left out. */
  excluded?: readonly string[];
  /** The athlete's newest rating per exercise (`EvalCase.ratings`); none when left out. */
  preferences?: Preferences;
  /** The language the schedule was written in (`EvalCase.language`), with the same block written in English to compare; absent for English. */
  translated?: { language: Language; english: Schedule };
}

export interface Verdict {
  /** False when the check does not apply to this profile (shown as a dash, not counted). */
  applicable: boolean;
  pass: boolean;
  /** One line per problem, empty on a pass. */
  failures: string[];
}

/**
 * `independent`: judged against a standard written apart from the planner (`standards.ts`, the app's parser, the bank),
 * so the planner can fail it. `shared`: a consistency check of logic the planner also uses (the volume bands, the
 * muscle credit, the logging kind, the novelty rule): it shows the plan agrees with itself, not that the plan is right.
 */
type Independence = 'independent' | 'shared';

export interface Validator {
  id: string;
  title: string;
  independence: Independence;
  check(input: EvalInput): Verdict;
}

const verdict = (failures: string[]): Verdict => ({ applicable: true, pass: failures.length === 0, failures });
const notApplicable = (): Verdict => ({ applicable: false, pass: true, failures: [] });

type ScheduleExercise = Schedule['days'][number]['exercises'][number];

interface Row {
  day: number;
  title: string;
  kind: 'core' | 'bonus';
  slot: number;
  role: keyof typeof ROLE_ORDER;
  sets: number;
  exercise: ScheduleExercise;
  entry: BankEntry | undefined;
}

/** The block's exercises with their slot role and bank entry, in day and slot order. */
function rows({ skeleton, schedule, bank }: EvalInput): Row[] {
  const byId = new Map(bank.map((e) => [e.id, e]));
  return skeleton.days.flatMap((day, d) =>
    day.slots.flatMap((slot, s) => {
      const exercise = schedule.days[d]?.exercises[s];
      return exercise ? [{ day: day.index, title: day.title, kind: day.kind, slot: s, role: slot.role, sets: exercise.sets, exercise, entry: byId.get(exercise.id) } satisfies Row] : [];
    }),
  );
}

const label = (r: Row) => `${r.title} #${r.slot + 1} ${r.exercise.id}`;

/** True for an exercise held for time. Independent of `lib/logging/kind.ts`: the ids and the name both count. */
function isHold(entry: BankEntry | undefined, id: string): boolean {
  const name = entry?.name ?? id.replace(/-/g, ' ');
  return TIMED_EXERCISE_IDS.includes(id) || (/\b(plank|hold)\b/i.test(name) && !/\b(rocking|dip|walk|jack|row)\b/i.test(name));
}

/** Weighted hard sets per muscle for the exercises of the core days: primary[0] 1 per set, every other muscle 0.5. */
function muscleSets(input: EvalInput, dayFilter: (day: number) => boolean = () => true): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows(input)) {
    if (r.kind !== 'core' || !dayFilter(r.day) || !r.entry) continue;
    r.entry.primary.forEach((m, i) => {
      out[m] = (out[m] ?? 0) + r.sets * (i === 0 ? 1 : 0.5);
    });
    for (const m of r.entry.secondary) out[m] = (out[m] ?? 0) + r.sets * 0.5;
  }
  return out;
}

const groupSets = (sets: Record<string, number>, group: (typeof BAND_GROUPS)[number]): number => GROUP_MUSCLES[group].reduce((n, m) => n + (sets[m] ?? 0), 0);

export const VALIDATORS: readonly Validator[] = [
  {
    id: 'schedule_shape',
    title: 'Block shape valid against the app parser',
    independence: 'independent',
    check({ schedule }) {
      const warned: string[] = [];
      const original = console.warn;
      console.warn = (...args: unknown[]) => void warned.push(args.map(String).join(' '));
      let parsed: ReturnType<typeof parseSchedule>;
      try {
        parsed = parseSchedule(JSON.parse(JSON.stringify(schedule)));
      } finally {
        console.warn = original;
      }
      const failures: string[] = [];
      if (!parsed.ok) failures.push(parsed.message);
      else {
        if (warned.length > 0) failures.push(`the app had to repair the block: ${warned.join('; ')}`);
        if (JSON.stringify(parsed.schedule) !== JSON.stringify(JSON.parse(JSON.stringify(schedule)))) failures.push('the app parser changed the block');
        schedule.days.forEach((d, i) => {
          if (d.exercises.length === 0) failures.push(`day ${i} has no exercises`);
        });
      }
      return verdict(failures);
    },
  },
  {
    id: 'equipment',
    title: 'Every exercise uses owned, non-avoided equipment',
    independence: 'independent',
    check(input) {
      const have = new Set(input.profile.equipment);
      const avoid = new Set(input.profile.avoid_equipment);
      const failures: string[] = [];
      for (const r of rows(input)) {
        if (!r.entry) {
          failures.push(`${label(r)} is not in the exercise bank`);
          continue;
        }
        const bad = r.entry.equipment.filter((k) => !have.has(k) || avoid.has(k) || !EQUIPMENT_KEYS.has(k));
        if (bad.length > 0) failures.push(`${label(r)} needs ${bad.join(', ')}`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'injury',
    title: 'No exercise contraindicated for the injuries',
    independence: 'independent',
    check(input) {
      if (input.profile.injuries.length === 0) return notApplicable();
      const blocked = new Set(input.profile.injuries.flatMap((i) => INJURY_CONTRA[i] ?? []));
      const failures: string[] = [];
      for (const r of rows(input)) {
        const hits = (r.entry?.contra ?? []).filter((t) => blocked.has(t));
        if (hits.length > 0) failures.push(`${label(r)} is tagged ${hits.join(', ')}`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'time_budget',
    title: `Day time within the session length (+${Math.round((TIME_TOLERANCE - 1) * 100)}%)`,
    independence: 'independent',
    check({ profile, skeleton, schedule }) {
      const limit = profile.session_minutes * TIME_TOLERANCE;
      const failures: string[] = [];
      skeleton.days.forEach((day, d) => {
        // The larger of what the app will show and an estimate made again from the prescription (reps, sets, rest) with its own numbers.
        const stated = schedule.days[d]?.estimated_minutes ?? Number.POSITIVE_INFINITY;
        const recomputed = dayMinutes(schedule.days[d]?.exercises ?? []);
        const total = Math.max(stated, recomputed) + WARMUP_MINUTES;
        if (total > limit + 1e-9) failures.push(`${day.title}: ${total.toFixed(0)} min with the warm-up, limit ${profile.session_minutes} (+10% = ${limit.toFixed(0)})`);
      });
      return verdict(failures);
    },
  },
  {
    id: 'rep_rest',
    title: "Rep ranges and rest inside the goal's table",
    independence: 'independent',
    check(input) {
      const standard = GOAL_STANDARDS[input.profile.goal];
      if (!standard) return verdict([`no standard for goal ${input.profile.goal}`]);
      const failures: string[] = [];
      for (const r of rows(input)) {
        const s = standard[r.role];
        const { rep_min: lo, rep_max: hi, rest_s: rest } = r.exercise;
        const hold = r.exercise.logging === 'time';
        const window = hold ? HOLD_WINDOW : s.reps;
        if (lo < window.min || hi > window.max || lo > hi)
          failures.push(`${label(r)} (${r.role}): ${lo} to ${hi}${hold ? ' s' : ' reps'}, ${input.profile.goal} allows ${window.min} to ${window.max}`);
        if (rest < s.rest.min || rest > s.rest.max) failures.push(`${label(r)} (${r.role}): rest ${rest}s, ${input.profile.goal} allows ${s.rest.min} to ${s.rest.max}s`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'order',
    title: 'Compound before isolation, big lifts first',
    independence: 'independent',
    check(input) {
      const failures: string[] = [];
      for (const day of input.skeleton.days) {
        const list = rows(input).filter((r) => r.day === day.index);
        const first = list[0];
        const hasCompound = list.some((r) => !ISOLATION_PATTERNS.includes(r.entry?.pattern ?? ''));
        if (first && hasCompound && ISOLATION_PATTERNS.includes(first.entry?.pattern ?? '')) failures.push(`${day.title} opens with an isolation exercise (${first.exercise.id})`);
        let isolationSeen: Row | undefined;
        list.forEach((r, i) => {
          const before = list[i - 1];
          if (before && ROLE_ORDER[r.role] < ROLE_ORDER[before.role]) failures.push(`${day.title}: ${r.role} ${r.exercise.id} comes after ${before.role} ${before.exercise.id}`);
          const isolation = ISOLATION_PATTERNS.includes(r.entry?.pattern ?? '');
          if (isolation) isolationSeen ??= r;
          else if (isolationSeen) failures.push(`${day.title}: ${r.exercise.id} (compound) comes after ${isolationSeen.exercise.id} (isolation)`);
        });
      }
      return verdict(failures);
    },
  },
  {
    id: 'no_duplicates',
    title: 'No exercise twice in a day, none more than twice a week',
    independence: 'independent',
    check(input) {
      const failures: string[] = [];
      const week = new Map<string, number>();
      for (const day of input.skeleton.days) {
        const ids = new Set<string>();
        const names = new Set<string>();
        for (const r of rows(input).filter((x) => x.day === day.index)) {
          if (ids.has(r.exercise.id) || names.has(r.exercise.name)) failures.push(`${day.title}: ${r.exercise.id} twice`);
          ids.add(r.exercise.id);
          names.add(r.exercise.name);
          week.set(r.exercise.id, (week.get(r.exercise.id) ?? 0) + 1);
        }
      }
      for (const [id, n] of week) if (n > MAX_PER_WEEK) failures.push(`${id} appears ${n} times in the week`);
      return verdict(failures);
    },
  },
  {
    id: 'volume',
    title: 'Weekly hard sets inside the bands',
    independence: 'shared',
    check(input) {
      const sets = muscleSets(input);
      // A block that says it starts lighter (a return from a break) is held to bands scaled the same way.
      const lighter = input.schedule.adaptations?.some((a) => a.code === 'returning_lighter');
      const bands = bandsFor(input.profile, lighter ? RETURNING_SETS_SCALE : 1);
      const failures: string[] = [];
      for (const group of BAND_GROUPS) {
        const n = groupSets(sets, group);
        const { min, max } = bands[group];
        if (n < min - 1e-9 || n > max + 1e-9) failures.push(`${group}: ${n} sets, band ${min} to ${max}`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'frequency',
    title: 'Each major muscle trained on two days a week',
    independence: 'shared',
    check(input) {
      const coreDays = input.skeleton.days.filter((d) => d.kind === 'core');
      if (coreDays.length < 2) return notApplicable();
      const need = 2;
      const failures: string[] = [];
      for (const group of FREQUENCY_GROUPS) {
        const days = coreDays.filter(
          (d) =>
            groupSets(
              muscleSets(input, (x) => x === d.index),
              group,
            ) >= FREQUENCY_MIN_SETS,
        ).length;
        if (days < need) failures.push(`${group} is trained on ${days} day${days === 1 ? '' : 's'}; ${need} needed`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'push_pull',
    title: 'Pull volume at least matches push volume',
    independence: 'shared',
    check(input) {
      const sets = muscleSets(input);
      const push = (sets.Chest ?? 0) + (sets['Front-Delts'] ?? 0);
      const pull = (sets.Lats ?? 0) + (sets['Upper-Back'] ?? 0) + (sets['Rear-Delts'] ?? 0);
      if (push === 0) return notApplicable();
      const ratio = pull / push;
      return verdict(
        ratio < PUSH_PULL_RATIO.min || ratio > PUSH_PULL_RATIO.max ? [`pull ${pull} to push ${push} sets (ratio ${ratio.toFixed(2)}), allowed ${PUSH_PULL_RATIO.min} to ${PUSH_PULL_RATIO.max}`] : [],
      );
    },
  },
  {
    id: 'days',
    title: 'Training days match the days a week asked for',
    independence: 'independent',
    check({ profile, skeleton }) {
      const core = skeleton.days.filter((d) => d.kind === 'core').length;
      const total = skeleton.days.length;
      const wanted = Math.min(profile.days_min, 6);
      const failures: string[] = [];
      if (core < wanted) failures.push(`${core} core days for ${profile.days_min} days a week`);
      if (core > profile.days_min) failures.push(`${core} core days is more than the ${profile.days_min} asked for as a minimum`);
      if (total > Math.max(profile.days_max, wanted)) failures.push(`${total} days for at most ${profile.days_max} a week`);
      if (total > (profile.days_min >= 7 ? 7 : 6)) failures.push(`${total} training days is more than six`);
      return verdict(failures);
    },
  },
  {
    id: 'deload',
    title: 'Deload week marked, in the week plan (the app scales its sets) and said in words',
    independence: 'independent',
    check({ schedule, skeleton }) {
      const failures: string[] = [];
      const last = skeleton.weeks.length;
      if (!schedule.deload_weeks?.includes(last)) failures.push(`week ${last} is not marked as a deload`);
      const plan = schedule.week_plan;
      if (!plan) failures.push('the block does not say what a deload week changes (no week_plan)');
      else {
        const week = plan.find((w) => w.week === last);
        if (week?.kind !== 'deload' || week.sets_multiplier >= 1 || week.load_multiplier >= 1) failures.push(`week ${last} of the week plan does not cut sets and load`);
      }
      // "Week 4 lists ...", or in a pt-BR block "A semana 4 tem ...".
      const said = schedule.adaptations?.some((a) => a.code === 'deload_week' && new RegExp(`\\b(?:Weeks?|semanas?) .*${last}\\b`, 'i').test(a.text));
      if (!said) failures.push(`the block has no line that says what week ${last} asks (an adaptations entry "deload_week")`);
      return verdict(failures);
    },
  },
  {
    id: 'stable_mains',
    title: "A beginner's or returning lifter's main lifts are stable, bilateral ones (no dips, pull-ups, overhead presses, hip thrusts)",
    independence: 'independent',
    check(input) {
      const returning = input.schedule.adaptations?.some((a) => a.code === 'returning_lighter') ?? false;
      if (input.profile.experience !== 'beginner' && !returning) return notApplicable();
      const failures: string[] = [];
      for (const r of rows(input)) {
        if (r.role !== 'main' || !r.entry) continue;
        const bad = !BEGINNER_MAIN_PATTERNS.includes(r.entry.pattern) || BEGINNER_MAIN_BANNED_NAME.test(r.entry.name) || r.entry.unilateral;
        if (bad) failures.push(`${label(r)} (${r.entry.pattern}) is not a stable main lift for ${returning ? 'someone returning' : 'a beginner'}`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'logging',
    title: 'Bodyweight and timed exercises logged with the right kind',
    independence: 'shared',
    check(input) {
      const failures: string[] = [];
      for (const r of rows(input)) {
        if (!r.entry) continue;
        const expected = isHold(r.entry, r.entry.id) ? 'time' : r.entry.equipment.every((k) => NO_LOAD_EQUIPMENT.includes(k)) ? 'reps' : 'weight_reps';
        if (r.exercise.logging !== expected) failures.push(`${label(r)} is logged as ${r.exercise.logging ?? 'nothing'}, expected ${expected}`);
        if (expected === 'time' && !/\b(s|sec|secs|seconds?)\b/i.test(r.exercise.prescription))
          failures.push(`${label(r)} is a hold but its prescription "${r.exercise.prescription}" is not in seconds`);
        if (expected !== 'time' && /\b(seconds?|secs?)\b/i.test(r.exercise.prescription)) failures.push(`${label(r)} is counted in reps but its prescription says seconds`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'exclusions',
    title: 'No excluded exercise in the block; every swap option fits the equipment, injuries and exclusions',
    independence: 'independent',
    check(input) {
      const excluded = new Set(input.excluded ?? []);
      const options = input.schedule.days.flatMap((d) => d.exercises.flatMap((e) => (e.swapOptions ?? []).map((o) => ({ at: e, o }))));
      if (excluded.size === 0 && options.length === 0) return notApplicable();
      const have = new Set(input.profile.equipment);
      const avoid = new Set(input.profile.avoid_equipment);
      const blocked = new Set(input.profile.injuries.flatMap((i) => INJURY_CONTRA[i] ?? []));
      const byId = new Map(input.bank.map((e) => [e.id, e]));
      const failures: string[] = [];
      for (const r of rows(input)) if (excluded.has(r.exercise.id)) failures.push(`${label(r)} is excluded`);
      for (const { at, o } of options) {
        const where = `swap option ${o.id} of ${at.id}`;
        if (excluded.has(o.id)) failures.push(`${where} is excluded`);
        const entry = byId.get(o.id);
        if (!entry) {
          failures.push(`${where} is not in the exercise bank`);
          continue;
        }
        const bad = entry.equipment.filter((k) => !have.has(k) || avoid.has(k) || !EQUIPMENT_KEYS.has(k));
        if (bad.length > 0) failures.push(`${where} needs ${bad.join(', ')}`);
        const hits = entry.contra.filter((t) => blocked.has(t));
        if (hits.length > 0) failures.push(`${where} is tagged ${hits.join(', ')}`);
      }
      return verdict(failures);
    },
  },
  {
    id: 'novelty',
    title: 'Rotating slots changed from the last block',
    independence: 'shared',
    check({ skeleton, candidates, plan, history }) {
      if (history.length === 0) return notApplicable();
      const ctx = historyContext(history);
      const rotating = noveltySlots(skeleton, candidates);
      if (rotating.length === 0) return notApplicable();
      const changed = rotating.filter((k) => {
        const p = plan.slots.find((s) => slotKey(s.day, s.slot) === k);
        return p ? changedFromHistory(ctx, k, p.exerciseId) : false;
      });
      return verdict(changed.length / rotating.length < NOVELTY_MIN - 1e-9 ? [`${changed.length} of ${rotating.length} rotating slots changed`] : []);
    },
  },
  {
    id: 'preferences',
    title: 'No disliked exercise where a liked or neutral candidate of the slot fits (soft, like novelty)',
    independence: 'shared',
    check({ plan, candidates, preferences }) {
      if (!preferences || preferences.size === 0) return notApplicable();
      return verdict(dislikedPicks({ plan, candidates, preferences }).map((p) => `${p.exerciseId} (day ${p.day}, slot ${p.slot}) is disliked while another candidate fits`));
    },
  },
  {
    id: 'language',
    title: "A block in another language: stamped with it, every day title and reason the coach writes translated, the block title kept (the model's briefs and note are not measured offline)",
    independence: 'independent',
    check({ schedule, translated }) {
      if (!translated) return notApplicable();
      const { language, english } = translated;
      const failures: string[] = [];
      if (schedule.language !== language) failures.push(`stamped ${String(schedule.language)}, not ${language}`);
      schedule.days.forEach((day, i) => {
        if (day.title === english.days[i]?.title) failures.push(`day ${i + 1} title "${day.title}" is the English one`);
      });
      const reasons = schedule.adaptations ?? [];
      const englishReasons = english.adaptations ?? [];
      if (reasons.map((r) => r.code).join() !== englishReasons.map((r) => r.code).join()) failures.push('the reasons differ from those of the same block in English');
      if (reasons.length === 0) failures.push('no reason to check: the profile must make the coach adapt the block');
      for (const reason of reasons) if (englishReasons.some((r) => r.text === reason.text)) failures.push(`reason ${reason.code} is the English text`);
      // The block title keys the stored workout on the device (`storageKey`): it stays the same in every language.
      if (schedule.title !== english.title) failures.push(`the block title "${schedule.title}" differs from the English one`);
      return verdict(failures);
    },
  },
];

/** Run every validator on one generated block. */
export function validate(input: EvalInput): Record<string, Verdict> {
  return Object.fromEntries(VALIDATORS.map((v) => [v.id, v.check(input)]));
}
