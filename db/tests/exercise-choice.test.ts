// Exercise choice: rate_exercise, exclude_exercise, include_exercise, swap_exercise and unswap_exercise.
// Every error code, the ownership check, one person at a time, and the swap timeline (ended, never
// deleted; at most one open per slot).

import assert from 'node:assert/strict';
import test from 'node:test';
import { asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { Row, ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
let blockA: number;

/** A schedule exercise as the coach writes it: slot indexes and up to three stored options. */
const ex = (id: string, day: number, slot: number, options: string[] = []) => ({
  id,
  name: id.replace(/-/g, ' '),
  day_index: day,
  slot_index: slot,
  swapOptions: options.map((o) => ({ id: o, name: o.replace(/-/g, ' '), day_index: day, slot_index: slot })),
});

const content = (blockId: number | null) => ({
  title: 'Workout 2',
  ...(blockId === null ? {} : { block_id: blockId }),
  days: [
    { title: 'Day 1', exercises: [ex('back-squat', 0, 0, ['goblet-squat', 'leg-press', 'bench-press']), ex('bench-press', 0, 1, ['push-up', 'machine-chest-press'])] },
    { title: 'Day 2', exercises: [ex('deadlift', 1, 0, ['hip-thrust']), ex('row', 1, 1, [])] },
  ],
});

const setSchedule = (who: string, c: unknown) =>
  db.query('insert into schedules (user_id, content) values ($1, $2) on conflict (user_id) do update set content = excluded.content', [who, JSON.stringify(c)]);

test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
  const b = await db.query("insert into blocks (user_id, number, phase, from_date, to_date, status) values ($1, 1, 'volume', 'a', 'b', 'archived') returning id::int as id", [ana]);
  await db.query("insert into block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets) values ($1, 0, 0, 'old-lunge', 'main', 'lunge', 3)", [b.rows[0]?.id]);
  await db.query('insert into schedule_history (user_id, content) values ($1, $2)', [
    ana,
    JSON.stringify({ title: 'Workout 1', days: [{ title: 'D', exercises: [{ id: 'old-lunge', name: 'Old Lunge' }] }] }),
  ]);
  const cur = await db.query("insert into blocks (user_id, number, phase, from_date, to_date, status) values ($1, 2, 'volume', 'a', 'b', 'active') returning id::int as id", [ana]);
  blockA = Number(cur.rows[0]?.id);
  await setSchedule(ana, content(blockA));
  await setSchedule(bia, content(9999));
});
test.after(() => db.close());

const rpc = (who: string, sql: string, params: unknown[] = []): Promise<Row> => asUser(db, who, async (c) => (await c.query(`select ${sql} as r`, params)).rows[0]?.r);
const rate = (who: string, id: unknown, rating: unknown, reasons: unknown = null, note: unknown = null) =>
  rpc(who, 'public.rate_exercise($1, $2, $3::jsonb, $4)', [id, rating, reasons === null ? null : JSON.stringify(reasons), note]);
const swap = (who: string, block: unknown, day: unknown, slot: unknown, id: unknown) => rpc(who, 'public.swap_exercise($1, $2, $3, $4)', [block, day, slot, id]);
const unswap = (who: string, block: unknown, day: unknown, slot: unknown) => rpc(who, 'public.unswap_exercise($1, $2, $3)', [block, day, slot]);
const count = async (table: string, where = 'true', params: unknown[] = []) => Number((await db.query(`select count(*) as n from ${table} where ${where}`, params)).rows[0]?.n);

// ---------------------------------------------------------------------------
// rate_exercise
// ---------------------------------------------------------------------------

