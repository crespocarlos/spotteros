import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolLike } from './client.ts';
import { sslFor, wrapPool } from './client.ts';

const ID_A = '00000000-0000-4000-8000-00000000000a';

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
  assert.equal(sslFor('postgres://u:p@[::1]:5432/x', {}), false);
  // The host pg connects to decides, not a look at the raw string: a host parameter, or a password that spells a local host.
  assert.notEqual(sslFor('postgres://u:p@localhost:5432/x?host=prod.example.com', { DATABASE_CA: 'ca' }), false);
  assert.notEqual(sslFor('postgres://u:pw@localhost:@prod.example.com:5432/postgres', { DATABASE_CA: 'ca' }), false);
  assert.notEqual(sslFor('postgres://u:pw%40localhost%2F@prod.example.com:5432/postgres', { DATABASE_CA: 'ca' }), false);
  assert.notEqual(sslFor('not a url @localhost/', { DATABASE_CA: 'ca' }), false, 'an unparseable URL is not local');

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
