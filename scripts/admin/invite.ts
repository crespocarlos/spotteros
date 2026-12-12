#!/usr/bin/env node
/**
 * Invite a friend: a one-use code that expires, stored hashed.
 *
 *   node scripts/admin/invite.ts create --name <name> [--days 7]     prints the code ONCE
 *   node scripts/admin/invite.ts list                                 who was invited and what became of it (never a code)
 *   node scripts/admin/invite.ts revoke <id>                          the code stops working
 *   node scripts/admin/invite.ts reset-attempts --email <address>     clears the failed-attempt counters of an address (a lockout)
 *
 * The friend signs in (Google or an email code: the sign-in page is open to any address, the list is what
 * keeps strangers out) and enters the code under "Have an invite code?" on the not-enrolled screen; the
 * database function `redeem_invite` enrols the address they signed in with. Requires DATABASE_URL.
 * Docs: docs/runbooks/people.md and docs/runbooks/security.md.
 */
import { createHash, randomBytes } from 'node:crypto';
import { type Fail, usageFailure } from '../../lib/cli/args.ts';
import type { Db } from '../../lib/db/client.ts';
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { DAY_MS } from '../../lib/util/days.ts';

const USAGE = 'usage: invite.ts create --name <name> [--days <1-30>] | list | revoke <id> | reset-attempts --email <address>';
const fail: Fail = usageFailure(USAGE);
const DEFAULT_DAYS = 7;
const MAX_DAYS = 30;

/** 128 random bits as 32 lower-case hex characters. */
const newCode = (): string => randomBytes(16).toString('hex');
/** What the database stores and compares: sha256 of the normalised code (no spaces or dashes, lower case). */
export const hashCode = (code: string): string => createHash('sha256').update(code.replace(/[\s-]/g, '').toLowerCase(), 'utf8').digest('hex');
/** The code in groups of four, easier to read out and to type. */
const groupCode = (code: string): string => code.match(/.{4}/g)?.join('-') ?? code;

export interface Created {
  code: string;
  shown: string;
  expiresAt: string;
}

/** Store a new invite and return its code: the only time the code exists in the clear. */
export async function createInvite(db: Db, { name, days = DEFAULT_DAYS, now = new Date() }: { name: string; days?: number; now?: Date }): Promise<Created> {
  const clean = name.trim();
  if (!clean || clean.length > 100) throw new Error('the name must be 1 to 100 characters');
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error(`--days must be a whole number from 1 to ${MAX_DAYS}`);
  const code = newCode();
  const expiresAt = new Date(now.getTime() + days * DAY_MS).toISOString();
  await db.query('INSERT INTO invites (code_hash, name, expires_at) VALUES ($1, $2, $3)', [hashCode(code), clean, expiresAt]);
  return { code, shown: groupCode(code), expiresAt };
}

export interface InviteRow {
  id: number;
  name: string;
  status: 'open' | 'used' | 'revoked' | 'expired';
  created_at: string;
  expires_at: string;
  used_by: string | null;
}

export async function listInvites(db: Db, now: Date = new Date()): Promise<InviteRow[]> {
  const { rows } = await db.query('SELECT id::int AS id, name, created_at, expires_at, used_at, used_by, revoked_at FROM invites ORDER BY id');
  const stamp = now.toISOString();
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    status: r.used_at ? 'used' : r.revoked_at ? 'revoked' : String(r.expires_at) <= stamp ? 'expired' : 'open',
    created_at: String(r.created_at),
    expires_at: String(r.expires_at),
    used_by: r.used_by ? String(r.used_by) : null,
  }));
}

/** Revoke an open invite. Returns false when there is none to revoke (unknown, used or already revoked). */
export async function revokeInvite(db: Db, id: number, now: Date = new Date()): Promise<boolean> {
  const res = await db.query('UPDATE invites SET revoked_at = $2 WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL', [id, now.toISOString()]);
  return (res.rowCount ?? 0) > 0;
}

/**
 * Clear the failed-redemption counters of an address (normalised like the database does: lower case,
 * '+tag' removed, Gmail dots removed) and of any sign-in account that uses it. Returns the rows removed.
 */
export async function resetAttempts(db: Db, email: string): Promise<number> {
  const clean = email.trim();
  if (!clean.includes('@')) throw new Error('--email must be an email address');
  const res = await db.query(
    'DELETE FROM invite_attempts WHERE email_key = public.normalise_email($1) OR user_id IN (SELECT id FROM auth.users WHERE public.normalise_email(email) = public.normalise_email($1))',
    [clean],
  );
  return res.rowCount ?? 0;
}

async function main(): Promise<void> {
  loadLocalEnv();
  const [command, ...rest] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) fail('Missing DATABASE_URL');
  const db = createDb(url);
  try {
    if (command === 'create') {
      let name = '';
      let days = DEFAULT_DAYS;
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '--name') name = rest[++i] ?? '';
        else if (rest[i] === '--days') days = Number(rest[++i]);
        else fail(`unknown argument: ${rest[i]}`);
      }
      const made = await createInvite(db, { name, days });
      console.log(`Invite for ${name.trim()}, valid until ${made.expiresAt}`);
      console.log(`Code (shown once, it is not stored): ${made.shown}`);
    } else if (command === 'list') {
      for (const r of await listInvites(db)) console.log(`${String(r.id).padStart(4)}  ${r.status.padEnd(7)} ${r.name}  expires ${r.expires_at}${r.used_by ? `  used by ${r.used_by}` : ''}`);
    } else if (command === 'revoke') {
      const id = Number(rest[0]);
      if (!Number.isInteger(id)) fail('revoke needs the id from `list`');
      console.log((await revokeInvite(db, id)) ? `revoked ${id}` : `nothing to revoke: ${id} is unknown, used or already revoked`);
    } else if (command === 'reset-attempts') {
      if (rest[0] !== '--email' || !rest[1]) fail('reset-attempts needs --email <address>');
      console.log(`cleared ${await resetAttempts(db, rest[1])} failed-attempt rows for ${rest[1]}`);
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
