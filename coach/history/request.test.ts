import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { makeDb } from '../test-db.ts';
import { REQUEST_REASONS, readRequest } from './request.ts';

const closers: (() => Promise<void>)[] = [];
after(async () => {
  await Promise.all(closers.map((c) => c()));
});

test('the reasons the coach knows are exactly the ones the migrated database allows, on preferences and on blocks', async () => {
  const { db, close } = await makeDb();
  closers.push(close);
  const { rows } = await db.query(
    `SELECT conrelid::regclass::text AS tab, pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE contype = 'c' AND conrelid IN ('preferences'::regclass, 'blocks'::regclass)
        AND pg_get_constraintdef(oid) ~ '(block_request_reason|request_reason)'`,
  );
  assert.deepEqual(rows.map((r) => r.tab).sort(), ['blocks', 'preferences']);
  for (const r of rows) {
    const allowed = [...String(r.def).matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).sort();
    assert.deepEqual(allowed, [...REQUEST_REASONS].sort(), r.tab);
  }
});

test('an open request is read with its reason; an unknown reason is read as none, with a warning', () => {
  const warnings: string[] = [];
  const warn = (m: string) => warnings.push(m);
  assert.equal(readRequest({ block_request_at: null }, warn), null);
  assert.deepEqual(readRequest({ block_request_at: '2026-12-01 09:00:00', block_request_reason: 'too_easy' }, warn), { at: '2026-12-01 09:00:00', reason: 'too_easy' });
  assert.deepEqual(readRequest({ block_request_at: '2026-12-01 09:00:00', block_request_reason: null }, warn), { at: '2026-12-01 09:00:00', reason: null });
  assert.deepEqual(warnings, []);
  assert.deepEqual(readRequest({ block_request_at: '2026-12-01 09:00:00', block_request_reason: 'too_long' }, warn), { at: '2026-12-01 09:00:00', reason: null });
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(warnings[0] ?? '', /too_long/, 'the code is not printed');
});
