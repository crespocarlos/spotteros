// errors.ts against a scratch database with the full auth schema: only reads, shows short ids, never names or emails.
process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { addAuthUser, asUser } from '../../db/testing/auth-stub.ts';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { makeScratchDb, ROOT, serveScratchDb } from '../../db/testing/scratch.ts';
import { shortId } from '../../lib/identity/resolve.ts';
import { formatCounted, formatRow, listErrors, summarise } from './errors.ts';

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const personId = (n: number): string => `1000000${n}-0000-4000-8000-000000000000`;
let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb({ auth: 'full' });
  for (const [n, name] of [
    [1, 'ana'],
    [2, 'bia'],
  ] as const) {
    await addAuthUser(db, { id: uid(n), email: `${name}@example.com` });
    await db.query('insert into allowed_users (id, name, email, user_id) values ($1, $2, $3, $4)', [personId(n), name, `${name}@example.com`, uid(n)]);
  }
  const report = (who: number, message: string, route = '#/plan') =>
    asUser(db, uid(who), (c) => c.query('select public.report_error($1::jsonb)', [JSON.stringify({ route, message, stack: 'at f', build: 'abcdef123456' })]));
  await report(1, 'render: TypeError: x');
  await report(1, 'render: TypeError: x');
  await report(2, 'render: TypeError: x', '#/today');
  await report(2, 'window.rejection: Error: offline');
  await db.query("insert into client_errors (user_id, message, created_at, last_seen) values ($1, 'old one', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')", [uid(1)]);
});
test.after(() => db.close());

test('list shows the newest reports of the window, by short id, and limits to one person', async () => {
  const all = await listErrors(db, { days: 7 });
  assert.equal(all.length, 3, 'the report from 2020 is outside the window, and ana repeated one message: one row counted twice');
  assert.deepEqual(
    all.map((r) => r.person),
    [shortId(personId(2)), shortId(personId(2)), shortId(personId(1))],
  );
  assert.equal(all.find((r) => r.person === shortId(personId(1)))?.count, 2);
  assert.deepEqual(
    (await listErrors(db, { days: 7, personId: personId(1) })).map((r) => r.message),
    ['render: TypeError: x'],
  );
  assert.equal((await listErrors(db, { days: 7, limit: 1 })).length, 1);
  assert.equal((await listErrors(db, { days: 3650 })).length, 4, 'a long window finds the old one');
  assert.ok(!/example\.com|ana|bia/.test(JSON.stringify(all.map((r) => r.person))), 'a short id, never a name or an email');
  await assert.rejects(listErrors(db, { days: 0 }), /--days/);
  await assert.rejects(listErrors(db, { limit: 0 }), /--limit/);
});

test('summary counts the same message, with people and builds, most frequent first', async () => {
  const counted = await summarise(db, { days: 7 });
  assert.deepEqual(
    counted.map((c) => [c.message, c.count, c.people, c.builds]),
    [
      ['render: TypeError: x', 3, 2, ['abcdef123456']],
      ['window.rejection: Error: offline', 1, 1, ['abcdef123456']],
    ],
  );
  assert.match(formatCounted(counted[0] as (typeof counted)[number]), /^\s+3x {2}2 people {2}last .* builds abcdef12 {2}render: TypeError: x$/);
  const row = (await listErrors(db, { days: 7 }))[0];
  assert.match(formatRow(row as NonNullable<typeof row>), new RegExp(`^\\d{4}-.* ${shortId(personId(2))} .* build abcdef12 {2}window\\.rejection`));
});

test('it writes nothing: the report count is the same after a run, and the CLI prints the host first', async () => {
  const before = Number((await db.query('select count(*) as n from client_errors')).rows[0]?.n);
  const server = await serveScratchDb(db);
  try {
    const out = await new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const child = spawn(process.execPath, [join(ROOT, 'scripts/admin/errors.ts'), 'list', '--days', '7'], { env: { ...process.env, SPOTTER_NO_DOTENV: '1', DATABASE_URL: server.url } });
      let stdout = '';
      child.stdout.on('data', (c: Buffer) => (stdout += c));
      child.on('close', (status) => resolve({ status, stdout }));
    });
    assert.equal(out.status, 0);
    assert.match(out.stdout, /^database: 127\.0\.0\.1:\d+\/\S* \(read only\)\n3 reports in the last 7 days\n/);
    assert.match(out.stdout, new RegExp(`\\b${shortId(personId(1))}\\b`));
    assert.doesNotMatch(out.stdout, /\bana\b|example\.com/);
  } finally {
    await server.stop();
  }
  assert.equal(Number((await db.query('select count(*) as n from client_errors')).rows[0]?.n), before);
});