test('a rating of a planned exercise, of a stored option, of an old block exercise is appended with its name and the current block', async () => {
  assert.deepEqual(await rate(ana, 'back-squat', 1), { ok: true, excluded: false });
  assert.deepEqual(await rate(ana, 'back-squat', 0, ['too_easy', 'unclear', 'too_easy'], '  felt fine  '), { ok: true, excluded: false });
  assert.deepEqual(await rate(ana, 'leg-press', -1, ['no_equipment']), { ok: true, excluded: false });
  assert.deepEqual(await rate(ana, 'old-lunge', -1), { ok: true, excluded: false });
  const rows = (await db.query('select exercise_id, exercise_name, block_id::int as block_id, rating, reasons, note from exercise_feedback where user_id = $1 order by id', [ana])).rows;
  assert.deepEqual(rows, [
    { exercise_id: 'back-squat', exercise_name: 'back squat', block_id: blockA, rating: 1, reasons: '[]', note: null },
    { exercise_id: 'back-squat', exercise_name: 'back squat', block_id: blockA, rating: 0, reasons: '["too_easy", "unclear"]', note: 'felt fine' },
    { exercise_id: 'leg-press', exercise_name: 'leg press', block_id: blockA, rating: -1, reasons: '["no_equipment"]', note: null },
    { exercise_id: 'old-lunge', exercise_name: 'Old Lunge', block_id: blockA, rating: -1, reasons: '[]', note: null },
  ]);
});

test('hurts also excludes the exercise (reason hurts), and an existing exclusion is kept as it is', async () => {
  assert.deepEqual(await rate(ana, 'deadlift', -1, ['hurts'], 'lower back'), { ok: true, excluded: true });
  assert.deepEqual((await db.query('select exercise_name, reason from exercise_exclusions where user_id = $1 and exercise_id = $2', [ana, 'deadlift'])).rows, [
    { exercise_name: 'deadlift', reason: 'hurts' },
  ]);
  assert.deepEqual(await rpc(ana, 'public.exclude_exercise($1)', ['row']), { ok: true });
  assert.deepEqual(await rate(ana, 'row', -1, ['hurts']), { ok: true, excluded: true });
  assert.equal((await db.query('select reason from exercise_exclusions where user_id = $1 and exercise_id = $2', [ana, 'row'])).rows[0]?.reason, 'asked');
  await rpc(ana, 'public.include_exercise($1)', ['row']);
  await rpc(ana, 'public.include_exercise($1)', ['deadlift']);
});

test('an excluded exercise that is no longer planned can still be rated (it is listed in Settings)', async () => {
  await db.query("insert into exercise_exclusions (user_id, exercise_id, exercise_name, reason) values ($1, 'gone-press', 'Gone Press', 'asked')", [ana]);
  assert.deepEqual(await rate(ana, 'gone-press', 1), { ok: true, excluded: true });
  assert.equal((await db.query("select exercise_name from exercise_feedback where user_id = $1 and exercise_id = 'gone-press'", [ana])).rows[0]?.exercise_name, 'Gone Press');
  await rpc(ana, 'public.include_exercise($1)', ['gone-press']);
});

test('a bad rating, an unknown reason, a long note or an id that is not theirs is refused and writes nothing', async () => {
  const before = await count('exercise_feedback');
  const cases: [unknown[], string][] = [
    [['back-squat', 2], 'invalid_rating'],
    [['back-squat', null], 'invalid_rating'],
    [['back-squat', 1, ['bored']], 'invalid_reasons'],
    [['back-squat', 1, [1]], 'invalid_reasons'],
    [['back-squat', 1, { hurts: true }], 'invalid_reasons'],
    [['back-squat', 1, null, 'x'.repeat(501)], 'note_too_long'],
    [['not-mine', 1], 'unknown_exercise'],
    [[null, 1], 'unknown_exercise'],
    [['', 1], 'unknown_exercise'],
  ];
  for (const [[id, rating, reasons, note], error] of cases) {
    assert.deepEqual(await rate(ana, id, rating, reasons ?? null, note ?? null), { ok: false, error }, `${String(id)} ${String(rating)} ${JSON.stringify(reasons)}`);
  }
  // hurts on a refused call excludes nothing
  assert.deepEqual(await rate(ana, 'not-mine', -1, ['hurts']), { ok: false, error: 'unknown_exercise' });
  assert.equal(await count('exercise_feedback'), before);
  assert.equal(await count('exercise_exclusions', 'exercise_id = $1', ['not-mine']), 0);
  // a 500-character note is fine
  assert.deepEqual(await rate(ana, 'back-squat', 1, null, 'y'.repeat(500)), { ok: true, excluded: false });
});

test("B cannot rate or exclude A's old block exercise (it is not one of B's)", async () => {
  assert.deepEqual(await rate(bia, 'old-lunge', 1), { ok: false, error: 'unknown_exercise' });
  assert.deepEqual(await rpc(bia, 'public.exclude_exercise($1)', ['old-lunge']), { ok: false, error: 'unknown_exercise' });
});

