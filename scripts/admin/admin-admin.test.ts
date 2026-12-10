// admin.ts against a scratch database: only a signed-in, not removed person can be made an admin.
process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import test from 'node:test';
import { addAuthUser, asUser } from '../../db/testing/auth-stub.ts';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { makeScratchDb } from '../../db/testing/scratch.ts';
import { listAdmins, setAdmin } from './admin.ts';

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb({ auth: 'full' });
});
test.after(() => db.close());

const add = async (n: number, { bound = true, removed = false }: { bound?: boolean; removed?: boolean } = {}): Promise<string> => {
  if (bound) await addAuthUser(db, { id: uid(n), email: `p${n}@example.com` });
  const { rows } = await db.query('insert into allowed_users (name, email, user_id, removed_at) values ($1, $2, $3, $4) returning id', [
    `P${n}`,
    `p${n}@example.com`,
    bound ? uid(n) : null,
    removed ? '2026-01-01' : null,
  ]);
  return String(rows[0]?.id);
};

test('grant and revoke change the flag, say when nothing changed, and the admin functions then answer', async () => {
  const id = await add(1);
  const isAdmin = async (): Promise<unknown> => asUser(db, uid(1), async (c) => (await c.query('select public.is_admin() as r')).rows[0]?.r);
  assert.equal(await isAdmin(), false);
  assert.deepEqual(await setAdmin(db, id, true), { ok: true, changed: true });
  assert.deepEqual(await setAdmin(db, id, true), { ok: true, changed: false });
  assert.equal(await isAdmin(), true);
  assert.deepEqual(
    (await listAdmins(db)).map((a) => a.name),
    ['P1'],
  );
  assert.deepEqual(await setAdmin(db, id, false), { ok: true, changed: true });
  assert.equal(await isAdmin(), false);
});

test('a person who has not signed in, a removed person and an unknown id cannot be made an admin', async () => {
  assert.deepEqual(await setAdmin(db, await add(2, { bound: false }), true), { ok: false, reason: 'not_bound' });
  assert.deepEqual(await setAdmin(db, await add(3, { removed: true }), true), { ok: false, reason: 'removed' });
  assert.deepEqual(await setAdmin(db, '00000000-0000-4000-8000-0000000000ff', true), { ok: false, reason: 'unknown_person' });
  assert.deepEqual(await listAdmins(db), []);
});
