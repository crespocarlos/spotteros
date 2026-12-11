/**
 * A migrated in-process Postgres (PGlite) for tests, behind the same `{ query, tx }` interface as
 * lib/db/client.ts, built with the real migration runner and the real baseline.
 */
import { join } from 'node:path';
import type { Results, Transaction } from '@electric-sql/pglite';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { Db } from '../../lib/db/client.ts';
import { migrate } from '../migrate.ts';
import { installAuthStub } from './auth-stub.ts';

const ROOT = join(import.meta.dirname, '..', '..');

// pg returns bigint (20) and numeric (1700) as strings; PGlite would return numbers. Match pg, so a
// test fails where production would hand a string to code that expects a number.
const AS_STRING = (value: string): string => value;

/**
 * A row as the tests read it. Tests inspect columns they chose in their own SQL, so a row is loosely
 * typed here (the production code keeps `unknown`); the generated row types of `gen:types` replace this
 * where a test wants more.
 */
// biome-ignore lint/suspicious/noExplicitAny: test rows come from ad-hoc SQL; production code types rows as unknown
export type Row = Record<string, any>;

export interface TestResult {
  rows: Row[];
  rowCount: number | null;
}

/** Anything a test can run SQL on: the scratch database, a transaction, or a role-scoped session. */
export interface TestQueryable {
  query(sql: string, params?: readonly unknown[]): Promise<TestResult>;
}

/** A scratch database: the db interface plus the PGlite behind it (the RLS helpers and the socket server use it). */
export interface ScratchDb extends Db {
  query(sql: string, params?: readonly unknown[]): Promise<TestResult>;
  tx<T>(fn: (client: TestQueryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  pglite: PGlite;
}

const result = (r: Pick<Results, 'rows' | 'affectedRows'>): TestResult => ({ rows: r.rows as Row[], rowCount: r.affectedRows || r.rows.length });

/** Run SQL on a PGlite or one of its transactions; no params means a (possibly multi-statement) script. */
async function run(target: PGlite | Transaction, sql: string, params?: readonly unknown[]): Promise<TestResult> {
  if (params === undefined) {
    const all = await target.exec(sql);
    return result(all[all.length - 1] ?? { rows: [], affectedRows: 0 });
  }
  return result(await target.query(sql, params as unknown[]));
}

/**
 * Wrap a PGlite in the db interface; `dir` overrides the migrations directory. Without `dir`, a deployment's own
 * instance/migrations/ apply too (so the RLS inventory sees its tables); `instanceDir` picks another one, null none.
 * The pieces of Supabase the migrations need (the roles anon and authenticated, auth.uid()) are
 * installed first. `auth: "full"` adds auth.users and auth.identities too (the RLS tests); the
 * default leaves them out, so the older fixtures can use ids that are not auth users.
 */
async function makeScratchDb({ dir, instanceDir, auth = 'minimal' }: { dir?: string; instanceDir?: string | null; auth?: 'minimal' | 'full' } = {}): Promise<ScratchDb> {
  const pglite = new PGlite({ parsers: { 20: AS_STRING, 1700: AS_STRING } });
  await installAuthStub(pglite, { full: auth === 'full' });
  const db: ScratchDb = {
    query: (sql, params) => run(pglite, sql, params),
    tx: (fn) => pglite.transaction((t) => fn({ query: (sql, params) => run(t, sql, params) })),
    close: () => pglite.close(),
    pglite,
  };
  await migrate(db, { ...(dir ? { dir } : {}), ...(instanceDir !== undefined ? { instanceDir } : {}) });
  return db;
}

/**
 * Serve a scratch database over the Postgres wire protocol on a free local port, so a child
 * process (a CLI, a script) can reach it with a DATABASE_URL. The server lives in this process:
 * the child must be started with an asynchronous spawn, because a blocking one would never
 * let this process answer.
 */
async function serveScratchDb(db: ScratchDb): Promise<{ url: string; stop: () => Promise<void> }> {
  const server = new PGLiteSocketServer({ db: db.pglite, port: 0, host: '127.0.0.1' });
  await server.start();
  // PGLiteSocketServer keeps its net.Server private and has no accessor for the port chosen by `port: 0`.
  const { port } = (server as unknown as { server: { address(): { port: number } } }).server.address();
  return { url: `postgres://postgres@127.0.0.1:${port}/postgres`, stop: () => server.stop() };
}

/** Insert an allowed_users row and return its `id`. `userId` null means pending (not yet signed in). */
async function enrollUser(db: ScratchDb, { email, userId = null, name = 'Test', removed = false }: { email: string; userId?: string | null; name?: string; removed?: boolean }): Promise<string> {
  const { rows } = await db.query(
    `INSERT INTO allowed_users (name, email, user_id, enrolled_at, removed_at)
     VALUES ($1, $2, $3, to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'), $4) RETURNING id`,
    [name, email, userId, removed ? '2026-01-01' : null],
  );
  return String(rows[0]?.id);
}

export { enrollUser, makeScratchDb, ROOT, serveScratchDb };
