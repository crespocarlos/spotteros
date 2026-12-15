#!/usr/bin/env node
/**
 * Choose who may use the in-app admin (docs/admin.md). The flag `allowed_users.is_admin` can be set only here:
 * no function and no Data API call changes it, so a person cannot make themselves an admin.
 *
 *   node scripts/admin/admin.ts list                              the admins
 *   node scripts/admin/admin.ts grant  <id|id-prefix|email> [--yes]
 *   node scripts/admin/admin.ts revoke <id|id-prefix|email> [--yes]
 *
 * grant and revoke are a dry run without --yes (they print the database host and the person first).
 * Only a person who has signed in (bound to an account) and is not removed can be made an admin.
 * Requires DATABASE_URL.
 */
import { type Fail, usageFailure } from '../../lib/cli/args.ts';
import type { Db } from '../../lib/db/client.ts';
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { dbHost } from './target.ts';

const USAGE = 'usage: admin.ts list | grant <id|id-prefix|email> [--yes] | revoke <id|id-prefix|email> [--yes]';
const fail: Fail = usageFailure(USAGE);

export type SetAdmin = { ok: true; changed: boolean } | { ok: false; reason: 'unknown_person' | 'not_bound' | 'removed' };

/** Sets or clears the flag on one person (`personId` is `allowed_users.id` in full). Granting needs a bound, not removed person. */
export async function setAdmin(db: Db, personId: string, admin: boolean): Promise<SetAdmin> {
  return db.tx(async (c) => {
    const found = await c.query('SELECT user_id, removed_at, is_admin FROM allowed_users WHERE id = $1::uuid FOR UPDATE', [personId]);
    const row = found.rows[0];
    if (!row) return { ok: false, reason: 'unknown_person' };
    if (admin && row.removed_at) return { ok: false, reason: 'removed' };
    if (admin && !row.user_id) return { ok: false, reason: 'not_bound' };
    if (Boolean(row.is_admin) === admin) return { ok: true, changed: false };
    await c.query('UPDATE allowed_users SET is_admin = $2 WHERE id = $1::uuid', [personId, admin]);
    return { ok: true, changed: true };
  });
}

export interface AdminRow {
  short: string;
  name: string;
  removed: boolean;
}

export async function listAdmins(db: Db): Promise<AdminRow[]> {
  const { rows } = await db.query('SELECT id, name, removed_at FROM allowed_users WHERE is_admin ORDER BY enrolled_at, id');
  return rows.map((r) => ({ short: shortId(r.id), name: String(r.name), removed: Boolean(r.removed_at) }));
}

async function main(): Promise<void> {
  loadLocalEnv();
  const args = process.argv.slice(2);
  const command = args[0];
  const yes = args.includes('--yes');
  const reference = args.slice(1).find((a) => !a.startsWith('--'));
  const url = process.env.DATABASE_URL;
  if (!url) fail('Missing DATABASE_URL');
  const db = createDb(url);
  try {
    console.log(`database: ${dbHost(url)}`);
    if (command === 'list') {
      const admins = await listAdmins(db);
      for (const a of admins) console.log(`${a.short}  ${a.name}${a.removed ? '  (removed: has no access)' : ''}`);
      if (admins.length === 0) console.log('no admins');
    } else if (command === 'grant' || command === 'revoke') {
      if (!reference) fail(`${command} needs a person`);
      const person = await resolveUser(db, reference);
      console.log(`target:   ${shortId(person.id)}  ${person.name}${person.removed ? '  (removed)' : ''}`);
      if (!yes) {
        console.log(`dry run: nothing was changed. Run again with --yes to ${command} admin.`);
        return;
      }
      const result = await setAdmin(db, person.id, command === 'grant');
      if (!result.ok) fail(`cannot ${command}: ${result.reason === 'removed' ? 'the person is removed' : result.reason === 'not_bound' ? 'the person has not signed in yet' : 'unknown person'}`);
      console.log(result.changed ? `${command === 'grant' ? 'granted' : 'revoked'} admin for ${shortId(person.id)}` : 'no change: already so');
    } else {
      fail(command ? `unknown command: ${command}` : 'missing command');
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
