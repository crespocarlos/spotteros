// invite.ts, release.ts and purge.ts against a scratch database with the full auth schema.
process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { addAuthUser, asUser } from '../../db/testing/auth-stub.ts';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { enrollUser, makeScratchDb, ROOT, serveScratchDb } from '../../db/testing/scratch.ts';
import { shortId } from '../../lib/identity/resolve.ts';
import { createInvite, hashCode, listInvites, resetAttempts, revokeInvite } from './invite.ts';
import { findUserId, purge } from './purge.ts';
import { release } from './release.ts';
import { dbHost, describeTarget } from './target.ts';

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb({ auth: 'full' });
});
test.after(() => db.close());

test('create stores only the hash, the code redeems through the database function, and list shows the state', async () => {
  const made = await createInvite(db, { name: 'Rui Pinto', days: 3 });
  assert.match(made.code, /^[0-9a-f]{32}$/);
  assert.match(made.shown, /^([0-9a-f]{4}-){7}[0-9a-f]{4}$/);
  const stored = JSON.stringify((await db.query('select * from invites')).rows);
  assert.ok(!stored.includes(made.code));
  assert.ok(stored.includes(hashCode(made.code)));
  assert.equal(hashCode(made.shown), hashCode(made.code), 'the grouped form hashes the same');
  assert.ok(Math.abs(Date.parse(made.expiresAt) - Date.now() - 3 * 86_400_000) < 60_000);

  await addAuthUser(db, { id: uid(1), email: 'rui@example.com' });
  const r = await asUser(db, uid(1), async (c) => (await c.query('select public.redeem_invite($1) as r', [made.shown])).rows[0]?.r);
  assert.deepEqual(r, { ok: true, name: 'Rui Pinto' });

  const rows = await listInvites(db);
  assert.deepEqual(
    rows.map((x) => [x.name, x.status, x.used_by]),
    [['Rui Pinto', 'used', uid(1)]],
  );
});

test('list tells open, expired and revoked apart; revoke works once and only on an open invite', async () => {
  const open = await createInvite(db, { name: 'Open' });
  const old = await createInvite(db, { name: 'Old', now: new Date(Date.now() - 20 * 86_400_000), days: 1 });
  const toRevoke = await createInvite(db, { name: 'Revoked' });
  const ids = (await db.query('select id::int as id, name from invites')).rows;
  const idOf = (name: string): number => Number(ids.find((r) => r.name === name)?.id);
  assert.equal(await revokeInvite(db, idOf('Revoked')), true);
  assert.equal(await revokeInvite(db, idOf('Revoked')), false);
  assert.equal(await revokeInvite(db, 99999), false);
  const status = Object.fromEntries((await listInvites(db)).map((x) => [x.name, x.status]));
  assert.deepEqual(status, { 'Rui Pinto': 'used', Open: 'open', Old: 'expired', Revoked: 'revoked' });
  await addAuthUser(db, { id: uid(2), email: 'late@example.com' });
  const r = await asUser(db, uid(2), async (c) => (await c.query('select public.redeem_invite($1) as r', [toRevoke.code])).rows[0]?.r);
  assert.equal(r.error, 'invalid_code');
  assert.ok(open.code && old.code);
});

test('reset-attempts clears the counters of an address and of its plus-addressed variants, and says how many', async () => {
  const redeem = (who: string) => asUser(db, who, async (c) => (await c.query('select public.redeem_invite($1) as r', ['e'.repeat(32)])).rows[0]?.r);
  for (const [i, email] of ['lock.me@gmail.com', 'lockme+2@gmail.com'].entries()) {
    await addAuthUser(db, { id: uid(30 + i), email });
    for (let n = 0; n < 3; n++) await redeem(uid(30 + i));
  }
  assert.equal((await redeem(uid(30))).error, 'too_many_attempts');
  assert.equal(await resetAttempts(db, ' LockMe@gmail.com '), 5);
  assert.equal((await redeem(uid(30))).error, 'invalid_code');
  assert.equal(await resetAttempts(db, 'nobody@example.com'), 0);
  await assert.rejects(resetAttempts(db, 'not an address'), /email/);
});