// ---------------------------------------------------------------------------
// exclude_exercise / include_exercise
// ---------------------------------------------------------------------------

test('exclude and include are idempotent and touch only the caller', async () => {
  assert.deepEqual(await rpc(bia, 'public.exclude_exercise($1)', ['bench-press']), { ok: true });
  assert.deepEqual(await rpc(ana, 'public.exclude_exercise($1)', ['bench-press']), { ok: true });
  assert.deepEqual(await rpc(ana, 'public.exclude_exercise($1)', ['bench-press']), { ok: true });
  assert.deepEqual((await db.query('select exercise_name, reason from exercise_exclusions where user_id = $1', [ana])).rows, [{ exercise_name: 'bench press', reason: 'asked' }]);
  assert.deepEqual(await rpc(ana, 'public.include_exercise($1)', ['bench-press']), { ok: true });
  assert.deepEqual(await rpc(ana, 'public.include_exercise($1)', ['bench-press']), { ok: true });
  assert.equal(await count('exercise_exclusions', 'user_id = $1', [ana]), 0);
  assert.equal(await count('exercise_exclusions', 'user_id = $1', [bia]), 1, "B's exclusion stays");
  assert.deepEqual(await rpc(ana, 'public.exclude_exercise($1)', ['not-mine']), { ok: false, error: 'unknown_exercise' });
  await rpc(bia, 'public.include_exercise($1)', ['bench-press']);
});

test('an exclusion of a stored option uses the option name', async () => {
  assert.deepEqual(await rpc(ana, 'public.exclude_exercise($1)', ['machine-chest-press']), { ok: true });
  assert.equal((await db.query("select exercise_name from exercise_exclusions where user_id = $1 and exercise_id = 'machine-chest-press'", [ana])).rows[0]?.exercise_name, 'machine chest press');
  await rpc(ana, 'public.include_exercise($1)', ['machine-chest-press']);
});

// ---------------------------------------------------------------------------
// swap_exercise / unswap_exercise
// ---------------------------------------------------------------------------

const openSwaps = async (who: string) =>
  (await db.query('select day_index, slot_index, from_exercise_id, to_exercise_id from schedule_swaps where user_id = $1 and ended_at is null order by day_index, slot_index', [who])).rows;

test('a swap to a stored option opens one swap; a second swap ends it and opens another; the same swap again writes nothing', async () => {
  const r = await swap(ana, blockA, 0, 0, 'goblet-squat');
  assert.deepEqual(r, { ok: true, swap: { block_id: blockA, day_index: 0, slot_index: 0, from_exercise_id: 'back-squat', to_exercise_id: 'goblet-squat' } });
  assert.deepEqual(await openSwaps(ana), [{ day_index: 0, slot_index: 0, from_exercise_id: 'back-squat', to_exercise_id: 'goblet-squat' }]);
  assert.equal((await swap(ana, blockA, 0, 0, 'leg-press')).ok, true);
  assert.deepEqual(await openSwaps(ana), [{ day_index: 0, slot_index: 0, from_exercise_id: 'back-squat', to_exercise_id: 'leg-press' }]);
  assert.equal(await count('schedule_swaps', 'user_id = $1', [ana]), 2, 'the first swap is ended, not deleted');
  assert.equal((await swap(ana, blockA, 0, 0, 'leg-press')).ok, true);
  assert.equal(await count('schedule_swaps', 'user_id = $1', [ana]), 2);
});

test('unswap ends the open swap and is harmless when none is open', async () => {
  assert.deepEqual(await unswap(ana, blockA, 0, 0), { ok: true, ended: true });
  assert.deepEqual(await openSwaps(ana), []);
  assert.deepEqual(await unswap(ana, blockA, 0, 0), { ok: true, ended: false });
  assert.equal(await count('schedule_swaps', 'user_id = $1 and ended_at is not null', [ana]), 2);
});

