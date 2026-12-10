process.env.CEBOLA_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { makeDb } from '../test-db.ts';
import { firstChoice, personIdOf, personOf, seedPerson } from '../test-seed.ts';
import { saveBlock } from './persist.ts';
import { buildForUser } from './run.ts';
import { loadEquipmentLabels, planToSchedule } from './schedule.ts';

const USER = '00000000-0000-4000-8000-0000000000c1';
const closers: (() => Promise<void>)[] = [];
after(async () => {
  await Promise.all(closers.map((c) => c()));
});
async function open() {
  const { db, close } = await makeDb();
  closers.push(close);
  return db;
}
const opts = { fallbackOnly: true, model: 'm' };

test('a person with a schedule but no blocks is refused with the backfill command, and nothing is written', async () => {
  const db = await open();
  await seedPerson(db, { name: 'ana', userId: USER, legacy: false, schedule: { toDate: '2026-11-30' } });
  await assert.rejects(
    buildForUser(db, { personId: personIdOf('ana'), ...opts }),
    new RegExp(`no imported blocks; run \`npm run backfill:blocks -- --user ${personOf('ana')} --dir <folder with their legacy history>\``),
  );
  assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM blocks')).rows[0]?.n), 0);
});

test('a person with only schedule_history and no blocks is refused too', async () => {
  const db = await open();
  await seedPerson(db, { name: 'ana', userId: USER, legacy: false });
  await db.query("INSERT INTO schedule_history (user_id, content) VALUES ($1, '{}')", [USER]);
  await assert.rejects(buildForUser(db, { personId: personIdOf('ana'), ...opts }), new RegExp(`backfill:blocks -- --user ${personOf('ana')}`));
});

test('a brand-new person (no schedule, history or blocks) gets block 1', async () => {
  const db = await open();
  await seedPerson(db, { name: 'new', userId: USER, legacy: false });
  const built = await buildForUser(db, { personId: personIdOf('new'), ...opts });
  assert.equal(built.blockNumber, 1);
  assert.equal(built.skeleton.blockNumber, 1);
});

test('with imported history the next number follows the highest, and the phase moves on', async () => {
  const db = await open();
  await seedPerson(db, { name: 'ana', userId: USER, schedule: { toDate: '2026-11-30' } });
  await db.query("INSERT INTO session_notes (user_id, text, created_at) VALUES ($1, 'a', '2026-11-01'), ($1, 'b', '2026-11-02')", [USER]);
  await db.query("INSERT INTO session_notes (user_id, text, created_at, consumed_at) VALUES ($1, 'old', '2026-10-01', '2026-10-02')", [USER]);
  const built = await buildForUser(db, { personId: personIdOf('ana'), ...opts });
  assert.equal(built.blockNumber, 23);
  assert.equal(built.phase, 'intensity');
  assert.equal(built.mode, 'fallback-only');
  assert.equal(built.result.model, null);
  assert.equal(built.result.fallbackUsed, true);
  assert.deepEqual(built.noteIds, [], 'a plan chosen without a model consumes no notes');
  assert.equal(
    built.plan.slots.length,
    built.skeleton.days.reduce((n, d) => n + d.slots.length, 0),
  );
});

test('a model run uses the injected client and reports the audit fields', async () => {
  const db = await open();
  await seedPerson(db, { name: 'ana', userId: USER });
  await db.query("INSERT INTO session_notes (user_id, text, created_at) VALUES ($1, 'a', '2026-11-01'), ($1, '   ', '2026-11-02'), ($1, 'b', '2026-11-03')", [USER]);
  await db.query("INSERT INTO session_notes (user_id, text, created_at, consumed_at) VALUES ($1, 'old', '2026-10-01', '2026-10-02')", [USER]);
  const { client, calls } = firstChoice();
  const built = await buildForUser(db, { personId: personIdOf('ana'), fallbackOnly: false, model: 'stub-model', client });
  const shown = (await db.query('SELECT text FROM session_notes WHERE id = ANY($1::bigint[]) ORDER BY id', [built.noteIds])).rows.map((r) => r.text);
  assert.deepEqual(shown, ['a', 'b'], 'the pending, non-blank notes the model was shown; not the consumed one, not the blank one');
  assert.equal(built.mode, 'model');
  assert.ok(calls.length >= 1);
  assert.equal(built.result.model, 'stub-model');
  assert.match(String(built.result.inputHash), /^[0-9a-f]{64}$/);
  assert.equal(built.plan.note, 'A note.');
  assert.ok(Object.values(built.plan.briefs ?? {}).every((b) => b === 'Heavy lift first.'));
});

