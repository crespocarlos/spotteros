import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { makeScratchDb } from '../../db/testing/scratch.ts';
import { ResolveError, resolveUser, shortId } from './resolve.ts';

const ANA = 'aaaaaaaa-1111-4111-8111-111111111111';
const BIA = 'aaaaaaaa-2222-4222-8222-222222222222';
const CAL = 'cccccccc-3333-4333-8333-333333333333';
const ANA_USER = '00000000-0000-4000-8000-000000000001';

let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb();
  await db.query("INSERT INTO allowed_users (id, name, email, user_id) VALUES ($1, 'Ana', 'ana@example.com', $2)", [ANA, ANA_USER]);
  await db.query("INSERT INTO allowed_users (id, name, email) VALUES ($1, 'Bia', 'Bia.Silva@Example.com')", [BIA]);
  await db.query("INSERT INTO allowed_users (id, name, email, removed_at) VALUES ($1, 'Cal', 'cal@example.com', '2026-01-01')", [CAL]);
});
test.after(async () => {
  await db.close();
});

const failsWith = (reference: string, code: ResolveError['code']): Promise<void> =>
  assert.rejects(resolveUser(db, reference), (error: unknown) => error instanceof ResolveError && error.code === code);

test('a full id resolves with the bound account; an unbound or removed person is flagged', async () => {
  assert.deepEqual(await resolveUser(db, ANA.toUpperCase()), { id: ANA, userId: ANA_USER, name: 'Ana', email: 'ana@example.com', removed: false });
  assert.equal((await resolveUser(db, BIA)).userId, null);
  assert.equal((await resolveUser(db, CAL)).removed, true);
});

test('a unique prefix resolves with or without dashes; a shared one is ambiguous and names no one', async () => {
  assert.equal((await resolveUser(db, 'cccccccc-3333')).id, CAL);
  assert.equal((await resolveUser(db, 'cccccccc3333')).id, CAL);
  assert.equal((await resolveUser(db, 'aaaaaaaa-1')).id, ANA);
  await assert.rejects(resolveUser(db, 'aaaaaaaa'), (error: unknown) => {
    assert.ok(error instanceof ResolveError && error.code === 'ambiguous');
    assert.doesNotMatch(error.message, /ana|bia|example/i);
    assert.match(error.message, new RegExp(`${shortId(ANA)}.*${shortId(BIA)}`));
    return true;
  });
});

test('an email matches ignoring case and spaces only', async () => {
  assert.equal((await resolveUser(db, '  ANA@example.COM ')).id, ANA);
  assert.equal((await resolveUser(db, 'bia.silva@example.com')).id, BIA);
  await failsWith('bia.silva+x@example.com', 'not_found');
  await failsWith('biasilva@example.com', 'not_found');
});

test('malformed references are invalid and cannot widen a LIKE match; unknown ones are not found', async () => {
  for (const bad of ['', '   ', 'ana', 'aaaaaaa', 'aaaaaaa%', 'aaaaaaa_', '%%%%%%%%']) await failsWith(bad, 'invalid');
  await failsWith('dddddddd', 'not_found');
  await failsWith('dddddddd-0000-4000-8000-000000000000', 'not_found');
});
