import { loggingKind } from '../../lib/logging/kind.ts';
import { MAX_SWAP_OPTIONS } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import type { BankEntry, BlockRecord, Plan, Profile, Role, Skeleton } from '../types.ts';
import type { HistoryContext } from './candidates.ts';
import { compareRank, fitsProfile, historyContext, rankKey, slotKey, slotPool } from './candidates.ts';

/** What the swap options of a block are chosen with: the same filters the candidates used. */
export interface SwapContext {
  profile: Profile;
  history: readonly BlockRecord[];
  /** Exercises no pool may offer: the person's exclusions and the often skipped ones (`adapt`). */
  dropCandidates: ReadonlySet<string>;
  /** Draw `main` slots from stable lifts, as the candidates did (`needsStableMains`). */
  stableMains: boolean;
  /** The person's ratings (`loadPreferences`), so the options follow the candidates' order; none when left out. */
  preferences?: Preferences;
}

/** Why an option is offered: the slot's own movement pattern, or another pattern that trains the same primary muscle. */
export type SwapMatch = 'movement' | 'muscle';

/** One alternative of a slot: the exercise, why it is offered and the role it is sized by (`roleFor`). */
export interface SwapOption {
  entry: BankEntry;
  match: SwapMatch;
  role: Role;
}

/** Roles from the heaviest to the lightest: the order a role is looked for in (`roleFor`). */
const ROLE_ORDER: readonly Role[] = ['main', 'secondary', 'accessory', 'isolation', 'core'];

/**
 * The role an option is sized by: the slot's role when the exercise allows it, otherwise the nearest lighter role it
 * allows (a main slot's option that is only a secondary lift is sized as one), otherwise its nearest heavier role.
 */
export function roleFor(entry: Pick<BankEntry, 'roles'>, slotRole: Role): Role {
  if (entry.roles.includes(slotRole)) return slotRole;
  const at = ROLE_ORDER.indexOf(slotRole);
  const lighter = ROLE_ORDER.slice(at + 1).find((r) => entry.roles.includes(r));
  if (lighter) return lighter;
  const heavier = ROLE_ORDER.slice(0, at)
    .reverse()
    .find((r) => entry.roles.includes(r));
  return heavier ?? entry.roles[0] ?? slotRole;
}

/** The slot an option list is computed for: its exercise, pattern and role, and what is already on its day. */
export interface SwapSlot {
  /** `"day:slot"`: the key the ranking reads the newest block's exercise of this slot by. */
  key: string;
  current: BankEntry;
  pattern: string;
  role: Role;
  /** Every exercise of the slot's day (the slot's own included): never offered. */
  onDay: ReadonlySet<string>;
}

function byRank(entries: readonly BankEntry[], key: string, ctx: HistoryContext, byId: ReadonlyMap<string, BankEntry>): BankEntry[] {
  return entries
    .map((e) => ({ e, rank: rankKey(e, key, ctx, byId) }))
    .sort((a, b) => compareRank(a.rank, b.rank) || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0))
    .map(({ e }) => e);
}

/**
 * The alternatives of one slot, up to `MAX_SWAP_OPTIONS`. First the slot's movement pattern: the slot's role pool
 * (`slotPool`, with its role relaxation and stable mains), then the pattern's other roles (a main lift may swap to a
 * secondary or accessory variation); then other patterns whose primary muscles include the slot exercise's first
 * primary muscle. Every option fits the person's equipment, avoided equipment and injuries, is not in
 * `dropCandidates`, is not on the slot's day and is logged like the slot exercise (`loggingKind`: a weight-and-reps
 * lift never becomes a hold or a bodyweight exercise). Each group is ranked by `rankKey`, then by id. The rotation and
 * recent-block rules of the candidates do not apply: a swap is the person's own choice for this block.
 */
export function optionsForSlot({
  slot,
  bank,
  context,
  ctx,
  byId,
}: {
  slot: SwapSlot;
  bank: readonly BankEntry[];
  context: SwapContext;
  ctx: HistoryContext;
  byId: ReadonlyMap<string, BankEntry>;
}): SwapOption[] {
  const kind = loggingKind({ equipment: slot.current.equipment, id: slot.current.id });
  const taken = new Set<string>([slot.current.id, ...slot.onDay]);
  const ok = (e: BankEntry) => !taken.has(e.id) && fitsProfile(e, context.profile, context.dropCandidates) && loggingKind({ equipment: e.equipment, id: e.id }) === kind;
  const out: SwapOption[] = [];
  const add = (entries: readonly BankEntry[], match: SwapMatch, role: (e: BankEntry) => Role) => {
    for (const e of byRank(entries.filter(ok), slot.key, ctx, byId)) {
      if (taken.has(e.id)) continue;
      taken.add(e.id);
      out.push({ entry: e, match, role: role(e) });
    }
  };
  const pool = slotPool({ slot: { pattern: slot.pattern, role: slot.role }, profile: context.profile, bank, dropCandidates: context.dropCandidates, stableMains: context.stableMains });
  add(pool.entries, 'movement', () => pool.role);
  // Only the pattern's other roles: an entry that allows the pool's role was judged by `slotPool` (a non-stable
  // main it dropped for a stable-mains slot stays dropped).
  add(
    bank.filter((e) => e.pattern === slot.pattern && !e.roles.includes(pool.role)),
    'movement',
    (e) => roleFor(e, slot.role),
  );
  const muscle = slot.current.primary[0];
  if (muscle !== undefined) {
    add(
      bank.filter((e) => e.pattern !== slot.pattern && e.primary.includes(muscle)),
      'muscle',
      (e) => roleFor(e, slot.role),
    );
  }
  // The owner asked for "different exercises for the same body part" too: keep one place for the best
  // same-muscle option whenever one exists, and fill the rest with same-movement options, best first.
  const movement = out.filter((o) => o.match === 'movement');
  const sameMuscle = out.filter((o) => o.match === 'muscle');
  const reserved = sameMuscle.length > 0 ? 1 : 0;
  const head = movement.slice(0, MAX_SWAP_OPTIONS - reserved);
  return [...head, ...sameMuscle, ...movement.slice(head.length)].slice(0, MAX_SWAP_OPTIONS);
}

/**
 * The alternatives the app may swap a slot to for the rest of the block, keyed `"day:slot"` (`optionsForSlot` for
 * every slot of the skeleton). A slot with no alternative has an empty list.
 */
export function swapOptionsFor({ skeleton, plan, bank, context }: { skeleton: Skeleton; plan: Plan; bank: readonly BankEntry[]; context: SwapContext }): Record<string, SwapOption[]> {
  const ctx = historyContext(context.history, context.preferences);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const out: Record<string, SwapOption[]> = {};
  for (const day of skeleton.days) {
    const onDay = new Set(plan.slots.filter((p) => p.day === day.index).map((p) => p.exerciseId));
    for (const slot of day.slots) {
      const key = slotKey(day.index, slot.slot);
      const current = byId.get(plan.slots.find((p) => p.day === day.index && p.slot === slot.slot)?.exerciseId ?? '');
      out[key] = current ? optionsForSlot({ slot: { key, current, pattern: slot.pattern, role: slot.role, onDay }, bank, context, ctx, byId }) : [];
    }
  }
  return out;
}
