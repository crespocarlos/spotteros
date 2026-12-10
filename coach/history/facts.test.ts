import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adapt } from '../plan/adapt.ts';
import { makeDb } from '../test-db.ts';
import type { Db } from '../types.ts';
import { loadFacts } from './facts.ts';

const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';

const NOW = new Date('2026-11-25T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();

async function seed(db: Db, rows: [string, number, number | null, string][]) {
  for (const [user, minutes, effort, loggedAt] of rows) {
    await db.query('INSERT INTO sessions (workout, day, duration_seconds, logged_at, effort, user_id) VALUES ($1, $2, $3, $4, $5, $6)', ['Workout 27', 'Day', minutes * 60, loggedAt, effort, user]);
  }
}

/** The exercise keys the fixtures use are not bank ids: tell the loader they are valid. */
const bankIds = new Set(['bench', 'row', 'fly', 'squat', 'curl']);
const opts = { daysMin: 3, sessionMinutes: 60, now: NOW, bankIds };

test('a user with no sessions gets null facts and a no-history line', async () => {
  const { db } = await makeDb();
  const f = await loadFacts(db, U1, opts);
  assert.equal(f.adherence, null);
  assert.equal(f.avgSessionMinutes, null);
  assert.equal(f.avgEffort, null);
  assert.deepEqual(f.recentEfforts, []);
  assert.deepEqual(f.lines, ['No training history yet.']);
  assert.equal(f.sessionMinutesLimit, 60);
  assert.deepEqual(f.skipRates, {});
  assert.deepEqual(f.stalledExerciseIds, []);
});

test('adherence, average length and the last four efforts match the rows', async () => {
  const { db } = await makeDb();
  await seed(db, [
    [U1, 50, 3, daysAgo(1)],
    [U1, 60, 4, daysAgo(3)],
    [U1, 70, 5, daysAgo(5)],
    [U1, 40, 2, daysAgo(8)],
    [U1, 60, 1, daysAgo(10)], // fifth most recent effort: not among the last four
    [U1, 55, null, daysAgo(12)],
  ]);
  const f = await loadFacts(db, U1, opts);
  assert.equal(f.adherence, 6 / 12);
  assert.ok(Math.abs((f.avgSessionMinutes ?? 0) - (50 + 60 + 70 + 40 + 60 + 55) / 6) < 1e-9);
  assert.deepEqual(f.recentEfforts, [2, 5, 4, 3], 'oldest first');
  assert.equal(f.avgEffort, 3.5);
  assert.equal(f.lines[0], 'Completed 6 of 12 planned sessions in the last 28 days.');
  assert.match(f.lines.join('\n'), /averaged 56 minutes, against a limit of 60/);
  assert.match(f.lines.join('\n'), /oldest first: 2, 5, 4, 3 \(average 3\.5\)/);
});

test('sessions older than 28 days do not count towards adherence or length, but efforts look back further', async () => {
  const { db } = await makeDb();
  await seed(db, [
    [U1, 30, 4, daysAgo(40)],
    [U1, 60, null, daysAgo(2)],
  ]);
  const f = await loadFacts(db, U1, opts);
  assert.equal(f.adherence, 1 / 12);
  assert.equal(f.avgSessionMinutes, 60);
  assert.deepEqual(f.recentEfforts, [4]);
});

test("only this user's sessions count, including none logged without an owner", async () => {
  const { db } = await makeDb();
  await db.query('INSERT INTO sessions (workout, day, duration_seconds, logged_at, effort) VALUES ($1, $2, $3, $4, $5)', ['w', 'd', 3600, daysAgo(1), 5]);
  await seed(db, [
    [U2, 90, 5, daysAgo(1)],
    [U1, 45, 2, daysAgo(2)],
  ]);
  const f = await loadFacts(db, U1, opts);
  assert.equal(f.adherence, 1 / 12);
  assert.deepEqual(f.recentEfforts, [2]);
  assert.equal(f.avgSessionMinutes, 45);
});

test('sessions without effort ratings leave the effort facts empty', async () => {
  const { db } = await makeDb();
  await seed(db, [[U1, 50, null, daysAgo(1)]]);
  const f = await loadFacts(db, U1, opts);
  assert.equal(f.avgEffort, null);
  assert.deepEqual(f.recentEfforts, []);
  assert.ok(!f.lines.some((l) => /effort/.test(l)));
});

test('the facts feed adapt without further conversion', async () => {
  const { adapt } = await import('../plan/adapt.ts');
  const { db } = await makeDb();
  await seed(db, [
    [U1, 90, 5, daysAgo(1)],
    [U1, 90, 5, daysAgo(2)],
  ]);
  const a = adapt(await loadFacts(db, U1, opts));
  assert.equal(a.dropBonusDay, true, 'adherence 2 of 12');
  assert.equal(a.earlyDeload, true, 'two high efforts');
  assert.equal(a.removeLowestPriorityAccessory, true, 'sessions ran over the limit');
});

// ---- the stored block: adherence by the block, skip rates from exercises_done ----

const BLOCK = {
  title: 'Workout 28',
  from_date: '2026-11-01',
  to_date: '2026-11-28',
  block_id: 7,
  days: [
    {
      title: 'Upper',
      exercises: [
        { id: 'bench', name: 'Bench' },
        { id: 'row', name: 'Row' },
        { id: 'fly', name: 'Fly' },
      ],
    },
    { title: 'Lower', exercises: [{ id: 'squat', name: 'Squat' }] },
    { title: 'Bonus', exercises: [{ id: 'curl', name: 'Curl' }] },
  ],
};

async function enroll(db: Db) {
  await db.query("INSERT INTO allowed_users (name, email, user_id) VALUES ('U1', 'u1@example.com', $1) ON CONFLICT DO NOTHING", [U1]);
}

async function seedBlock(db: Db, content: unknown = BLOCK) {
  await enroll(db);
  await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, $2, $3, $4)', [U1, JSON.stringify(content), BLOCK.from_date, BLOCK.to_date]);
}

