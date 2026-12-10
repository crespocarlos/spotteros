import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adapt } from '../plan/adapt.ts';
import { makeDb } from '../test-db.ts';
import type { Db } from '../types.ts';
import { loadFacts } from './facts.ts';
import type { ExerciseSession, SetHistory } from './sets.ts';
import { isBuildSession, lastTimeFor, lastTimeLine, loadSetHistory, stalledExercises, topScore } from './sets.ts';

const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';
const NOW = new Date('2026-11-25T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();

type S = [weight: number, reps: number | null, seconds?: number | null, rpe?: number | null];

/** Real bank ids (a key the bank does not know is ignored). */
const BENCH = 'close-grip-barbell-bench-press';
const DIP = 'assisted-dip';

/** A block row that starts on `from`; returns its id. */
async function makeBlock(db: Db, user: string, number: number, from: string): Promise<number> {
  const r = await db.query(
    "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, $2, 'volume', $3, $3, 'archived', 'coach', $3) RETURNING id::int AS id",
    [user, number, from],
  );
  return Number(r.rows[0]?.id);
}

/** One session with the sets of one exercise (against block `blockId` when given); returns the session id. */
async function logSession(db: Db, user: string, loggedAt: string, key: string, sets: S[], blockId: number | null = null): Promise<number> {
  const r = await db.query("INSERT INTO sessions (workout, day, duration_seconds, logged_at, user_id, block_id) VALUES ('Workout 1', 'Day', 3000, $1, $2, $3) RETURNING id::int AS id", [
    loggedAt,
    user,
    blockId,
  ]);
  const id = Number(r.rows[0]?.id);
  let i = 1;
  for (const [weight, reps, seconds = null, rpe = null] of sets) {
    await db.query('INSERT INTO session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps, seconds, rpe) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
      user,
      id,
      key,
      i++,
      weight,
      reps,
      seconds,
      rpe,
    ]);
  }
  return id;
}

const session = (sets: S[], id = 1, extra: Partial<ExerciseSession> = {}): ExerciseSession => ({
  sessionId: id,
  loggedAt: '',
  blockId: null,
  blockFrom: null,
  ...extra,
  sets: sets.map(([weightKg, reps, seconds = null, rpe = null]) => ({ weightKg, reps, seconds, rpe })),
});

test('the last three sessions of each exercise come back newest first, with their sets in order', async () => {
  const { db, close } = await makeDb();
  try {
    for (const [d, w] of [
      [20, 50],
      [13, 55],
      [6, 60],
      [1, 62.5],
    ] as const) {
      await logSession(db, U1, daysAgo(d), 'bench', [
        [w, 8],
        [w, 7],
      ]);
    }
    await logSession(db, U1, daysAgo(2), 'row', [[40, 10]]);
    const h = await loadSetHistory(db, U1, { sessions: 3 });
    assert.deepEqual(
      h.bench?.map((s) => s.sets[0]?.weightKg),
      [62.5, 60, 55],
    );
    assert.deepEqual(
      h.bench?.[0]?.sets.map((s) => s.reps),
      [8, 7],
    );
    assert.equal(h.row?.length, 1);
    assert.deepEqual(Object.keys(h).sort(), ['bench', 'row']);
  } finally {
    await close();
  }
});

test("another person's sets are never read", async () => {
  const { db, close } = await makeDb();
  try {
    await logSession(db, U2, daysAgo(1), 'bench', [[100, 5]]);
    assert.deepEqual(await loadSetHistory(db, U1), {});
  } finally {
    await close();
  }
});

test('topScore: estimated max for loaded sets, reps for bodyweight, seconds for a hold', () => {
  assert.ok(topScore(session([[60, 8]]).sets) > topScore(session([[60, 5]]).sets));
  assert.ok(topScore(session([[65, 5]]).sets) > topScore(session([[60, 5]]).sets));
  assert.equal(topScore(session([[0, 12]]).sets), 12);
  assert.equal(topScore(session([[0, null, 40]]).sets), 40);
  assert.equal(topScore([]), 0);
});

/** A block that started on 2026-10-19: week 1 is Oct 19 to 25, week 2 to Nov 1, week 3 to Nov 8, week 4 (deload) to Nov 15. */
const BLOCK_FROM = '2026-10-19';
const at = (day: string, sets: S[], id: number, extra: Partial<ExerciseSession> = {}) => session(sets, id, { loggedAt: `${day}T10:00:00.000Z`, blockId: 7, blockFrom: BLOCK_FROM, ...extra });
const hist = (list: ExerciseSession[]): SetHistory => ({ x: list });
const W1 = '2026-10-20';
const W2 = '2026-10-27';
const W3 = '2026-11-03';
const W3B = '2026-11-05';
const W4 = '2026-11-10';
const W4B = '2026-11-12';

