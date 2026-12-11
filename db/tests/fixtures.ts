// Shared fixtures for the RLS tests: a migrated database with the full auth stub, and people.
import { addAuthUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A migrated scratch database with auth.users and auth.identities; with `instanceDir`, the deployment's migrations too. */
const makeRlsDb = (instanceDir?: string): Promise<ScratchDb> => makeScratchDb({ auth: 'full', ...(instanceDir === undefined ? {} : { instanceDir }) });

/**
 * An enrolled person who has signed in: an auth user plus an allowed_users row bound to the same id.
 * `removed` marks the row removed. Returns the id.
 */
async function person(db: ScratchDb, n: number, { email = `p${n}@example.com`, removed = false, provider = 'email' }: { email?: string; removed?: boolean; provider?: string } = {}): Promise<string> {
  const id = uid(n);
  await addAuthUser(db, { id, email, provider });
  await db.query(`insert into allowed_users (name, email, user_id, removed_at) values ($1, $2, $3, $4)`, [`Person ${n}`, email, id, removed ? '2026-01-01' : null]);
  return id;
}

const iso = (msAgo: number): string => new Date(Date.now() - msAgo).toISOString();
const HOUR = 3600 * 1000;

/** A session inserted as the owner (bypassing RLS and the insert trigger), at a chosen time. */
const ownerSession = async (
  db: ScratchDb,
  userId: string,
  { workout = 'W', day = 'D', loggedAt = iso(0), effort = null }: { workout?: string; day?: string; loggedAt?: string; effort?: number | null } = {},
): Promise<number> =>
  Number(
    (
      await db.query(
        `insert into sessions (workout, day, duration_seconds, logged_at, effort, user_id)
         values ($1, $2, 60, $3, $4, $5) returning id::int as id`,
        [workout, day, loggedAt, effort, userId],
      )
    ).rows[0]?.id,
  );

export { HOUR, iso, makeRlsDb, ownerSession, person, uid };
