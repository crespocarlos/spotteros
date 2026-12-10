import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loggingKind } from '../../lib/logging/kind.ts';
import { loadBank } from '../bank.ts';
import { MAX_SWAP_OPTIONS } from '../config.ts';
import { makeHistory, must, oneDaySkeleton, PROFILES, runPipeline } from '../fixtures.ts';
import type { Rating } from '../history/choices.ts';
import type { BankEntry, Plan, Profile } from '../types.ts';
import { blockedTags, fitsProfile, isStableMain, slotKey, slotPool } from './candidates.ts';
import type { SwapContext, SwapOption } from './swapOptions.ts';
import { roleFor, swapOptionsFor } from './swapOptions.ts';

const bank = loadBank();
const byId = new Map(bank.map((e) => [e.id, e]));
const context = (over: Partial<SwapContext> = {}): SwapContext => ({ profile: must(PROFILES.a, 'profile a'), history: [], dropCandidates: new Set(), stableMains: false, ...over });
const kindOf = (e: BankEntry) => loggingKind({ equipment: e.equipment, id: e.id });
const ids = (list: readonly SwapOption[] | undefined) => (list ?? []).map((o) => o.entry.id);

test('every slot gets up to four alternatives: same movement first, then same muscles; each fits the profile, is logged like the slot exercise and is not on the day', () => {
  for (const name of ['a', 'b', 'c', 'd', 'e']) {
    const profile = must(PROFILES[name], name);
    const run = runPipeline({ profile, blockNumber: 4 });
    const options = swapOptionsFor({ skeleton: run.skeleton, plan: run.result.plan, bank, context: context({ profile }) });
    const blocked = blockedTags(profile.injuries);
    for (const day of run.skeleton.days) {
      const onDay = new Set(run.result.plan.slots.filter((p) => p.day === day.index).map((p) => p.exerciseId));
      for (const slot of day.slots) {
        const current = must(
          byId.get(
            must(
              run.result.plan.slots.find((p) => p.day === day.index && p.slot === slot.slot),
              'planned',
            ).exerciseId,
          ),
          'current',
        );
        const list = must(options[slotKey(day.index, slot.slot)], `${name} ${day.index}:${slot.slot}`);
        assert.ok(list.length <= MAX_SWAP_OPTIONS);
        let seenMuscle = false;
        for (const { entry: e, match, role } of list) {
          assert.ok(!onDay.has(e.id), `${name}: ${e.id} is already on day ${day.index}`);
          assert.ok(
            e.equipment.every((k) => profile.equipment.includes(k) && !profile.avoid_equipment.includes(k)),
            e.id,
          );
          assert.ok(!e.contra.some((t) => blocked.has(t)), `${name}: ${e.id} conflicts with an injury`);
          assert.equal(kindOf(e), kindOf(current), `${name}: ${e.id} is logged like ${current.id}`);
          assert.ok(e.roles.includes(role), `${name}: ${e.id} is sized by a role it allows`);
          if (match === 'movement') {
            assert.equal(e.pattern, slot.pattern);
            assert.ok(!seenMuscle, `${name}: same movement comes before same muscles`);
          } else {
            seenMuscle = true;
            assert.notEqual(e.pattern, slot.pattern);
            assert.ok(e.primary.includes(must(current.primary[0], 'primary')), `${name}: ${e.id} trains ${current.primary[0]}`);
          }
        }
        assert.equal(new Set(ids(list)).size, list.length);
      }
    }
  }
});

test('a slot whose pattern has few fits is filled with exercises of other patterns for the same primary muscle', () => {
  const skeleton = oneDaySkeleton([['secondary', 'horizontal-push', 3]]);
  const profile: Profile = { ...context().profile, equipment: ['dumbbells', 'adjustable_bench', 'pec_deck'] };
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'flat-dumbbell-bench-press' }] };
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context({ profile }) })['0:0'], 'options');
  assert.equal(list.length, MAX_SWAP_OPTIONS);
  const movement = list.filter((o) => o.match === 'movement');
  const muscle = list.filter((o) => o.match === 'muscle');
  assert.ok(movement.length > 0 && muscle.length > 0, 'both groups');
  assert.deepEqual(list.slice(0, movement.length), movement, 'same movement first');
  for (const o of muscle) assert.equal(o.entry.pattern, 'chest-fly');
  // Same movement in the slot's role first, then the pattern's other roles.
  assert.equal(movement[0]?.role, 'secondary');
  for (const o of muscle) assert.equal(o.role, roleFor(o.entry, 'secondary'));
});

