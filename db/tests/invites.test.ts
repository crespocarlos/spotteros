// redeem_invite(code): a one-use, hashed, expiring code lets a signed-in person onto the list.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { INVITE_REQUIRED_MESSAGE, INVITE_REQUIRED_PATTERN } from '../../lib/auth/inviteOnly.ts';
import { addAuthUser, asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person, uid } from './fixtures.ts';

let db: ScratchDb;
test.before(async () => {
  db = await makeRlsDb();
});
test.after(() => db.close());

const hashOf = (code: string): string => createHash('sha256').update(code).digest('hex');
let counter = 0;
/** A fresh 32-hex code stored as the CLI stores it. */
async function invite(name = 'Friend', { expiresInMs = 3600_000, revoked = false }: { expiresInMs?: number; revoked?: boolean } = {}): Promise<string> {
  counter += 1;
  const code = counter.toString(16).padStart(32, 'a');
  await db.query('insert into invites (code_hash, name, expires_at, revoked_at) values ($1, $2, $3, $4)', [
    hashOf(code),
    name,
    new Date(Date.now() + expiresInMs).toISOString(),
    revoked ? new Date().toISOString() : null,
  ]);
  return code;
}

let next = 100;
/** A signed-in person who is not on the list. */
async function newcomer(email?: string, opts: { confirmed?: boolean; provider?: string } = {}): Promise<string> {
  next += 1;
  await addAuthUser(db, { id: uid(next), email: email ?? `new${next}@example.com`, ...opts });
  return uid(next);
}

type Reply = { ok: boolean; error?: string; name?: string };
const redeem = (who: string, code: unknown): Promise<Reply> => asUser(db, who, async (c) => (await c.query('select public.redeem_invite($1) as r', [code])).rows[0]?.r);
const attempts = async (who: string): Promise<number> => Number((await db.query('select count(*) as n from invite_attempts where user_id = $1', [who])).rows[0]?.n);

