#!/usr/bin/env node
/**
 * The list of people who may use the app (`allowed_users`), by hand (docs/runbooks/people.md).
 *
 *   node scripts/admin/people.ts list [--all]                                     bound and not removed; --all adds unbound and removed
 *   node scripts/admin/people.ts enroll --name <name> --email <address>           they sign in later with this address
 *   node scripts/admin/people.ts set-email --user <id|id-prefix|email> --email <new> [--yes]
 *   node scripts/admin/people.ts remove --user <id|id-prefix|email> [--yes]       sets removed_at; the data stays
 *
 * Every command prints the database host first. set-email and remove change a person who exists, so they
 * are a dry run without --yes, like admin.ts and release.ts; enroll only adds a row and refuses an address
 * that has one, like `invite.ts create`. Erasing a person is purge.ts; freeing a row for another account is
 * release.ts. Requires DATABASE_URL.
 */
import { ArgError, type Fail, type FlagSpec, parseFlags, usageFailure } from '../../lib/cli/args.ts';
import type { Db, Queryable } from '../../lib/db/client.ts';
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { dbHost } from './target.ts';

const USAGE = 'usage: people.ts list [--all] | enroll --name <name> --email <address> | set-email --user <id|id-prefix|email> --email <new> [--yes] | remove --user <id|id-prefix|email> [--yes]';
const fail: Fail = usageFailure(USAGE);
const FLAGS = { all: { type: 'boolean' }, yes: { type: 'boolean' }, name: { type: 'string' }, email: { type: 'string' }, user: { type: 'string' } } satisfies FlagSpec;

/** Trimmed and lower case: the form `enrollment()` compares. The unique index is on the exact text, so a case or space variant would slip past it. */
const normaliseEmail = (value: string): string => value.trim().toLowerCase();

const isUniqueViolation = (err: unknown): boolean => typeof err === 'object' && err !== null && 'code' in err && err.code === '23505';

/** The short id of a row (other than `exceptId`) whose address is the same once trimmed and lower-cased, or null. */
const EMAIL_SHAPE = /^\S+@\S+$/;

async function emailOwner(db: Queryable, email: string, exceptId: string | null = null): Promise<string | null> {
  const { rows } = await db.query('SELECT id FROM allowed_users WHERE lower(btrim(email)) = $1 AND id IS DISTINCT FROM $2::uuid LIMIT 1', [email, exceptId]);
  return rows[0] ? shortId(String(rows[0].id)) : null;
}

export type Enrolled = { ok: true; id: string; email: string } | { ok: false; reason: 'email_in_use'; email: string; owner: string | null };

/** Adds a person who has not signed in yet. An address that already has a row (removed or not, any case) is refused. */
export async function enroll(db: Db, { name, email }: { name: string; email: string }): Promise<Enrolled> {
  const cleanName = name.trim();
  const clean = normaliseEmail(email);
  if (!cleanName || cleanName.length > 100) throw new Error('--name must be 1 to 100 characters');
  if (!/^\S+@\S+$/.test(clean)) throw new Error('--email must be an email address');
  const owner = await emailOwner(db, clean);
  if (owner) return { ok: false, reason: 'email_in_use', email: clean, owner };
  try {
    const { rows } = await db.query('INSERT INTO allowed_users (name, email) VALUES ($1, $2) RETURNING id', [cleanName, clean]);
    return { ok: true, id: String(rows[0]?.id), email: clean };
  } catch (err) {
    // Another enroll won the race between the check and the insert.
    if (isUniqueViolation(err)) return { ok: false, reason: 'email_in_use', email: clean, owner: null };
    throw err;
  }
}

export type EmailSet =
  | {
      ok: true;
      email: string;
      changed: boolean;
      /** Bound to an account after a move: a different account now gets `account_conflict` until release.ts frees the row. */
      movedOnce: boolean;
    }
  | { ok: false; reason: 'unknown_person' }
  | { ok: false; reason: 'email_in_use'; email: string; owner: string | null };

