import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INJURY_TAGS } from '../../lib/profile/row.ts';
import vocab from '../../scripts/exercises/vocab.ts';
import { loadBank } from '../bank.ts';
import { INJURY_BLOCKS, MAX_CANDIDATES, MAX_FORCED_ROTATIONS, UNBLOCKED_BY_DESIGN } from '../config.ts';
import { makeHistory, oneDaySkeleton, PROFILES } from '../fixtures.ts';
import type { Rating } from '../history/choices.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import type { Profile, Role } from '../types.ts';
import { blockedTags, buildCandidates, compareRank, historyContext, isStableMain, needsStableMains, rankKey, slotPool, UNKNOWN_RANK } from './candidates.ts';
import { noveltySlots } from './validate-plan.ts';

const bank = loadBank();
const profile = (over: Partial<Profile> = {}): Profile => ({ ...(PROFILES.a as Profile), ...over });
const pool = (pattern: string, role: Role, p: Profile = profile(), drop: string[] = []) => slotPool({ slot: { pattern, role }, profile: p, bank, dropCandidates: new Set(drop) });

test('entries match the slot pattern and role and the equipment the person has', () => {
  const home = profile({ equipment: ['dumbbells', 'adjustable_bench'] });
  const { entries, role } = pool('horizontal-push', 'secondary', home);
  assert.equal(role, 'secondary');
  assert.ok(entries.length > 0);
  for (const e of entries) {
    assert.equal(e.pattern, 'horizontal-push');
    assert.ok(e.roles.includes('secondary'));
    assert.ok(
      e.equipment.every((k) => home.equipment.includes(k)),
      e.id,
    );
  }
});

test('avoided equipment removes the entries that need it', () => {
  const withBarbell = pool('squat', 'main').entries.map((e) => e.id);
  const noBarbell = pool('squat', 'main', profile({ avoid_equipment: ['barbell', 'smith_machine'] })).entries;
  assert.ok(withBarbell.length > noBarbell.length);
  assert.ok(noBarbell.every((e) => !e.equipment.includes('barbell') && !e.equipment.includes('smith_machine')));
});

test('every injury tag removes the entries carrying a blocked contra tag', () => {
  for (const [injury, blocked] of Object.entries(INJURY_BLOCKS)) {
    const p = profile({ injuries: [injury] });
    for (const pattern of vocab.PATTERNS) {
      for (const role of vocab.ROLES as Role[]) {
        for (const e of pool(pattern, role, p).entries) {
          assert.ok(!e.contra.some((t) => blocked.includes(t)), `${injury}: ${e.id}`);
        }
      }
    }
  }
});

test('the injury table covers every contra tag in the bank (or the allow-list says why not)', () => {
  const covered = new Set(Object.values(INJURY_BLOCKS).flat());
  const used = new Set(bank.flatMap((e) => e.contra));
  for (const tag of used) assert.ok(covered.has(tag) || tag in UNBLOCKED_BY_DESIGN, `contra tag "${tag}" is not blocked by any injury`);
  assert.deepEqual([...blockedTags(['other'])], []);
  assert.ok(blockedTags(['shoulder', 'knee']).has('impact'));
});

test('INJURY_BLOCKS has exactly the injury tags a profile can store', () => {
  assert.deepEqual(Object.keys(INJURY_BLOCKS).sort(), [...INJURY_TAGS].sort());
});

test('an unknown injury tag blocks nothing', () => {
  assert.equal(blockedTags(['made-up']).size, 0);
});

test('the drop list removes candidates', () => {
  const first = pool('horizontal-push', 'secondary').entries[0];
  assert.ok(first);
  assert.ok(!pool('horizontal-push', 'secondary', profile(), [first.id]).entries.some((e) => e.id === first.id));
});

