import { BODYWEIGHT_LOADED_EQUIPMENT, INJURY_BLOCKS, MAX_CANDIDATES, MAX_FORCED_ROTATIONS, MIN_ROTATION_POOL, STABLE_HINGE_MIN_FATIGUE, STABLE_MAIN_PATTERNS } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import { exerciseLedger, lastBlockSlots } from '../history/ledger.ts';
import type { BankEntry, BlockRecord, Candidate, CandidateMap, LedgerEntry, Profile, Role, Skeleton, Slot, Unfillable, Warning } from '../types.ts';
import { prefRank } from './preferences.ts';

/** A role to retry with when a pool is empty: main falls to secondary, secondary to accessory. */
const RELAX: Partial<Record<Role, Role>> = { main: 'secondary', secondary: 'accessory' };

export function blockedTags(injuries: readonly string[]): Set<string> {
  return new Set(injuries.flatMap((i) => INJURY_BLOCKS[i] ?? []));
}

/** Whether a person may be offered this exercise: equipment they own and do not avoid, no injury-blocked movement, not in `dropCandidates`. */
export function fitsProfile(e: BankEntry, profile: Profile, dropCandidates: ReadonlySet<string>): boolean {
  const blocked = blockedTags(profile.injuries);
  return e.equipment.every((k) => profile.equipment.includes(k) && !profile.avoid_equipment.includes(k)) && !e.contra.some((t) => blocked.has(t)) && !dropCandidates.has(e.id);
}