async function seedDone(db: Db, day: string, loggedAt: string, done: string[] | null, seconds = 3000, blockId: number | null = 7) {
  await db.query('INSERT INTO sessions (workout, day, duration_seconds, logged_at, user_id, exercises_done, block_id) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
    'Workout 28',
    day,
    seconds,
    loggedAt,
    U1,
    done === null ? null : JSON.stringify(done),
    blockId,
  ]);
}

const blockOpts = { daysMin: 2, daysMax: 3, sessionMinutes: 60, now: new Date('2026-11-29T09:00:00Z'), bankIds };

test('adherence counts the block against its training days (no bonus day) clamped to the profile range', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  for (let i = 0; i < 4; i++) await seedDone(db, 'Upper', `2026-11-0${i + 2}T10:00:00Z`, null);
  const f = await loadFacts(db, U1, blockOpts);
  // 2 core days a week, range 2 to 3: 2 a week for 4 weeks.
  assert.equal(f.adherence, 4 / 8);
  assert.match(f.lines[0] ?? '', /Completed 4 of 8 planned sessions in this block \(4 weeks\)/);
});

test('the profile range raises or lowers the weekly target around the block days', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  await seedDone(db, 'Upper', '2026-11-03T10:00:00Z', null);
  assert.equal((await loadFacts(db, U1, { ...blockOpts, daysMin: 3, daysMax: 4 })).adherence, 1 / 12, 'a 3 to 4 profile on a 2-day block');
  assert.equal((await loadFacts(db, U1, { ...blockOpts, daysMin: 1, daysMax: 1 })).adherence, 1 / 4, 'a 1-day profile');
});

test('a block still running is judged by the weeks that have run', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  await seedDone(db, 'Upper', '2026-11-03T10:00:00Z', null);
  await seedDone(db, 'Lower', '2026-11-05T10:00:00Z', null);
  const f = await loadFacts(db, U1, { ...blockOpts, now: new Date('2026-11-07T09:00:00Z') });
  assert.equal(f.adherence, 2 / 2, '2 core days over the first week');
});

test('a workout of another block or outside the dates is not this block', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  await seedDone(db, 'Upper', '2026-11-03T10:00:00Z', null);
  await seedDone(db, 'Upper', '2026-11-04T10:00:00Z', null, 3000, 6);
  await seedDone(db, 'Upper', '2026-10-20T10:00:00Z', null, 3000, null);
  const f = await loadFacts(db, U1, blockOpts);
  assert.equal(f.adherence, 1 / 8);
});

