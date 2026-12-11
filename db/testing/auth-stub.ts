/**
 * The pieces of Supabase that the RLS migrations depend on, for the in-process PGlite database
 * the tests use. Production never runs this file: Supabase provides all of it.
 *
 *   roles       anon, authenticated (NOLOGIN; neither bypasses RLS), and supabase_auth_admin, the role
 *               Supabase Auth runs its hooks as
 *   auth.uid()  the `sub` of the JWT claims PostgREST sets as `request.jwt.claims`
 *   auth.jwt()  the whole claims object
 *   privileges  what a fresh Supabase project grants by default (USAGE on the schemas, ALL on new
 *               tables, sequences and functions to anon and authenticated), so a migration that
 *               forgets a REVOKE fails a test instead of passing on a database that is too clean
 *
 * `full` also creates auth.users and auth.identities, the two tables the enrollment function reads
 * and the foreign key from allowed_users points at. Without them (the default for the older tests,
 * whose fixtures use ids that are not auth users) the foreign key is not created.
 *
 * Helpers run a function inside one transaction as a given role with the JWT claims set, exactly
 * like PostgREST does (`SET LOCAL ROLE` plus `request.jwt.claims`). The transaction is rolled back
 * when the function throws, and PGlite offers one connection, so an expected failure is asserted
 * on the whole `asUser(...)` call, never inside it.
 */
import type { PGlite, Transaction } from '@electric-sql/pglite';
import type { Row, ScratchDb, TestQueryable, TestResult } from './scratch.ts';

const ROLES_AND_AUTH = `
  create role anon nologin;
  create role authenticated nologin;
  create role supabase_auth_admin nologin;

  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;
  create function auth.role() returns text language sql stable as $$
    select nullif(auth.jwt() ->> 'role', '')
  $$;

  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.jwt(), auth.uid(), auth.role() to anon, authenticated;

  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;

const AUTH_TABLES = `
  create table auth.users (
    id                 uuid primary key,
    email              text,
    email_confirmed_at timestamptz,
    raw_app_meta_data  jsonb not null default '{}'::jsonb
  );
  create table auth.identities (
    id            uuid primary key default gen_random_uuid(),
    user_id       uuid not null references auth.users (id) on delete cascade,
    provider      text not null,
    identity_data jsonb not null default '{}'::jsonb
  );
`;

/** Install the stub on a PGlite instance (before the migrations run). */
async function installAuthStub(pglite: PGlite, { full = false }: { full?: boolean } = {}): Promise<void> {
  await pglite.exec(ROLES_AND_AUTH + (full ? AUTH_TABLES : ''));
}

/**
 * Add a person to auth.users the way Supabase records a sign-in.
 *   provider         "email", "google" or anything else (what app_metadata.provider holds)
 *   confirmed        email_confirmed_at is set
 *   googleVerified   for provider "google": the identity's email_verified
 */
async function addAuthUser(
  db: TestQueryable,
  { id, email, provider = 'email', confirmed = true, googleVerified = true }: { id: string; email: string; provider?: string; confirmed?: boolean; googleVerified?: boolean },
): Promise<void> {
  await db.query(
    `insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
     values ($1, $2, $3, $4::jsonb)`,
    [id, email, confirmed ? new Date().toISOString() : null, JSON.stringify({ provider })],
  );
  await db.query(`insert into auth.identities (user_id, provider, identity_data) values ($1, $2, $3::jsonb)`, [
    id,
    provider,
    JSON.stringify({ email, email_verified: provider === 'google' ? googleVerified : true }),
  ]);
}

const asResult = (r: { rows: unknown[]; affectedRows?: number | undefined }): TestResult => ({ rows: r.rows as Row[], rowCount: r.affectedRows ?? r.rows.length });

/** A db-like `{ query }` over an open PGlite transaction. */
const adapter = (tx: Transaction): TestQueryable => ({
  query: async (sql, params) => asResult(await tx.query(sql, params as unknown[])),
});

async function asRole<T>(db: ScratchDb, role: string, claims: Record<string, unknown>, fn: (c: TestQueryable) => Promise<T>): Promise<T> {
  return db.pglite.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    return fn(adapter(tx));
  });
}

/** Run `fn` as the `authenticated` role with a JWT whose subject is `userId`. */
const asUser = <T>(db: ScratchDb, userId: string, fn: (c: TestQueryable) => Promise<T>, extraClaims: Record<string, unknown> = {}): Promise<T> =>
  asRole(db, 'authenticated', { sub: userId, role: 'authenticated', aud: 'authenticated', ...extraClaims }, fn);

/** Run `fn` as `authenticated` with no subject at all (a token-less request that got that far). */
const asNobody = <T>(db: ScratchDb, fn: (c: TestQueryable) => Promise<T>): Promise<T> => asRole(db, 'authenticated', { role: 'authenticated' }, fn);

/** Run `fn` as `anon`: what the public anon key gives. */
const asAnon = <T>(db: ScratchDb, fn: (c: TestQueryable) => Promise<T>): Promise<T> => asRole(db, 'anon', { role: 'anon' }, fn);

export { addAuthUser, asAnon, asNobody, asUser, installAuthStub };