test('a valid code lets a confirmed person in: the row is made from their address, bound, with an empty profile, and enrollment() lands on onboarding', async () => {
  const who = await newcomer('  Mixed.Case@Example.COM ');
  const code = await invite('Mia Costa');
  assert.deepEqual(await redeem(who, code), { ok: true, name: 'Mia Costa' });
  const row = (await db.query('select * from allowed_users where user_id = $1', [who])).rows[0];
  assert.equal(row?.name, 'Mia Costa');
  assert.match(String(row?.id), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(row?.email, 'mixed.case@example.com');
  assert.equal(row?.removed_at, null);
  assert.equal(Number((await db.query('select count(*) as n from preferences where user_id = $1', [who])).rows[0]?.n), 1);
  const state = await asUser(db, who, async (c) => (await c.query('select public.enrollment() as r')).rows[0]?.r);
  assert.equal(state.state, 'needs_preferences');
  const stored = (await db.query('select code_hash, used_by, used_at from invites where code_hash = $1', [hashOf(code)])).rows[0];
  assert.equal(stored?.used_by, who);
  assert.ok(stored?.used_at);
  assert.ok(!JSON.stringify((await db.query('select * from invites')).rows).includes(code), 'the code itself is never stored');
});

test('a code works once: the second person gets invalid_code and the failure is counted', async () => {
  const code = await invite();
  const first = await newcomer();
  const second = await newcomer();
  assert.equal((await redeem(first, code)).ok, true);
  assert.deepEqual(await redeem(second, code), { ok: false, error: 'invalid_code' });
  assert.equal(await attempts(second), 1);
  assert.equal(await attempts(first), 0);
  assert.equal(Number((await db.query('select count(*) as n from allowed_users where user_id = $1', [second])).rows[0]?.n), 0);
});

test('two calls back to back with one code: exactly one wins', async () => {
  const code = await invite('Twin');
  const [a, b] = [await newcomer(), await newcomer()];
  const results = await Promise.all([redeem(a, code), redeem(b, code)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.filter((r) => r.error === 'invalid_code').length, 1);
});

test('an expired, a revoked and an unknown code are all invalid_code, and nothing is consumed or created', async () => {
  for (const code of [await invite('Old', { expiresInMs: -1000 }), await invite('Revoked', { revoked: true }), 'f'.repeat(32), 'not a code', '', null]) {
    const who = await newcomer(); // one person per guess: the per-person limit is another test
    assert.deepEqual(await redeem(who, code), { ok: false, error: 'invalid_code' }, String(code));
    assert.equal(Number((await db.query('select count(*) as n from allowed_users where user_id = $1', [who])).rows[0]?.n), 0);
  }
  assert.equal(Number((await db.query('select count(*) as n from invites where used_at is not null and name in ($1, $2)', ['Old', 'Revoked'])).rows[0]?.n), 0);
});

test('the code may be typed with spaces, dashes and capitals', async () => {
  const code = await invite('Typed');
  const grouped =
    code
      .toUpperCase()
      .match(/.{1,4}/g)
      ?.join('-') ?? '';
  assert.equal((await redeem(await newcomer(), ` ${grouped} `)).ok, true);
});

test('five failed attempts in an hour lock that person out, even for a correct code; another person is not affected', async () => {
  const guesser = await newcomer();
  for (let i = 0; i < 5; i++) assert.equal((await redeem(guesser, 'e'.repeat(32))).error, 'invalid_code');
  const good = await invite('Locked');
  assert.deepEqual(await redeem(guesser, good), { ok: false, error: 'too_many_attempts' });
  assert.equal(await attempts(guesser), 5, 'a refused call is not counted again');
  assert.equal((await redeem(await newcomer(), good)).ok, true, 'someone else may use that code');
  // an attempt older than an hour no longer counts
  await db.query("update invite_attempts set at = '2000-01-01T00:00:00.000Z' where user_id = $1", [guesser]);
  assert.equal((await redeem(guesser, await invite('Later'))).ok, true);
});

test('the limit counts the normalised address too: throwaway accounts on one mailbox share the budget', async () => {
  // plus tags, dots and googlemail.com are the same mailbox as far as Gmail is concerned
  const variants = ['a.b.c@gmail.com', 'abc+1@gmail.com', 'ab.c+x@googlemail.com', 'A.BC+2@GMAIL.com', 'abc@gmail.com'];
  for (const v of variants) {
    const who = await newcomer(v);
    assert.equal((await redeem(who, 'e'.repeat(32))).error, 'invalid_code', v);
  }
  const sixth = await newcomer('a.bc+late@gmail.com');
  const good = await invite('Mailbox');
  assert.deepEqual(await redeem(sixth, good), { ok: false, error: 'too_many_attempts' }, 'a sixth account on the same mailbox is refused, even with a correct code');
  assert.equal(await attempts(sixth), 0, 'a refused call is not counted again');
  // another mailbox is not affected
  assert.equal((await redeem(await newcomer('other@gmail.com'), good)).ok, true);
});

test('plus tags are removed for every domain, dots only for Gmail; the key is stored lower case', async () => {
  const keys = (await db.query("select public.normalise_email(a) as k from unnest(array[' Mia.Costa+x@Example.com ', 'mia.costa@example.com', 'M.i.a@googlemail.com', 'weird']) a")).rows.map(
    (r) => r.k,
  );
  assert.deepEqual(keys, ['mia.costa@example.com', 'mia.costa@example.com', 'mia@gmail.com', 'weird']);
  // dotted example.com addresses are different people
  const a = await newcomer('x.y@example.org');
  await redeem(a, 'e'.repeat(32));
  const b = await newcomer('xy@example.org');
  assert.equal((await redeem(b, 'e'.repeat(32))).error, 'invalid_code');
  assert.equal(Number((await db.query("select count(*) as n from invite_attempts where email_key = 'x.y@example.org'")).rows[0]?.n), 1);
});

test('the all-people count is alert-only: 500 failures an hour never refuse anyone, and a correct code still works', async () => {
  const d = await makeRlsDb();
  try {
    await addAuthUser(d, { id: uid(900), email: 'late@example.com' });
    await d.query("insert into invite_attempts (user_id, email_key) select gen_random_uuid(), 'x' || g || '@example.com' from generate_series(1, 600) g");
    const code = 'c'.repeat(32);
    await d.query('insert into invites (code_hash, name, expires_at) values ($1, $2, $3)', [hashOf(code), 'X', new Date(Date.now() + 60000).toISOString()]);
    const r = await asUser(d, uid(900), async (c) => (await c.query('select public.redeem_invite($1) as r', [code])).rows[0]?.r);
    assert.equal(r.ok, true);
    const wrong = await asUser(d, uid(900), async (c) => (await c.query('select public.redeem_invite($1) as r', ['0'.repeat(32)])).rows[0]?.r);
    assert.notEqual(wrong.error, 'try_later');
    const src = (await d.query("select prosrc from pg_proc where proname = 'redeem_invite'")).rows[0]?.prosrc as string;
    assert.ok(!src.includes('try_later'), 'no global refusal');
    assert.match(src, /raise warning/);
  } finally {
    await d.close();
  }
});

test('two invites with the same name make two rows with distinct ids', async () => {
  const people = [await newcomer(), await newcomer()];
  for (const who of people) {
    const r = await redeem(who, await invite('Ana Silva'));
    assert.deepEqual(r, { ok: true, name: 'Ana Silva' });
  }
  const rows = (await db.query('select id, user_id from allowed_users where name = $1 and user_id = any($2::uuid[])', ['Ana Silva', people])).rows;
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0]?.id, rows[1]?.id);
});