test('skip rates come from exercises_done; sessions without it are ignored, not counted as skipped', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  await seedDone(db, 'Upper', '2026-11-02T10:00:00Z', ['bench', 'row', 'fly']);
  await seedDone(db, 'Upper', '2026-11-09T10:00:00Z', ['bench', 'fly']);
  await seedDone(db, 'Upper', '2026-11-16T10:00:00Z', ['bench', 'fly']);
  await seedDone(db, 'Upper', '2026-11-18T10:00:00Z', ['bench', 'fly']);
  await seedDone(db, 'Upper', '2026-11-23T10:00:00Z', null); // an old client: says nothing about skipping
  await seedDone(db, 'Lower', '2026-11-03T10:00:00Z', ['squat']); // one logged workout: too few to judge
  const f = await loadFacts(db, U1, blockOpts);
  assert.deepEqual(f.skipRates, { bench: 0, row: 3 / 4, fly: 0 });
  const { adapt } = await import('../plan/adapt.ts');
  assert.deepEqual(adapt(f).dropCandidates, ['row']);
  assert.match(f.lines.join('\n'), /row \(75%\)/);
});

test('three logged workouts are too few to judge a skip rate (the minimum is 4)', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  for (const d of ['02', '09', '16']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00Z`, ['bench', 'fly']);
  assert.deepEqual((await loadFacts(db, U1, blockOpts)).skipRates, {});
});

test('ending a workout early does not mark the trailing exercises skipped', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  for (const d of ['02', '09', '16', '18']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00Z`, ['bench']);
  assert.deepEqual((await loadFacts(db, U1, blockOpts)).skipRates, { bench: 0 }, 'row and fly came after the last exercise done');
});

test('a session whose done list holds none of the planned ids (offline fallback keys) is ignored', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  for (const d of ['02', '09', '16', '18']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00Z`, ['benchpress', 'barbellrow']);
  assert.deepEqual((await loadFacts(db, U1, blockOpts)).skipRates, {});
});

// ---- swaps: each session against the plan at its logged_at ----

const SLOTTED = {
  ...BLOCK,
  days: [
    {
      title: 'Upper',
      exercises: [
        { id: 'bench', name: 'Bench', day_index: 0, slot_index: 0 },
        { id: 'row', name: 'Row', day_index: 0, slot_index: 1 },
        { id: 'fly', name: 'Fly', day_index: 0, slot_index: 2 },
      ],
    },
    { title: 'Lower', exercises: [{ id: 'squat', name: 'Squat', day_index: 1, slot_index: 0 }] },
  ],
};
const swapOpts = { ...blockOpts, bankIds: new Set([...bankIds, 'pulldown']) };

async function seedSwap(db: Db, created: string, ended: string | null = null) {
  await db.query("INSERT INTO schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id, created_at, ended_at) VALUES ($1, 7, 0, 1, 'row', 'pulldown', $2, $3)", [
    U1,
    created,
    ended,
  ]);
}

test('a swap on day 10: sessions before it count the saved exercise, sessions after it the replacement, and neither reads as skipped', async () => {
  const { db } = await makeDb();
  await seedBlock(db, SLOTTED);
  await seedSwap(db, '2026-11-10T08:00:00.000Z');
  for (const d of ['02', '04', '06', '09']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00.000Z`, ['bench', 'row', 'fly']);
  for (const d of ['16', '18', '20', '23']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00.000Z`, ['bench', 'pulldown', 'fly']);
  const f = await loadFacts(db, U1, swapOpts);
  assert.deepEqual(f.skipRates, { bench: 0, row: 0, fly: 0, pulldown: 0 });
  assert.deepEqual(adapt(f).dropCandidates, []);
});

test('an undone swap leaves no trace: the skip rates equal those of a block that was never swapped', async () => {
  const { db } = await makeDb();
  await seedBlock(db, SLOTTED);
  for (const d of ['02', '09', '16', '18']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00.000Z`, ['bench', 'fly']);
  const before = (await loadFacts(db, U1, swapOpts)).skipRates;
  await seedSwap(db, '2026-11-10T08:00:00.000Z', '2026-11-10T08:00:30.000Z');
  const after = (await loadFacts(db, U1, swapOpts)).skipRates;
  assert.deepEqual(after, before);
  assert.deepEqual(after, { bench: 0, row: 1, fly: 0 }, 'row was really left out in every session');
  assert.ok(!('pulldown' in after));
});