test('an empty main pool falls back to secondary, then accessory', () => {
  const bodyweight = PROFILES.c as Profile;
  const squat = pool('squat', 'main', bodyweight);
  assert.notEqual(squat.role, 'main');
  assert.ok(['secondary', 'accessory'].includes(squat.role));
  assert.ok(squat.entries.length > 0);
});

test('a pool nothing can fill is reported empty with the last role tried', () => {
  const p = profile({ equipment: ['floor_mat'] });
  const r = pool('lateral-delt', 'isolation', p);
  assert.deepEqual(r.entries, []);
  assert.equal(r.role, 'isolation');
});

test('entries come back sorted by id', () => {
  const ids = pool('knee-flexion', 'accessory').entries.map((e) => e.id);
  assert.deepEqual(ids, [...ids].sort());
});

const idsOf = (pattern: string, role: Role, p: Profile = profile()) => pool(pattern, role, p).entries.map((e) => e.id);
const cands = (
  slots: Parameters<typeof oneDaySkeleton>[0],
  history: ReturnType<typeof makeHistory> = [],
  opts: { phase?: 'volume' | 'intensity' | 'variation' | undefined; profile?: Profile; stalled?: string[] } = {},
) =>
  buildCandidates({
    skeleton: oneDaySkeleton(slots, { phase: opts.phase }),
    profile: opts.profile ?? profile(),
    bank,
    history,
    stalled: new Set(opts.stalled ?? []),
  });

test('every candidate of every slot satisfies the pool filter, for every fixture profile', () => {
  for (const [name, p] of Object.entries(PROFILES)) {
    const skeleton = buildSkeleton({ profile: p, phase: 'volume', blockNumber: 1, bank });
    const { candidates } = buildCandidates({ skeleton, profile: p, bank });
    const blocked = blockedTags(p.injuries);
    for (const day of skeleton.days) {
      for (const slot of day.slots) {
        const list = candidates[`${day.index}:${slot.slot}`];
        if (!list) continue;
        assert.ok(list.length <= 6, `${name} ${day.title} ${slot.pattern}`);
        for (const c of list) {
          const e = bank.find((x) => x.id === c.id);
          assert.ok(e && e.pattern === slot.pattern, `${name} ${c.id}`);
          assert.ok(
            e.equipment.every((k) => p.equipment.includes(k) && !p.avoid_equipment.includes(k)),
            `${name} ${c.id}`,
          );
          assert.ok(!e.contra.some((t) => blocked.has(t)), `${name} ${c.id}`);
        }
      }
    }
  }
});

test('the bonus day goes through the same candidate path and filters', () => {
  const p = profile({ days_min: 3, days_max: 4, injuries: ['shoulder', 'lower-back'] });
  const skeleton = buildSkeleton({ profile: p, phase: 'volume', blockNumber: 1, bank });
  const bonus = skeleton.days.find((d) => d.kind === 'bonus');
  assert.ok(bonus);
  const { candidates } = buildCandidates({ skeleton, profile: p, bank });
  const blocked = blockedTags(p.injuries);
  for (const slot of bonus.slots) {
    for (const c of candidates[`${bonus.index}:${slot.slot}`] ?? []) {
      assert.ok(!bank.find((e) => e.id === c.id)?.contra.some((t) => blocked.has(t)), c.id);
    }
  }
});

test('a shoulder injury leaves no overhead or shoulder-extension-loaded exercise anywhere', () => {
  const p = PROFILES.d as Profile;
  const skeleton = buildSkeleton({ profile: p, phase: 'volume', blockNumber: 1, bank });
  const { candidates } = buildCandidates({ skeleton, profile: p, bank });
  for (const list of Object.values(candidates)) {
    for (const c of list) {
      const tags = bank.find((e) => e.id === c.id)?.contra ?? [];
      assert.ok(!tags.includes('overhead') && !tags.includes('shoulder-extension-loaded'), c.id);
    }
  }
});

