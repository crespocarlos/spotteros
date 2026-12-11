process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { parseSchedule } from '../../frontend/src/utils/scheduleGuard.ts';
import { loadBank } from '../bank.ts';
import { must, PROFILES, runPipeline } from '../fixtures.ts';
import { readBlock } from '../history/facts.ts';
import { enrichForUser } from '../run/enrich.ts';
import { saveBlock } from '../run/persist.ts';
import { loadEquipmentLabels, planToSchedule } from '../run/schedule.ts';
import { makeDb } from '../test-db.ts';
import { LEGACY_PROFILE, legacySchedule, personOf, seedPerson } from '../test-seed.ts';

// The block the coach writes and the guard the app reads it with are written in two packages. This
// test builds a block the way the coach does, stores it, and reads it back with both readers, so a
// change to either side that the other does not follow fails here and not in someone's app.

const USER = '00000000-0000-4000-8000-0000000000c1';
const LEGACY_USER = '00000000-0000-4000-8000-0000000000c2';

test('a saved block passes the app guard with no repair, and the coach reads its planned ids back', async () => {
  const { db, close } = await makeDb();
  after(close);
  await db.query("INSERT INTO allowed_users (name, email, user_id) VALUES ('T', 'a@example.com', $1)", [USER]);
  await db.query('INSERT INTO preferences (user_id, onboarding_complete) VALUES ($1, 1)', [USER]);

  const run = runPipeline({ profile: must(PROFILES.a, 'fixture profile a'), blockNumber: 9, phase: 'volume' });
  const plan = { ...run.result.plan, briefs: Object.fromEntries(run.skeleton.days.map((d) => [d.index, 'A brief.'])), note: 'A note.' };
  const schedule = planToSchedule({
    skeleton: run.skeleton,
    plan,
    bank: loadBank(),
    equipmentLabels: loadEquipmentLabels(),
    fromDate: '2026-12-01',
    adjustments: { dropCandidates: [], forceRotate: [], earlyDeload: true },
    swap: { profile: must(PROFILES.a, 'fixture profile a'), history: [], dropCandidates: new Set(), stableMains: false },
    language: 'en',
  });
  await saveBlock(db, { userId: USER, skeleton: run.skeleton, plan, schedule, result: { model: null, promptVersion: null, inputHash: null } });

  const stored = (await db.query('SELECT content FROM schedules WHERE user_id = $1', [USER])).rows[0]?.content;
  const raw: unknown = JSON.parse(String(stored));
  const warn = mock.method(console, 'warn', () => {});
  try {
    const parsed = parseSchedule(raw);
    assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.message);
    assert.equal(warn.mock.callCount(), 0, 'nothing needed repairing');
    if (parsed.ok) assert.deepEqual(parsed.schedule, raw, 'the guard returns the block as stored');
  } finally {
    warn.mock.restore();
  }

  const block = readBlock(stored);
  assert.ok(block, 'the coach reads the stored block');
  assert.equal(block.blockId, (raw as { block_id: number }).block_id);
  for (const day of run.skeleton.days) {
    const ids: string[] = block.planned.get(day.title) ?? [];
    assert.equal(ids.length, day.slots.length, `${day.title}: every planned exercise has an id`);
    assert.ok(ids.every((id) => id !== ''));
  }
  const s = raw as {
    block_id: number;
    deload_weeks?: number[];
    days: { exercises: { id: string; secondary_muscles?: string[]; day_index: number; slot_index: number; swapOptions: { day_index: number; slot_index: number }[] }[] }[];
  };
  assert.ok(Array.isArray(s.days[0]?.exercises[0]?.secondary_muscles));
  // Every exercise carries the indexes of its block_exercises row, and so does every stored alternative.
  const rows = (await db.query('SELECT day_index, slot_index, exercise_id FROM block_exercises WHERE block_id = $1 ORDER BY day_index, slot_index', [s.block_id])).rows;
  const fromSchedule = s.days.flatMap((d) => d.exercises.map((e) => ({ day_index: e.day_index, slot_index: e.slot_index, exercise_id: e.id })));
  assert.deepEqual(fromSchedule, rows);
  assert.ok(s.days.some((d) => d.exercises.some((e) => e.swapOptions.length > 0)));
  for (const e of s.days.flatMap((d) => d.exercises)) {
    assert.ok(e.swapOptions.every((o) => o.day_index === e.day_index && o.slot_index === e.slot_index));
  }
  assert.ok(s.deload_weeks === undefined || s.deload_weeks.every(Number.isInteger));
});

test('an enriched legacy schedule passes the app guard with no repair, and the coach reads its slots back as its block_exercises', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seedPerson(db, { name: 'owner', userId: LEGACY_USER, profile: LEGACY_PROFILE });
  const legacy = legacySchedule();
  await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, $2, $3, $4)', [LEGACY_USER, JSON.stringify(legacy), legacy.from_date, legacy.to_date]);
  const outcome = await enrichForUser(db, { userId: LEGACY_USER, person: personOf('owner'), equipmentLabels: loadEquipmentLabels(), bank: loadBank() });
  assert.equal(outcome.status, 'enriched');

  const stored = (await db.query('SELECT content FROM schedules WHERE user_id = $1', [LEGACY_USER])).rows[0]?.content;
  const raw: unknown = JSON.parse(String(stored));
  const warn = mock.method(console, 'warn', () => {});
  try {
    const parsed = parseSchedule(raw);
    assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.message);
    assert.equal(warn.mock.callCount(), 0, 'nothing needed repairing');
    if (parsed.ok) assert.deepEqual(parsed.schedule, raw, 'the guard returns the block as stored');
  } finally {
    warn.mock.restore();
  }
  const block = readBlock(stored);
  assert.ok(block);
  const rows = (await db.query('SELECT day_index, slot_index, exercise_id FROM block_exercises WHERE block_id = $1 ORDER BY day_index, slot_index', [block.blockId])).rows;
  const s = raw as { days: { exercises: { id: string; day_index: number; slot_index: number }[] }[] };
  assert.deepEqual(
    s.days.flatMap((d) => d.exercises.map((e) => ({ day_index: e.day_index, slot_index: e.slot_index, exercise_id: e.id }))),
    rows,
  );
});
