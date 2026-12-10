process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { asUser } from '../../db/testing/auth-stub.ts';
import type { Schedule as AppSchedule } from '../../frontend/src/types.ts';
import { applySwaps } from '../../frontend/src/utils/applySwaps.ts';
import { loadBank } from '../bank.ts';
import { loadSwaps } from '../history/choices.ts';
import { loadBlockHistory } from '../history/ledger.ts';
import { runBatch } from '../run/batch.ts';
import { enrichForUser } from '../run/enrich.ts';
import type { Schedule } from '../run/schedule.ts';
import { loadEquipmentLabels } from '../run/schedule.ts';
import { makeDb } from '../test-db.ts';
import { LEGACY_PROFILE, legacySchedule, personIdOf, personOf, seedPerson } from '../test-seed.ts';

// One slot, three readers. The app writes a swap through `swap_exercise` as the signed-in person and
// merges it on read with `applySwaps`; the coach reads the timeline with its loaders; all of them must name the same slot by `day_index` and
// `slot_index`, never by the position of the exercise in the arrays.

const USER = '00000000-0000-4000-8000-0000000000e1';
const LEGACY_USER = '00000000-0000-4000-8000-0000000000e2';

test('an enriched legacy schedule: swap_exercise accepts a swap, and the app and the coach see it on the same slot', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seedPerson(db, { name: 'owner', userId: LEGACY_USER, profile: LEGACY_PROFILE });
  const legacy = legacySchedule();
  await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, $2, $3, $4)', [LEGACY_USER, JSON.stringify(legacy), legacy.from_date, legacy.to_date]);

  // Before enrichment the server has no block to swap in.
  const before = await asUser(db, LEGACY_USER, async (c) => (await c.query('SELECT public.swap_exercise(1, 0, 1, $1) AS r', ['flat-dumbbell-bench-press'])).rows[0]?.r);
  assert.deepEqual(before, { ok: false, error: 'no_block' });

  const outcome = await enrichForUser(db, { userId: LEGACY_USER, person: personOf('owner'), equipmentLabels: loadEquipmentLabels(), bank: loadBank() });
  assert.equal(outcome.status, 'enriched');
  const read = await asUser(db, LEGACY_USER, (c) => c.query('SELECT content FROM schedules'));
  const schedule = JSON.parse(String(read.rows[0]?.content)) as Schedule;
  const blockId = Number(schedule.block_id);
  const slot = schedule.days[0]?.exercises.find((e, i) => i > 0 && e.swapOptions.length > 0);
  const option = slot?.swapOptions[0];
  assert.ok(slot && option);

  const answer = await asUser(db, LEGACY_USER, async (c) => (await c.query('SELECT public.swap_exercise($1, $2, $3, $4) AS r', [blockId, slot.day_index, slot.slot_index, option.id])).rows[0]?.r);
  assert.deepEqual(answer, {
    ok: true,
    swap: { block_id: blockId, day_index: slot.day_index, slot_index: slot.slot_index, from_exercise_id: slot.id, to_exercise_id: option.id },
  });

  const appView = applySwaps(JSON.parse(String(read.rows[0]?.content)) as AppSchedule, [{ day_index: slot.day_index, slot_index: slot.slot_index, to_exercise_id: option.id }]);
  const merged = appView.days.flatMap((d) => d.exercises).find((e) => e.day_index === slot.day_index && e.slot_index === slot.slot_index);
  assert.equal(merged?.id, option.id);
  assert.deepEqual(merged?.swappedFrom, { id: slot.id, name: slot.name });

  const [block] = await loadBlockHistory(db, LEGACY_USER);
  assert.equal(block?.id, blockId);
  assert.equal(block?.exercises.find((e) => e.dayIndex === slot.day_index && e.slotIndex === slot.slot_index)?.exerciseId, option.id, 'the coach sees the replacement in that slot');
});

