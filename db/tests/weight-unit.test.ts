// set_weight_unit(): the person's kg or lb, kg by default, errors as values, one person at a time, and the
// column is readable through the row's select policy but never writable with a table update.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser } from '../testing/auth-stub.ts';
import type { Row, ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
  await db.query('insert into preferences (user_id) values ($1), ($2)', [ana, bia]);
});
test.after(() => db.close());

const set = (who: string, unit: unknown): Promise<Row> => asUser(db, who, async (c) => (await c.query('select public.set_weight_unit($1) as r', [unit])).rows[0]?.r);
const read = async (who: string): Promise<unknown> => asUser(db, who, async (c) => (await c.query('select weight_unit from preferences')).rows[0]?.weight_unit);

test('kg until the person picks lb; the app reads it back; another person is untouched', async () => {
  assert.equal(await read(ana), 'kg');
  assert.deepEqual(await set(ana, 'lb'), { ok: true, weight_unit: 'lb' });
  assert.equal(await read(ana), 'lb');
  assert.equal(await read(bia), 'kg');
  assert.deepEqual(await set(ana, 'kg'), { ok: true, weight_unit: 'kg' });
  assert.equal(await read(ana), 'kg');
});

test('anything but kg or lb is refused as a value and changes nothing', async () => {
  await set(bia, 'lb');
  for (const unit of ['LB', 'lbs', 'stone', '', null]) assert.deepEqual(await set(bia, unit), { ok: false, error: 'invalid' }, String(unit));
  assert.equal(await read(bia), 'lb');
});

test('no preferences row, a removed person and no subject are refused as values', async () => {
  const carl = await person(db, 3);
  assert.deepEqual(await set(carl, 'lb'), { ok: false, error: 'not_found' });
  const dora = await person(db, 4, { removed: true });
  assert.deepEqual(await set(dora, 'lb'), { ok: false, error: 'not_enrolled' });
  assert.deepEqual((await db.query("select public.set_weight_unit('lb') as r")).rows[0]?.r, { ok: false, error: 'not_signed_in' });
});

test('a table update is refused, and save_profile leaves the unit alone', async () => {
  await assert.rejects(
    asUser(db, ana, (c) => c.query("update preferences set weight_unit = 'lb'")),
    /permission denied/,
  );
  await set(ana, 'lb');
  await asUser(db, ana, (c) =>
    c.query("select public.save_profile('submit', $1::jsonb)", [
      JSON.stringify({ experience: 'beginner', goal: 'strength', days_min: 3, days_max: 4, session_minutes: 45, equipment: ['barbell'], avoid_equipment: [], injuries: [] }),
    ]),
  );
  assert.equal(await read(ana), 'lb');
});