/** Changes the address a person signs in with (`personId` is `allowed_users.id` in full). Nothing else moves. */
export async function setEmail(db: Db, personId: string, email: string): Promise<EmailSet> {
  const clean = normaliseEmail(email);
  if (!/^\S+@\S+$/.test(clean)) throw new Error('--email must be an email address');
  try {
    return await db.tx(async (c) => {
      const found = await c.query('SELECT email, user_id, previous_user_id FROM allowed_users WHERE id = $1::uuid FOR UPDATE', [personId]);
      const row = found.rows[0];
      if (!row) return { ok: false, reason: 'unknown_person' };
      const owner = await emailOwner(c, clean, personId);
      if (owner) return { ok: false, reason: 'email_in_use', email: clean, owner };
      const changed = String(row.email) !== clean;
      if (changed) await c.query('UPDATE allowed_users SET email = $2 WHERE id = $1::uuid', [personId, clean]);
      return { ok: true, email: clean, changed, movedOnce: Boolean(row.user_id) && Boolean(row.previous_user_id) };
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, reason: 'email_in_use', email: clean, owner: null };
    throw err;
  }
}

export type Removed = { ok: true; changed: boolean } | { ok: false; reason: 'unknown_person' };

/** Deactivates a person: `removed_at` is set and every row they own stays. A person already removed keeps the first time. */
export async function removePerson(db: Db, personId: string, now: Date = new Date()): Promise<Removed> {
  return db.tx(async (c) => {
    const found = await c.query('SELECT removed_at FROM allowed_users WHERE id = $1::uuid FOR UPDATE', [personId]);
    const row = found.rows[0];
    if (!row) return { ok: false, reason: 'unknown_person' };
    if (row.removed_at) return { ok: true, changed: false };
    await c.query('UPDATE allowed_users SET removed_at = $2 WHERE id = $1::uuid', [personId, now.toISOString()]);
    return { ok: true, changed: true };
  });
}

export interface PersonRow {
  short: string;
  name: string;
  email: string;
  /** `removed` when deactivated, `unbound` while the person has not signed in yet, else `active`. */
  state: 'active' | 'unbound' | 'removed';
  enrolledAt: string;
}

/** The people on the list, newest first. Without `all`, only those who signed in and are not removed. */
export async function listPeople(db: Db, { all = false }: { all?: boolean } = {}): Promise<PersonRow[]> {
  const { rows } = await db.query(
    `SELECT id, name, email, user_id, enrolled_at, removed_at FROM allowed_users ${all ? '' : 'WHERE user_id IS NOT NULL AND removed_at IS NULL '}ORDER BY enrolled_at DESC, id`,
  );
  return rows.map((r) => ({
    short: shortId(String(r.id)),
    name: String(r.name),
    email: String(r.email),
    state: r.removed_at ? 'removed' : r.user_id ? 'active' : 'unbound',
    enrolledAt: String(r.enrolled_at),
  }));
}

interface Args {
  all: boolean;
  yes: boolean;
  name: string;
  email: string;
  user: string;
}

/** The argument after a valued flag is its value whatever it is; a valued flag at the end reads as ''. */
function parseArgs(rest: string[]): Args {
  try {
    const v = parseFlags(rest, FLAGS, { lenient: true });
    return { all: v.all ?? false, yes: v.yes ?? false, name: v.name ?? '', email: v.email ?? '', user: v.user ?? '' };
  } catch (error) {
    if (error instanceof ArgError) fail(error.message);
    throw error;
  }
}

const inUse = (r: { email: string; owner: string | null }): string => `the email ${r.email} is already used by ${r.owner ? `person ${r.owner}` : 'another person'}`;

async function main(): Promise<void> {
  loadLocalEnv();
  const [command, ...rest] = process.argv.slice(2);
  if (!command) fail('missing command');
  if (!['list', 'enroll', 'set-email', 'remove'].includes(command)) fail(`unknown command: ${command}`);
  const args = parseArgs(rest);
  const url = process.env.DATABASE_URL;
  if (!url) fail('Missing DATABASE_URL');
  const db = createDb(url);
  try {
    console.log(`database: ${dbHost(url)}`);
    if (command === 'list') {
      const people = await listPeople(db, { all: args.all });
      if (people.length === 0) console.log('No users found.');
      else {
        const line = (p: Record<'short' | 'name' | 'email' | 'state' | 'enrolledAt', string>): string =>
          `${p.short.padEnd(10)} ${p.name.padEnd(20)} ${p.email.padEnd(30)} ${p.state.padEnd(10)} ${p.enrolledAt}`;
        const header = line({ short: 'id', name: 'name', email: 'email', state: 'state', enrolledAt: 'enrolled_at' });
        console.log(header);
        console.log('-'.repeat(header.length));
        // The short id is what the logs and alerts show; any 8 or more characters of the full id work as --user.
        for (const p of people) console.log(line(p));
      }
    } else if (command === 'enroll') {
      if (!args.name || !args.email) fail('enroll needs --name and --email');
      const r = await enroll(db, { name: args.name, email: args.email });
      if (!r.ok) fail(inUse(r));
      console.log(`Enrolled ${r.email} as person ${shortId(r.id)} (id ${r.id}).`);
      console.log('The person only needs to sign in with that email; their account is bound on the first request (`people.ts list --all` shows people who have not signed in yet).');
    } else {
      if (!args.user) fail(`${command} needs --user`);
      if (command === 'set-email' && !args.email) fail('set-email needs --email');
      const person = await resolveUser(db, args.user);
      const label = shortId(person.id);
      console.log(`target:   ${label}  ${person.name}  email ${person.email}${person.removed ? '  (removed)' : ''}`);
      if (command === 'set-email') {
        // The dry run refuses what the write would refuse; the check inside the transaction stays the authority.
        const clean = normaliseEmail(args.email);
        if (!EMAIL_SHAPE.test(clean)) fail('--email must be an email address');
        const owner = await emailOwner(db, clean, person.id);
        if (owner) fail(inUse({ email: clean, owner }));
      }
      if (!args.yes) {
        console.log(`dry run: nothing was changed. Run again with --yes to ${command === 'remove' ? 'remove this person (the data stays)' : `set the email to ${normaliseEmail(args.email)}`}.`);
        return;
      }
      if (command === 'remove') {
        const r = await removePerson(db, person.id);
        if (!r.ok) fail(`no person ${label}`);
        console.log(r.changed ? `Removed person ${label}.` : `no change: person ${label} was already removed`);
      } else {
        const r = await setEmail(db, person.id, args.email);
        if (!r.ok) fail(r.reason === 'unknown_person' ? `no person ${label}` : inUse(r));
        console.log(r.changed ? `Set the email of person ${label} to ${r.email}.` : `no change: the email of person ${label} is already ${r.email}`);
        if (r.movedOnce) {
          console.log(
            `WARNING: this person was already moved once and is bound to an account. Signing in with the same account works. A different account gets account_conflict; to let it in, release the row first:\n  node scripts/admin/release.ts ${label} --yes\nTheir next sign-in then moves their data to the new account, and the next coach:run writes a fresh schedule.`,
          );
        } else {
          console.log('The person signs in with the new address. If it is a different account, their next sign-in binds or moves their data to it.');
        }
      }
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
