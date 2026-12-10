import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeDb } from '../test-db.ts';
import type { Db } from '../types.ts';

const NOW = '2026-11-25T00:00:00Z';
const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';

async function block(db: Db, user: string, number: number, phase = 'volume', status = 'archived') {
  return db.query('INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id', [
    user,
    number,
    phase,
    '2026-11-01',
    '2026-11-28',
    status,
    NOW,
  ]);
}

test('the baseline has the coach tables and their indexes', async () => {
  const { db } = await makeDb();
  const tables = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('blocks','block_exercises','session_notes')");
  assert.equal(tables.rows.length, 3);
  const indexes = await db.query("SELECT indexname FROM pg_indexes WHERE indexname IN ('idx_blocks_user','idx_block_exercises_block','idx_block_exercises_exercise','idx_session_notes_user')");
  assert.equal(indexes.rows.length, 4);
});

test('valid rows insert', async () => {
  const { db } = await makeDb();
  const b = await block(db, U1, 1);
  const id = Number(b.rows[0]?.id);
  await db.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets) VALUES ($1, 0, 0, $2, $3, $4, 4)', [id, 'smith-machine-squat', 'main', 'squat']);
  await db.query('INSERT INTO session_notes (user_id, text, created_at) VALUES ($1, $2, $3)', [U1, 'note', NOW]);
  const r = await db.query('SELECT source FROM blocks');
  assert.equal(r.rows[0]?.source, 'coach');
});

test('a second block with the same user and number is rejected, another user is fine', async () => {
  const { db } = await makeDb();
  await block(db, U1, 1);
  await assert.rejects(block(db, U1, 1), /duplicate key|unique/i);
  await block(db, U2, 1);
});

test('a repeated (block, day, slot) is rejected', async () => {
  const { db } = await makeDb();
  const id = Number((await block(db, U1, 1)).rows[0]?.id);
  const insert = () => db.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets) VALUES ($1, 1, 2, $2, $3, $4, 3)', [id, 'x', 'main', 'squat']);
  await insert();
  await assert.rejects(insert(), /duplicate key|unique/i);
});

test('phase, status and source outside their allowed values are rejected', async () => {
  const { db } = await makeDb();
  await assert.rejects(block(db, U1, 1, 'bulk'), /check constraint/i);
  await assert.rejects(block(db, U1, 2, 'volume', 'paused'), /check constraint/i);
  await assert.rejects(
    db.query("INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, 3, 'volume', 'a', 'b', 'active', 'other', $2)", [U1, NOW]),
    /check constraint/i,
  );
});

test('deleting a block deletes its exercises', async () => {
  const { db } = await makeDb();
  const id = Number((await block(db, U1, 1)).rows[0]?.id);
  await db.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets) VALUES ($1, 0, 0, $2, $3, $4, 4)', [id, 'x', 'main', 'squat']);
  await db.query('DELETE FROM blocks WHERE id = $1', [id]);
  assert.equal((await db.query('SELECT 1 FROM block_exercises')).rows.length, 0);
});
