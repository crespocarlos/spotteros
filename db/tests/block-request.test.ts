// request_new_block() and block_request_status(): one open request per person, at most 2 fulfilled in 30 days,
// for an enrolled person with a block, written for the caller only.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person } from './fixtures.ts';

type Reply = { ok: boolean; error?: string; left?: number; open?: boolean; reason?: string | null; requested_at?: string | null };

let db: ScratchDb;
let n = 0;
test.before(async () => {
  db = await makeRlsDb();
});
test.after(() => db.close());

/** A new enrolled person with a profile row and a live schedule (unless `schedule: false`). */
async function withBlock({ removed = false, schedule = true } = {}): Promise<string> {
  n += 1;
  const id = await person(db, 100 + n, { removed });
  await db.query('insert into preferences (user_id, onboarding_complete) values ($1, 1)', [id]);
  if (schedule) await db.query("insert into schedules (user_id, content, from_date, to_date) values ($1, '{}', '2026-01-01', '2026-01-28')", [id]);
  return id;
}

/** A block that fulfilled a request, saved `daysAgo` days ago. */
const fulfilled = (id: string, number: number, daysAgo: number) =>
  db.query(
    `insert into blocks (user_id, number, phase, from_date, to_date, status, requested_at, created_at)
     values ($1, $2, 'volume', '2026-01-01', '2026-01-28', 'archived', '2026-01-01 00:00:00',
             to_char((now() - make_interval(days => $3)) at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'))`,
    [id, number, daysAgo],
  );

const request = (who: string, reason: string | null): Promise<Reply> => asUser(db, who, async (c) => (await c.query('select public.request_new_block($1) as r', [reason])).rows[0]?.r);
const status = (who: string): Promise<Reply> => asUser(db, who, async (c) => (await c.query('select public.block_request_status() as r')).rows[0]?.r);
const openRequest = async (who: string) => (await db.query('select block_request_at as at, block_request_reason as reason from preferences where user_id = $1', [who])).rows[0];

test('a request is recorded with its reason, the status reports it, and a second one is refused while it is open', async () => {
  const me = await withBlock();
  assert.deepEqual(await status(me), { ok: true, open: false, requested_at: null, reason: null, left: 2, limit: 2 });
  assert.deepEqual(await request(me, 'too_hard'), { ok: true, left: 1 });
  const row = await openRequest(me);
  assert.equal(row?.reason, 'too_hard');
  assert.match(String(row?.at), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  const s = await status(me);
  assert.equal(s.open, true);
  assert.equal(s.left, 1);
  assert.deepEqual(await request(me, null), { ok: false, error: 'already_requested' });
  assert.equal((await openRequest(me))?.reason, 'too_hard', 'the refused call wrote nothing');
});

test('the 30-day budget: two fulfilled requests in the window refuse a third; one older than 30 days does not count', async () => {
  const me = await withBlock();
  await fulfilled(me, 1, 40);
  await fulfilled(me, 2, 10);
  assert.deepEqual(await request(me, null), { ok: true, left: 0 });
  await db.query('update preferences set block_request_at = null where user_id = $1', [me]);
  await fulfilled(me, 3, 1);
  assert.deepEqual(await request(me, 'other'), { ok: false, error: 'limit_reached' });
  assert.equal((await openRequest(me))?.at, null);
  assert.equal((await status(me)).left, 0);
});

test('refused, writing nothing: a removed person, no current block, a reason outside the list, no session', async () => {
  const removed = await withBlock({ removed: true });
  assert.deepEqual(await request(removed, null), { ok: false, error: 'removed' });
  assert.deepEqual(await status(removed), { ok: false, error: 'removed' });
  assert.equal((await openRequest(removed))?.at, null);
  const waiting = await withBlock({ schedule: false });
  assert.deepEqual(await request(waiting, null), { ok: false, error: 'no_block' });
  const me = await withBlock();
  assert.deepEqual(await request(me, 'I hate squats'), { ok: false, error: 'invalid' });
  assert.equal((await openRequest(me))?.at, null);
  const nobody = await db.query('select public.request_new_block(null) as r');
  assert.deepEqual(nobody.rows[0]?.r, { ok: false, error: 'not_signed_in' });
});

test("another person's request is not seen or changed: each call answers for the caller only", async () => {
  const ana = await withBlock();
  const bia = await withBlock();
  await request(ana, 'too_easy');
  assert.equal((await status(bia)).open, false);
  assert.deepEqual(await request(bia, null), { ok: true, left: 1 });
  assert.equal((await openRequest(ana))?.reason, 'too_easy');
  // The app reads its own preferences row only: Bia sees no row of Ana's.
  const seen = await asUser(db, bia, async (c) => (await c.query('select user_id from preferences')).rows.map((r) => r.user_id));
  assert.deepEqual(seen, [bia]);
});