test('a bodyweight-only profile falls back to lower roles and reports what it cannot fill', () => {
  const p = PROFILES.c as Profile;
  const skeleton = buildSkeleton({ profile: p, phase: 'volume', blockNumber: 1, bank });
  const { candidates, unfillable } = buildCandidates({ skeleton, profile: p, bank });
  const main = skeleton.days[0]?.slots[0];
  assert.ok(main && (candidates[`0:${main.slot}`]?.length ?? 0) > 0, 'the main slot of day 0 is filled');
  for (const day of skeleton.days) {
    assert.ok(
      day.slots.some((s) => (candidates[`${day.index}:${s.slot}`]?.length ?? 0) > 0),
      day.title,
    );
  }
  assert.ok(unfillable.every((u) => u.pattern.length > 0));
});

test('an anchored main lift is the only candidate in the volume and intensity phases', () => {
  const squat = idsOf('squat', 'main')[0] as string;
  const history = makeHistory([{ number: 4, ids: [squat], source: 'coach' }]);
  for (const phase of ['volume', 'intensity'] as const) {
    const list = cands([['main', 'squat', 4]], history, { phase }).candidates['0:0'];
    assert.deepEqual(
      list?.map((c) => [c.id, c.anchor]),
      [[squat, true]],
    );
  }
});

test('the anchor is dropped in the variation phase or when no longer allowed, but never for a stall', () => {
  const squat = idsOf('squat', 'main')[0] as string;
  const history = makeHistory([{ number: 4, ids: [squat], source: 'coach' }]);
  const ids = (r: ReturnType<typeof cands>) => r.candidates['0:0']?.map((c) => c.id) ?? [];
  assert.ok(!ids(cands([['main', 'squat', 4]], history, { phase: 'variation' })).includes(squat));
  const stalled = cands([['main', 'squat', 4]], history, { stalled: [squat] });
  assert.deepEqual(ids(stalled), [squat], 'a stalled anchored main lift stays: the person adds load');
  assert.deepEqual(stalled.rotatedStalled, []);
  assert.deepEqual(stalled.keptStalled, [squat]);
  const entry = bank.find((e) => e.id === squat);
  const withoutEquipment = profile({ equipment: profile().equipment.filter((k) => !entry?.equipment.includes(k)) });
  assert.ok(!ids(cands([['main', 'squat', 4]], history, { profile: withoutEquipment })).includes(squat));
});

test('a stalled rotating exercise is rotated out, and at most three stalled exercises are rotated in one block', () => {
  const patterns = ['vertical-pull', 'horizontal-pull', 'knee-flexion', 'single-leg', 'hinge'];
  const slots = patterns.map((pattern) => ['accessory', pattern, 3] as const);
  const first = patterns.map((pattern) => pool(pattern, 'accessory').entries[0]?.id as string);
  const r = cands(slots as unknown as Parameters<typeof cands>[0], [], { stalled: first });
  const expected = [...first].sort().slice(0, 3);
  assert.deepEqual(r.rotatedStalled, expected);
  assert.equal(r.keptStalled.length, 2);
  for (const id of expected) assert.ok(!Object.values(r.candidates).some((list) => list.some((c) => c.id === id)), `${id} is gone`);
  const lone = cands([['accessory', 'vertical-pull', 3]], [], { stalled: [first[0] as string] });
  assert.deepEqual(lone.rotatedStalled, [first[0]]);
});

test('an injury added after the anchor was chosen drops the anchor', () => {
  const lumbar = pool('squat', 'main').entries.find((e) => e.contra.includes('lumbar-load'));
  assert.ok(lumbar, 'the bank has a main squat tagged lumbar-load');
  const history = makeHistory([{ number: 4, ids: [lumbar.id], source: 'coach' }]);
  const before = cands([['main', 'squat', 4]], history).candidates['0:0'];
  assert.deepEqual(
    before?.map((c) => [c.id, c.anchor]),
    [[lumbar.id, true]],
  );
  const after = cands([['main', 'squat', 4]], history, { profile: profile({ injuries: ['lower-back'] }) }).candidates['0:0'] ?? [];
  assert.ok(after.length > 0 && after.every((c) => c.id !== lumbar.id && !c.anchor));
});

