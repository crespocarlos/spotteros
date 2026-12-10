/** Shared by the destructive admin CLIs (purge, release): show the target and the database, run only with --yes. */
import type { Db } from '../../lib/db/client.ts';
import { shortId } from '../../lib/identity/resolve.ts';

/** The host and database of a connection URL, never the password. */
export function dbHost(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`;
  } catch {
    return '(unparseable DATABASE_URL)';
  }
}

export interface Target {
  /** The short id of the person's `allowed_users` row, null when they are not on the list. */
  person: string | null;
  email: string | null;
  /** Rows per table with a user_id column (plus block_exercises) that the person owns. */
  rows: Record<string, number>;
}

/** What a person has, by user id: the list entry and a row count per table that holds their data. */
export async function describeTarget(db: Db, userId: string): Promise<Target> {
  const a = await db.query('SELECT id, email FROM allowed_users WHERE user_id = $1', [userId]);
  const u = await db.query('SELECT email FROM auth.users WHERE id = $1', [userId]);
  const tables = await db.query(
    "SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE' WHERE c.table_schema = 'public' AND c.column_name = 'user_id' ORDER BY 1",
  );
  const rows: Record<string, number> = {};
  for (const r of tables.rows) {
    const name = String(r.table_name);
    rows[name] = Number((await db.query(`SELECT count(*) AS n FROM public."${name.replaceAll('"', '""')}" WHERE user_id = $1`, [userId])).rows[0]?.n);
  }
  return { person: a.rows[0] ? shortId(a.rows[0].id) : null, email: a.rows[0]?.email ? String(a.rows[0].email) : u.rows[0]?.email ? String(u.rows[0].email) : null, rows };
}

export const formatRows = (rows: Record<string, number>): string =>
  Object.entries(rows)
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${t} ${n}`)
    .join(', ') || 'no rows';