test('every refusal answers its code and writes nothing', async () => {
  const before = await count('schedule_swaps');
  const cases: [unknown[], string][] = [
    [[blockA + 1, 0, 0, 'goblet-squat'], 'stale_block'],
    [[null, 0, 0, 'goblet-squat'], 'stale_block'],
    [[blockA, 0, 9, 'goblet-squat'], 'no_slot'],
    [[blockA, 5, 0, 'goblet-squat'], 'no_slot'],
    [[blockA, null, 0, 'goblet-squat'], 'no_slot'],
    [[blockA, 1, 1, 'deadlift'], 'no_alternatives'],
    [[blockA, 0, 0, 'deadlift'], 'not_an_option'],
    [[blockA, 0, 0, 'back-squat'], 'not_an_option'],
    [[blockA, 0, 0, null], 'not_an_option'],
    // bench-press is an option of slot 0 and planned in slot 1 of the same day
    [[blockA, 0, 0, 'bench-press'], 'already_on_day'],
  ];
  for (const [[b, d, s, id], error] of cases) {
    assert.deepEqual(await swap(ana, b, d, s, id), { ok: false, error }, `${String(b)} ${String(d)} ${String(s)} ${String(id)}`);
  }
  assert.deepEqual(await unswap(ana, blockA + 1, 0, 0), { ok: false, error: 'stale_block' });
  assert.equal(await count('schedule_swaps'), before);
});

test('an excluded option is refused', async () => {
  await rpc(ana, 'public.exclude_exercise($1)', ['hip-thrust']);
  assert.deepEqual(await swap(ana, blockA, 1, 0, 'hip-thrust'), { ok: false, error: 'excluded' });
  await rpc(ana, 'public.include_exercise($1)', ['hip-thrust']);
  assert.equal((await swap(ana, blockA, 1, 0, 'hip-thrust')).ok, true);
  await unswap(ana, blockA, 1, 0);
});

test('an exercise swapped into another slot of the day counts as on that day; the slot freed by a swap does not', async () => {
  // Slot 1 of day 0 swaps bench-press for push-up; now bench-press is free for slot 0 and push-up is taken.
  await setSchedule(ana, {
    ...content(blockA),
    days: [{ title: 'Day 1', exercises: [ex('back-squat', 0, 0, ['push-up', 'bench-press']), ex('bench-press', 0, 1, ['push-up'])] }],
  });
  assert.equal((await swap(ana, blockA, 0, 1, 'push-up')).ok, true);
  assert.deepEqual(await swap(ana, blockA, 0, 0, 'push-up'), { ok: false, error: 'already_on_day' });
  assert.equal((await swap(ana, blockA, 0, 0, 'bench-press')).ok, true);
  // Undo of slot 1 would restore bench-press, which slot 0 now holds: refused, nothing ended.
  assert.deepEqual(await unswap(ana, blockA, 0, 1), { ok: false, error: 'already_on_day' });
  assert.equal((await openSwaps(ana)).length, 2);
  assert.deepEqual(await unswap(ana, blockA, 0, 0), { ok: true, ended: true });
  assert.deepEqual(await unswap(ana, blockA, 0, 1), { ok: true, ended: true });
  await setSchedule(ana, content(blockA));
});

test('undo is refused when another slot of the day holds the saved exercise as planned (A→Y, B→X, then undo A)', async () => {
  // Slot 0 plans x-press (option y-press); slot 1 plans z-press (option x-press).
  await setSchedule(ana, {
    ...content(blockA),
    days: [{ title: 'Day 1', exercises: [ex('x-press', 0, 0, ['y-press']), ex('z-press', 0, 1, ['x-press'])] }],
  });
  assert.equal((await swap(ana, blockA, 0, 0, 'y-press')).ok, true);
  assert.equal((await swap(ana, blockA, 0, 1, 'x-press')).ok, true);
  assert.deepEqual(await unswap(ana, blockA, 0, 0), { ok: false, error: 'already_on_day' });
  assert.deepEqual(
    (await openSwaps(ana)).map((w) => w.to_exercise_id),
    ['y-press', 'x-press'],
  );
  // Undo slot 1 first, then slot 0 is free to go back.
  assert.deepEqual(await unswap(ana, blockA, 0, 1), { ok: true, ended: true });
  assert.deepEqual(await unswap(ana, blockA, 0, 0), { ok: true, ended: true });
  assert.deepEqual(await openSwaps(ana), []);
  await setSchedule(ana, content(blockA));
});