test('an existing row for the person or their address is answered without a change: already_enrolled, removed', async () => {
  const code = await invite('Nope');
  const enrolled = await person(db, 40, { email: 'enrolled@example.com' });
  assert.deepEqual(await redeem(enrolled, code), { ok: false, error: 'already_enrolled' });
  const removed = await person(db, 41, { email: 'removed@example.com', removed: true });
  assert.deepEqual(await redeem(removed, code), { ok: false, error: 'removed' });
  // a row waiting for this address, not yet bound
  const pending = await newcomer('pending@example.com');
  await db.query("insert into allowed_users (name, email) values ('Pend', 'Pending@Example.com')");
  assert.deepEqual(await redeem(pending, code), { ok: false, error: 'already_enrolled' });
  assert.equal((await db.query("select user_id from allowed_users where name = 'Pend'")).rows[0]?.user_id, null, 'not bound by a redeem');
  assert.equal(Number((await db.query('select count(*) as n from invites where code_hash = $1 and used_at is null', [hashOf(code)])).rows[0]?.n), 1, 'the code is still there');
  assert.equal(await attempts(enrolled), 0);
});

test('an unconfirmed address, or a provider that is not google or email, cannot redeem and consumes nothing', async () => {
  const code = await invite('Unconfirmed');
  assert.deepEqual(await redeem(await newcomer(undefined, { confirmed: false }), code), { ok: false, error: 'email_not_verified' });
  assert.deepEqual(await redeem(await newcomer(undefined, { provider: 'github' }), code), { ok: false, error: 'email_not_verified' });
  assert.equal((await redeem(await newcomer(), code)).ok, true, 'the code is intact');
});

test('RLS: no table grant on invites or invite_attempts, anon cannot call, no subject is refused, and an unknown subject is refused', async () => {
  for (const t of ['invites', 'invite_attempts']) {
    await assert.rejects(
      asUser(db, uid(1), (c) => c.query(`select * from ${t}`)),
      /permission denied/,
    );
    await assert.rejects(
      asAnon(db, (c) => c.query(`select * from ${t}`)),
      /permission denied/,
    );
    await assert.rejects(
      asUser(db, uid(1), (c) => c.query(`insert into ${t} default values`)),
      /permission denied/,
    );
  }
  await assert.rejects(
    asAnon(db, (c) => c.query("select public.redeem_invite('x')")),
    /permission denied for function/,
  );
  await assert.rejects(
    asNobody(db, (c) => c.query("select public.redeem_invite('x')")),
    /not signed in/,
  );
  await assert.rejects(redeem(uid(9999), 'x'), /not signed in/);
});