function filterEntries({ pattern, role }: { pattern: string; role: Role }, profile: Profile, bank: readonly BankEntry[], dropCandidates: ReadonlySet<string>): BankEntry[] {
  return bank.filter((e) => e.pattern === pattern && e.roles.includes(role) && fitsProfile(e, profile, dropCandidates)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Whether an exercise is a stable bilateral main lift (what a beginner or a returning lifter's `main` slot is drawn
 * from): a squat, hinge, horizontal press, row or pulldown pattern, not one-sided, not bodyweight-loaded (dips,
 * pull-ups, chin-ups) and, for a hinge, a loaded compound (`fatigue` at least `STABLE_HINGE_MIN_FATIGUE`, which leaves
 * out hip thrusts). Overhead presses are not in the patterns.
 */
export function isStableMain(entry: BankEntry): boolean {
  if (!STABLE_MAIN_PATTERNS.includes(entry.pattern) || entry.unilateral) return false;
  if (entry.equipment.some((k) => BODYWEIGHT_LOADED_EQUIPMENT.includes(k))) return false;
  if (entry.pattern === 'hinge' && entry.fatigue < STABLE_HINGE_MIN_FATIGUE) return false;
  return true;
}

/** A beginner, or a person back from a break (`adjustments.returning`), gets stable main lifts. */
export function needsStableMains(profile: Pick<Profile, 'experience'>, adjustments: { returning?: boolean | undefined } = {}): boolean {
  return profile.experience === 'beginner' || adjustments.returning === true;
}

/**
 * The bank entries this person can do for a slot: matching pattern and role, equipment they own
 * (minus gear they avoid), no injury-blocked movement and not in the drop list. An empty pool
 * retries with the relaxed role (main, then secondary, then accessory); `role` is the role that
 * produced `entries`, and an empty `entries` means the slot is unfillable. With `stableMains`, a `main`
 * pool keeps only the stable lifts (`isStableMain`), unless none qualifies: then the whole pool stays.
 */
export function slotPool({
  slot,
  profile,
  bank,
  dropCandidates = new Set<string>(),
  stableMains = false,
}: {
  slot: Pick<Slot, 'pattern' | 'role'>;
  profile: Profile;
  bank: readonly BankEntry[];
  dropCandidates?: ReadonlySet<string>;
  stableMains?: boolean;
}): { entries: BankEntry[]; role: Role } {
  let role: Role = slot.role;
  for (;;) {
    let entries = filterEntries({ pattern: slot.pattern, role }, profile, bank, dropCandidates);
    if (stableMains && role === 'main') {
      const stable = entries.filter(isStableMain);
      if (stable.length > 0) entries = stable;
    }
    const next = RELAX[role];
    if (entries.length > 0 || !next) return { entries, role };
    role = next;
  }
}

export function slotKey(day: number, slot: number): string {
  return `${day}:${slot}`;
}

/** What the history says, computed once per run. */
export interface HistoryContext {
  ledger: Record<string, LedgerEntry>;
  /** `"day:slot"` to the exercise the newest `coach` block used there. */
  lastSlots: Record<string, string>;
  /** Exercises used in the newest two blocks, in any slot. */
  recent: Set<string>;
  hasCoachBlock: boolean;
  /** The person's newest rating of each exercise (`loadPreferences`); empty when they rated none. */
  preferences: Preferences;
}

export function historyContext(history: readonly BlockRecord[], preferences: Preferences = new Map()): HistoryContext {
  return {
    ledger: exerciseLedger(history),
    lastSlots: lastBlockSlots(history),
    recent: new Set(history.slice(0, 2).flatMap((b) => b.exercises.map((e) => e.exerciseId))),
    hasCoachBlock: history.some((b) => b.source === 'coach'),
    preferences,
  };
}

/** A sort key of `rankKey`: `[used, preference, lastBlock, -different]`. */
export type RankKey = [number, number, number, number];

/** The rank of an id the bank does not know: used, neutral, no last use, no difference. */
export const UNKNOWN_RANK: RankKey = [1, 1, 0, 0];

/**
 * Sort key, smaller is better: never used first (novelty), then the person's rating (liked, then neutral
 * or unrated, then disliked: `prefRank`), then the oldest last use, then more `variation` tags that differ
 * from the exercise the newest block used in this slot. Novelty comes before the rating, so a liked
 * exercise never jumps the rotation. Ties are equal ranks.
 */
export function rankKey(entry: BankEntry, key: string, ctx: HistoryContext, byId: ReadonlyMap<string, BankEntry>): RankKey {
  const used = ctx.ledger[entry.id];
  const previous = byId.get(ctx.lastSlots[key] ?? '');
  const different = previous ? entry.variation.filter((t) => !previous.variation.includes(t)).length : 0;
  return [used ? 1 : 0, prefRank(ctx.preferences, entry.id), used ? used.lastBlock : 0, -different];
}

export function compareRank(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export interface CandidateResult {
  /** Stalled exercises that really left a slot's pool in favour of another (at most `MAX_FORCED_ROTATIONS`), sorted. */
  rotatedStalled: string[];
  /** Stalled exercises that stay: an anchored main lift (add load instead), or beyond the cap, or the only choice in every slot. */
  keptStalled: string[];
  /** Main lifts the newest coach block anchored that were not anchored again because of `unanchor` (the person disliked them), sorted. */
  releasedAnchors: string[];
  candidates: CandidateMap;
  unfillable: Unfillable[];
  warnings: Warning[];
}

/**
 * Candidates for every slot of the skeleton (bonus day included): the pool filter, then the anchor
 * and rotate rules from the history. An anchored `main` slot has one candidate: the exercise the
 * newest `coach` block used there, while it is still allowed and not in `unanchor` (then the slot is
 * ranked like any other and `releasedAnchors` names the lift). Other slots get up
 * to six ranked exercises that avoid the newest two blocks (a `secondary` lift may stay one extra
 * block, never a third); if fewer than three remain, the least recently used are re-admitted.
 * A stalled exercise is rotated out of a pool that has another choice, except an anchored `main`
 * lift (it stays, the person adds load) and past the first `MAX_FORCED_ROTATIONS` stalled
 * exercises in id order; `rotatedStalled` and `keptStalled` say which happened.
 */
export function buildCandidates({
  skeleton,
  profile,
  bank,
  history = [],
  stalled = new Set<string>(),
  dropCandidates = new Set<string>(),
  stableMains = false,
  preferences = new Map(),
  unanchor = new Set<string>(),
}: {
  skeleton: Skeleton;
  profile: Profile;
  bank: readonly BankEntry[];
  history?: readonly BlockRecord[];
  stalled?: ReadonlySet<string>;
  dropCandidates?: ReadonlySet<string>;
  /** Draw `main` slots from stable lifts (`needsStableMains`). */
  stableMains?: boolean;
  /** The person's ratings (`loadPreferences`): they order each slot's list (`rankKey`). */
  preferences?: Preferences;
  /**
   * Main lifts never anchored again (the person rated them Not for me): the slot gets its ranked list instead.
   * Unlike `stalled`, which keeps an anchored lift on purpose, and without counting towards `MAX_FORCED_ROTATIONS`.
   */
  unanchor?: ReadonlySet<string>;
}): CandidateResult {
  const ctx = historyContext(history, preferences);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const candidates: CandidateMap = {};
  const unfillable: Unfillable[] = [];
  const warnings: Warning[] = [];

  // Pools first: which stalled lifts are anchored mains that stay, and which stalled ids may be rotated (the cap).
  const pools = new Map<string, BankEntry[]>();
  const anchoredKept = new Set<string>();
  // A released anchor is neither kept nor rotated as a stall: it only loses its anchor and joins the ranked list.
  const released = new Set<string>();
  for (const day of skeleton.days) {
    for (const slot of day.slots) {
      const key = slotKey(day.index, slot.slot);
      const { entries } = slotPool({ slot, profile, bank, dropCandidates, stableMains });
      if (entries.length === 0) {
        unfillable.push({ day: day.index, slot: slot.slot, pattern: slot.pattern, role: slot.role });
        continue;
      }
      pools.set(key, entries);
      const previous = ctx.lastSlots[key];
      if (slot.rotation === 'anchor' && slot.role === 'main' && previous && entries.some((e) => e.id === previous)) (unanchor.has(previous) ? released : anchoredKept).add(previous);
    }
  }
  const inSomePool = new Set([...pools.values()].flatMap((entries) => entries.map((e) => e.id)));
  const rotatable = new Set(
    [...stalled]
      .filter((id) => !anchoredKept.has(id) && !released.has(id) && inSomePool.has(id))
      .sort()
      .slice(0, MAX_FORCED_ROTATIONS),
  );
  const rotated = new Set<string>();

  for (const day of skeleton.days) {
    for (const slot of day.slots) {
      const key = slotKey(day.index, slot.slot);
      let entries = pools.get(key);
      if (!entries) continue;
      // A stalled exercise is rotated out unless it is the only choice left.
      const notStalled = entries.filter((e) => !rotatable.has(e.id));
      if (notStalled.length > 0) {
        for (const e of entries) if (rotatable.has(e.id)) rotated.add(e.id);
        entries = notStalled;
      }

      const previous = ctx.lastSlots[key];
      if (slot.rotation === 'anchor' && slot.role === 'main' && previous && !unanchor.has(previous)) {
        const kept = entries.find((e) => e.id === previous);
        if (kept) {
          candidates[key] = [{ id: kept.id, name: kept.name, novel: !ctx.recent.has(kept.id), anchor: true }];
          continue;
        }
      }

      if (entries.length < MIN_ROTATION_POOL) {
        warnings.push({
          code: 'pool_starved',
          day: day.index,
          pattern: slot.pattern,
          message: `${day.title}: only ${entries.length} ${slot.pattern} exercise${entries.length === 1 ? '' : 's'} fit this profile, so this slot cannot rotate.`,
        });
      }

      const blockedByHistory = (e: BankEntry) => (slot.role === 'secondary' ? (ctx.ledger[e.id]?.consecutive ?? 0) >= 2 : ctx.recent.has(e.id));
      const kept = entries.filter((e) => !blockedByHistory(e));
      const removed = entries.filter(blockedByHistory).sort((a, b) => (ctx.ledger[a.id]?.lastBlock ?? 0) - (ctx.ledger[b.id]?.lastBlock ?? 0) || (a.id < b.id ? -1 : 1));
      while (kept.length < MIN_ROTATION_POOL && removed.length > 0) {
        const back = removed.shift();
        if (back) kept.push(back);
      }

      const ranked = kept
        .map((e) => ({ e, rank: rankKey(e, key, ctx, byId) }))
        .sort((a, b) => compareRank(a.rank, b.rank) || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0))
        .slice(0, MAX_CANDIDATES);
      candidates[key] = ranked.map(({ e }): Candidate => ({ id: e.id, name: e.name, novel: !ctx.recent.has(e.id), anchor: false }));
    }
  }
  return {
    candidates,
    unfillable,
    warnings,
    rotatedStalled: [...rotated].sort(),
    keptStalled: [...stalled].filter((id) => !rotated.has(id)).sort(),
    releasedAnchors: [...released].sort(),
  };
}
