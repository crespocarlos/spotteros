process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { makeDb } from '../test-db.ts';
import { loadFeedback, loadPreferences } from './choices.ts';

const ME = '00000000-0000-4000-8000-0000000000f1';
const OTHER = '00000000-0000-4000-8000-0000000000f2';
const closers: (() => Promise<void>)[] = [];
after(async () => {
  await Promise.all(closers.map((c) => c()));
});
async function open() {
  const { db, close } = await makeDb();
  closers.push(close);
  return db;
}

async function rate(db: Awaited<ReturnType<typeof open>>, user: string, id: string, rating: number, reasons: string[], note: string | null, at: string) {
  await db.query('INSERT INTO exercise_feedback (user_id, exercise_id, exercise_name, rating, reasons, note, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
    user,
    id,
    `Name of ${id}`,
    rating,
    JSON.stringify(reasons),
    note,
    at,
  ]);
}

test('loadFeedback returns notes and hurts ratings written after the previous block, newest first, only the person’s', async () => {
  const db = await open();
  await db.query(
    "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, 1, 'volume', '2026-10-01', '2026-10-28', 'archived', 'coach', '2026-10-01 08:00:00'), ($1, 2, 'intensity', '2026-10-29', '2026-11-25', 'active', 'coach', '2026-10-29 08:00:00')",
    [ME],
  );
  await rate(db, ME, 'before', -1, ['hurts'], 'old', '2026-10-29T07:59:59.000Z');
  await rate(db, ME, 'plain', 1, [], null, '2026-11-01T10:00:00.000Z');
  await rate(db, ME, 'disliked', -1, ['too_hard'], null, '2026-11-02T10:00:00.000Z');
  await rate(db, ME, 'noted', 0, ['unclear'], 'what grip?', '2026-11-03T10:00:00.000Z');
  await rate(db, ME, 'hurt', -1, ['hurts'], null, '2026-11-04T10:00:00.000Z');
  // The same day as the block, a minute later: the formats differ (space and no zone, against T and Z), the times decide.
  await rate(db, ME, 'same-day', 1, [], 'nice', '2026-10-29T08:01:00.000Z');
  await rate(db, OTHER, 'theirs', -1, ['hurts'], 'x', '2026-11-05T10:00:00.000Z');

  const got = await loadFeedback(db, ME);
  assert.deepEqual(
    got.map((f) => f.exerciseId),
    ['hurt', 'noted', 'same-day'],
    'newest first; no plain rating, no rating before the newest block, no one else’s',
  );
  assert.deepEqual(got[1], { exerciseId: 'noted', name: 'Name of noted', rating: 0, reasons: ['unclear'], note: 'what grip?', createdAt: '2026-11-03T10:00:00.000Z' });
});

test('an exercise rated again and again appears once, by its newest qualifying row, and the order is by that row', async () => {
  const db = await open();
  await rate(db, ME, 'squat', -1, ['hurts'], null, '2026-11-01T10:00:00.000Z');
  await rate(db, ME, 'press', 0, [], 'elbow', '2026-11-02T10:00:00.000Z');
  await rate(db, ME, 'squat', -1, ['hurts', 'too_hard'], null, '2026-11-03T10:00:00.000Z');
  await rate(db, ME, 'squat', -1, ['hurts', 'too_hard'], 'knee again', '2026-11-04T10:00:00.000Z');
  // A later chip tap without a note or hurts does not qualify, so the row above stays the one shown.
  await rate(db, ME, 'squat', -1, ['too_hard'], null, '2026-11-05T10:00:00.000Z');
  await rate(db, ME, 'press', 0, ['unclear'], 'elbow, wide grip', '2026-11-04T09:00:00.000Z');
  const got = await loadFeedback(db, ME);
  assert.deepEqual(
    got.map((f) => [f.exerciseId, f.note, f.createdAt]),
    [
      ['squat', 'knee again', '2026-11-04T10:00:00.000Z'],
      ['press', 'elbow, wide grip', '2026-11-04T09:00:00.000Z'],
    ],
  );
});

test('with no block every note and hurts rating is returned', async () => {
  const db = await open();
  await rate(db, ME, 'a', -1, ['hurts'], null, '2026-01-01T00:00:00.000Z');
  assert.deepEqual(
    (await loadFeedback(db, ME)).map((f) => f.exerciseId),
    ['a'],
  );
});

test('loadPreferences keeps the newest rating of each bank exercise from any block, ties by the higher id, only the person’s', async () => {
  const db = await open();
  const bank = [{ id: 'squat' }, { id: 'press' }, { id: 'row' }, { id: 'curl' }];
  // A block in between: the preference map has no block window, unlike loadFeedback.
  await db.query(
    "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, 1, 'volume', '2026-10-01', '2026-10-28', 'active', 'coach', '2026-10-15 08:00:00')",
    [ME],
  );
  await rate(db, ME, 'squat', 1, [], null, '2026-10-01T10:00:00.000Z');
  await rate(db, ME, 'squat', -1, ['dont_like'], null, '2026-10-20T10:00:00.000Z');
  await rate(db, ME, 'press', -1, [], null, '2026-10-02T10:00:00.000Z');
  // The same time: the later row (the higher id) wins.
  await rate(db, ME, 'row', -1, [], null, '2026-10-03T10:00:00.000Z');
  await rate(db, ME, 'row', 1, [], null, '2026-10-03T10:00:00.000Z');
  await rate(db, ME, 'curl', 0, [], null, '2026-10-04T10:00:00.000Z');
  await rate(db, ME, 'not-in-bank', 1, [], null, '2026-10-05T10:00:00.000Z');
  await rate(db, OTHER, 'press', 1, [], null, '2026-11-01T10:00:00.000Z');
  const got = await loadPreferences(db, ME, bank);
  assert.deepEqual([...got.entries()].sort(), [
    ['curl', 0],
    ['press', -1],
    ['row', 1],
    ['squat', -1],
  ]);
  assert.equal((await loadPreferences(db, '00000000-0000-4000-8000-0000000000f9', bank)).size, 0, 'none for a person with no ratings');
});

test('loadPreferences: a Not for me whose only reason is too easy is neutral; with another reason it stays disliked', async () => {
  const db = await open();
  const bank = [{ id: 'squat' }, { id: 'press' }, { id: 'row' }];
  await rate(db, ME, 'squat', -1, ['too_easy'], null, '2026-10-01T10:00:00.000Z');
  await rate(db, ME, 'press', -1, ['too_easy', 'dont_like'], null, '2026-10-01T10:00:00.000Z');
  await rate(db, ME, 'row', 1, ['too_easy'], null, '2026-10-01T10:00:00.000Z');
  const got = await loadPreferences(db, ME, bank);
  assert.deepEqual([...got.entries()].sort(), [
    ['press', -1],
    ['row', 1],
    ['squat', 0],
  ]);
});
