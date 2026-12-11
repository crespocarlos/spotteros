import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { PoolLike } from './client.ts';
import { sslFor, stripTlsParams, wrapPool } from './client.ts';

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

const POOLER = 'postgres://u:p@aws-0-us-east-1.pooler.supabase.com:6543/postgres';
const OTHER = 'postgres://u:p@db.example.com:5432/postgres';
const BUNDLED_CA = readFileSync(new URL('./supabase-root-2021-ca.pem', import.meta.url), 'utf8');

test('TLS: none for a local host, whatever the variables say', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(sslFor('postgres://u:p@localhost:5432/x', {}), false);
  assert.equal(sslFor('postgres://u:p@localhost:5432/x', { DATABASE_TLS: 'no-verify' }), false);
  assert.equal(sslFor('postgres://u:p@127.0.0.1:6543/x', { DATABASE_CA: 'ignored' }), false);
  assert.equal(sslFor('postgres://u:p@[::1]:5432/x', {}), false);
  // The host pg connects to decides, not a look at the raw string: a host parameter, or a password that spells a local host.
  assert.notEqual(sslFor('postgres://u:p@localhost:5432/x?host=prod.example.com', { DATABASE_CA: 'ca' }), false);
  assert.notEqual(sslFor('postgres://u:pw@localhost:@prod.example.com:5432/postgres', { DATABASE_CA: 'ca' }), false);
  assert.notEqual(sslFor('postgres://u:pw%40localhost%2F@prod.example.com:5432/postgres', { DATABASE_CA: 'ca' }), false);
  assert.notEqual(sslFor('not a url @localhost/', { DATABASE_CA: 'ca' }), false, 'an unparseable URL is not local');
  assert.equal(warn.mock.callCount(), 0);
});

test('TLS by default: a Supabase host is verified against the bundled Supabase root, with no warning', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.match(BUNDLED_CA, /-----BEGIN CERTIFICATE-----/);
  for (const url of [POOLER, 'postgres://u:p@aws-0-eu-west-1.pooler.supabase.com:5432/postgres', 'postgres://u:p@db.abcdefghijkl.supabase.co:5432/postgres']) {
    assert.deepEqual(sslFor(url, {}), { ca: BUNDLED_CA, rejectUnauthorized: true }, url);
  }
  // The host pg connects to decides: a `host` parameter wins over the authority.
  assert.deepEqual(sslFor('postgres://u:p@db.example.com:5432/x?host=aws-0-us-east-1.pooler.supabase.com', {}), { ca: BUNDLED_CA, rejectUnauthorized: true });
  assert.deepEqual(sslFor(POOLER, { DATABASE_CA: '', DATABASE_TLS: '' }), sslFor(POOLER, {}), 'empty variables behave like unset ones');
  assert.equal(warn.mock.callCount(), 0);
});

test('TLS by default: any other remote host is verified against the system CAs (no `ca`)', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.deepEqual(sslFor(OTHER, {}), { rejectUnauthorized: true });
  assert.deepEqual(sslFor('postgres://u:p@notsupabase.com:5432/postgres', {}), { rejectUnauthorized: true }, 'the suffix match needs the dot');
  assert.deepEqual(sslFor('postgres://u:p@aws-0.pooler.supabase.com.example.net:5432/postgres', {}), { rejectUnauthorized: true });
  assert.deepEqual(sslFor('postgres://u:p@aws-0.pooler.supabase.com:5432/x?host=db.example.com', {}), { rejectUnauthorized: true });
  assert.equal(warn.mock.callCount(), 0);
});

test('DATABASE_CA wins over the bundled root and the system CAs', () => {
  const ca = '-----BEGIN CERTIFICATE-----\\nabc\\n-----END CERTIFICATE-----';
  const pinned = { ca: '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----', rejectUnauthorized: true };
  assert.deepEqual(sslFor(POOLER, { DATABASE_CA: ca }), pinned);
  assert.deepEqual(sslFor(OTHER, { DATABASE_CA: ca }), pinned);
});

