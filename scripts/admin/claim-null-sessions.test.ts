// The claim-null-sessions script, run as a child process against a scratch database served over
// the Postgres wire protocol.
process.env.SPOTTER_NO_DOTENV = '1'; // a real .env must not fill in what a test removed on purpose

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { enrollUser, makeScratchDb, ROOT, serveScratchDb } from '../../db/testing/scratch.ts';
import { shortId } from '../../lib/identity/resolve.ts';

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: ScratchDb;
let server: Awaited<ReturnType<typeof serveScratchDb>>;
test.before(async () => {
  db = await makeScratchDb();
  server = await serveScratchDb(db);
});
test.after(async () => {
  await server.stop();
  await db.close();
});

// Asynchronous on purpose: the database server runs in this process.
interface Outcome {
  status: number | null;
  stdout: string;
  stderr: string;
}

const claim = (args: string[], env: Record<string, string> = {}) =>
  new Promise<Outcome>((resolve) => {
    const child = spawn(process.execPath, [join(ROOT, 'scripts', 'admin', 'claim-null-sessions.ts'), ...args], {
      env: { ...process.env, DATABASE_URL: server.url, ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => (stdout += c));
    child.stderr.on('data', (c: Buffer) => (stderr += c));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });

let counter = 0;
const newUser = async (extra: { removed?: boolean; userId?: string | null } = {}) => {
  const id = uid(++counter);
  const personId = await enrollUser(db, { email: `u${counter}@example.com`, userId: id, ...extra });
  return { id, email: `u${counter}@example.com`, person: shortId(personId) };
};
const count = async (where: string, params: unknown[] = []) => Number((await db.query(`SELECT COUNT(*) AS n FROM sessions WHERE ${where}`, params)).rows[0]?.n);
const addOrphans = async (n: number) => {
  await db.query('DELETE FROM sessions WHERE user_id IS NULL');
  for (let i = 0; i < n; i++) await db.query("INSERT INTO sessions (workout, day, duration_seconds, logged_at) VALUES ('legacy', 'D', 60, 'now')");
};

test('claim-null-sessions assigns every ownerless session to the person, once', async () => {
  const carl = await newUser();
  const dina = await newUser();
  await addOrphans(3);
  await db.query("INSERT INTO sessions (workout, day, logged_at, user_id) VALUES ('w', 'd', 'now', $1)", [dina.id]);

  const first = await claim(['--email', carl.email.toUpperCase()]);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, new RegExp(`claimed 3 sessions for ${carl.person}`));
  assert.equal(await count('user_id = $1', [carl.id]), 3);
  assert.equal(await count('user_id IS NULL'), 0);
  assert.equal(await count('user_id = $1', [dina.id]), 1, "another person's session is untouched");

  const second = await claim(['--email', carl.email]);
  assert.equal(second.status, 0);
  assert.match(second.stdout, /claimed 0 sessions/);
});

test('claim-null-sessions --dry-run reports how many sessions would move and changes nothing', async () => {
  const eve = await newUser();
  await addOrphans(2);
  const preview = await claim(['--email', eve.email, '--dry-run']);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, new RegExp(`dry run: 2 sessions would be claimed for ${eve.person}.*nothing was changed`));
  assert.equal(await count('user_id IS NULL'), 2);
  assert.equal(await count('user_id = $1', [eve.id]), 0);
});

test('claim-null-sessions exits 1 for an unknown, unbound or removed email and for bad arguments', async () => {
  await enrollUser(db, { email: 'pending@example.com' });
  const gone = await newUser({ removed: true });
  assert.match((await claim(['--email', 'nobody@example.com'])).stderr, /no enrolled user/);
  assert.match((await claim(['--email', 'pending@example.com'])).stderr, /has not signed in yet/);
  assert.match((await claim(['--email', gone.email])).stderr, /has been removed/);
  assert.match((await claim([])).stderr, /--email is required/);
  assert.match((await claim(['--nope'])).stderr, /unknown argument/);
  for (const args of [['--email', 'nobody@example.com'], [], ['--nope']]) assert.equal((await claim(args)).status, 1);
  const noUrl = await claim(['--email', 'x@example.com'], { DATABASE_URL: '' });
  assert.equal(noUrl.status, 1);
  assert.match(noUrl.stderr, /Missing DATABASE_URL/);
});
