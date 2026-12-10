// The in-app admin: every admin_* function refuses anyone who is not an enrolled, not removed admin, and the
// things an admin can do are bounded (no emails, no admin removal, a code shown once, a rate limit).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { asAnon, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, ownerSession, person } from './fixtures.ts';

let db: ScratchDb;
test.before(async () => {
  db = await makeRlsDb();
});
test.after(() => db.close());

const call = <T = unknown>(who: string, sql: string, params: unknown[] = []): Promise<T> => asUser(db, who, async (c) => (await c.query(sql, params)).rows[0]?.r as T);
const makeAdmin = async (n: number, opts: { removed?: boolean } = {}): Promise<string> => {
  const id = await person(db, n, opts);
  await db.query('update allowed_users set is_admin = true where user_id = $1', [id]);
  return id;
};

type Person = { id: string; short_id: string; name: string; state: string; is_admin: boolean; email?: string; last_session_at: string | null };

const CALLS: [string, unknown[]][] = [
  ['public.admin_people()', []],
  ['public.admin_invites()', []],
  ['public.admin_create_invite($1, 7)', ['Friend']],
  ['public.admin_revoke_invite($1)', [1]],
  ['public.admin_errors(7)', []],
  ['public.admin_activity()', []],
  ['public.admin_remove_person($1::uuid, true)', ['00000000-0000-4000-8000-000000000001']],
];

test('nobody but an enrolled, not removed admin can run any admin function, and nothing changes when they try', async () => {
  const plain = await person(db, 1);
  const removedAdmin = await makeAdmin(2, { removed: true });
  const before = JSON.stringify(
    (await db.query('select (select count(*) from invites) as i, (select count(*) from admin_actions) as a, (select count(*) from allowed_users where removed_at is not null) as r')).rows,
  );
  for (const [fn, params] of CALLS) {
    for (const who of [plain, removedAdmin]) {
      await assert.rejects(call(who, `select ${fn} as r`, params), /forbidden/, `${fn} for ${who}`);
    }
    await assert.rejects(
      asAnon(db, async (c) => (await c.query(`select ${fn} as r`, params)).rows[0]),
      /permission denied/,
      `${fn} for anon`,
    );
  }
  assert.equal(
    JSON.stringify(
      (await db.query('select (select count(*) from invites) as i, (select count(*) from admin_actions) as a, (select count(*) from allowed_users where removed_at is not null) as r')).rows,
    ),
    before,
  );
  assert.equal(await call(plain, 'select public.is_admin() as r'), false);
  assert.equal(await call(removedAdmin, 'select public.is_admin() as r'), false);
});

test('a person cannot make themselves an admin: allowed_users and admin_actions are closed to the Data API', async () => {
  const plain = await person(db, 3);
  await assert.rejects(call(plain, 'update public.allowed_users set is_admin = true where user_id = $1 returning 1 as r', [plain]), /permission denied/);
  await assert.rejects(call(plain, 'select count(*) as r from public.admin_actions'), /permission denied/);
  assert.equal(await call(plain, 'select public.is_admin() as r'), false);
});

test('admin_people lists names, states and last session, never an email', async () => {
  const admin = await makeAdmin(10);
  const active = await person(db, 11);
  await db.query("insert into allowed_users (name, email) values ('Waiting', 'waiting@example.com')");
  await ownerSession(db, active, { loggedAt: '2026-03-01T10:00:00.000Z' });
  const people = (await call<Person[]>(admin, 'select public.admin_people() as r')).filter((p) => ['Person 10', 'Person 11', 'Waiting'].includes(p.name));
  const by = (name: string): Person => people.find((p) => p.name === name) as Person;
  assert.equal(by('Person 10').is_admin, true);
  assert.equal(by('Person 11').state, 'active');
  assert.equal(by('Person 11').last_session_at, '2026-03-01T10:00:00.000Z');
  assert.equal(by('Waiting').state, 'invited');
  assert.equal(by('Person 11').short_id, by('Person 11').id.slice(0, 8));
  assert.ok(!JSON.stringify(people).includes('@example.com'), 'no email leaves the database');
});

