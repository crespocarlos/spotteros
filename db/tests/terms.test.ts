// accept_terms(version): the acceptance of the privacy notice is recorded on the person's own row, and
// enrollment() reports the accepted version.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
let gone: string;
test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
  gone = await person(db, 3, { removed: true });
});
test.after(() => db.close());

const accept = (who: string, version: unknown) => asUser(db, who, async (c) => (await c.query('select public.accept_terms($1) as r', [version])).rows[0]?.r);
const enrollment = (who: string) => asUser(db, who, async (c) => (await c.query('select public.enrollment() as r')).rows[0]?.r);
const rowOf = async (userId: string) => (await db.query('select terms_version, terms_at, terms_first_at from allowed_users where user_id = $1', [userId])).rows[0];

test('before any acceptance the answer of enrollment() has no termsVersion and the row has no terms', async () => {
  assert.deepEqual(await rowOf(ana), { terms_version: null, terms_at: null, terms_first_at: null });
  assert.equal((await enrollment(ana)).termsVersion, undefined);
});

test('accepting records the version and the time on the caller own row only, and enrollment() reports it', async () => {
  assert.deepEqual(await accept(ana, '2026-11'), { ok: true, version: '2026-11' });
  const mine = await rowOf(ana);
  assert.equal(mine?.terms_version, '2026-11');
  assert.match(mine?.terms_at, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.deepEqual(await rowOf(bia), { terms_version: null, terms_at: null, terms_first_at: null }, "someone else's row is untouched");
  assert.equal((await enrollment(ana)).termsVersion, '2026-11');
  assert.equal((await enrollment(bia)).termsVersion, undefined);
});

test('a newer version replaces the older one (the app asks again when TERMS_VERSION changes)', async () => {
  const first = (await rowOf(ana))?.terms_first_at;
  assert.match(first, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  await db.query("update allowed_users set terms_first_at = '2020-01-01 00:00:00', terms_at = '2020-01-01 00:00:00' where user_id = $1", [ana]);
  await accept(ana, '2027-01');
  const row = await rowOf(ana);
  assert.equal(row?.terms_version, '2027-01');
  assert.equal(row?.terms_first_at, '2020-01-01 00:00:00', 'the first acceptance time is kept');
  assert.notEqual(row?.terms_at, '2020-01-01 00:00:00', 'the latest is updated');
});

test('the stored version is never lowered', async () => {
  assert.deepEqual(await accept(ana, '2026-11'), { ok: false, error: 'older_version' });
  assert.equal((await rowOf(ana))?.terms_version, '2027-01');
  assert.deepEqual(await accept(ana, '2027-01'), { ok: true, version: '2027-01' }, 'the same version again is fine');
});

test('a version may carry a digest of the operator facts: within a month the submitted one is stored, an earlier month is refused', async () => {
  // A digest names facts and has no order: a "lower" one in the same month is a change, not an older version.
  for (const v of ['2027-01.0a1b2c3d', '2027-01.ffffffff', '2027-01.00000000']) {
    assert.deepEqual(await accept(ana, v), { ok: true, version: v }, v);
    assert.equal((await rowOf(ana))?.terms_version, v);
  }
  // A build that knows months only (a phone still holding the previous one) overwrites the digest; the new build asks once more.
  assert.deepEqual(await accept(ana, '2027-01'), { ok: true, version: '2027-01' });
  assert.equal((await rowOf(ana))?.terms_version, '2027-01');
  await accept(ana, '2027-01.0a1b2c3d');
  for (const stale of ['2026-12', '2026-12.ffffffff']) {
    assert.deepEqual(await accept(ana, stale), { ok: false, error: 'older_version' }, stale);
  }
  assert.equal((await rowOf(ana))?.terms_version, '2027-01.0a1b2c3d');
  assert.deepEqual(await accept(ana, '2027-02'), { ok: true, version: '2027-02' }, 'a later month replaces a digest version');
  assert.equal((await enrollment(ana)).termsVersion, '2027-02');
});

test('versions are YYYY-MM or YYYY-MM.<8 hex>: other shapes and months are invalid, and the column refuses them too', async () => {
  for (const v of [
    '2026-13',
    '2026-00',
    '2026-1',
    '26-11',
    '2026-11-01',
    'v1',
    '2026-11.',
    '2026-11.abc',
    '2026-11.ABCDEF12',
    '2026-11.0a1b2c3d4',
    '2026-11.0a1b2c3g',
    '2026-11-0a1b2c3d',
    '2026-11.0a1b2c3d\n',
  ]) {
    assert.deepEqual(await accept(bia, v), { ok: false, error: 'invalid_version' }, JSON.stringify(v));
  }
  await assert.rejects(db.query("update allowed_users set terms_version = 'v1' where user_id = $1", [bia]), /check constraint/);
  await assert.rejects(db.query("update allowed_users set terms_version = '2026-11.xyz' where user_id = $1", [bia]), /check constraint/);
});

test('refusals are values: a bad version, a person who is not enrolled, a removed person', async () => {
  for (const v of [null, '', ' ', 'a b', 'x'.repeat(41), "1'; drop table allowed_users; --"]) {
    assert.deepEqual(await accept(bia, v), { ok: false, error: 'invalid_version' }, JSON.stringify(v));
  }
  assert.equal((await rowOf(bia))?.terms_version, null);
  assert.deepEqual(await accept(gone, '2026-11'), { ok: false, error: 'removed' });
  assert.equal((await rowOf(gone))?.terms_version, null);
  const stranger = '00000000-0000-4000-8000-000000000099';
  assert.deepEqual(await accept(stranger, '2026-11'), { ok: false, error: 'not_enrolled' });
});

test('anon cannot call it and a token without a subject is refused', async () => {
  await assert.rejects(
    asAnon(db, (c) => c.query("select public.accept_terms('x')")),
    /permission denied for function/,
  );
  await assert.rejects(
    asNobody(db, (c) => c.query("select public.accept_terms('x')")),
    /not signed in/,
  );
});

test('a person cannot write terms_version with a table update: allowed_users has no grant', async () => {
  await assert.rejects(
    asUser(db, bia, (c) => c.query("update allowed_users set terms_version = 'x' where user_id = $1", [bia])),
    /permission denied/,
  );
});
