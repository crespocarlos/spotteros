#!/usr/bin/env node
/**
 * Let a different sign-in account take over a person's row (the `account_conflict` answer): the old id is
 * released in one transaction, and the next sign-in with the invited address remaps the data from it.
 *
 *   node scripts/admin/release.ts <id|id-prefix|email> [--yes]
 *
 * Without --yes it only prints the database host, the person and their row counts (a dry run).
 *
 * This replaces the manual SQL of the enrollment runbook. The schedule of the old id is deleted (the
 * next `coach:run` writes a fresh one); sessions, sets, profile and the rest are moved by enrollment().
 * Requires DATABASE_URL.
 */
import type { Db } from '../../lib/db/client.ts';
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { dbHost, describeTarget, formatRows } from './target.ts';

export type Released = { ok: true; previousUserId: string } | { ok: false; reason: 'unknown_person' | 'not_bound' };

/** `personId` is `allowed_users.id` in full (`resolveUser` turns what an operator types into it). */
export async function release(db: Db, personId: string): Promise<Released> {
  return db.tx(async (c) => {
    const found = await c.query('SELECT user_id FROM allowed_users WHERE id = $1::uuid FOR UPDATE', [personId]);
    const row = found.rows[0];
    if (!row) return { ok: false, reason: 'unknown_person' };
    if (!row.user_id) return { ok: false, reason: 'not_bound' };
    const id = String(row.user_id);
    await c.query('DELETE FROM schedules WHERE user_id = $1', [id]);
    await c.query('UPDATE allowed_users SET previous_user_id = user_id, user_id = NULL WHERE id = $1::uuid', [personId]);
    return { ok: true, previousUserId: id };
  });
}

async function main(): Promise<void> {
  loadLocalEnv();
  const args = process.argv.slice(2);
  const yes = args.includes('--yes');
  const reference = args.find((a) => !a.startsWith('--'));
  if (!reference) {
    console.error('usage: release.ts <id|id-prefix|email> [--yes]');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Missing DATABASE_URL');
    process.exit(1);
  }
  const db = createDb(url);
  try {
    console.log(`database: ${dbHost(url)}`);
    const person = await resolveUser(db, reference);
    const label = shortId(person.id);
    const target = person.userId ? await describeTarget(db, person.userId) : null;
    console.log(`target:   ${label}  email ${person.email}  bound to ${person.userId ?? '(no account)'}${target ? `\nrows:     ${formatRows(target.rows)}` : ''}`);
    if (!yes) {
      console.log('dry run: nothing was changed. Run again with --yes to release this row (the schedule of the old account is deleted).');
      return;
    }
    const r = await release(db, person.id);
    if (r.ok) console.log(`released ${label} from ${r.previousUserId}: the next sign-in with the invited address binds the new account and moves the data`);
    else {
      console.error(r.reason === 'unknown_person' ? `no person ${label}` : `${label} is not bound to an account: nothing to release`);
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