test('a model run shows the exercise feedback since the last block, escaped, in its own block', async () => {
  const db = await open();
  await seedPerson(db, { name: 'new', userId: USER, legacy: false });
  await db.query(
    "INSERT INTO exercise_feedback (user_id, exercise_id, exercise_name, rating, reasons, note) VALUES ($1, 'goblet-squat', 'Goblet squat', -1, '[\"hurts\"]', '<b>knee</b> hurts'), ($1, 'row', 'Row', 1, '[]', null)",
    [USER],
  );
  const { client, calls } = firstChoice();
  await buildForUser(db, { personId: personIdOf('new'), fallbackOnly: false, model: 'stub-model', client });
  const first = calls[0]?.messages[0];
  const message = JSON.parse(typeof first?.content === 'string' ? first.content : '{}') as { exercise_feedback?: string };
  assert.equal(
    message.exercise_feedback,
    '<exercise_feedback>\n- Goblet squat (goblet-squat): disliked it; reasons: hurts; note: &lt;b&gt;knee&lt;/b&gt; hurts\n</exercise_feedback>',
    'the plain rating without a note is left out',
  );
});

test('an excluded anchored main lift is replaced, never offered as a swap, and the block says why', async () => {
  const db = await open();
  await seedPerson(db, { name: 'new', userId: USER, legacy: false });
  const first = await buildForUser(db, { personId: personIdOf('new'), ...opts });
  const firstSchedule = planToSchedule({ skeleton: first.skeleton, plan: first.plan, bank: first.bank, equipmentLabels: loadEquipmentLabels(), fromDate: '2026-11-01', swap: first.swap });
  await saveBlock(db, { userId: USER, skeleton: first.skeleton, plan: first.plan, schedule: firstSchedule, result: first.result });
  // The main lift of the first day, which the next (intensity) block would anchor.
  const mainSlot = first.skeleton.days[0]?.slots.find((s) => s.role === 'main' && s.rotation === 'anchor');
  assert.ok(mainSlot, 'the first day has an anchored main slot');
  const anchored = first.plan.slots.find((p) => p.day === 0 && p.slot === mainSlot.slot)?.exerciseId;
  assert.ok(anchored);

  const kept = await buildForUser(db, { personId: personIdOf('new'), ...opts });
  assert.equal(kept.plan.slots.find((p) => p.day === 0 && p.slot === mainSlot.slot)?.exerciseId, anchored, 'without an exclusion the main lift stays');

  await db.query("INSERT INTO exercise_exclusions (user_id, exercise_id, exercise_name, reason) VALUES ($1, $2, 'X', 'asked')", [USER, anchored]);
  const built = await buildForUser(db, { personId: personIdOf('new'), ...opts });
  assert.ok(!built.plan.slots.some((p) => p.exerciseId === anchored), 'the excluded lift is in no slot');
  assert.ok(built.swap.dropCandidates.has(anchored));
  assert.deepEqual(built.adjustments.excluded, [anchored]);
  const schedule = planToSchedule({
    skeleton: built.skeleton,
    plan: built.plan,
    bank: built.bank,
    equipmentLabels: loadEquipmentLabels(),
    fromDate: '2026-11-29',
    adjustments: built.adjustments,
    swap: built.swap,
  });
  const offered = schedule.days.flatMap((d) => d.exercises.flatMap((e) => e.swapOptions.map((o) => o.id)));
  assert.ok(offered.length > 0);
  assert.ok(!offered.includes(anchored), 'never a swap option');
  const name = built.bank.find((e) => e.id === anchored)?.name;
  assert.ok(schedule.adaptations?.some((a) => a.code === 'excluded_exercises' && a.text === `Left out because you asked: ${name}.`));
});

test('no client and no key, or an unknown person, are errors', async () => {
  const db = await open();
  await seedPerson(db, { name: 'ana', userId: USER });
  await assert.rejects(buildForUser(db, { personId: personIdOf('ana'), fallbackOnly: false, model: 'm', env: {} }), /COACH_API_KEY is required/);
  await assert.rejects(buildForUser(db, { personId: personIdOf('nobody'), ...opts }), /no one matches that reference/);
  await db.query("INSERT INTO allowed_users (id, name, email, enrolled_at) VALUES ($1, 'W', 'w@example.com', '2026-11-01')", [personIdOf('waiting')]);
  await assert.rejects(buildForUser(db, { personId: personIdOf('waiting'), ...opts }), new RegExp(`"${personOf('waiting')}" has not signed in yet`));
});