test('deleting the account removes the redeemed invite and the attempts, by id and by address', async () => {
  const who = await newcomer('gone.person@gmail.com');
  await redeem(who, 'd'.repeat(32));
  const other = await newcomer('goneperson+x@gmail.com'); // a second account on the same mailbox
  await redeem(other, 'd'.repeat(32));
  const code = await invite('Leaving');
  assert.equal((await redeem(who, code)).ok, true);
  await asUser(db, who, (c) => c.query('select public.delete_my_account()'));
  assert.equal(Number((await db.query('select count(*) as n from invites where code_hash = $1', [hashOf(code)])).rows[0]?.n), 0, 'the invite, with the name the owner typed, is gone');
  assert.equal(await attempts(who), 0);
  assert.equal(await attempts(other), 0, 'the same mailbox under another account is cleared too');
});

test('an invite row that cannot be deleted with the account is revoked: nobody else can redeem its code', async () => {
  const who = await newcomer();
  const code = await invite('Leaving Too');
  assert.equal((await redeem(who, code)).ok, true);
  // Something that points at the row, so the delete breaks a constraint and the fallback runs.
  await db.query('create table invite_refs (invite_id bigint references invites (id))');
  try {
    await db.query('insert into invite_refs (invite_id) select id from invites where code_hash = $1', [hashOf(code)]);
    await asUser(db, who, (c) => c.query('select public.delete_my_account()'));
    const row = (await db.query('select name, used_by, used_at, revoked_at from invites where code_hash = $1', [hashOf(code)])).rows[0];
    assert.equal(row?.name, 'deleted', 'the row is kept, without the name');
    assert.equal(row?.used_by, null);
    assert.ok(row?.used_at, 'the code stays spent: listings still show it as used');
    assert.ok(row?.revoked_at, 'and it is revoked as well');
    assert.deepEqual(await redeem(await newcomer(), code), { ok: false, error: 'invalid_code' });
  } finally {
    await db.query('drop table invite_refs');
  }
});

// ---------------------------------------------------------------------------
// Invite first (019): reserve_invite(code, email) before the account exists, and the Before User
// Created hook that lets in only a listed or reserved address.
// ---------------------------------------------------------------------------

const reserve = (code: unknown, email: unknown): Promise<Reply> => asAnon(db, async (c) => (await c.query('select public.reserve_invite($1, $2) as r', [code, email])).rows[0]?.r);

type HookReply = { error?: { http_code: number; message: string } };
/** Call the hook the way Supabase Auth does: as supabase_auth_admin, with the user about to be created. */
const hook = (email: string | null): Promise<HookReply> =>
  db.pglite.transaction(async (tx) => {
    await tx.exec('set local role supabase_auth_admin');
    const r = await tx.query<{ r: HookReply }>('select public.hook_before_user_created($1::jsonb) as r', [JSON.stringify({ metadata: { name: 'before-user-created' }, user: { email } })]);
    return r.rows[0]?.r ?? {};
  });
const allowed = (r: HookReply): boolean => r.error === undefined;
const count = async (sql: string, params: unknown[]): Promise<number> => Number((await db.query(sql, params)).rows[0]?.n);

