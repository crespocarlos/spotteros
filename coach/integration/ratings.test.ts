process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { loadBank } from '../bank.ts';
import { loadBlockHistory } from '../history/ledger.ts';
import { runBatch } from '../run/batch.ts';
import { buildForUser } from '../run/run.ts';
import { loadEquipmentLabels, planToSchedule } from '../run/schedule.ts';
import { slotPool } from '../select/candidates.ts';
import { makeDb } from '../test-db.ts';
import { PROFILE, personIdOf, seedPerson } from '../test-seed.ts';
import type { Profile } from '../types.ts';

// Ratings stored by the app (`exercise_feedback`) steer the next block: a disliked anchored main lift is not
// anchored again, a liked exercise is chosen where it is eligible, and the block says so.

const USER = '00000000-0000-4000-8000-0000000000e7';

test('a disliked anchored main is released and a liked exercise is chosen in the next block', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seedPerson(db, { name: 'rui', userId: USER, legacy: false });
  const first = await runBatch(db, { allExpired: false, personId: personIdOf('rui'), fallbackOnly: true, model: 'm', dryRun: false, today: '2026-12-01' });
  assert.equal(first.saved.length, 1);
  const [block1] = await loadBlockHistory(db, USER);
  // A main lift whose slot has another exercise to go to (with this equipment the squat has none: it would stay).
  const profile = { ...PROFILE, avoid_equipment: [], injuries: [] } as Profile;
  const main = block1?.exercises.find((e) => e.role === 'main' && slotPool({ slot: { pattern: e.pattern, role: 'main' }, profile, bank: loadBank() }).entries.length > 1);
  assert.ok(main, 'block 1 has a main lift with alternatives');
  const mainKey = `${main.dayIndex}:${main.slotIndex}`;

  // Without ratings the next block (an intensity block) keeps the main lift where it was: the anchor.
  const build = () => buildForUser(db, { personId: personIdOf('rui'), fallbackOnly: true, model: 'm' });
  const baseline = await build();
  assert.equal(baseline.phase, 'intensity');
  const at = (plan: typeof baseline.plan, key: string) => plan.slots.find((p) => `${p.day}:${p.slot}` === key)?.exerciseId;
  assert.equal(at(baseline.plan, mainKey), main.exerciseId, 'anchored without a rating');

  // A liked exercise: the best alternative of a non-main slot of the baseline, which it did not choose.
  const schedule = planToSchedule({
    skeleton: baseline.skeleton,
    plan: baseline.plan,
    bank: baseline.bank,
    equipmentLabels: loadEquipmentLabels(),
    fromDate: '2026-12-02',
    swap: baseline.swap,
    language: 'en',
  });
  const inBaseline = new Set(baseline.plan.slots.map((p) => p.exerciseId));
  const liked = schedule.days
    .flatMap((d) => d.exercises)
    .filter((e) => baseline.skeleton.days[e.day_index]?.slots.find((s) => s.slot === e.slot_index)?.role !== 'main')
    .flatMap((e) => e.swapOptions)
    .find((o) => !inBaseline.has(o.id) && !block1?.exercises.some((x) => x.exerciseId === o.id));
  assert.ok(liked, 'an eligible exercise to like');

  const rate = (id: string, name: string, rating: number) =>
    db.query('INSERT INTO exercise_feedback (user_id, exercise_id, exercise_name, rating, reasons) VALUES ($1, $2, $3, $4, $5)', [
      USER,
      id,
      name,
      rating,
      JSON.stringify(rating < 0 ? ['dont_like'] : []),
    ]);
  await rate(main.exerciseId, 'The main lift', -1);
  await rate(liked.id, liked.name, 1);

  const next = await build();
  assert.notEqual(at(next.plan, mainKey), main.exerciseId, 'the disliked main is not anchored again');
  assert.ok(
    next.plan.slots.some((p) => p.exerciseId === liked.id),
    `${liked.id} is chosen`,
  );
  assert.ok(!next.adjustments.forceRotate.includes(main.exerciseId), 'the stalled-lift reason does not name it');
  assert.ok(next.adjustments.ratings?.replaced.includes(main.exerciseId));
  assert.ok(next.adjustments.ratings?.added.includes(liked.id));
  const saved = planToSchedule({
    skeleton: next.skeleton,
    plan: next.plan,
    bank: next.bank,
    equipmentLabels: loadEquipmentLabels(),
    fromDate: '2026-12-02',
    adjustments: next.adjustments,
    swap: next.swap,
    language: 'en',
  });
  assert.match(saved.adaptations?.find((a) => a.code === 'ratings_used')?.text ?? '', /^Used your ratings: swapped out .+; brought in .+\.$/);
});