test('DATABASE_TLS=no-verify keeps TLS on without checking the certificate, warning once by name; another value is refused', async () => {
  // A fresh module instance, so the once-per-process warning does not depend on the other tests.
  const fresh = (await import(`./client.ts?no-verify=${Date.now()}`)) as typeof import('./client.ts');
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (msg: unknown) => lines.push(String(msg));
  try {
    assert.deepEqual(fresh.sslFor(POOLER, { DATABASE_TLS: 'no-verify' }), { rejectUnauthorized: false });
    assert.deepEqual(fresh.sslFor(OTHER, { DATABASE_TLS: 'no-verify', DATABASE_CA: 'ca' }), { rejectUnauthorized: false });
  } finally {
    console.warn = original;
  }
  assert.equal(lines.length, 1, 'one warning per process');
  assert.match(lines[0] ?? '', /DATABASE_TLS=no-verify/);
  assert.throws(() => sslFor(POOLER, { DATABASE_TLS: 'off' }), /DATABASE_TLS must be unset or "no-verify"/);
});

test("a URL's TLS parameters: those asking for TLS are removed so the verified option applies; those weakening it are refused, without echoing the URL", () => {
  const base = 'postgres://u:s3cret@aws-0-us-east-1.pooler.supabase.com:5432/postgres';
  const removed: [string, string][] = [
    [base, base],
    [`${base}?sslmode=require`, base],
    [`${base}?sslmode=verify-full`, base],
    [`${base}?sslmode=verify-ca&application_name=x`, `${base}?application_name=x`],
    [`${base}?ssl=true`, base],
    [`${base}?SSL=1&host=aws-0-eu-west-1.pooler.supabase.com`, `${base}?host=aws-0-eu-west-1.pooler.supabase.com`],
    [`${base}?options=-c%20search_path%3Dpublic&sslmode=require&pgbouncer=true`, `${base}?options=-c%20search_path%3Dpublic&pgbouncer=true`],
    // A local URL is handed to pg unchanged: it gets no TLS anyway.
    ['postgres://u:p@localhost:5432/x?sslmode=disable', 'postgres://u:p@localhost:5432/x?sslmode=disable'],
  ];
  for (const [url, expected] of removed) assert.equal(stripTlsParams(url), expected, url);

  const refused: [string, RegExp][] = [
    ['sslmode=disable', /sslmode=disable/],
    ['sslmode=allow', /sslmode=allow/],
    ['sslmode=prefer', /sslmode=prefer/],
    ['sslmode=no-verify', /sslmode=no-verify/],
    ['ssl=false', /ssl=false/],
    ['ssl=0', /ssl=0/],
    ['sslrootcert=%2Ftmp%2Fca.pem', /sslrootcert/],
    ['sslcert=c.pem', /sslcert/],
    ['sslkey=k.pem', /sslkey/],
    ['sslpassword=pw', /sslpassword/],
    ['uselibpqcompat=true', /uselibpqcompat/],
  ];
  for (const [param, named] of refused) {
    assert.throws(
      () => stripTlsParams(`${base}?${param}`),
      (err: Error) => named.test(err.message) && /DATABASE_TLS=no-verify or DATABASE_CA/.test(err.message) && !err.message.includes('s3cret') && !err.message.includes('pooler'),
      param,
    );
  }
});

test('the bundled certificate matches the fingerprint and expiry its header states', () => {
  const cert = new X509Certificate(BUNDLED_CA);
  const fingerprint = /^SHA-256 fingerprint: (\S+)$/m.exec(BUNDLED_CA)?.[1];
  const validUntil = /^Valid until: (\d{4}-\d{2}-\d{2})/m.exec(BUNDLED_CA)?.[1];
  assert.ok(fingerprint && validUntil, 'the header states both');
  assert.equal(cert.fingerprint256, fingerprint);
  assert.equal(new Date(cert.validTo).toISOString().slice(0, 10), validUntil);
  assert.match(cert.subject, /CN=Supabase Root 2021 CA/);
});