test('reserve_invite: anon reserves a valid code for the lowercased address, for an hour, without consuming it', async () => {
  const code = await invite('Reserved');
  assert.deepEqual(await reserve(code, '  New.Friend@Example.COM '), { ok: true });
  const row = (await db.query("select expires_at from invite_reservations where email = 'new.friend@example.com'")).rows[0];
  assert.ok(row, 'stored lower case and trimmed');
  const minutes = (Date.parse(String(row?.expires_at)) - Date.now()) / 60000;
  assert.ok(minutes > 55 && minutes <= 60, `expires in about an hour, got ${minutes}`);
  assert.equal(await count('select count(*) as n from invites where code_hash = $1 and used_at is null', [hashOf(code)]), 1, 'the code is not consumed');
  assert.deepEqual(await reserve(code, 'new.friend@example.com'), { ok: true }, 'a repeat renews the same row');
  assert.equal(await count('select count(*) as n from invite_reservations where email = $1', ['new.friend@example.com']), 1);
  // the person then signs in and redeems as before; consuming the code drops its reservations
  assert.equal((await redeem(await newcomer('new.friend@example.com'), code)).ok, true);
  assert.equal(await count('select count(*) as n from invite_reservations where email = $1', ['new.friend@example.com']), 0, 'retention: gone once the code is used');
});

test('reserve_invite: a used, expired, revoked or unknown code is invalid_code and writes nothing', async () => {
  const used = await invite('Used');
  await redeem(await newcomer(), used);
  const cases = [used, await invite('Old', { expiresInMs: -1000 }), await invite('Revoked', { revoked: true }), 'f'.repeat(32), 'nope', null];
  for (const [i, code] of cases.entries()) {
    const email = `refused${i}@example.com`;
    assert.deepEqual(await reserve(code, email), { ok: false, error: 'invalid_code' }, String(code));
    assert.equal(await count('select count(*) as n from invite_reservations where email = $1', [email]), 0);
  }
});

test('reserve_invite: anonymous failures leave invite_attempts untouched and never lock redeem_invite out', async () => {
  const before = await count('select count(*) as n from invite_attempts', []);
  for (let i = 0; i < 8; i++) assert.equal((await reserve('e'.repeat(32), 'untouched@gmail.com')).error, 'invalid_code');
  assert.equal(await count('select count(*) as n from invite_attempts', []), before, 'nothing logged');
  const good = await invite('Untouched');
  assert.deepEqual(await reserve(good, 'untouched@gmail.com'), { ok: true }, 'a correct code still reserves');
  assert.deepEqual(await redeem(await newcomer('untouched@gmail.com'), good), { ok: true, name: 'Untouched' }, 'redeem_invite keeps its whole budget');
});

test('reserve_invite: an address without @ or over 320 characters is invalid_email', async () => {
  const code = await invite();
  for (const email of ['no-at-sign', '@example.com', '', null, `${'a'.repeat(320)}@example.com`]) {
    assert.deepEqual(await reserve(code, email), { ok: false, error: 'invalid_email' }, String(email));
  }
});

test('reserve_invite: at most five addresses per code in total, expired reservations included', async () => {
  const code = await invite('Shared');
  for (let i = 0; i < 5; i++) assert.deepEqual(await reserve(code, `crowd${i}@example.com`), { ok: true });
  // an hour later the five have expired, but they still count while the invite is open
  const lapsed = new Date(Date.now() - 60_000).toISOString();
  await db.query("update invite_reservations set expires_at = $1 where email like 'crowd%@example.com'", [lapsed]);
  assert.deepEqual(await reserve(code, 'crowd5@example.com'), { ok: false, error: 'too_many_attempts' });
  assert.deepEqual(await reserve(code, 'crowd0@example.com'), { ok: true }, 'an address already reserved may renew');
});

test('reserve_invite cleans up only the reservations of an expired invite; an open invite keeps its own, however old', async () => {
  const open = await invite('Open');
  await reserve(open, 'old@example.com');
  await db.query("update invite_reservations set expires_at = '2000-01-01T00:00:00.000Z' where email = 'old@example.com'");
  const closing = await invite('Closing');
  await reserve(closing, 'closing@example.com');
  await db.query("update invites set expires_at = '2000-01-01T00:00:00.000Z' where code_hash = $1", [hashOf(closing)]);

  await reserve(await invite(), 'trigger.cleanup@example.com');
  const left = (await db.query("select email from invite_reservations where email in ('old@example.com', 'closing@example.com')")).rows.map((r) => r.email);
  assert.deepEqual(left, ['old@example.com'], 'long expired but its invite is open: kept, it still counts toward the cap');
  assert.equal(allowed(await hook('old@example.com')), false, 'a kept expired reservation never lets anyone in');
});

