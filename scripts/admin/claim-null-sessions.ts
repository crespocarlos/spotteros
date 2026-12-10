#!/usr/bin/env node
import type { Db } from '../../lib/db/client.ts';
/**
 * One-off: assign the sessions that have no owner to one person.
 *
 * Sessions logged before sign-in carry no user_id. The app no longer shows them to anyone, so the
 * person who owns that history runs this once, after their first Supabase sign-in (which binds
 * their id in allowed_users):
 *
 *   node scripts/admin/claim-null-sessions.ts --email <email> [--dry-run]
 *
 * This cannot be undone: a wrong --email gives the history to the wrong person for good. Take a
 * backup first, and run with --dry-run to see how many sessions would move and to whom.
 *
 * Requires DATABASE_URL. Safe to re-run: a second run reports 0.
 */
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { shortId } from '../../lib/identity/resolve.ts';

const USAGE = 'usage: claim-null-sessions.ts --email <email> [--dry-run]';

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}

async function main() {
  loadLocalEnv();
  const argv = process.argv.slice(2);
  let email = '';
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--email') email = argv[++i] ?? '';
    else if (argv[i] === '--dry-run') dryRun = true;
    else fail(`unknown argument: ${argv[i]}`);
  }
  if (!email.trim()) fail('--email is required');

  const url = process.env.DATABASE_URL;
  if (!url) fail('Missing DATABASE_URL');

  const db = createDb(url);
  try {
    await claim(db, email, dryRun);
  } finally {
    await db.close();
  }
}

async function claim(db: Db, email: string, dryRun: boolean): Promise<void> {
  const found = await db.query('SELECT id, user_id, removed_at FROM allowed_users WHERE lower(trim(email)) = lower(trim($1))', [email]);
  const row = found.rows[0];
  if (!row) fail(`no enrolled user with email "${email}"`);
  if (row.removed_at) fail(`"${email}" has been removed`);
  if (!row.user_id) fail(`"${email}" has not signed in yet: no user id is bound, sign in once first`);

  if (dryRun) {
    const pending = await db.query('SELECT COUNT(*) AS n FROM sessions WHERE user_id IS NULL');
    const n = Number(pending.rows[0]?.n);
    console.log(`dry run: ${n} session${n === 1 ? '' : 's'} would be claimed for ${shortId(row.id)}; nothing was changed`);
    return;
  }

  const result = await db.query('UPDATE sessions SET user_id = $1 WHERE user_id IS NULL', [row.user_id]);
  console.log(`claimed ${result.rowCount} session${result.rowCount === 1 ? '' : 's'} for ${shortId(row.id)}`);
}

main().catch((err) => {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