test('a schedule with no block id, and no schedule at all, are refused', async () => {
  const carl = await person(db, 3);
  assert.deepEqual(await swap(carl, 1, 0, 0, 'goblet-squat'), { ok: false, error: 'no_schedule' });
  assert.deepEqual(await unswap(carl, 1, 0, 0), { ok: false, error: 'no_schedule' });
  await setSchedule(carl, content(null));
  assert.deepEqual(await swap(carl, 1, 0, 0, 'goblet-squat'), { ok: false, error: 'no_block' });
  assert.deepEqual(await unswap(carl, 1, 0, 0), { ok: false, error: 'no_block' });
  assert.equal(await count('schedule_swaps', 'user_id = $1', [carl]), 0);
});

test("B's swap uses B's block; A's id and block do nothing for B, and B's calls never touch A's rows", async () => {
  assert.deepEqual(await swap(bia, blockA, 0, 0, 'goblet-squat'), { ok: false, error: 'stale_block' });
  assert.equal((await swap(bia, 9999, 0, 0, 'goblet-squat')).ok, true);
  const aRows = await count('schedule_swaps', 'user_id = $1', [ana]);
  assert.deepEqual(await unswap(bia, 9999, 0, 0), { ok: true, ended: true });
  assert.equal(await count('schedule_swaps', 'user_id = $1', [ana]), aRows);
  assert.equal(await count('schedule_swaps', 'user_id = $1 and ended_at is null', [ana]), 0);
});

test('at most one open swap per person, block, day and slot, by the partial unique index', async () => {
  await db.query("insert into schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id) values ($1, 77, 0, 0, 'a', 'b')", [ana]);
  await assert.rejects(
    db.query("insert into schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id) values ($1, 77, 0, 0, 'a', 'c')", [ana]),
    /schedule_swaps_one_open/,
  );
  await db.query("insert into schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id, ended_at) values ($1, 77, 0, 0, 'a', 'c', 'x')", [ana]);
  await db.query('delete from schedule_swaps where block_id = 77');
});

// ---------------------------------------------------------------------------
// who may call
// ---------------------------------------------------------------------------

test('anon is refused; no subject, a person not on the list and a removed person get an error and write nothing', async () => {
  const calls = [
    "public.rate_exercise('back-squat', 1, null, null)",
    "public.exclude_exercise('back-squat')",
    "public.include_exercise('back-squat')",
    "public.swap_exercise(1, 0, 0, 'goblet-squat')",
    'public.unswap_exercise(1, 0, 0)',
  ];
  const removed = await person(db, 4, { removed: true });
  await setSchedule(removed, content(4444));
  const stranger = '00000000-0000-4000-8000-000000000999';
  const before = await Promise.all(['exercise_feedback', 'exercise_exclusions', 'schedule_swaps'].map((t) => count(t)));
  for (const call of calls) {
    await assert.rejects(
      asAnon(db, (c) => c.query(`select ${call}`)),
      /permission denied for function/,
      call,
    );
    assert.deepEqual((await asNobody(db, async (c) => (await c.query(`select ${call} as r`)).rows[0]?.r)) as Row, { ok: false, error: 'not_signed_in' }, call);
    assert.deepEqual(await rpc(stranger, call), { ok: false, error: 'not_enrolled' }, call);
    assert.deepEqual(await rpc(removed, call), { ok: false, error: 'not_enrolled' }, call);
  }
  assert.deepEqual(await Promise.all(['exercise_feedback', 'exercise_exclusions', 'schedule_swaps'].map((t) => count(t))), before);
});

test("the app reads only its own rows: A sees A's swaps, B sees B's, a removed person sees none", async () => {
  await swap(ana, blockA, 0, 0, 'goblet-squat');
  const a = (await asUser(db, ana, (c) => c.query('select user_id from schedule_swaps'))).rows;
  assert.ok(a.length > 0 && a.every((r) => r.user_id === ana));
  const removed = await person(db, 5, { removed: true });
  await db.query("insert into exercise_exclusions (user_id, exercise_id, exercise_name, reason) values ($1, 'x', 'X', 'asked')", [removed]);
  assert.equal((await asUser(db, removed, (c) => c.query('select * from exercise_exclusions'))).rowCount, 0);
  await unswap(ana, blockA, 0, 0);
});