test('an invite code is made once, stored only as a hash, redeemable, revocable, and logged', async () => {
  const admin = await makeAdmin(20);
  const made = await call<{ ok: boolean; id: number; code: string; expires_at: string }>(admin, "select public.admin_create_invite('  Mia  ', 7) as r");
  assert.equal(made.ok, true);
  assert.match(made.code, /^[0-9a-f]{32}$/);
  const stored = (await db.query('select code_hash, name from invites where id = $1', [made.id])).rows[0];
  assert.equal(stored?.name, 'Mia');
  assert.equal(stored?.code_hash, createHash('sha256').update(made.code).digest('hex'));
  assert.ok(!JSON.stringify((await db.query('select * from invites')).rows).includes(made.code));
  const listed = await call<{ id: number; status: string }[]>(admin, 'select public.admin_invites() as r');
  assert.equal(listed.find((i) => i.id === made.id)?.status, 'open');
  assert.ok(!JSON.stringify(listed).includes(made.code) && !JSON.stringify(listed).includes('code_hash'));

  assert.deepEqual(await call(admin, 'select public.admin_revoke_invite($1) as r', [made.id]), { ok: true });
  assert.deepEqual(await call(admin, 'select public.admin_revoke_invite($1) as r', [made.id]), { ok: false, error: 'not_open' });
  const revoked = await call<{ id: number; status: string }[]>(admin, 'select public.admin_invites() as r');
  assert.equal(revoked.find((i) => i.id === made.id)?.status, 'revoked');

  const log = await call<{ action: string; target: string; admin: string }[]>(admin, 'select public.admin_activity() as r');
  assert.deepEqual(
    log.filter((l) => l.target === String(made.id)).map((l) => l.action),
    ['revoke_invite', 'create_invite'],
  );
});

test('invite input and rate are bounded', async () => {
  const admin = await makeAdmin(30);
  assert.deepEqual(await call(admin, "select public.admin_create_invite('   ', 7) as r"), { ok: false, error: 'invalid_name' });
  assert.deepEqual(await call(admin, 'select public.admin_create_invite($1, 7) as r', ['x'.repeat(101)]), { ok: false, error: 'invalid_name' });
  assert.deepEqual(await call(admin, "select public.admin_create_invite('A', 0) as r"), { ok: false, error: 'invalid_days' });
  assert.deepEqual(await call(admin, "select public.admin_create_invite('A', 31) as r"), { ok: false, error: 'invalid_days' });
  for (let i = 0; i < 20; i += 1) assert.equal((await call<{ ok: boolean }>(admin, "select public.admin_create_invite('Bulk', 1) as r")).ok, true);
  assert.deepEqual(await call(admin, "select public.admin_create_invite('One too many', 1) as r"), { ok: false, error: 'rate_limited' });
});

test('removing a person is two steps, locks them out at once, keeps their data, and refuses admins, unknowns and repeats', async () => {
  const admin = await makeAdmin(40);
  const other = await makeAdmin(41);
  const target = await person(db, 42);
  await ownerSession(db, target);
  const id = String((await db.query('select id from allowed_users where user_id = $1', [target])).rows[0]?.id);

  const dry = await call<{ ok: boolean; dry_run: boolean; name: string }>(admin, 'select public.admin_remove_person($1::uuid) as r', [id]);
  assert.deepEqual([dry.ok, dry.dry_run, dry.name], [true, true, 'Person 42']);
  assert.equal((await db.query('select removed_at from allowed_users where user_id = $1', [target])).rows[0]?.removed_at, null, 'the default changes nothing');

  const done = await call<{ ok: boolean; dry_run: boolean }>(admin, 'select public.admin_remove_person($1::uuid, false) as r', [id]);
  assert.deepEqual([done.ok, done.dry_run], [true, false]);
  assert.ok((await db.query('select removed_at from allowed_users where user_id = $1', [target])).rows[0]?.removed_at);
  assert.equal(Number((await db.query('select count(*) as n from sessions where user_id = $1', [target])).rows[0]?.n), 1, 'their data stays');
  assert.equal(await call(target, 'select public.is_enrolled() as r'), false, 'locked out at once');

  assert.deepEqual(await call(admin, 'select public.admin_remove_person($1::uuid, false) as r', [id]), { ok: false, error: 'already_removed' });
  assert.deepEqual(await call(admin, 'select public.admin_remove_person($1::uuid, false) as r', ['00000000-0000-4000-8000-0000000000ff']), { ok: false, error: 'unknown_person' });
  const otherId = String((await db.query('select id from allowed_users where user_id = $1', [other])).rows[0]?.id);
  assert.deepEqual(await call(admin, 'select public.admin_remove_person($1::uuid, false) as r', [otherId]), { ok: false, error: 'is_admin' });
  assert.equal(await call(other, 'select public.is_admin() as r'), true);
});

test('the error summary groups by message, counts people, and respects the window', async () => {
  const admin = await makeAdmin(50);
  const a = await person(db, 51);
  const b = await person(db, 52);
  const insert = (user: string, message: string, count: number, lastSeen: string): Promise<unknown> =>
    db.query("insert into client_errors (user_id, route, message, build, count, last_seen) values ($1, '#/plan', $2, 'abc', $3, $4)", [user, message, count, lastSeen]);
  const now = new Date().toISOString();
  await insert(a, 'boom', 2, now);
  await insert(b, 'boom', 3, now);
  await insert(a, 'old news', 1, '2020-01-01T00:00:00.000Z');
  const rows = await call<{ message: string; occurrences: number; people: number }[]>(admin, 'select public.admin_errors(7) as r');
  assert.deepEqual(
    rows.map((r) => [r.message, r.occurrences, r.people]),
    [['boom', 5, 2]],
  );
});
