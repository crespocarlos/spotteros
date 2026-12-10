// The harness itself: PGlite must enforce row-level security for a non-owner role under
// SET LOCAL ROLE, and bypass it for the owner. Every later test relies on this.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb({ auth: 'full' });
  await db.query(`
    create table throwaway (id int, user_id uuid);
    alter table throwaway enable row level security;
    grant select, insert on throwaway to authenticated;
    create policy own on throwaway for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
    insert into throwaway values (1, '${A}'), (2, '${B}');
  `);
});
test.after(() => db.close());

test('the owner bypasses RLS and sees every row', async () => {
  assert.equal((await db.query('select count(*)::int as n from throwaway')).rows[0]?.n, 2);
});

test('a policy is enforced for authenticated: each user sees only their own rows', async () => {
  assert.deepEqual((await asUser(db, A, (c) => c.query('select id from throwaway'))).rows, [{ id: 1 }]);
  assert.deepEqual((await asUser(db, B, (c) => c.query('select id from throwaway'))).rows, [{ id: 2 }]);
  assert.equal((await asNobody(db, (c) => c.query('select id from throwaway'))).rowCount, 0);
});

test('a WITH CHECK failure is refused, and the transaction leaves no trace', async () => {
  await assert.rejects(
    asUser(db, A, (c) => c.query('insert into throwaway values (3, $1)', [B])),
    /row-level security/,
  );
  await asUser(db, A, (c) => c.query('insert into throwaway values (4, $1)', [A]));
  assert.equal((await db.query('select count(*)::int as n from throwaway')).rows[0]?.n, 3);
});

test('anon has no privilege on the table', async () => {
  await assert.rejects(
    asAnon(db, (c) => c.query('select * from throwaway')),
    /permission denied/,
  );
});

test('the role does not leak out of the helper: the next statement runs as the owner again', async () => {
  await asUser(db, A, (c) => c.query('select 1'));
  const { rows } = await db.query('select current_user as u, count(*)::int as n from throwaway');
  assert.equal(rows[0]?.u, 'postgres');
  assert.equal(rows[0]?.n, 3);
});
