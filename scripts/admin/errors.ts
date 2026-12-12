#!/usr/bin/env node
/**
 * The error reports the app sent (`report_error`): what broke, where, in which build.
 *
 *   node scripts/admin/errors.ts list [--days 7] [--user <id|id-prefix|email>] [--limit 50]     newest first, one line each
 *   node scripts/admin/errors.ts summary [--days 7]                                the same error counted, most frequent first
 *
 * Read only: it runs two SELECTs and writes nothing, and it prints the database host first so you see
 * which database it read (`.env.local`, or `.env.production` with --prod). Reports hold a route, a short message and stack and
 * the build id, never text a person typed; the person is shown by short id, never by name or email. Requires DATABASE_URL.
 */
import { type Fail, usageFailure } from '../../lib/cli/args.ts';
import type { Db } from '../../lib/db/client.ts';
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { DAY_MS } from '../../lib/util/days.ts';
import { dbHost } from './target.ts';

const USAGE = 'usage: errors.ts list [--days <n>] [--user <id|id-prefix|email>] [--limit <n>] | summary [--days <n>]';
const fail: Fail = usageFailure(USAGE);
const DEFAULT_DAYS = 7;
const DEFAULT_LIMIT = 50;

export interface ErrorRow {
  id: number;
  /** When it was last seen (a repeat of the same message within a day raises `count` and moves this). */
  at: string;
  count: number;
  /** The short id of the person, null when the report has no row on the list (a removed person). */
  person: string | null;
  route: string;
  message: string;
  stack: string;
  build: string;
}

export interface Counted {
  message: string;
  count: number;
  people: number;
  last: string;
  builds: string[];
}

const sinceOf = (days: number, now: Date): string => new Date(now.getTime() - days * DAY_MS).toISOString();

function checkDays(days: number): number {
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('--days must be a whole number from 1 to 3650');
  return days;
}

/** Reports of the last `days` days, newest first; `personId` (`allowed_users.id` in full) limits them to one person. */
export async function listErrors(
  db: Db,
  { days = DEFAULT_DAYS, personId, limit = DEFAULT_LIMIT, now = new Date() }: { days?: number; personId?: string; limit?: number; now?: Date } = {},
): Promise<ErrorRow[]> {
  checkDays(days);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('--limit must be a whole number from 1 to 1000');
  const { rows } = await db.query(
    `SELECT e.id::int AS id, e.last_seen, e.count::int AS n, a.id AS person, e.route, e.message, e.stack, e.build
       FROM client_errors e LEFT JOIN allowed_users a ON a.user_id = e.user_id
      WHERE e.last_seen >= $1 AND ($2::uuid IS NULL OR a.id = $2::uuid)
      ORDER BY e.last_seen DESC, e.id DESC LIMIT $3`,
    [sinceOf(days, now), personId ?? null, limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    at: String(r.last_seen),
    count: Number(r.n),
    person: r.person === null || r.person === undefined ? null : shortId(r.person),
    route: String(r.route ?? ''),
    message: String(r.message ?? ''),
    stack: String(r.stack ?? ''),
    build: String(r.build ?? ''),
  }));
}

/** The same message counted over the last `days` days: how often, how many people, the latest time and the builds. */
export async function summarise(db: Db, { days = DEFAULT_DAYS, now = new Date() }: { days?: number; now?: Date } = {}): Promise<Counted[]> {
  checkDays(days);
  const { rows } = await db.query(
    `SELECT message, sum(count)::int AS n, count(DISTINCT user_id)::int AS people, max(last_seen) AS last,
            array_remove(array_agg(DISTINCT build), NULL) AS builds
       FROM client_errors WHERE last_seen >= $1 GROUP BY message ORDER BY n DESC, last DESC`,
    [sinceOf(days, now)],
  );
  return rows.map((r) => ({ message: String(r.message ?? ''), count: Number(r.n), people: Number(r.people), last: String(r.last), builds: (r.builds as string[]).filter((b) => b !== '') }));
}

/** One line per report, on one line: control characters (a newline in a message) become spaces. */
const oneLine = (text: string): string => text.replace(/\p{Cc}+/gu, ' ');

export const formatRow = (r: ErrorRow): string =>
  `${r.at}  ${(r.person ?? '(removed)').padEnd(12)} ${oneLine(r.route).padEnd(12)} build ${oneLine(r.build).slice(0, 8) || '-'}  ${r.count > 1 ? `${r.count}x ` : ''}${oneLine(r.message)}`;
export const formatCounted = (c: Counted): string =>
  `${String(c.count).padStart(4)}x  ${c.people} ${c.people === 1 ? 'person' : 'people'}  last ${c.last}  builds ${c.builds.map((b) => oneLine(b).slice(0, 8)).join(',') || '-'}  ${oneLine(c.message)}`;

async function main(): Promise<void> {
  loadLocalEnv();
  const [command, ...rest] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) fail('Missing DATABASE_URL');
  let days = DEFAULT_DAYS;
  let user: string | undefined;
  let limit = DEFAULT_LIMIT;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--days') days = Number(rest[++i]);
    else if (rest[i] === '--user' && command === 'list') user = rest[++i];
    else if (rest[i] === '--limit' && command === 'list') limit = Number(rest[++i]);
    else fail(`unknown argument: ${rest[i]}`);
  }
  if (command !== 'list' && command !== 'summary') fail(command ? `unknown command: ${command}` : 'missing command');
  console.log(`database: ${dbHost(url)} (read only)`);
  const db = createDb(url);
  try {
    if (command === 'list') {
      const rows = await listErrors(db, { days, ...(user ? { personId: (await resolveUser(db, user)).id } : {}), limit });
      console.log(`${rows.length} report${rows.length === 1 ? '' : 's'} in the last ${days} days`);
      for (const r of rows) console.log(formatRow(r));
    } else {
      const counted = await summarise(db, { days });
      console.log(`${counted.length} kind${counted.length === 1 ? '' : 's'} of error in the last ${days} days`);
      for (const c of counted) console.log(formatCounted(c));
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