test('a disliked anchored main lift is released: the slot gets its ranked list, where the lift comes last', () => {
  // A pool of two: the lift used in the newest block is re-admitted (fewer than three remain), so it is listed.
  const small = PROFILES.g as Profile;
  const all = idsOf('squat', 'main', small);
  assert.equal(all.length, 2, 'a squat pool of two');
  const squat = all[0] as string;
  const history = makeHistory([{ number: 4, ids: [squat], source: 'coach' }]);
  const preferences = new Map<string, Rating>([[squat, -1]]);
  const r = buildCandidates({ skeleton: oneDaySkeleton([['main', 'squat', 4]]), profile: small, bank, history, preferences, unanchor: new Set([squat]) });
  const list = (r.candidates['0:0'] ?? []).map((c) => c.id);
  assert.ok(list.length > 1 && (r.candidates['0:0'] ?? []).every((c) => !c.anchor), 'ranked, not anchored');
  assert.ok(list.includes(squat), 'precondition: the disliked lift is listed');
  assert.equal(list.at(-1), squat, 'the disliked lift is last');
  assert.deepEqual(r.releasedAnchors, [squat]);
  assert.deepEqual(cands([['main', 'squat', 4]], history, { profile: small }).releasedAnchors, [], 'without unanchor nothing is released');
});

test('a released anchor that is also stalled does not count as a rotated stall or against MAX_FORCED_ROTATIONS', () => {
  const squat = idsOf('squat', 'main')[0] as string;
  const patterns = ['vertical-pull', 'horizontal-pull', 'knee-flexion'];
  const others = patterns.map((p) => idsOf(p, 'accessory')[0] as string);
  const history = makeHistory([{ number: 4, ids: [squat, ...others], source: 'coach' }]);
  const r = buildCandidates({
    skeleton: oneDaySkeleton([['main', 'squat', 4], ...patterns.map((p): [Role, string, number] => ['accessory', p, 3])]),
    profile: profile(),
    bank,
    history,
    stalled: new Set([squat, ...others]),
    unanchor: new Set([squat]),
  });
  assert.equal(MAX_FORCED_ROTATIONS, 3);
  assert.deepEqual(r.rotatedStalled, [...others].sort(), 'the three others still rotate: the released lift took no place in the cap');
  assert.ok(!r.rotatedStalled.includes(squat), 'the stalled-lift reason never names it');
  assert.ok(r.keptStalled.includes(squat));
  assert.deepEqual(r.releasedAnchors, [squat]);
});

test('a legacy block never creates an anchor', () => {
  const squat = idsOf('squat', 'main')[0] as string;
  const history = makeHistory([{ number: 4, ids: [squat], source: 'legacy' }]);
  const list = cands([['main', 'squat', 4]], history).candidates['0:0'] ?? [];
  assert.ok(list.length > 1 && list.every((c) => !c.anchor));
});

test('rotating slots avoid the exercises used in the newest two blocks when the pool allows', () => {
  const pool6 = idsOf('lateral-delt', 'isolation');
  assert.ok(pool6.length >= 5);
  const history = makeHistory([
    { number: 6, ids: [pool6[0] as string] },
    { number: 5, ids: [pool6[1] as string] },
    { number: 4, ids: [pool6[2] as string] },
  ]);
  const list = cands([['isolation', 'lateral-delt', 3]], history).candidates['0:0'] ?? [];
  const ids = list.map((c) => c.id);
  assert.ok(!ids.includes(pool6[0] as string) && !ids.includes(pool6[1] as string));
  assert.ok(ids.includes(pool6[2] as string), 'older use is allowed');
  assert.ok(list.every((c) => c.novel));
});