test('create refuses a blank name and a bad number of days', async () => {
  await assert.rejects(createInvite(db, { name: '  ' }), /name/);
  await assert.rejects(createInvite(db, { name: 'X', days: 0 }), /--days/);
  await assert.rejects(createInvite(db, { name: 'X', days: 31 }), /--days/);
  await assert.rejects(createInvite(db, { name: 'X', days: 1.5 }), /--days/);
});

test('release frees a bound row in one transaction and the next sign-in remaps the data', async () => {
  await addAuthUser(db, { id: uid(10), email: 'old@example.com' });
  const rel = await enrollUser(db, { name: 'Rel', email: 'rel@example.com', userId: uid(10) });
  await db.query("insert into schedules (user_id, content) values ($1, '{}')", [uid(10)]);
  await db.query("insert into sessions (workout, day, logged_at, user_id) values ('W', 'D', 'now', $1)", [uid(10)]);
  assert.deepEqual(await release(db, '99999999-9999-4999-8999-999999999999'), { ok: false, reason: 'unknown_person' });
  assert.deepEqual(await release(db, rel), { ok: true, previousUserId: uid(10) });
  assert.deepEqual((await db.query('select user_id, previous_user_id from allowed_users where id = $1', [rel])).rows[0], { user_id: null, previous_user_id: uid(10) });
  assert.equal(Number((await db.query('select count(*) as n from schedules where user_id = $1', [uid(10)])).rows[0]?.n), 0);
  assert.deepEqual(await release(db, rel), { ok: false, reason: 'not_bound' });
  await addAuthUser(db, { id: uid(11), email: 'rel@example.com' });
  const state = await asUser(db, uid(11), async (c) => (await c.query('select public.enrollment() as r')).rows[0]?.r);
  assert.notEqual(state.error, 'account_conflict');
  assert.equal(Number((await db.query('select count(*) as n from sessions where user_id = $1', [uid(11)])).rows[0]?.n), 1, 'the sessions moved to the new id');
});

test('purge deletes what the person delete would, finds an id by address, and refuses a bad id', async () => {
  await addAuthUser(db, { id: uid(20), email: 'half@example.com' });
  await enrollUser(db, { name: 'Half', email: 'half@example.com', userId: uid(20) });
  await db.query("insert into sessions (workout, day, logged_at, user_id) values ('W', 'D', 'now', $1)", [uid(20)]);
  assert.equal(await findUserId(db, ' HALF@example.com '), uid(20));
  assert.equal(await findUserId(db, 'nobody@example.com'), null);
  const r = await purge(db, uid(20));
  assert.equal(r.authDeleted, true);
  assert.equal(r.deleted.sessions, 1);
  assert.equal(Number((await db.query('select count(*) as n from auth.users where id = $1', [uid(20)])).rows[0]?.n), 0);
  assert.deepEqual((await purge(db, uid(20))).deleted.sessions, 0, 'a second run finds nothing and does no harm');
  await assert.rejects(purge(db, "x'; drop table sessions; --"), /not a user id/);
});

test('the invite CLI works end to end over the wire', async () => {
  const server = await serveScratchDb(db);
  const run = (args: string[]) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [join(ROOT, 'scripts', 'admin', 'invite.ts'), ...args], { env: { ...process.env, DATABASE_URL: server.url, SPOTTER_NO_DOTENV: '1' } });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (c: Buffer) => (stdout += c));
      child.stderr.on('data', (c: Buffer) => (stderr += c));
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  try {
    const created = await run(['create', '--name', 'Wire Test', '--days', '2']);
    assert.equal(created.status, 0, created.stderr);
    const shown = /Code \(shown once[^)]*\): ([0-9a-f-]+)/.exec(created.stdout)?.[1] ?? '';
    assert.equal(shown.replaceAll('-', '').length, 32);
    assert.equal(Number((await db.query('select count(*) as n from invites where code_hash = $1', [hashCode(shown)])).rows[0]?.n), 1);
    const listed = await run(['list']);
    assert.match(listed.stdout, /open\s+Wire Test/);
    assert.ok(!listed.stdout.includes(shown.replaceAll('-', '')), 'list never prints a code');
    assert.equal((await run(['create'])).status, 1);
    assert.equal((await run(['nope'])).status, 1);
  } finally {
    await server.stop();
  }
});

