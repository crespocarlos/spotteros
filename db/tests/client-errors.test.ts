// report_error() of migration 011: bounded fields, errors as values, 20 a day per person, no direct
// access to the table, and the delete and export sweeps.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asAnon, asUser } from '../testing/auth-stub.ts';
import type { Row, ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
let outsider: string;
test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
  outsider = await person(db, 3, { removed: true });
});
test.after(() => db.close());

const report = (who: string, payload: unknown): Promise<Row> => asUser(db, who, async (c) => (await c.query('select public.report_error($1::jsonb) as r', [JSON.stringify(payload)])).rows[0]?.r);
const rows = async (who: string): Promise<Row[]> => (await db.query('select * from client_errors where user_id = $1 order by id', [who])).rows;

test('a report is stored with its fields cut to the bounds (route 200, message 300, stack 1000, build 64)', async () => {
  const r = await report(ana, { route: `#/${'r'.repeat(300)}`, message: 'm'.repeat(500), stack: 's'.repeat(2000), build: 'b'.repeat(100) });
  assert.deepEqual(r, { ok: true });
  const [row] = await rows(ana);
  assert.equal(row?.route.length, 200);
  assert.equal(row?.message.length, 300);
  assert.equal(row?.stack.length, 1000);
  assert.equal(row?.build.length, 64);
  assert.match(row?.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
});

test('refusals are values: no message, a field of the wrong type, not an object, a payload over 4096 bytes', async () => {
  const bad = async (payload: unknown) => assert.deepEqual(await report(ana, payload), { ok: false, error: 'invalid' }, JSON.stringify(payload).slice(0, 60));
  await bad({ route: '#/plan' });
  await bad({ message: '' });
  await bad({ message: 5 });
  await bad({ message: 'x', stack: ['a'] });
  await bad(['message']);
  await bad('message');
  await bad({ message: 'x', stack: 'y'.repeat(5000) });
});

test('a person who is not enrolled (removed) and a caller with no subject are refused as values', async () => {
  assert.deepEqual(await report(outsider, { message: 'x' }), { ok: false, error: 'not_enrolled' });
  assert.equal((await rows(outsider)).length, 0);
  const r = await db.query('select public.report_error($1::jsonb) as r', [JSON.stringify({ message: 'x' })]);
  assert.deepEqual(r.rows[0]?.r, { ok: false, error: 'not_signed_in' });
});

test('twenty a day per person: the twenty-first is refused, other people are not counted, old reports age out', async () => {
  for (let i = 0; i < 20; i++) assert.deepEqual(await report(bia, { message: `e${i}` }), { ok: true }, `report ${i}`);
  assert.deepEqual(await report(bia, { message: 'e20' }), { ok: false, error: 'rate_limited' });
  assert.equal((await rows(bia)).length, 20);
  assert.deepEqual(await report(ana, { message: 'ana still can' }), { ok: true });
  await db.query("update client_errors set last_seen = '2020-01-01T00:00:00.000Z' where user_id = $1 and message in ('e0', 'e1')", [bia]);
  assert.deepEqual(await report(bia, { message: 'e21' }), { ok: true });
  assert.deepEqual(await report(bia, { message: 'e22' }), { ok: true });
  assert.deepEqual(await report(bia, { message: 'e23' }), { ok: false, error: 'rate_limited' });
});

test('the route is allow-listed: an app route is kept, anything else (a fragment with a token, a query, capitals, none) is stored as #/other', async () => {
  const dora = await person(db, 20);
  for (const [i, route] of ['#/today', '#/plan/day', '#access_token=abc', '#/plan?x=1', '#/Plan', '', '#/privacy#x'].entries()) await report(dora, { route, message: `route ${i}` });
  assert.deepEqual(
    (await rows(dora)).map((r) => r.route),
    ['#/today', '#/plan/day', '#/other', '#/other', '#/other', '#/other', '#/other'],
  );
  await report(dora, { message: 'no route at all' });
  assert.equal((await rows(dora)).at(-1)?.route, '#/other');
});

test('the same message again within a day counts instead of inserting, and the cap counts distinct messages only', async () => {
  const eli = await person(db, 21);
  for (let i = 0; i < 50; i++) assert.deepEqual(await report(eli, { message: 'the loop' }), { ok: true });
  const [row, ...rest] = await rows(eli);
  assert.equal(rest.length, 0, 'one row');
  assert.equal(row?.count, 50);
  assert.equal(row?.fingerprint, (await db.query("select md5('the loop') as h")).rows[0]?.h);
  assert.ok(String(row?.last_seen) >= String(row?.created_at));
  for (let i = 0; i < 19; i++) assert.deepEqual(await report(eli, { message: `other ${i}` }), { ok: true });
  assert.deepEqual(await report(eli, { message: 'a twenty-first kind' }), { ok: false, error: 'rate_limited' });
  assert.deepEqual(await report(eli, { message: 'the loop' }), { ok: true }, 'a known one still counts at the cap');
  assert.equal((await rows(eli)).length, 20);
  // a repeat after the window is a new row
  await db.query("update client_errors set last_seen = to_char((now() at time zone 'utc') - interval '2 days', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') where user_id = $1 and message = 'the loop'", [
    eli,
  ]);
  assert.deepEqual(await report(eli, { message: 'the loop' }), { ok: true });
  assert.equal((await db.query("select count(*)::int as n from client_errors where user_id = $1 and message = 'the loop'", [eli])).rows[0]?.n, 2);
});

test('each call deletes the caller rows not seen for 90 days, and nobody else', async () => {
  const fay = await person(db, 22);
  const gus = await person(db, 23);
  await report(fay, { message: 'fresh' });
  await db.query(
    "insert into client_errors (user_id, message, created_at, last_seen) values ($1, 'ancient', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z'), ($2, 'ancient gus', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')",
    [fay, gus],
  );
  assert.equal((await rows(fay)).length, 2);
  await report(fay, { message: 'trigger' });
  assert.deepEqual(
    (await rows(fay)).map((r) => r.message),
    ['fresh', 'trigger'],
  );
  assert.equal((await rows(gus)).length, 1, 'another person is untouched until they report');
  await report(gus, { message: 'gus again' });
  assert.deepEqual(
    (await rows(gus)).map((r) => r.message),
    ['gus again'],
  );
});

test('the table is closed to the Data API: no read, no write, no delete for a person or anon, and anon cannot call the function', async () => {
  await assert.rejects(
    asUser(db, ana, (c) => c.query('select * from client_errors')),
    /permission denied/,
  );
  await assert.rejects(
    asUser(db, ana, (c) => c.query("insert into client_errors (user_id, message) values ($1, 'x')", [ana])),
    /permission denied/,
  );
  await assert.rejects(
    asUser(db, ana, (c) => c.query('delete from client_errors')),
    /permission denied/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query('select * from client_errors')),
    /permission denied/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query("select public.report_error('{}'::jsonb)")),
    /permission denied for function/,
  );
});

test('export_my_data lists the person reports and delete_my_account removes them, and only theirs', async () => {
  const carl = await person(db, 4);
  const dora = await person(db, 5);
  await report(carl, { route: '#/today', message: 'carl error' });
  await report(dora, { message: 'dora error' });
  const doc = await asUser(db, carl, async (c) => (await c.query('select public.export_my_data() as r')).rows[0]?.r);
  assert.equal(doc.tables.client_errors.length, 1);
  assert.equal(doc.tables.client_errors[0].message, 'carl error');
  assert.ok(!JSON.stringify(doc).includes('dora error'));
  const res = await asUser(db, carl, async (c) => (await c.query('select public.delete_my_account() as r')).rows[0]?.r);
  assert.equal(res.deleted.client_errors, 1);
  assert.equal((await rows(carl)).length, 0);
  assert.equal((await rows(dora)).length, 1);
});
