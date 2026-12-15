import type { Language } from '../../lib/i18n/language.ts';
import { loadBank } from '../bank.ts';
import { PHASE_CYCLE } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import { deploymentLanguage } from '../i18n/index.ts';
import { adapt } from '../plan/adapt.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import type { Schedule } from '../run/schedule.ts';
import { loadEquipmentLabels, planToSchedule } from '../run/schedule.ts';
import { needsStableMains } from '../select/candidates.ts';
import { chooseDeterministic, seedFor } from '../select/fallback.ts';
import { dislikedIds } from '../select/preferences.ts';
import { ratingsUsed, withRatings } from '../select/ratingsUsed.ts';
import { prepareSkeleton } from '../select/repair.ts';
import type { SwapContext } from '../select/swapOptions.ts';
import type { AdaptResult, BankEntry, BlockRecord, CandidateMap, Facts, Plan, Skeleton, Violation, Warning } from '../types.ts';
import type { EvalCase } from './cases.ts';

/** Everything the validators and the judge look at for one profile. */
export interface Generated {
  case: EvalCase;
  bank: BankEntry[];
  history: BlockRecord[];
  adjustments: AdaptResult;
  skeleton: Skeleton;
  candidates: CandidateMap;
  plan: Plan;
  schedule: Schedule;
  warnings: Warning[];
  /** The filters the candidates and the swap options were chosen with (the exclusions included). */
  swap: SwapContext;
  /** The case's ratings (`EvalCase.ratings`) as the run's preference map; empty without ratings. */
  preferences: Preferences;
  /** Main lifts released from their anchor because they are disliked (`CandidateResult.releasedAnchors`). */
  releasedAnchors: string[];
}

/** What `chooseDeterministic` reported for the plan `planCase` chose; it describes that plan only, so it stays outside `Generated`. */
export interface FallbackReport {
  warnings: Violation[];
  unreachable: Warning[];
}

const FROM_DATE = '2026-01-05';

/** The language a profile's block is written and asked in: its own `language`, else the deployment's. */
export const caseLanguage = (c: EvalCase): Language => c.language ?? deploymentLanguage();

/** A saved block as the history reads it back: what `saveBlock` stores in `block_exercises`. */
function toBlockRecord(skeleton: Skeleton, plan: Plan, number: number): BlockRecord {
  return {
    id: number,
    number,
    phase: skeleton.phase,
    source: 'coach',
    fromDate: FROM_DATE,
    toDate: FROM_DATE,
    exercises: skeleton.days.flatMap((day) =>
      day.slots.map((slot) => ({
        dayIndex: day.index,
        slotIndex: slot.slot,
        exerciseId: plan.slots.find((p) => p.day === day.index && p.slot === slot.slot)?.exerciseId ?? '',
        role: slot.role,
        pattern: slot.pattern,
        sets: slot.sets,
        repMin: slot.repMin,
        repMax: slot.repMax,
        restSeconds: slot.restSeconds,
      })),
    ),
  };
}

function blankFacts(sessionMinutes: number): Facts {
  return { adherence: null, avgSessionMinutes: null, sessionMinutesLimit: sessionMinutes, recentEfforts: [], avgEffort: null, skipRates: {}, stalledExerciseIds: [] };
}

/** Facts for the block being planned, from the case's description of last block. */
function factsFor(c: EvalCase, newest: BlockRecord | undefined): Facts {
  const spec = c.facts;
  const facts = blankFacts(c.profile.session_minutes);
  if (!spec) return facts;
  const ids = [...new Set((newest?.exercises ?? []).filter((e) => e.role === 'accessory' || e.role === 'isolation').map((e) => e.exerciseId))];
  const efforts = spec.recentEfforts ?? [];
  return {
    ...facts,
    adherence: spec.adherence ?? null,
    avgSessionMinutes: spec.avgSessionMinutes ?? null,
    recentEfforts: efforts,
    avgEffort: spec.avgEffort ?? (efforts.length > 0 ? efforts.reduce((a, b) => a + b, 0) / efforts.length : null),
    skipRates: Object.fromEntries(ids.slice(0, spec.skippedCount ?? 0).map((id) => [id, 0.5])),
    stalledExerciseIds: ids.slice(Math.max(0, ids.length - (spec.stalledCount ?? 0))),
    daysSinceLastSession: spec.daysSinceLastSession ?? null,
  };
}

/**
 * One block for a profile with the deterministic planner, the path a run takes with `--fallback-only`
 * (and the one a model run falls back to): skeleton, candidates, deterministic choice, schedule.
 * Prior blocks are built the same way first, so the ledger the last block sees is a real one.
 * `blockWeeks` is the block's length (the profile's prior blocks too); four when omitted. Do not pass it to
 * `Array.map` directly (`cases.map(generateCase)` would hand it the index): wrap the call.
 */
