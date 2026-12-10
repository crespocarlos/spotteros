import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { makeScratchDb } from '../../db/testing/scratch.ts';
import type { PoolLike } from './client.ts';
import { createDb, sslFor, wrapPool } from './client.ts';

let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb();
});
test.after(() => db.close());

const ID_A = '00000000-0000-4000-8000-00000000000a';

test('query returns rows and rowCount for reads and writes, with $n placeholders', async () => {
  const ins = await db.query('INSERT INTO sessions (workout, day, logged_at, user_id) VALUES ($1, $2, $3, $4), ($1, $2, $3, $4) RETURNING id', ['w', 'd', 'now', ID_A]);
  assert.equal(ins.rowCount, 2);
  // pg hands bigint identity ids back as strings; the scratch database does the same.
  assert.equal(typeof ins.rows[0]?.id, 'string');
  const sel = await db.query('SELECT id::int AS id FROM sessions WHERE user_id = $1', [ID_A]);
  assert.equal(sel.rowCount, 2);
  assert.equal(typeof sel.rows[0]?.id, 'number');
  const upd = await db.query('UPDATE sessions SET effort = 3 WHERE user_id = $1 AND id = $2', [ID_A, ins.rows[0]?.id]);
  assert.equal(upd.rowCount, 1);
  assert.equal((await db.query('UPDATE sessions SET effort = 3 WHERE id = -1')).rowCount, 0);
});

test('tx commits when the function returns, and returns its value', async () => {
  const value = await db.tx(async (c) => {
    await c.query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'kept')", [ID_A]);
    return 42;
  });
  assert.equal(value, 42);
  assert.equal((await db.query("SELECT 1 FROM session_notes WHERE text = 'kept'")).rowCount, 1);
});

test('tx rolls back every statement when the function throws, and rethrows', async () => {
  await assert.rejects(
    db.tx(async (c) => {
      await c.query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'lost')", [ID_A]);
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal((await db.query("SELECT 1 FROM session_notes WHERE text = 'lost'")).rowCount, 0);
  // The connection is usable afterwards.
  assert.equal((await db.query('SELECT 1 AS one')).rows[0]?.one, 1);
});

test('tx rolls back when a statement fails (a bad uuid)', async () => {
  await assert.rejects(
    db.tx(async (c) => {
      await c.query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'half')", [ID_A]);
      await c.query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'bad')", ['not-a-uuid']);
    }),
  );
  assert.equal((await db.query("SELECT 1 FROM session_notes WHERE text = 'half'")).rowCount, 0);
});

test('createDb builds a pg-backed database', async () => {
  // No connection is opened until the first query.
  const pg = createDb('postgres://u:p@localhost:5432/x');
  assert.equal(typeof pg.query, 'function');
  assert.equal(typeof pg.tx, 'function');
  await pg.close();
});

test('a read that hits a dead connection is sent once more; a write, a bad query and a second failure are not', async (t) => {
  t.mock.method(console, 'error', () => {});
  const dead = () => Object.assign(new Error('Connection terminated unexpectedly'), {});
  const asPool = (fake: object): PoolLike => fake as unknown as PoolLike;
  const poolThatFailsOnce = (fail: () => Error) => {
    const calls: string[] = [];
    return {
      calls,
      on: () => {},
      query: async (sql: string) => {
        calls.push(sql);
        if (calls.length === 1) throw fail();
        return { rows: [{ ok: 1 }], rowCount: 1 };
      },
    };
  };

  const read = poolThatFailsOnce(dead);
  assert.equal((await wrapPool(asPool(read)).query('SELECT 1')).rowCount, 1);
  assert.equal(read.calls.length, 2, 'the read ran a second time');

  const write = poolThatFailsOnce(dead);
  await assert.rejects(wrapPool(asPool(write)).query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'x')", [ID_A]), /Connection terminated/);
  assert.equal(write.calls.length, 1, 'a write is never sent twice: the first attempt may have been applied');

  const cte = poolThatFailsOnce(dead);
  await assert.rejects(wrapPool(asPool(cte)).query("WITH x AS (INSERT INTO session_notes (user_id, text) VALUES ($1, 'x') RETURNING 1) SELECT * FROM x", [ID_A]), /Connection terminated/);
  assert.equal(cte.calls.length, 1, 'a SELECT that writes through a CTE is not a read');

  const bad = poolThatFailsOnce(() => Object.assign(new Error('relation "nope" does not exist'), { code: '42P01' }));
  await assert.rejects(wrapPool(asPool(bad)).query('SELECT * FROM nope'), /does not exist/);
  assert.equal(bad.calls.length, 1, 'a bad query is not retried');

  const twice = {
    calls: 0,
    on: () => {},
    query: async () => {
      twice.calls += 1;
      throw dead();
    },
  };
  await assert.rejects(wrapPool(asPool(twice)).query('SELECT 1'), /Connection terminated/);
  assert.equal(twice.calls, 2, 'one retry, not a loop');
});

test('TLS: none locally; verified against DATABASE_CA when it is set; encrypted but unverified (with one warning) otherwise', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(sslFor('postgres://u:p@localhost:5432/x', {}), false);
  assert.equal(sslFor('postgres://u:p@127.0.0.1:6543/x', { DATABASE_CA: 'ignored' }), false);

  const pinned = sslFor('postgres://u:p@aws-0.pooler.supabase.com:6543/postgres', { DATABASE_CA: '-----BEGIN CERTIFICATE-----\\nabc\\n-----END CERTIFICATE-----' });
  assert.deepEqual(pinned, { ca: '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----', rejectUnauthorized: true });
  assert.equal(warn.mock.callCount(), 0, 'no warning when the CA is pinned');

  assert.deepEqual(sslFor('postgres://u:p@aws-0.pooler.supabase.com:6543/postgres', {}), { rejectUnauthorized: false });
  sslFor('postgres://u:p@aws-0.pooler.supabase.com:6543/postgres', {});
  assert.equal(warn.mock.callCount(), 1, 'the warning is printed once per process');
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /DATABASE_CA/);
});

test('an empty DATABASE_CA behaves exactly like an unset one', (t) => {
  t.mock.method(console, 'warn', () => {});
  const url = 'postgres://u:p@aws-0.pooler.supabase.com:6543/postgres';
  assert.deepEqual(sslFor(url, { DATABASE_CA: '' }), sslFor(url, {}));
  assert.deepEqual(sslFor(url, { DATABASE_CA: '' }), { rejectUnauthorized: false });
});