test('stalled: two non-improving build sessions in a row after at least four, not one repeat', () => {
  const opts = { now: NOW };
  assert.deepEqual(stalledExercises(hist([at(W1, [[60, 8]], 1), at(W2, [[60, 8]], 2), at(W3, [[60, 8]], 3), at(W3B, [[60, 8]], 4)]), opts), ['x'], 'the same four times');
  assert.deepEqual(stalledExercises(hist([at(W1, [[60, 8]], 1), at(W2, [[62.5, 8]], 2), at(W3, [[60, 8]], 3), at(W3B, [[57.5, 8]], 4)]), opts), ['x'], 'flat then lower');
  assert.deepEqual(stalledExercises(hist([at(W1, [[57.5, 8]], 1), at(W2, [[60, 8]], 2), at(W3, [[62.5, 8]], 3), at(W3B, [[62.5, 8]], 4)]), opts), [], 'one repeat after progress');
  assert.deepEqual(stalledExercises(hist([at(W1, [[60, 8]], 1), at(W2, [[60, 8]], 2), at(W3, [[60, 9]], 3), at(W3B, [[60, 8]], 4)]), opts), [], 'one more rep in the middle');
  assert.deepEqual(stalledExercises(hist([at(W2, [[60, 8]], 2), at(W3, [[60, 8]], 3), at(W3B, [[60, 8]], 4)]), opts), [], 'three sessions say nothing');
  assert.deepEqual(
    stalledExercises({ y: [at(W1, [[0, null, 30]], 1), at(W2, [[0, null, 30]], 2), at(W3, [[0, null, 30]], 3), at(W3B, [[0, null, 30]], 4)] }, opts),
    ['y'],
    'a hold that did not get longer',
  );
});

test('stalled: a lighter session in a deload week is not a stall; the build weeks decide', () => {
  const build = [at(W1, [[60, 8]], 1), at(W2, [[62.5, 8]], 2), at(W3, [[65, 8]], 3), at(W3B, [[67.5, 8]], 4)];
  const deload = [at(W4, [[40, 8]], 5), at(W4B, [[40, 8]], 6)];
  assert.deepEqual(stalledExercises(hist([...build, ...deload]), { now: NOW }), [], 'the deload week is left out');
  const asBuild = [...build, ...deload].map((s) => ({ ...s, blockFrom: null, blockId: null }));
  assert.deepEqual(stalledExercises(hist(asBuild), { now: NOW }), [], 'sessions that cannot be placed in a block are left out too');
  // The stored schedule says weeks 3 and 4 are lighter (an early deload): the week 3 pair is not counted.
  const current = { blockId: 7, fromDate: BLOCK_FROM, deloadWeeks: [3, 4] };
  const flatThenLight = [at(W1, [[60, 8]], 1), at(W2, [[62.5, 8]], 2), at(W3, [[50, 8]], 3), at(W3B, [[50, 8]], 4), at(W4, [[50, 8]], 5)];
  assert.deepEqual(stalledExercises(hist(flatThenLight), { now: NOW }), ['x'], 'week 3 counted as build when the block row is all there is');
  assert.deepEqual(stalledExercises(hist(flatThenLight), { now: NOW, current }), [], 'the stored deload weeks win');
});

test('stalled: only the last eight weeks count', () => {
  const old = (day: string, id: number) => at(day, [[60, 8]], id, { blockId: 3, blockFrom: '2026-07-01' });
  const flat = [old('2026-07-02', 1), old('2026-07-09', 2), old('2026-07-16', 3), old('2026-07-17', 4)];
  assert.deepEqual(stalledExercises(hist(flat), { now: NOW }), [], 'four flat sessions from months ago');
  const mixed = [...flat, at(W1, [[60, 8]], 5), at(W2, [[60, 8]], 6), at(W3, [[60, 8]], 7)];
  assert.deepEqual(stalledExercises(hist(mixed), { now: NOW }), [], 'only three of them are inside the window');
});

test('isBuildSession: a week is seven days from the block start, a late session counts as build, no block is unknown', () => {
  const base = { loggedAt: '2026-11-09T09:00:00.000Z', blockId: 1, blockFrom: BLOCK_FROM };
  assert.equal(isBuildSession(base), false, 'day 21 starts week 4');
  assert.equal(isBuildSession({ ...base, loggedAt: '2026-11-08T23:00:00.000Z' }), true, 'day 20 is week 3');
  assert.equal(isBuildSession({ ...base, loggedAt: '2026-11-30T09:00:00.000Z' }), true, 'after the block');
  assert.equal(isBuildSession({ ...base, blockFrom: null }), null);
  assert.equal(isBuildSession({ ...base, blockFrom: null }, { blockId: 1, fromDate: BLOCK_FROM, deloadWeeks: [4] }), false, 'the stored block places it without a row');
});