export function generateCase(c: EvalCase, blockWeeks?: number): Generated {
  return planCase(c, blockWeeks).generated;
}

/** `generateCase` plus the fallback's own report on the plan it chose (`coach:generate --profile` prints it). */
export function planCase(c: EvalCase, blockWeeks?: number): { generated: Generated; fallback: FallbackReport } {
  const bank = loadBank();
  const history: BlockRecord[] = [];
  let phase = c.phase;
  // Prior blocks come first in time: their phases lead up to the case's phase.
  const priorPhases = Array.from({ length: c.priorBlocks }, (_, i) => PHASE_CYCLE[(((PHASE_CYCLE.indexOf(c.phase) - (c.priorBlocks - i)) % 3) + 3) % 3]);
  for (let i = 0; i < c.priorBlocks; i++) {
    const number = c.blockNumber - c.priorBlocks + i;
    phase = priorPhases[i] ?? 'volume';
    const skeleton = buildSkeleton({ profile: c.profile, phase, blockNumber: number, bank, ...(blockWeeks === undefined ? {} : { blockWeeks }) });
    const prepared = prepareSkeleton({ skeleton, profile: c.profile, bank, history, stableMains: needsStableMains(c.profile) });
    const chosen = chooseDeterministic({ skeleton: prepared.skeleton, candidates: prepared.candidates, profile: c.profile, bank, history, seed: seedFor(c.name, number) });
    history.unshift(toBlockRecord(chosen.skeleton, chosen.plan, number));
  }

  const adjustments = adapt(factsFor(c, history[0]));
  // As in a run (coach/run/run.ts): the exclusions join the often-skipped exercises, the ratings order every list and
  // release a disliked anchor, and the swap options use the same filters as the candidates.
  const excluded = [...new Set(c.excluded ?? [])].sort();
  const preferences: Preferences = new Map(Object.entries(c.ratings ?? {}));
  const swap: SwapContext = {
    profile: c.profile,
    history,
    dropCandidates: new Set([...adjustments.dropCandidates, ...excluded]),
    stableMains: needsStableMains(c.profile, adjustments),
    preferences,
  };
  const planned = buildSkeleton({ profile: c.profile, phase: c.phase, blockNumber: c.blockNumber, bank, adjustments, ...(blockWeeks === undefined ? {} : { blockWeeks }) });
  const prepared = prepareSkeleton({
    skeleton: planned,
    profile: c.profile,
    bank,
    history,
    stalled: new Set(adjustments.forceRotate),
    dropCandidates: swap.dropCandidates,
    stableMains: swap.stableMains,
    preferences,
    unanchor: dislikedIds(preferences),
  });
  const chosen = chooseDeterministic({ skeleton: prepared.skeleton, candidates: prepared.candidates, profile: c.profile, bank, history, seed: seedFor(c.name, c.blockNumber), preferences });
  const applied: AdaptResult = { ...adjustments, forceRotate: prepared.rotatedStalled, ...(excluded.length > 0 ? { excluded } : {}) };
  const generated = {
    case: c,
    bank,
    history,
    adjustments: applied,
    skeleton: chosen.skeleton,
    candidates: prepared.candidates,
    plan: chosen.plan,
    warnings: prepared.warnings,
    swap,
    preferences,
    releasedAnchors: prepared.releasedAnchors,
  };
  return {
    generated: { ...generated, ...scheduleFor(generated, chosen.skeleton, chosen.plan) },
    fallback: { warnings: chosen.warnings, unreachable: chosen.unreachable },
  };
}

/**
 * The schedule of a chosen plan with its reasons, the ratings line computed from that plan as a run does
 * (`ratingsUsed` against the newest prior block). The replay of a recorded answer calls it again for its plan.
 */
export function scheduleFor(g: Omit<Generated, 'schedule'>, skeleton: Skeleton, plan: Plan, language: Language = caseLanguage(g.case)): { adjustments: AdaptResult; schedule: Schedule } {
  const ratings = ratingsUsed({ plan, candidates: g.candidates, history: g.history, bank: g.bank, preferences: g.preferences, releasedAnchors: g.releasedAnchors });
  const { ratings: _stale, ...base } = g.adjustments;
  const adjustments = withRatings(base, ratings);
  const schedule = planToSchedule({ skeleton, plan, bank: g.bank, equipmentLabels: loadEquipmentLabels(), fromDate: FROM_DATE, adjustments, swap: g.swap, language });
  return { adjustments, schedule };
}