test('an exercise swapped away early is not dropped: after the swap it was not planned, so it was not skipped', async () => {
  const { db } = await makeDb();
  await seedBlock(db, SLOTTED);
  await seedSwap(db, '2026-11-01T07:00:00.000Z');
  for (const d of ['02', '09', '16', '18', '23']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00.000Z`, ['bench', 'pulldown', 'fly']);
  const f = await loadFacts(db, U1, swapOpts);
  assert.deepEqual(f.skipRates, { bench: 0, pulldown: 0, fly: 0 });
  assert.deepEqual(adapt(f).dropCandidates, []);
  // The same sessions read against the saved block (a block without slot indexes) would drop row.
  const { db: plain } = await makeDb();
  await seedBlock(plain, BLOCK);
  await plain.query(
    "INSERT INTO schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id, created_at) VALUES ($1, 7, 0, 1, 'row', 'pulldown', '2026-11-01T07:00:00.000Z')",
    [U1],
  );
  for (const d of ['02', '09', '16', '18', '23']) await seedDone(plain, 'Upper', `2026-11-${d}T10:00:00.000Z`, ['bench', 'pulldown', 'fly']);
  assert.deepEqual(adapt(await loadFacts(plain, U1, swapOpts)).dropCandidates, ['row'], 'without slot indexes the swap cannot be placed');
});

test('a block still running counts whole weeks only; a finished one counts all four', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  for (const d of ['02', '03', '04', '05', '06', '07']) await seedDone(db, 'Upper', `2026-11-${d}T10:00:00Z`, null);
  // Day 15 of the block: 2 whole weeks of 2 workouts each (the third week is not over).
  const mid = await loadFacts(db, U1, { ...blockOpts, now: new Date('2026-11-15T09:00:00Z') });
  assert.equal(mid.adherence, 6 / 4);
  const end = await loadFacts(db, U1, { ...blockOpts, now: new Date('2026-11-28T09:00:00Z') });
  assert.equal(end.adherence, 6 / 8);
});

test('without any exercises_done there are no skip rates at all', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  await seedDone(db, 'Upper', '2026-11-02T10:00:00Z', null);
  await seedDone(db, 'Upper', '2026-11-09T10:00:00Z', null);
  assert.deepEqual((await loadFacts(db, U1, blockOpts)).skipRates, {});
});

test('lengths of 0 seconds and above 6 hours are left out of the average, like in the app', async () => {
  const { db } = await makeDb();
  await seedBlock(db);
  await seedDone(db, 'Upper', '2026-11-02T10:00:00Z', null, 0);
  await seedDone(db, 'Upper', '2026-11-03T10:00:00Z', null, 7 * 3600);
  await seedDone(db, 'Upper', '2026-11-04T10:00:00Z', null, 2400);
  const f = await loadFacts(db, U1, blockOpts);
  assert.equal(f.avgSessionMinutes, 40);
  assert.equal(f.adherence, 3 / 8, 'the workouts still count as done');
});

test('a stored schedule that is not a block falls back to the 28-day window', async () => {
  const { db } = await makeDb();
  await enroll(db);
  await db.query('INSERT INTO schedules (user_id, content) VALUES ($1, $2)', [U1, '{"nope":true}']);
  await seed(db, [[U1, 50, null, daysAgo(1)]]);
  assert.equal((await loadFacts(db, U1, opts)).adherence, 1 / 12);
});

test('daysSinceLastSession is the whole days from the newest workout; null with none, and a long gap is said in the facts', async () => {
  const { db } = await makeDb();
  assert.equal((await loadFacts(db, U1, opts)).daysSinceLastSession, null);
  await seed(db, [
    [U1, 50, 3, daysAgo(40)],
    [U1, 50, 3, daysAgo(20)],
  ]);
  const f = await loadFacts(db, U1, opts);
  assert.equal(f.daysSinceLastSession, 20);
  assert.match(f.lines.join('\n'), /The last logged workout was 20 days ago\./);
  assert.equal(adapt(f).returning, true, 'few workouts in the window and 20 days of silence: a return');
  await seed(db, [[U1, 50, 3, daysAgo(2)]]);
  const recent = await loadFacts(db, U1, opts);
  assert.equal(recent.daysSinceLastSession, 2);
  assert.doesNotMatch(recent.lines.join('\n'), /last logged workout was/);
  assert.equal(adapt(recent).returning, undefined);
});
