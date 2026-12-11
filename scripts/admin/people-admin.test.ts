// people.ts against a scratch database: enroll, set-email, remove and the list, as functions and over the wire.
process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { addAuthUser, asUser } from '../../db/testing/auth-stub.ts';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { enrollUser, makeScratchDb, ROOT, serveScratchDb } from '../../db/testing/scratch.ts';
import { shortId } from '../../lib/identity/resolve.ts';
import { enroll, listPeople, removePerson, setEmail } from './people.ts';

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOBODY = '99999999-9999-4999-8999-999999999999';
let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb({ auth: 'full' });
});
test.after(() => db.close());

const rowOf = async (d: ScratchDb, id: string) => (await d.query('select name, email, user_id, removed_at from allowed_users where id = $1', [id])).rows[0];
const enrollmentOf = (d: ScratchDb, userId: string) => asUser(d, userId, async (c) => (await c.query('select public.enrollment() as r')).rows[0]?.r);

test('enroll adds an unbound row under the normalised address, and the person is let in at their first sign-in', async () => {
  const made = await enroll(db, { name: ' Mia Costa ', email: '  Mia@Example.com ' });
  assert.ok(made.ok);
  assert.deepEqual(await rowOf(db, made.id), { name: 'Mia Costa', email: 'mia@example.com', user_id: null, removed_at: null });
  await addAuthUser(db, { id: uid(1), email: 'mia@example.com' });
  assert.equal((await enrollmentOf(db, uid(1))).state, 'needs_preferences');
  assert.equal((await rowOf(db, made.id))?.user_id, uid(1), 'the first sign-in bound the row');
});

test('enroll refuses an address that already has a row, whatever its case or spacing, and a removed row too', async () => {
  const first = await enroll(db, { name: 'Dup', email: 'dup@example.com' });
  assert.ok(first.ok);
  assert.deepEqual(await enroll(db, { name: 'Dup again', email: ' DUP@example.com' }), { ok: false, reason: 'email_in_use', email: 'dup@example.com', owner: shortId(first.id) });
  const gone = await enrollUser(db, { name: 'Gone', email: 'gone@example.com', removed: true });
  assert.deepEqual(await enroll(db, { name: 'Back', email: 'gone@example.com' }), { ok: false, reason: 'email_in_use', email: 'gone@example.com', owner: shortId(gone) });
  assert.equal(Number((await db.query("select count(*) as n from allowed_users where lower(email) in ('dup@example.com', 'gone@example.com')")).rows[0]?.n), 2);
  await assert.rejects(enroll(db, { name: '  ', email: 'x@example.com' }), /--name/);
  await assert.rejects(enroll(db, { name: 'X', email: 'not an address' }), /--email/);
});

test('set-email changes only the address, refuses one another person has, and says when the row was already moved once', async () => {
  await addAuthUser(db, { id: uid(10), email: 'old@example.com' });
  const id = await enrollUser(db, { name: 'Mover', email: 'old@example.com', userId: uid(10) });
  const other = await enrollUser(db, { name: 'Other', email: 'taken@example.com' });

  assert.deepEqual(await setEmail(db, id, ' New@Example.com '), { ok: true, email: 'new@example.com', changed: true, movedOnce: false });
  assert.deepEqual(await rowOf(db, id), { name: 'Mover', email: 'new@example.com', user_id: uid(10), removed_at: null });
  assert.equal((await enrollmentOf(db, uid(10))).name, 'Mover', 'the same account still finds its row');
  assert.deepEqual(await setEmail(db, id, 'new@example.com'), { ok: true, email: 'new@example.com', changed: false, movedOnce: false });

  assert.deepEqual(await setEmail(db, id, 'TAKEN@example.com'), { ok: false, reason: 'email_in_use', email: 'taken@example.com', owner: shortId(other) });
  assert.equal((await rowOf(db, id))?.email, 'new@example.com', 'a refused change leaves the address');
  assert.deepEqual(await setEmail(db, NOBODY, 'free@example.com'), { ok: false, reason: 'unknown_person' });
  await assert.rejects(setEmail(db, id, 'nope'), /--email/);

  await db.query('update allowed_users set previous_user_id = $2 where id = $1', [id, uid(11)]);
  const moved = await setEmail(db, id, 'third@example.com');
  assert.ok(moved.ok && moved.movedOnce);
});

test('remove sets removed_at once, keeps the data, and the person is told the account is deactivated', async () => {
  await addAuthUser(db, { id: uid(20), email: 'leaver@example.com' });
  const id = await enrollUser(db, { name: 'Leaver', email: 'leaver@example.com', userId: uid(20) });
  await db.query("insert into sessions (workout, day, logged_at, user_id) values ('W', 'D', 'now', $1)", [uid(20)]);

  assert.deepEqual(await removePerson(db, id, new Date('2026-03-04T05:06:07.000Z')), { ok: true, changed: true });
  assert.equal((await rowOf(db, id))?.removed_at, '2026-03-04T05:06:07.000Z');
  assert.equal((await enrollmentOf(db, uid(20))).state, 'removed');
  assert.equal(Number((await db.query('select count(*) as n from sessions where user_id = $1', [uid(20)])).rows[0]?.n), 1, 'the data stays');

  assert.deepEqual(await removePerson(db, id, new Date('2027-01-01T00:00:00.000Z')), { ok: true, changed: false });
  assert.equal((await rowOf(db, id))?.removed_at, '2026-03-04T05:06:07.000Z', 'the first time is kept');
  assert.deepEqual(await removePerson(db, NOBODY), { ok: false, reason: 'unknown_person' });
});