test('a main lift may swap to a secondary or accessory variation of its movement, sized by that role', () => {
  const skeleton = oneDaySkeleton([['main', 'squat', 4]]);
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'barbell-back-squat' }] };
  const profile: Profile = { ...context().profile, equipment: ['barbell', 'squat_rack', 'leg_press', 'dumbbells', 'kettlebells'] };
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context({ profile }) })['0:0'], 'options');
  assert.ok(list.length > 0);
  const movement = list.filter((o) => o.match === 'movement');
  for (const o of movement) assert.equal(o.role, o.entry.roles.includes('main') ? 'main' : roleFor(o.entry, 'main'));
  assert.ok(
    movement.some((o) => o.role !== 'main'),
    'a lighter role is offered',
  );
  // At most one same-muscle option, after the same-movement ones it was reserved among.
  const muscle = list.filter((o) => o.match === 'muscle');
  assert.ok(muscle.length <= 1);
  if (muscle.length === 1) assert.equal(list.at(-1)?.match, 'muscle');
});

test('one place is kept for a same-muscle option when the movement group could fill the list', () => {
  const skeleton = oneDaySkeleton([['secondary', 'horizontal-push', 3]]);
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'flat-dumbbell-bench-press' }] };
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context() })['0:0'], 'options');
  assert.equal(list.length, MAX_SWAP_OPTIONS);
  assert.equal(list.filter((o) => o.match === 'muscle').length, 1, 'one same-muscle option');
  assert.deepEqual(
    list.map((o) => o.match),
    [...Array(MAX_SWAP_OPTIONS - 1).fill('movement'), 'muscle'],
  );
});

test('a weight-and-reps lift never becomes a hold or a bodyweight exercise', () => {
  const skeleton = oneDaySkeleton([['accessory', 'horizontal-push', 3]]);
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'flat-dumbbell-bench-press' }] };
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context() })['0:0'], 'options');
  assert.ok(!ids(list).includes('push-up'));
  for (const o of list) assert.equal(kindOf(o.entry), 'weight_reps', o.entry.id);
  // A bodyweight slot offers only bodyweight exercises.
  const bw: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'push-up' }] };
  for (const o of must(swapOptionsFor({ skeleton, plan: bw, bank, context: context() })['0:0'], 'bw')) assert.equal(kindOf(o.entry), 'reps', o.entry.id);
});

test('the alternatives are ranked: an exercise never used comes before one used recently', () => {
  const skeleton = oneDaySkeleton([['secondary', 'horizontal-push', 3]]);
  const profile = context().profile;
  const pool = slotPool({ slot: { pattern: 'horizontal-push', role: 'secondary' }, profile, bank })
    .entries.filter((e) => kindOf(e) === 'weight_reps')
    .map((e) => e.id);
  assert.ok(pool.length >= 6);
  const [chosen, used1, used2, ...rest] = pool;
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: must(chosen, 'chosen') }] };
  const history = makeHistory([
    { number: 4, ids: [must(used1, 'used1')] },
    { number: 3, ids: [must(used2, 'used2')] },
  ]);
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context({ history }) })['0:0'], 'options');
  assert.equal(list.length, MAX_SWAP_OPTIONS);
  assert.ok(
    ids(list.filter((o) => o.match === 'movement')).every((id) => rest.includes(id)),
    'never used first',
  );
  // Leave only the used two in the movement group (every other pattern entry dropped): the oldest last use first.
  const others = bank.filter((e) => e.id !== chosen && e.id !== used1 && e.id !== used2).map((e) => e.id);
  const ranked = must(swapOptionsFor({ skeleton, plan, bank, context: context({ history, dropCandidates: new Set(others) }) })['0:0'], 'options');
  assert.deepEqual(ids(ranked), [used2, used1], 'the oldest last use before the newest');
});

