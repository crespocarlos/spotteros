/**
 * The one door to Postgres (the Supabase database).
 *
 *   import { createDb } from "./lib/db/client.ts";
 *   const db = createDb(process.env.DATABASE_URL);
 *   const { rows, rowCount } = await db.query("SELECT ... WHERE user_id = $1", [id]);
 *   await db.tx(async (c) => { await c.query(...); await c.query(...); });   // commit, or roll back on a throw
 *
 * `pg` with one connection per process (the Supabase transaction pooler, port 6543, is shared
 * between processes). Tests use an in-process Postgres (PGlite, `db/testing/scratch.ts`) that
 * returns the same `{ query, tx }`, so they run the same SQL dialect as production.
 *
 * `query` and the `c.query` inside `tx` take the same arguments and return `{ rows, rowCount }`.
 * Do not call `db.query` from inside `tx(fn)`: the connection is busy, so it would wait forever.
 * bigint and numeric columns (identity ids, COUNT, SUM, AVG) arrive as strings, as `pg` returns them.
 *
 * TLS: a local host gets none. Any other host gets TLS with the server certificate verified: against the PEM in
 * DATABASE_CA when it is set; else, for a Supabase host, against the bundled Supabase root (`supabase-root-2021-ca.pem`,
 * which Node does not ship); else against the system CAs. DATABASE_TLS=no-verify is the explicit opt-out: TLS stays on,
 * the certificate is not checked, and a warning says so once. A URL's own TLS parameters would override this in `pg`,
 * so `stripTlsParams` removes the ones that ask for TLS and refuses the ones that would weaken it.
 */

import { readFileSync } from 'node:fs';
import type { PoolConfig } from 'pg';
import pg from 'pg';
import { PublicError } from '../errors.ts';

const { Pool } = pg;

/** Rows come back as plain objects keyed by column name; bigint and numeric columns arrive as strings. */
interface QueryResult {
  rows: Record<string, unknown>[];
  rowCount: number | null;
}

/** Anything that runs SQL with `$1`-style placeholders: a pool, or one connection inside a transaction. */
export interface Queryable {
  query(sql: string, params?: readonly unknown[]): Promise<QueryResult>;
}

/** The database interface every script and the coach receive. */
export interface Db extends Queryable {
  tx<T>(fn: (client: Queryable) => Promise<T>): Promise<T>;
}

/** A `Db` that also owns a connection pool. */
interface ClosableDb extends Db {
  close(): Promise<void>;
}