test('a secondary lift may stay one extra block but never a third', () => {
  const home: Profile = { ...(PROFILES.b as Profile), equipment: ['dumbbells', 'adjustable_bench', 'floor_mat', 'chest_press_machine', 'pec_deck', 'cable_system'] };
  const all = idsOf('horizontal-push', 'secondary', home);
  assert.ok(all.length >= 4 && all.length <= 6, `pool of ${all.length} fits in one candidate list`);
  const [a, b] = [all[0] as string, all[1] as string];
  const history = makeHistory([
    { number: 6, ids: [a, b] },
    { number: 5, ids: [b] },
  ]);
  const ids = cands([['secondary', 'horizontal-push', 3]], history, { profile: home }).candidates['0:0']?.map((c) => c.id) ?? [];
  assert.ok(ids.includes(a), 'used one block: may stay');
  assert.ok(!ids.includes(b), 'used two blocks in a row: rotated out');
});

test('when fewer than three remain the least recently used are re-admitted, oldest use first', () => {
  const small = profile({ equipment: ['dumbbells', 'cable_system', 'lateral_raise_machine', 'cable_crossover'] });
  const all = idsOf('lateral-delt', 'isolation', small);
  assert.equal(all.length, 4, 'a pool of four');
  const [r0, r1] = [all[0] as string, all[1] as string];
  // r0 was used in block 6, r1 in block 5: both are in the newest two blocks, r1 less recently.
  const history = makeHistory([
    { number: 6, ids: [r0] },
    { number: 5, ids: [r1] },
  ]);
  const list = cands([['isolation', 'lateral-delt', 3]], history, { profile: small }).candidates['0:0'] ?? [];
  const ids = list.map((c) => c.id);
  assert.equal(ids.length, 3, 'two fresh ones plus one re-admitted');
  assert.ok(ids.includes(r1), 'the less recently used exercise comes back');
  assert.ok(!ids.includes(r0), 'the most recently used stays out');
  assert.equal(list.find((c) => c.id === r1)?.novel, false);
  assert.equal(ids.at(-1), r1, 'a re-admitted exercise ranks after the fresh ones');
});

test('ranking: never used, then oldest last use, then differing variation tags, then id', () => {
  const ids = idsOf('lateral-delt', 'isolation');
  const [x, z] = [ids[0] as string, ids[2] as string];
  const history = makeHistory([
    { number: 9, ids: ['other'] },
    { number: 8, ids: ['other'] },
    { number: 7, ids: [z] },
    { number: 3, ids: [x] },
  ]);
  const list = cands([['isolation', 'lateral-delt', 3]], history).candidates['0:0']?.map((c) => c.id) ?? [];
  const unused = ids.filter((id) => ![x, z].includes(id));
  assert.deepEqual(list.slice(0, unused.length), unused.slice(0, list.length).sort());
  assert.ok(list.indexOf(x) < list.indexOf(z), 'older last use ranks first');
});

test('ranking: among never-used exercises, more differing variation tags come first, then id', () => {
  const previous = 'lateral-raise-with-dumbbells';
  const history = makeHistory([{ number: 3, source: 'coach', ids: [previous] }]);
  const prev = bank.find((e) => e.id === previous);
  assert.ok(prev, 'fixture exercise exists');
  const list = cands([['isolation', 'lateral-delt', 3]], history).candidates['0:0']?.map((c) => c.id) ?? [];
  const others = idsOf('lateral-delt', 'isolation').filter((id) => id !== previous);
  const differing = (id: string) => (bank.find((e) => e.id === id)?.variation ?? []).filter((t) => !prev.variation.includes(t)).length;
  assert.ok(new Set(others.map(differing)).size > 1, 'the fixture has candidates with different amounts of difference');
  const expected = [...others].sort((a, b) => differing(b) - differing(a) || (a < b ? -1 : 1));
  assert.deepEqual(list, expected);
});

