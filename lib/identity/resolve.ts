import type { Queryable } from '../db/client.ts';
import { PublicError } from '../errors.ts';

/** A row of `allowed_users` as the operator tools see it. */
export interface Person {
  /** `allowed_users.id`, the stable identity. */
  id: string;
  /** The Supabase account the row is bound to: null before the first sign-in or after a release. */
  userId: string | null;
  name: string;
  email: string;
  removed: boolean;
}

/** The shortest id prefix `resolveUser` accepts, and the length of `shortId`. */
const MIN_PREFIX = 8;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX_PREFIX = /^[0-9a-f-]{8,36}$/;
const COLUMNS = 'id, user_id, name, email, removed_at';

/** An id as it may appear in a log line or the public run-alert issue: 8 hex characters, nothing about the person. */
export const shortId = (id: unknown): string => (typeof id === 'string' ? id.toLowerCase().replaceAll('-', '').slice(0, MIN_PREFIX) : '');

/** A reference that matches no one or several people; the message is safe to print where logs are public. */
export class ResolveError extends PublicError {
  readonly code: 'not_found' | 'ambiguous' | 'invalid';

  constructor(code: 'not_found' | 'ambiguous' | 'invalid', message: string) {
    super(message);
    this.name = 'ResolveError';
    this.code = code;
  }
}

const toPerson = (r: Record<string, unknown>): Person => ({
  id: String(r.id),
  userId: r.user_id === null || r.user_id === undefined ? null : String(r.user_id),
  name: String(r.name ?? ''),
  email: String(r.email ?? ''),
  removed: r.removed_at !== null && r.removed_at !== undefined,
});

/**
 * Finds one person by what an operator types: a full id, a prefix of at least 8 hex characters (dashes
 * optional, like a short git hash) or the address they were invited with. An address matches ignoring
 * case and surrounding spaces only (Gmail dots and plus aliases differ, as in `enrollment()`). A removed
 * person is found too; the caller decides what that means.
 */
export async function resolveUser(db: Queryable, reference: string): Promise<Person> {
  const ref = reference.trim().toLowerCase();
  if (ref === '') throw new ResolveError('invalid', 'a person is required: an id, an id prefix of at least 8 hex characters or an email');

  let rows: Record<string, unknown>[];
  if (ref.includes('@')) {
    rows = (await db.query(`SELECT ${COLUMNS} FROM allowed_users WHERE lower(btrim(email)) = $1 LIMIT 3`, [ref])).rows;
  } else if (UUID.test(ref)) {
    rows = (await db.query(`SELECT ${COLUMNS} FROM allowed_users WHERE id = $1::uuid`, [ref])).rows;
  } else if (HEX_PREFIX.test(ref) && ref.replaceAll('-', '').length >= MIN_PREFIX) {
    // Hex digits only (checked above), so no LIKE metacharacter reaches the query.
    rows = (await db.query(`SELECT ${COLUMNS} FROM allowed_users WHERE replace(id::text, '-', '') LIKE $1 ORDER BY id LIMIT 5`, [`${ref.replaceAll('-', '')}%`])).rows;
  } else {
    throw new ResolveError('invalid', 'not an id, an id prefix of at least 8 hex characters or an email');
  }

  const [first, ...others] = rows;
  if (first === undefined) throw new ResolveError('not_found', 'no one matches that reference');
  if (others.length > 0) throw new ResolveError('ambiguous', `more than one person matches; use more of the id (${rows.map((r) => shortId(r.id)).join(', ')})`);
  return toPerson(first);
}