test('a swap written by the app lands on the same slot for the coach', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seedPerson(db, { name: 'ana', userId: USER, legacy: false });
  const summary = await runBatch(db, { allExpired: false, personId: personIdOf('ana'), fallbackOnly: true, model: 'm', dryRun: false, today: '2026-12-01' });
  assert.equal(summary.saved.length, 1);

  const read = await asUser(db, USER, (c) => c.query('SELECT content FROM schedules'));
  const schedule = JSON.parse(String(read.rows[0]?.content)) as Schedule;
  const blockId = schedule.block_id;
  assert.equal(typeof blockId, 'number');

  // A slot that is not the first of its day and has an option, so a position-based reader would miss it.
  const day = schedule.days.find((d) => d.exercises.some((e, i) => i > 0 && e.swapOptions.length > 0));
  const slot = day?.exercises.find((e, i) => i > 0 && e.swapOptions.length > 0);
  const option = slot?.swapOptions[0];
  assert.ok(slot && option);

  const answer = await asUser(db, USER, async (c) => (await c.query('SELECT public.swap_exercise($1, $2, $3, $4) AS r', [blockId, slot.day_index, slot.slot_index, option.id])).rows[0]?.r);
  assert.deepEqual(answer, {
    ok: true,
    swap: { block_id: blockId, day_index: slot.day_index, slot_index: slot.slot_index, from_exercise_id: slot.id, to_exercise_id: option.id },
  });

  // What the app reads back under RLS: the open swap of the block.
  const open = await asUser(db, USER, (c) => c.query('SELECT day_index, slot_index, from_exercise_id, to_exercise_id FROM schedule_swaps WHERE block_id = $1 AND ended_at IS NULL', [blockId]));
  assert.deepEqual(open.rows, [{ day_index: slot.day_index, slot_index: slot.slot_index, from_exercise_id: slot.id, to_exercise_id: option.id }]);

  // The app's merge (frontend/src/utils/applySwaps.ts, what data.ts runs on read) puts the option in that slot and nowhere else.
  const appView = applySwaps(
    JSON.parse(String(read.rows[0]?.content)) as AppSchedule,
    open.rows.map((r) => ({ day_index: Number(r.day_index), slot_index: Number(r.slot_index), to_exercise_id: String(r.to_exercise_id) })),
  );
  const appSlots = appView.days.flatMap((d) => d.exercises);
  const merged = appSlots.find((e) => e.day_index === slot.day_index && e.slot_index === slot.slot_index);
  assert.equal(merged?.id, option.id);
  assert.deepEqual(merged?.swappedFrom, { id: slot.id, name: slot.name });
  assert.equal(appSlots.filter((e) => e.swappedFrom).length, 1, 'only that slot is swapped');

  // The coach's swap loader and its history loader agree on the slot.
  const swaps = await loadSwaps(db, USER, [Number(blockId)]);
  assert.deepEqual(
    swaps.map((w) => [w.dayIndex, w.slotIndex, w.fromExerciseId, w.toExerciseId, w.endedAt]),
    [[slot.day_index, slot.slot_index, slot.id, option.id, null]],
  );
  const [block] = await loadBlockHistory(db, USER);
  assert.equal(block?.id, blockId);
  const planned = block?.exercises.find((e) => e.dayIndex === slot.day_index && e.slotIndex === slot.slot_index);
  assert.equal(planned?.exerciseId, option.id, 'the coach sees the replacement in the swapped slot at the block end');
  assert.ok(
    block?.alsoPlanned?.some((e) => e.dayIndex === slot.day_index && e.slotIndex === slot.slot_index && e.exerciseId === slot.id),
    'and still counts the saved exercise as planned',
  );
  const others = block?.exercises.filter((e) => !(e.dayIndex === slot.day_index && e.slotIndex === slot.slot_index)) ?? [];
  for (const e of others) {
    const saved = schedule.days.flatMap((d) => d.exercises).find((x) => x.day_index === e.dayIndex && x.slot_index === e.slotIndex);
    assert.equal(e.exerciseId, saved?.id, `slot ${e.dayIndex}:${e.slotIndex} is unchanged`);
  }
});