test('a slot whose pool is too small is reported as pool_starved and cannot rotate', () => {
  const home = PROFILES.b as Profile;
  const { entries } = pool('squat', 'main', home);
  assert.ok(entries.length >= 1 && entries.length <= 2, `a pool of ${entries.length}`);
  const skeleton = oneDaySkeleton([['main', 'squat', 4]]);
  const r = buildCandidates({ skeleton, profile: home, bank });
  assert.deepEqual(
    r.warnings.map((w) => [w.code, w.pattern, w.day]),
    [['pool_starved', 'squat', 0]],
  );
  assert.ok((r.candidates['0:0']?.length ?? 0) > 0);
  assert.deepEqual(noveltySlots(skeleton, r.candidates), []);
  const roomy = buildCandidates({ skeleton: oneDaySkeleton([['isolation', 'lateral-delt', 3]]), profile: profile(), bank });
  assert.deepEqual(roomy.warnings, []);
});

test('unfillable slots are listed and get no candidates', () => {
  const r = cands([['isolation', 'lateral-delt', 3]], [], { profile: profile({ equipment: ['floor_mat'] }) });
  assert.deepEqual(r.unfillable, [{ day: 0, slot: 0, pattern: 'lateral-delt', role: 'isolation' }]);
  assert.equal(r.candidates['0:0'], undefined);
});

test('ranking by rating: among never-used exercises liked come first and disliked last; unknown ids are neutral', () => {
  // A pool of four, under MAX_CANDIDATES: every exercise is listed, the disliked one included.
  const home = PROFILES.b as Profile;
  const ids = idsOf('lateral-delt', 'isolation', home);
  assert.ok(ids.length >= 4 && ids.length <= MAX_CANDIDATES, `a pool of ${ids.length} fits in one list`);
  const [disliked, neutral, liked] = [ids[0] as string, ids[1] as string, ids[ids.length - 1] as string];
  const preferences = new Map<string, Rating>([
    [disliked, -1],
    [neutral, 0],
    [liked, 1],
    ['not-in-the-bank', 1],
  ]);
  const r = buildCandidates({ skeleton: oneDaySkeleton([['isolation', 'lateral-delt', 3]]), profile: home, bank, preferences });
  const list = r.candidates['0:0']?.map((c) => c.id) ?? [];
  assert.equal(list[0], liked, 'liked first');
  assert.ok(list.includes(disliked), 'precondition: the disliked exercise is listed');
  assert.equal(list.at(-1), disliked, 'disliked after every other');
  const unrated = list.filter((id) => id !== liked && id !== disliked);
  assert.deepEqual(unrated, [...unrated].sort(), 'OK and unrated are one neutral group, by id');
  assert.ok(unrated.includes(neutral));
  const ctx = historyContext([], preferences);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const entry = (id: string) => bank.find((e) => e.id === id) as (typeof bank)[number];
  assert.equal(rankKey(entry(ids[2] as string), '0:0', ctx, byId)[1], 1, 'an exercise with no rating is neutral');
  assert.deepEqual(UNKNOWN_RANK, [1, 1, 0, 0], 'an id the bank does not know is used and neutral');
});

test('ranking by rating never beats novelty: a never-used neutral exercise ranks before a recently used liked one', () => {
  const ids = idsOf('lateral-delt', 'isolation');
  const [usedLiked, fresh] = [ids[0] as string, ids[1] as string];
  const history = makeHistory([{ number: 4, ids: [usedLiked] }]);
  const ctx = historyContext(history, new Map([[usedLiked, 1]]));
  const byId = new Map(bank.map((e) => [e.id, e]));
  const entry = (id: string) => bank.find((e) => e.id === id) as (typeof bank)[number];
  assert.ok(compareRank(rankKey(entry(fresh), '0:0', ctx, byId), rankKey(entry(usedLiked), '0:0', ctx, byId)) < 0);
  const disliked = historyContext(history, new Map([[usedLiked, -1]]));
  const likedCtx = historyContext(history, new Map([[usedLiked, 1]]));
  assert.ok(compareRank(rankKey(entry(usedLiked), '0:0', likedCtx, byId), rankKey(entry(usedLiked), '0:0', disliked, byId)) < 0, 'within the used group, liked before disliked');
});