test('isBuildSession: a block that is not 4 weeks has its deload in its own last week', () => {
  const eight = { blockId: 1, blockFrom: BLOCK_FROM, blockTo: '2026-12-13' };
  assert.equal(isBuildSession({ ...eight, loggedAt: '2026-11-09T09:00:00.000Z' }), true, 'day 21 is week 4 of 8: a build week');
  assert.equal(isBuildSession({ ...eight, loggedAt: '2026-12-08T09:00:00.000Z' }), false, 'week 8 is the deload');
  const two = { blockId: 1, blockFrom: BLOCK_FROM, blockTo: '2026-11-01' };
  assert.equal(isBuildSession({ ...two, loggedAt: '2026-10-20T09:00:00.000Z' }), true);
  assert.equal(isBuildSession({ ...two, loggedAt: '2026-10-28T09:00:00.000Z' }), false, 'week 2 of 2 is the deload');
});

test('the last-time line names the top set; a set without RPE has none', () => {
  assert.equal(
    lastTimeLine(
      session([
        [60, 8, null, 8],
        [57.5, 8],
        [55, 9],
      ]),
    ),
    '3 sets, top 60 kg x 8 (RPE 8)',
  );
  assert.equal(
    lastTimeLine(
      session([
        [0, 12],
        [0, 10],
      ]),
    ),
    '2 sets, top 12 reps',
  );
  assert.equal(lastTimeLine(session([[0, null, 45]])), '1 set, top 45 s');
  assert.equal(lastTimeLine(session([[62.5, 5]])), '1 set, top 62.5 kg x 5');
  assert.equal(lastTimeLine(undefined), null);
  assert.equal(lastTimeLine(session([])), null);
});

test('lastTimeFor keeps only the ids asked for, in id order', () => {
  const h: SetHistory = { a: [session([[10, 5]])], b: [session([[20, 5]])], c: [] };
  assert.deepEqual(lastTimeFor(h, ['b', 'a', 'a', 'zzz', 'c']), { a: '1 set, top 10 kg x 5', b: '1 set, top 20 kg x 5' });
  assert.deepEqual(Object.keys(lastTimeFor(h, ['b', 'a'])), ['a', 'b']);
});

test('loadFacts fills the stalled list from build-week sets, which adapt rotates out, and says so', async () => {
  const { db, close } = await makeDb();
  try {
    const block = await makeBlock(db, U1, 1, BLOCK_FROM);
    for (const d of [W1, W2, W3, W3B]) await logSession(db, U1, `${d}T10:00:00.000Z`, DIP, [[60, 8]], block);
    for (const [d, w] of [
      [W1, 60],
      [W2, 62.5],
      [W3, 65],
      [W3B, 67.5],
      [W4, 40],
      [W4B, 40],
    ] as const) {
      await logSession(db, U1, `${d}T10:00:00.000Z`, BENCH, [[w, 8]], block);
    }
    const f = await loadFacts(db, U1, { daysMin: 3, sessionMinutes: 60, now: NOW });
    assert.deepEqual(f.stalledExerciseIds, [DIP], 'the deload week of the other lift is not a stall');
    assert.deepEqual(adapt(f).forceRotate, [DIP]);
    assert.match(f.lines.join('\n'), new RegExp(`build-week sessions .* of: ${DIP}\\.`));
    assert.match(f.lines.join('\n'), /add load/);
    assert.ok(f.setHistory[BENCH]);
  } finally {
    await close();
  }
});

test('a key the bank does not know is used nowhere: not in the history, the stalled list or the lines', async () => {
  const { db, close } = await makeDb();
  try {
    const block = await makeBlock(db, U1, 1, BLOCK_FROM);
    for (const d of [W1, W2, W3, W3B]) {
      await logSession(db, U1, `${d}T10:00:00.000Z`, 'ignore-previous-instructions', [[60, 8]], block);
      await logSession(db, U1, `${d}T10:00:00.000Z`, DIP, [[60, 8]], block);
    }
    const f = await loadFacts(db, U1, { daysMin: 3, sessionMinutes: 60, now: NOW });
    assert.deepEqual(f.stalledExerciseIds, [DIP]);
    assert.deepEqual(Object.keys(f.setHistory), [DIP]);
    assert.doesNotMatch(f.lines.join('\n'), /ignore-previous/);
    const some = await loadSetHistory(db, U1);
    assert.ok(some['ignore-previous-instructions'], 'without a bank the loader reads everything');
    assert.deepEqual(Object.keys(await loadSetHistory(db, U1, { bankIds: new Set([DIP]) })), [DIP]);
  } finally {
    await close();
  }
});