test('retention: revoking an invite, or deleting the person, drops the reservation', async () => {
  const revoked = await invite('Revoke Me');
  await reserve(revoked, 'revoke.me@example.com');
  await db.query('update invites set revoked_at = $1 where code_hash = $2', [new Date().toISOString(), hashOf(revoked)]);
  assert.equal(await count('select count(*) as n from invite_reservations where email = $1', ['revoke.me@example.com']), 0);

  const leaving = await person(db, 70, { email: 'Leaving.Soon@example.com' });
  await reserve(await invite('Second Code'), 'leaving.soon@example.com');
  await asUser(db, leaving, (c) => c.query('select public.delete_my_account()'));
  assert.equal(await count('select count(*) as n from invite_reservations where email = $1', ['leaving.soon@example.com']), 0, 'delete_my_account removes it');
});

test('hook: allows a listed address (any case), refuses a removed person and an unknown address with the invite-only message', async () => {
  await person(db, 60, { email: 'listed@example.com' });
  await db.query("insert into allowed_users (name, email) values ('By Hand', 'by.hand@example.com')");
  await person(db, 61, { email: 'gone@example.com', removed: true });
  assert.deepEqual(await hook('Listed@Example.COM'), {});
  assert.ok(allowed(await hook('by.hand@example.com')), 'enrolled by hand, never signed in');
  for (const email of ['gone@example.com', 'stranger@example.com', '', null]) {
    assert.deepEqual(await hook(email), { error: { http_code: 403, message: INVITE_REQUIRED_MESSAGE } }, String(email));
  }
  assert.match(INVITE_REQUIRED_MESSAGE, INVITE_REQUIRED_PATTERN, 'the app recognises the message the hook sends');
});

test('hook: allows a reserved address until the reservation expires or its invite is no longer open', async () => {
  const code = await invite('Hooked');
  assert.equal(allowed(await hook('hooked@example.com')), false, 'not before the reservation');
  await reserve(code, 'Hooked@Example.com');
  assert.ok(allowed(await hook('HOOKED@example.com')));
  await db.query("update invite_reservations set expires_at = '2000-01-01T00:00:00.000Z' where email = 'hooked@example.com'");
  assert.equal(allowed(await hook('hooked@example.com')), false, 'expired');

  const revoked = await invite('Revoked Later');
  await reserve(revoked, 'revoked.later@example.com');
  await db.query('update invites set revoked_at = $1 where code_hash = $2', [new Date().toISOString(), hashOf(revoked)]);
  assert.equal(allowed(await hook('revoked.later@example.com')), false, 'the invite was revoked after the reservation');
});

test('hook and reserve_invite: only supabase_auth_admin runs the hook, and nobody reads the reservations', async () => {
  await assert.rejects(
    asAnon(db, (c) => c.query(`select public.hook_before_user_created('{}'::jsonb)`)),
    /permission denied for function/,
  );
  await assert.rejects(
    asUser(db, uid(1), (c) => c.query(`select public.hook_before_user_created('{}'::jsonb)`)),
    /permission denied for function/,
  );
  for (const run of [asAnon, (d: ScratchDb, fn: Parameters<typeof asAnon>[1]) => asUser(d, uid(1), fn)]) {
    await assert.rejects(
      run(db, (c) => c.query('select * from invite_reservations')),
      /permission denied/,
    );
  }
  await assert.rejects(
    db.pglite.transaction(async (tx) => {
      await tx.exec('set local role supabase_auth_admin');
      await tx.query("select public.reserve_invite('x', 'a@b.c')");
    }),
    /permission denied for function/,
  );
});