/** The part of a `pg.Pool` that `wrapPool` uses (tests pass a look-alike). */
export interface PoolLike {
  query(sql: string, params?: readonly unknown[]): Promise<QueryResult>;
  connect(): Promise<Queryable & { release(): void }>;
  on(event: 'error', listener: (err: Error) => void): unknown;
  end(): Promise<void>;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * The host a connection URL reaches, as `pg` reads it: a `host` query parameter wins over the authority. Null when the
 * URL does not parse.
 */
function connectionHost(url: string): { host: string; port: string; path: string } | null {
  try {
    const u = new URL(url);
    return { host: u.searchParams.get('host') ?? u.hostname, port: u.port, path: u.pathname };
  } catch {
    return null;
  }
}

/** Whether a connection URL reaches this machine (the same test that turns TLS off). An unparseable URL is not local. */
const isLocalUrl = (connectionString: string): boolean => LOCAL_HOSTS.has(connectionHost(connectionString)?.host ?? '');

/** The host and database of a connection URL, never the user or the password. */
function dbHost(url: string): string {
  const c = connectionHost(url);
  return c ? `${c.host}${c.port ? `:${c.port}` : ''}${c.path}` : '(unparseable DATABASE_URL)';
}

let warnedUnverified = false;
let bundledCa: string | undefined;

/** The bundled Supabase root CA (a public certificate; expiry in its header and docs/runbooks/releases.md), read once. */
function supabaseRootCa(): string {
  bundledCa ??= readFileSync(new URL('./supabase-root-2021-ca.pem', import.meta.url), 'utf8');
  return bundledCa;
}

/** A Supabase host (the poolers, `db.<ref>.supabase.co`): its chain ends at the bundled root. */
const isSupabaseHost = (host: string): boolean => /\.supabase\.com?$/i.test(host);

/**
 * The `ssl` option for a connection string: false locally; else TLS with the certificate verified (against DATABASE_CA,
 * else the bundled Supabase root for a Supabase host, else the system CAs), unless DATABASE_TLS=no-verify.
 */
function sslFor(connectionString: string, env: Record<string, string | undefined> = process.env): false | { ca?: string; rejectUnauthorized: boolean } {
  if (isLocalUrl(connectionString)) return false;
  const mode = env.DATABASE_TLS ?? '';
  if (mode !== '' && mode !== 'no-verify') throw new PublicError(`db: DATABASE_TLS must be unset or "no-verify", not "${mode}"`);
  if (mode === 'no-verify') {
    if (!warnedUnverified) {
      warnedUnverified = true;
      console.warn('db: DATABASE_TLS=no-verify; TLS is on but the server certificate is not verified');
    }
    return { rejectUnauthorized: false };
  }
  if (env.DATABASE_CA) {
    // An environment variable cannot always hold newlines, so a literal \n is accepted too.
    return { ca: env.DATABASE_CA.replace(/\\n/g, '\n'), rejectUnauthorized: true };
  }
  if (isSupabaseHost(connectionHost(connectionString)?.host ?? '')) return { ca: supabaseRootCa(), rejectUnauthorized: true };
  return { rejectUnauthorized: true };
}

const STRONG_SSLMODES = new Set(['require', 'verify-ca', 'verify-full']);
const REFUSED_TLS_PARAMS = new Set(['sslrootcert', 'sslcert', 'sslkey', 'sslpassword', 'uselibpqcompat']);

/**
 * The connection string `pg` receives. `pg` lets a URL's TLS parameters override the `ssl` option, so for a non-local
 * URL: `sslmode=require|verify-ca|verify-full` and `ssl=true|1` are removed (sslFor's verified option then applies);
 * a parameter that would weaken or replace the check throws. Every other parameter, `host=` included, is kept as written.
 * Errors name the parameter, never the URL (it holds the password).
 */
function stripTlsParams(connectionString: string): string {
  if (isLocalUrl(connectionString)) return connectionString;
  const q = connectionString.indexOf('?');
  if (q < 0) return connectionString;
  const refuse = (what: string): never => {
    throw new PublicError(`db: the connection URL carries ${what}: remove it, and set DATABASE_TLS=no-verify or DATABASE_CA instead`);
  };
  const kept = connectionString
    .slice(q + 1)
    .split('&')
    .filter((pair) => {
      const [rawKey = '', rawValue = ''] = pair.split('=', 2);
      const key = decodeURIComponent(rawKey).toLowerCase();
      const value = decodeURIComponent(rawValue).toLowerCase();
      if (key === 'sslmode') return STRONG_SSLMODES.has(value) ? false : refuse(`sslmode=${value}`);
      if (key === 'ssl') return value === 'true' || value === '1' ? false : refuse(`ssl=${value}`);
      if (REFUSED_TLS_PARAMS.has(key)) return refuse(`the parameter ${key}`);
      return true;
    });
  const base = connectionString.slice(0, q);
  return kept.length > 0 ? `${base}?${kept.join('&')}` : base;
}

/** A dead connection (the pooler closed an idle socket), not a bad query. */
const isConnectionError = (err: unknown): boolean => {
  const { code, message } = (err ?? {}) as { code?: string; message?: string };
  return /ECONNRESET|EPIPE|ETIMEDOUT|Connection terminated/i.test(`${code ?? ''} ${message ?? ''}`) || code === '57P01';
};

/** Only a statement that cannot change data is safe to send twice. */
const isRead = (sql: string): boolean => /^\s*(select|with)\b/i.test(sql) && !/\b(insert|update|delete)\b/i.test(sql);

/** Build a pg Pool for a connection string. */
function createDb(connectionString: string, options: PoolConfig = {}): ClosableDb {
  const pool = new Pool({
    connectionString: stripTlsParams(connectionString),
    max: 1,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 8000,
    ssl: sslFor(connectionString),
    ...options,
  });
  return wrapPool(pool as unknown as PoolLike);
}

/** Wrap a pg Pool (or a look-alike, in tests) in the db interface. */
function wrapPool(pool: PoolLike): ClosableDb {
  // An idle connection dropped by the pooler must not crash the process.
  pool.on('error', (err: Error) => console.error('db: idle connection error:', err.message));

  return {
    // A read that hits a dead connection is sent once more on a fresh one. Writes and transactions
    // are never repeated: the first attempt may already have been applied.
    async query(sql: string, params?: readonly unknown[]) {
      try {
        return await pool.query(sql, params);
      } catch (err) {
        if (!isConnectionError(err) || !isRead(sql)) throw err;
        return pool.query(sql, params);
      }
    },
    async tx<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // The connection is gone; the original error is the one that matters.
        }
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export { createDb, dbHost, isLocalUrl, sslFor, stripTlsParams, wrapPool };