test('list shows people who signed in and are not removed; --all adds the unbound and the removed, each with its state and short id', async () => {
  const d = await makeScratchDb({ auth: 'full' });
  try {
    assert.deepEqual(await listPeople(d, { all: true }), []);
    await addAuthUser(d, { id: uid(30), email: 'active@example.com' });
    const active = await enrollUser(d, { name: 'Active', email: 'active@example.com', userId: uid(30) });
    const unbound = await enrollUser(d, { name: 'Unbound', email: 'unbound@example.com' });
    await addAuthUser(d, { id: uid(31), email: 'removed@example.com' });
    const removed = await enrollUser(d, { name: 'Removed', email: 'removed@example.com', userId: uid(31), removed: true });

    assert.deepEqual(
      (await listPeople(d)).map((p) => [p.short, p.name, p.email, p.state]),
      [[shortId(active), 'Active', 'active@example.com', 'active']],
    );
    const all = await listPeople(d, { all: true });
    assert.deepEqual(Object.fromEntries(all.map((p) => [p.short, p.state])), { [shortId(active)]: 'active', [shortId(unbound)]: 'unbound', [shortId(removed)]: 'removed' });
    assert.ok(all.every((p) => /^\d{4}-\d{2}-\d{2}/.test(p.enrolledAt)));
  } finally {
    await d.close();
  }
});

test('the people CLI prints the database first; set-email and remove are a dry run without --yes and act with it', async () => {
  const d = await makeScratchDb({ auth: 'full' });
  const server = await serveScratchDb(d);
  const run = (args: string[]) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [join(ROOT, 'scripts', 'admin', 'people.ts'), ...args], { env: { ...process.env, DATABASE_URL: server.url, SPOTTER_NO_DOTENV: '1' } });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (c: Buffer) => (stdout += c));
      child.stderr.on('data', (c: Buffer) => (stderr += c));
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  const emailOf = async (id: string) => (await d.query('select email, removed_at from allowed_users where id = $1', [id])).rows[0];
  try {
    assert.match((await run(['list', '--all'])).stdout, /^database: .*\nNo users found\./);

    const enrolled = await run(['enroll', '--name', 'Wire Test', '--email', 'Wire@Example.com']);
    assert.equal(enrolled.status, 0, enrolled.stderr);
    assert.match(enrolled.stdout, /^database: /);
    const id = String((await d.query("select id from allowed_users where email = 'wire@example.com'")).rows[0]?.id);
    assert.ok(enrolled.stdout.includes(`Enrolled wire@example.com as person ${shortId(id)} (id ${id}).`));
    const again = await run(['enroll', '--name', 'Twice', '--email', 'wire@example.com']);
    assert.equal(again.status, 1);
    assert.ok(again.stderr.includes(`already used by person ${shortId(id)}`));

    assert.doesNotMatch((await run(['list'])).stdout, /Wire Test/, 'not signed in yet: only --all shows them');
    const listed = await run(['list', '--all']);
    assert.match(listed.stdout, new RegExp(`^${shortId(id)}\\s+Wire Test\\s+wire@example\\.com\\s+unbound\\s+\\d{4}-`, 'm'));

    const dryEmail = await run(['set-email', '--user', shortId(id), '--email', 'wire2@example.com']);
    assert.equal(dryEmail.status, 0, dryEmail.stderr);
    assert.match(dryEmail.stdout, /^database: .*\ntarget: +\S+ +Wire Test/);
    assert.match(dryEmail.stdout, /dry run/);
    assert.equal((await emailOf(id))?.email, 'wire@example.com', 'a dry run changes nothing');
    const setIt = await run(['set-email', '--user', 'wire@example.com', '--email', 'wire2@example.com', '--yes']);
    assert.equal(setIt.status, 0, setIt.stderr);
    assert.equal((await emailOf(id))?.email, 'wire2@example.com');

    const clash = await enrollUser(d, { name: 'Clash', email: 'clash@example.com' });
    const refused = await run(['set-email', '--user', id, '--email', 'clash@example.com', '--yes']);
    assert.equal(refused.status, 1);
    assert.ok(refused.stderr.includes(`already used by person ${shortId(clash)}`));

    const dryRemove = await run(['remove', '--user', shortId(id)]);
    assert.match(dryRemove.stdout, /dry run/);
    assert.equal((await emailOf(id))?.removed_at, null, 'a dry run changes nothing');
    const removed = await run(['remove', '--user', shortId(id), '--yes']);
    assert.equal(removed.status, 0, removed.stderr);
    assert.ok((await emailOf(id))?.removed_at);
    assert.match((await run(['list', '--all'])).stdout, /Wire Test\s+wire2@example\.com\s+removed/);

    const unknown = await run(['remove', '--user', 'deadbeef', '--yes']);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /no one matches/);
    assert.equal((await run(['enroll', '--name', 'No address'])).status, 1);
    assert.equal((await run(['nope'])).status, 1);
  } finally {
    await server.stop();
    await d.close();
  }
});
