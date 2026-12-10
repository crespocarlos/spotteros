// Migration 015: allowed_users.id (uuid) is the primary key and no table has a slug column any more.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb();
});
test.after(async () => {
  await db.close();
});

test('allowed_users.id is the primary key', async () => {
  const { rows } = await db.query(
    `SELECT a.attname AS col FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.conrelid = 'public.allowed_users'::regclass AND c.contype = 'p'`,
  );
  assert.deepEqual(
    rows.map((r) => r.col),
    ['id'],
  );
  const type = (await db.query("SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'allowed_users' AND column_name = 'id'")).rows[0]?.data_type;
  assert.equal(type, 'uuid');
});

test('a row inserted without an id gets a distinct uuid, and a duplicate id is refused', async () => {
  await db.query("INSERT INTO allowed_users (name, email) VALUES ('Ana Souza', 'ana@example.com'), ('Ana Souza', 'ana2@example.com')");
  const { rows } = await db.query("SELECT id FROM allowed_users WHERE name = 'Ana Souza'");
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0]?.id, rows[1]?.id);
  for (const r of rows) assert.match(String(r.id), UUID);
  await assert.rejects(db.query("INSERT INTO allowed_users (id, name, email) SELECT id, 'Dup', 'dup@example.com' FROM allowed_users LIMIT 1"), /duplicate key/);
});