test('the alternatives follow the ratings within a novelty group: liked first, disliked last, never ahead of a fresher one', () => {
  const skeleton = oneDaySkeleton([['secondary', 'horizontal-push', 3]]);
  const pool = slotPool({ slot: { pattern: 'horizontal-push', role: 'secondary' }, profile: context().profile, bank })
    .entries.filter((e) => kindOf(e) === 'weight_reps')
    .map((e) => e.id);
  const [chosen, a, c, usedLiked] = pool.map((id) => must(id, 'id'));
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: must(chosen, 'chosen') }] };
  const only = new Set(bank.map((e) => e.id).filter((id) => ![chosen, a, c, usedLiked].includes(id)));
  const history = makeHistory([{ number: 4, ids: [must(usedLiked, 'usedLiked')] }]);
  const preferences = new Map<string, Rating>([
    [must(a, 'a'), -1],
    [must(c, 'c'), 1],
    [must(usedLiked, 'usedLiked'), 1],
  ]);
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context({ history, dropCandidates: only, preferences }) })['0:0'], 'options');
  assert.deepEqual(ids(list), [c, a, usedLiked], 'never used first (liked, then disliked); the recently used liked one after them');
});

test('an excluded or dropped exercise is never offered, and a slot with no alternative has an empty list', () => {
  const skeleton = oneDaySkeleton([['secondary', 'horizontal-push', 3]]);
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'flat-dumbbell-bench-press' }] };
  const first = ids(swapOptionsFor({ skeleton, plan, bank, context: context() })['0:0']);
  const excluded = new Set(first.slice(0, 2));
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context({ dropCandidates: excluded }) })['0:0'], 'options');
  assert.ok(ids(list).every((id) => !excluded.has(id)));
  const none = swapOptionsFor({ skeleton, plan, bank, context: context({ dropCandidates: new Set(bank.map((e) => e.id).filter((id) => id !== 'flat-dumbbell-bench-press')) }) });
  assert.deepEqual(none['0:0'], []);
});

test('stable mains: a beginner main slot offers the stable lifts first, and never a main lift slotPool dropped as unstable', () => {
  const skeleton = oneDaySkeleton([['main', 'squat', 3]]);
  const plan: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'barbell-back-squat' }] };
  // A hip thrust is a main or secondary hinge, but not a stable main (too light a hinge).
  const hinge = oneDaySkeleton([['main', 'hinge', 3]]);
  const rdl: Plan = { blockNumber: 5, slots: [{ day: 0, slot: 0, exerciseId: 'barbell-romanian-deadlift' }] };
  const profile: Profile = { ...context().profile, injuries: [], equipment: ['barbell', 'squat_rack', 'adjustable_bench', 'dumbbells', 'kettlebells', 'smith_machine'] };
  const unstable = bank.filter((e) => e.pattern === 'hinge' && e.roles.includes('main') && !isStableMain(e) && fitsProfile(e, profile, new Set()) && kindOf(e) === 'weight_reps');
  assert.ok(unstable.length > 0, 'the bank has an unstable main hinge this profile could do');
  const list = must(swapOptionsFor({ skeleton, plan, bank, context: context({ stableMains: true }) })['0:0'], 'options');
  assert.ok(list.length > 0);
  const first = must(list[0], 'first');
  assert.equal(first.role, 'main');
  assert.ok(!must(byId.get(first.entry.id), first.entry.id).unilateral, first.entry.id);
  const stable = must(swapOptionsFor({ skeleton: hinge, plan: rdl, bank, context: context({ profile, stableMains: true }) })['0:0'], 'hinge options');
  for (const o of stable.filter((x) => x.match === 'movement')) assert.ok(!o.entry.roles.includes('main') || isStableMain(o.entry), `${o.entry.id} is a main lift slotPool dropped`);
  // Without stable mains the same lifts may be offered.
  const open = ids(swapOptionsFor({ skeleton: hinge, plan: rdl, bank, context: context({ profile }) })['0:0']);
  assert.ok(
    unstable.some((e) => open.includes(e.id)),
    'an unstable main is offered when stable mains are not needed',
  );
});

test('roleFor: the slot role when allowed, else the nearest lighter, else the nearest heavier', () => {
  assert.equal(roleFor({ roles: ['main', 'secondary'] }, 'secondary'), 'secondary');
  assert.equal(roleFor({ roles: ['accessory'] }, 'main'), 'accessory');
  assert.equal(roleFor({ roles: ['secondary', 'isolation'] }, 'main'), 'secondary');
  assert.equal(roleFor({ roles: ['main'] }, 'accessory'), 'main');
});
