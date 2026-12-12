#!/usr/bin/env node
/**
 * Finish a deletion that stopped half way: `delete_my_account()` removes the person's data and then asks
 * Supabase to delete the sign-in account; when that last step is refused, the answer says
 * `auth_deleted: false` and this script finishes it (or tells you to use the dashboard).
 *
 *   node scripts/admin/purge.ts --user-id <uuid> [--yes]
 *   node scripts/admin/purge.ts --email <email> [--yes]   looks the id up in auth.users, then in allowed_users
 *
 * Without --yes it only prints the database host, who the person is and how many rows they have (a dry
 * run). It is a RETRY of the delete the person already did: when the database is not allowed to delete the
 * sign-in account, this tries the same delete directly on its own connection and prints the real error; the
 * Supabase dashboard (Authentication, Users) is the real fallback.
 *
 * It runs `delete_my_account()` as that person (the JWT claims are set for the transaction), so it
 * deletes exactly what the person's own delete would, in the same order, and is safe to repeat.
 * Requires DATABASE_URL (`.env.local`, or `.env.production` with --prod): run it against the database you mean.
 */
import { ArgError, type FlagSpec, type FlagValues, parseFlags } from '../../lib/cli/args.ts';
import type { Db } from '../../lib/db/client.ts';
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { UUID as LOWER_CASE_UUID } from '../../lib/util/uuid.ts';
import { dbHost, describeTarget, formatRows } from './target.ts';

/** A user id in any case. */
const UUID = new RegExp(LOWER_CASE_UUID.source, 'i');
const FLAGS = { yes: { type: 'boolean' }, 'user-id': { type: 'string' }, email: { type: 'string' } } satisfies FlagSpec;

export interface Purged {
  userId: string;
  authDeleted: boolean;
  /** Why the sign-in account could not be deleted: from the function, then from the direct attempt. */
  authError?: string | undefined;
  deleted: Record<string, number>;
}

/** The id behind an address: the sign-in account first, then the list. Null when neither knows it. */
export async function findUserId(db: Db, email: string): Promise<string | null> {
  const a = await db.query('SELECT id FROM auth.users WHERE lower(btrim(email)) = lower(btrim($1)) LIMIT 1', [email]);
  if (a.rows[0]) return String(a.rows[0].id);
  const b = await db.query('SELECT user_id FROM allowed_users WHERE lower(btrim(email)) = lower(btrim($1)) AND user_id IS NOT NULL', [email]);
  return b.rows[0] ? String(b.rows[0].user_id) : null;
}

export async function purge(db: Db, userId: string): Promise<Purged> {
  if (!UUID.test(userId)) throw new Error(`not a user id: ${userId}`);
  const done = await db.tx(async (c) => {
    // PostgREST sets the claims like this; auth.uid() reads them, so the function acts for that person.
    await c.query("SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [JSON.stringify({ sub: userId, role: 'authenticated' }), userId]);
    const res = await c.query('SELECT public.delete_my_account() AS r');
    const r = res.rows[0]?.r as { auth_deleted: boolean; auth_error?: { sqlstate: string; message: string }; deleted: Record<string, number> };
    return { userId, authDeleted: r.auth_deleted, authError: r.auth_error ? `${r.auth_error.message} (${r.auth_error.sqlstate})` : undefined, deleted: r.deleted };
  });
  if (done.authDeleted) return done;
  // The function was refused: try the same delete on this connection (the owner) and keep the real error.
  try {
    await db.query('DELETE FROM auth.users WHERE id = $1', [userId]);
    return { ...done, authDeleted: true, authError: undefined };
  } catch (err) {
    return { ...done, authError: err instanceof Error ? err.message : String(err) };
  }
}

async function main(): Promise<void> {
  loadLocalEnv();
  let flags: FlagValues<typeof FLAGS>;
  try {
    // The argument after a valued flag is its value whatever it is; a valued flag at the end reads as ''.
    flags = parseFlags(process.argv.slice(2), FLAGS, { lenient: true });
  } catch (error) {
    if (!(error instanceof ArgError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
  const { yes = false, 'user-id': userId = '', email = '' } = flags;
  if (Boolean(userId) === Boolean(email)) {
    console.error('usage: purge.ts (--user-id <uuid> | --email <email>) [--yes]');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Missing DATABASE_URL');
    process.exit(1);
  }
  const db = createDb(url);
  try {
    const id = userId || (await findUserId(db, email));
    if (!id) {
      console.error(`no account or list entry for ${email}`);
      process.exit(1);
    }
    if (!UUID.test(id)) throw new Error(`not a user id: ${id}`);
    const target = await describeTarget(db, id);
    console.log(`database: ${dbHost(url)}\ntarget:   ${id}  person ${target.person ?? '(none)'}  email ${target.email ?? '(none)'}\nrows:     ${formatRows(target.rows)}`);
    if (!yes) {
      console.log('dry run: nothing was changed. Run again with --yes to delete this person.');
      return;
    }
    const r = await purge(db, id);
    console.log(
      `purged ${r.userId}: ${Object.entries(r.deleted)
        .map(([t, n]) => `${t} ${n}`)
        .join(', ')}`,
    );
    if (r.authDeleted) console.log('the sign-in account is deleted');
    else {
      console.log(`the data is gone, but the sign-in account is still there. The database said: ${r.authError ?? '(no error given)'}`);
      console.log('delete it by hand: Supabase dashboard, Authentication, Users');
      process.exitCode = 2;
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
