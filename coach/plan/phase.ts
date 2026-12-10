import { BLOCK_DAYS, BLOCK_WEEKS, DELOAD_LOAD_MULTIPLIER, DELOAD_SETS_MULTIPLIER, DELOAD_WEEK, GOAL_REPS, GOAL_REST, PHASE_CYCLE, SHORT_SESSION_MINUTES, SHORT_SESSION_REST_CAP } from '../config.ts';
import type { Goal, Phase, Role, WeekPlan } from '../types.ts';

/** `volume` for no history, otherwise the next phase in the cycle. */
export function nextPhase(previous?: Phase | null): Phase {
  if (!previous) return 'volume';
  const i = PHASE_CYCLE.indexOf(previous);
  return PHASE_CYCLE[(i + 1) % PHASE_CYCLE.length] ?? 'volume';
}

/** The rep range for a role in a phase, for the goal (powerbuilding when none is given). */
export function repRange(role: Role, phase: Phase, goal: Goal = 'powerbuilding'): [number, number] {
  const r = GOAL_REPS[goal][role];
  return phase === 'intensity' ? [...r.intensity] : [...r.default];
}

/** Rest between sets: the goal's table, capped for strength and powerbuilding when the session is `SHORT_SESSION_MINUTES` or less. */
export function restSeconds(role: Role, phase: Phase, goal: Goal = 'powerbuilding', sessionMinutes?: number): number {
  const r = GOAL_REST[goal][role];
  const rest = phase === 'intensity' ? r.intensity : r.default;
  const cap = sessionMinutes !== undefined && sessionMinutes <= SHORT_SESSION_MINUTES ? SHORT_SESSION_REST_CAP[goal]?.[role] : undefined;
  return cap === undefined ? rest : Math.min(rest, cap);
}

/** Four weeks: build, build, build, deload. */
export function weekPlan(): WeekPlan[] {
  return Array.from({ length: BLOCK_WEEKS }, (_, i) => {
    const week = i + 1;
    return week === DELOAD_WEEK
      ? { week, kind: 'deload', setsMultiplier: DELOAD_SETS_MULTIPLIER, loadMultiplier: DELOAD_LOAD_MULTIPLIER }
      : { week, kind: 'build', setsMultiplier: 1, loadMultiplier: 1 };
  });
}

/** Sets in a deload week: 0.6 times, rounded up, at least 1. */
export function deloadSets(sets: number): number {
  return Math.max(1, Math.ceil(sets * DELOAD_SETS_MULTIPLIER - 1e-9));
}

/** A 28-day block, both ends inclusive. Dates in and out are `YYYY-MM-DD` strings. */
export function blockDates(start: string): { from_date: string; to_date: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error(`blockDates: bad date "${start}"`);
  const end = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(end.getTime()) || end.toISOString().slice(0, 10) !== start) {
    throw new Error(`blockDates: bad date "${start}"`);
  }
  end.setUTCDate(end.getUTCDate() + BLOCK_DAYS - 1);
  return { from_date: start, to_date: end.toISOString().slice(0, 10) };
}
