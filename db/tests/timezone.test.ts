// set_timezone() of migration 012: validated against pg_timezone_names, errors as values, one person
// at a time, and the column is not touched by save_profile.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asAnon, asUser } from '../testing/auth-stub.ts';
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

const set = (who: string, tz: unknown): Promise<Row> => asUser(db, who, async (c) => (await c.query('select public.set_timezone($1) as r', [tz])).rows[0]?.r);
const stored = async (who: string): Promise<unknown> => (await db.query('select timezone from preferences where user_id = $1', [who])).rows[0]?.timezone;

test('the zone is unset until the app sends it, and a valid IANA name is stored (the same name again is fine)', async () => {
  assert.equal(await stored(ana), null);
  assert.deepEqual(await set(ana, 'Europe/Lisbon'), { ok: true, timezone: 'Europe/Lisbon' });
  assert.equal(await stored(ana), 'Europe/Lisbon');
  assert.deepEqual(await set(ana, 'Europe/Lisbon'), { ok: true, timezone: 'Europe/Lisbon' });
  assert.deepEqual(await set(ana, 'Pacific/Auckland'), { ok: true, timezone: 'Pacific/Auckland' });
  assert.equal(await stored(ana), 'Pacific/Auckland');
  assert.equal(await stored(bia), null, 'another person is untouched');
});

test('an unknown zone, an empty or null name and a long name are refused as values and change nothing', async () => {
  for (const tz of ['Mars/Olympus', '', 'Europe/Lisbonn', 'x'.repeat(65), null]) {
    assert.deepEqual(await set(ana, tz), { ok: false, error: 'invalid' }, String(tz));
  }
  assert.equal(await stored(ana), 'Pacific/Auckland');
});

test('only Area/City names and UTC are accepted: the legacy and POSIX names that pg_timezone_names also lists are refused', async () => {
  for (const tz of ['EST5EDT', 'CET', 'GMT', 'Zulu', 'PST8PDT', 'Universal']) {
    assert.deepEqual(await set(bia, tz), { ok: false, error: 'invalid' }, tz);
  }
  assert.deepEqual(await set(bia, 'UTC'), { ok: true, timezone: 'UTC' });
  assert.deepEqual(await set(bia, 'Etc/GMT+3'), { ok: true, timezone: 'Etc/GMT+3' });
  assert.deepEqual(await set(bia, 'America/Argentina/Buenos_Aires'), { ok: true, timezone: 'America/Argentina/Buenos_Aires' });
  await db.query('update preferences set timezone = null where user_id = $1', [bia]);
});

test('a person with no preferences row, and a caller with no subject, are refused as values', async () => {
  const carl = await person(db, 3);
  assert.deepEqual(await set(carl, 'UTC'), { ok: false, error: 'not_found' });
  const r = await db.query("select public.set_timezone('UTC') as r");
  assert.deepEqual(r.rows[0]?.r, { ok: false, error: 'not_signed_in' });
});

test('anon cannot call it, and a person cannot write the column with a table update', async () => {
  await assert.rejects(
    asAnon(db, (c) => c.query("select public.set_timezone('UTC')")),
    /permission denied for function/,
  );
  await assert.rejects(
    asUser(db, ana, (c) => c.query("update preferences set timezone = 'UTC'")),
    /permission denied/,
  );
});

test('the profile the app reads carries the stored zone (preferences.timezone is selectable), save_profile leaves it alone', async () => {
  const row = await asUser(db, ana, async (c) => (await c.query('select timezone from preferences')).rows[0]);
  assert.deepEqual(row, { timezone: 'Pacific/Auckland' });
  await asUser(db, ana, (c) =>
    c.query("select public.save_profile('submit', $1::jsonb)", [
      JSON.stringify({ experience: 'beginner', goal: 'strength', days_min: 3, days_max: 4, session_minutes: 45, equipment: ['barbell'], avoid_equipment: [], injuries: [] }),
    ]),
  );
  assert.equal(await stored(ana), 'Pacific/Auckland');
});