test('with no history every slot is ranked by id', () => {
  const list = cands([['isolation', 'lateral-delt', 3]]).candidates['0:0']?.map((c) => c.id) ?? [];
  assert.deepEqual(list, [...list].sort());
});

test('stable mains: a beginner or returning lifter gets squat, hinge, horizontal press, row or pulldown mains, not dips, pull-ups or hip thrusts', () => {
  const gym = profile();
  const main = (pattern: string, stableMains: boolean) => slotPool({ slot: { pattern, role: 'main' }, profile: gym, bank, stableMains }).entries.map((e) => e.id);
  assert.ok(main('horizontal-push', false).includes('parallel-bar-dip'), 'the usual pool has the dip');
  assert.ok(!main('horizontal-push', true).includes('parallel-bar-dip') && main('horizontal-push', true).length > 0);
  assert.ok(main('hinge', false).includes('machine-hip-thrust'));
  assert.ok(!main('hinge', true).some((id) => id.includes('hip-thrust')) && main('hinge', true).includes('barbell-romanian-deadlift'));
  assert.ok(main('vertical-pull', false).includes('pull-up'));
  assert.deepEqual(main('vertical-pull', true), ['wide-grip-articulated-pulldown']);
  for (const e of ['squat', 'hinge', 'horizontal-push', 'horizontal-pull', 'vertical-pull'].flatMap((p) => main(p, true)).map((id) => bank.find((x) => x.id === id) as (typeof bank)[number])) {
    assert.ok(isStableMain(e), e.id);
    assert.equal(e.unilateral, false);
  }
  assert.ok(!bank.some((e) => e.pattern === 'vertical-push' && isStableMain(e)), 'an overhead press is never a stable main');
});

test('stable mains: with nothing that qualifies the old pool stays, and only main slots are filtered', () => {
  const bars = profile({ equipment: ['pullup_dip_station', 'floor_mat', 'no_equipment'] });
  const dips = slotPool({ slot: { pattern: 'horizontal-push', role: 'main' }, profile: bars, bank, stableMains: true }).entries.map((e) => e.id);
  assert.deepEqual(dips, ['parallel-bar-dip'], 'only a dip fits this person: kept, not dropped');
  const secondary = (stableMains: boolean) => slotPool({ slot: { pattern: 'horizontal-push', role: 'secondary' }, profile: profile(), bank, stableMains }).entries.map((e) => e.id);
  assert.deepEqual(secondary(true), secondary(false), 'a secondary slot is not filtered');
});

test('needsStableMains: a beginner, or an adjustment that says returning', () => {
  assert.equal(needsStableMains({ experience: 'beginner' }), true);
  assert.equal(needsStableMains({ experience: 'intermediate' }), false);
  assert.equal(needsStableMains({ experience: 'advanced' }, { returning: true }), true);
});

test('buildCandidates passes stable mains to the pool: a beginner main slot has no dip among its candidates', () => {
  const r = buildCandidates({ skeleton: oneDaySkeleton([['main', 'horizontal-push', 4]]), profile: profile(), bank, stableMains: true });
  assert.ok(!(r.candidates['0:0'] ?? []).some((c) => c.id === 'parallel-bar-dip') && (r.candidates['0:0'] ?? []).length > 0);
  const usual = buildCandidates({ skeleton: oneDaySkeleton([['main', 'horizontal-push', 4]]), profile: profile(), bank });
  assert.ok((usual.candidates['0:0'] ?? []).some((c) => c.id === 'parallel-bar-dip'));
});