test('purge keeps the real cause when the sign-in account cannot be deleted, after trying the delete directly', async () => {
  const d = await makeScratchDb({ auth: 'full' });
  try {
    await addAuthUser(d, { id: uid(40), email: 'stuck@example.com' });
    await enrollUser(d, { name: 'Stuck', email: 'stuck@example.com', userId: uid(40) });
    await d.query("create function auth.refuse() returns trigger language plpgsql as $$ begin raise exception 'database error deleting user'; end $$");
    await d.query('create trigger refuse before delete on auth.users for each row execute function auth.refuse()');
    const r = await purge(d, uid(40));
    assert.equal(r.authDeleted, false);
    assert.match(String(r.authError), /database error deleting user/);
    assert.equal(Number((await d.query('select count(*) as n from allowed_users')).rows[0]?.n), 0, 'the data is gone');
    await d.query('drop trigger refuse on auth.users');
    assert.equal((await purge(d, uid(40))).authDeleted, true, 'a retry finishes it');
  } finally {
    await d.close();
  }
});

test('describeTarget names the person and counts rows; dbHost never shows a password', async () => {
  await addAuthUser(db, { id: uid(50), email: 'who@example.com' });
  const who = await enrollUser(db, { name: 'Who', email: 'who@example.com', userId: uid(50) });
  await db.query("insert into sessions (workout, day, logged_at, user_id) values ('W', 'D', 'now', $1)", [uid(50)]);
  const t = await describeTarget(db, uid(50));
  assert.equal(t.person, shortId(who));
  assert.equal(t.email, 'who@example.com');
  assert.equal(t.rows.sessions, 1);
  assert.equal(dbHost('postgres://u:secret@aws-0-eu.pooler.supabase.com:6543/postgres'), 'aws-0-eu.pooler.supabase.com:6543/postgres');
  assert.equal(dbHost('postgres://u:secret@localhost:5432/postgres?host=prod.example.com'), 'prod.example.com:5432/postgres', 'the host pg connects to');
  assert.equal(dbHost('postgres://u:se@localhost:@prod.example.com:5432/postgres'), 'prod.example.com:5432/postgres');
});

test('purge and release are a dry run without --yes and act with it', async () => {
  const d = await makeScratchDb({ auth: 'full' });
  const server = await serveScratchDb(d);
  const run = (script: string, args: string[]) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [join(ROOT, 'scripts', 'admin', script), ...args], { env: { ...process.env, DATABASE_URL: server.url, SPOTTER_NO_DOTENV: '1' } });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (c: Buffer) => (stdout += c));
      child.stderr.on('data', (c: Buffer) => (stderr += c));
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  try {
    await addAuthUser(d, { id: uid(60), email: 'dry@example.com' });
    const dryId = await enrollUser(d, { name: 'Dry', email: 'dry@example.com', userId: uid(60) });
    await d.query("insert into sessions (workout, day, logged_at, user_id) values ('W', 'D', 'now', $1)", [uid(60)]);
    const dry = await run('purge.ts', ['--email', 'dry@example.com']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /database: /);
    assert.match(dry.stdout, new RegExp(`person ${shortId(dryId)}`));
    assert.match(dry.stdout, /sessions 1/);
    assert.match(dry.stdout, /dry run/);
    assert.equal(Number((await d.query('select count(*) as n from sessions')).rows[0]?.n), 1, 'a dry run changes nothing');
    const relDry = await run('release.ts', [shortId(dryId)]);
    assert.match(relDry.stdout, /dry run/);
    assert.equal((await d.query('select user_id from allowed_users where id = $1', [dryId])).rows[0]?.user_id, uid(60));
    const rel = await run('release.ts', ['dry@example.com', '--yes']);
    assert.equal(rel.status, 0, rel.stderr);
    assert.equal((await d.query('select user_id from allowed_users where id = $1', [dryId])).rows[0]?.user_id, null);
    const unknown = await run('release.ts', ['deadbeef']);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /no one matches/);
    const real = await run('purge.ts', ['--user-id', uid(60), '--yes']);
    assert.equal(real.status, 0, real.stderr);
    assert.equal(Number((await d.query('select count(*) as n from sessions')).rows[0]?.n), 0);
  } finally {
    await server.stop();
    await d.close();
  }
});
