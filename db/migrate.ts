#!/usr/bin/env node
/**
 * Postgres migration runner.
 * Applies any unapplied db/migrations/*.sql files in filename order, each in one transaction, and
 * records them in a _migrations table in the database itself, so it is idempotent.
 *
 * BASELINE is the schema of the 18 migrations it replaced (REPLACED_BY_BASELINE), in one file:
 *   - a database with none of those names recorded (a fresh one) runs it like any other file;
 *   - a database with all of them recorded gets the baseline's `_migrations` row only: its SQL is not run,
 *     the schema is already there;
 *   - a database with some but not all of them is refused before anything is applied: the missing files are
 *     applied first from a checkout of template release v0.3.0 (the last that ships them) with MIGRATIONS_DIR,
 *     which this runner applies like any directory without the baseline.
 * Later migrations apply as usual on top of either.
 *
 * Usage:
 *   node db/migrate.ts
 *   MIGRATIONS_DIR=<dir> node db/migrate.ts   # apply a different directory (tests, the v0.3.0 catch-up)
 *
 * Reads DATABASE_URL_DIRECT (the direct connection, port 5432), else DATABASE_URL.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Db } from '../lib/db/client.ts';
import { createDb } from '../lib/db/client.ts';
import { loadLocalEnv } from '../lib/env/load-env.ts';

const DEFAULT_DIR = join(import.meta.dirname, 'migrations');

// Held for the length of each migration transaction, so two builds that overlap apply a file once.
const LOCK_KEY = 727274;

/** The file that holds the whole schema of the migrations it replaced. Sorts before every other name. */
const BASELINE = '000_schema_v1.sql';

/** The migrations BASELINE replaced, exactly as a database that applied them recorded them in `_migrations`. Never edit. */
const REPLACED_BY_BASELINE: readonly string[] = [
  '001_baseline.sql',
  '002_rls_tables.sql',
  '003_profile.sql',
  '004_enrollment.sql',
  '005_sets.sql',
  '006_exercise_guidance.sql',
  '007_terms.sql',
  '008_invites.sql',
  '009_export_delete.sql',
  '010_bounds.sql',
  '011_client_errors.sql',
  '012_timezone.sql',
  '013_exercise_choice.sql',
  '014_allowed_users_id.sql',
  '015_drop_slug.sql',
  '016_admin.sql',
  '017_delete_revokes_invite.sql',
  '018_terms_version_digest.sql',
];

/**
 * The number of the next migration file in `dir`, zero-padded: one above the highest on disk, and never one of the
 * numbers the replaced migrations took (a database that applied them records those names).
 */
function nextMigrationNumber(dir: string): string {
  const highest = readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .map((f) => Number(f.split('_')[0]))
    .reduce((a, b) => Math.max(a, b), REPLACED_BY_BASELINE.length);
  return String(highest + 1).padStart(3, '0');
}

/**
 * Before the baseline runs on a database that already has some history: record it without running it when every
 * replaced migration is recorded, refuse when only some are. Returns whether the baseline row was written.
 */
async function recordBaselineIfReplaced(db: Db, done: ReadonlySet<string>, log: (message: string) => void): Promise<boolean> {
  const recorded = REPLACED_BY_BASELINE.filter((name) => done.has(name));
  if (recorded.length === 0) return false;
  if (recorded.length < REPLACED_BY_BASELINE.length) {
    const missing = REPLACED_BY_BASELINE.filter((name) => !done.has(name));
    throw new Error(
      `this database applied ${recorded.length} of the ${REPLACED_BY_BASELINE.length} migrations that ${BASELINE} replaces; missing: ${missing.join(', ')}. ` +
        'Nothing was applied. Apply them from the template release v0.3.0 (the last with those files), against this same database: ' +
        '`git fetch upstream --tags && git worktree add ../spotter-v0.3.0 v0.3.0`, then `MIGRATIONS_DIR=../spotter-v0.3.0/db/migrations node db/migrate.ts`, then deploy again. ' +
        'docs/runbooks/migrations.md, "The schema baseline".',
    );
  }
  return db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    // Another build may have recorded it while this one waited for the lock.
    const again = await c.query('SELECT 1 FROM _migrations WHERE name = $1', [BASELINE]);
    if ((again.rowCount ?? 0) > 0) return false;
    await c.query('INSERT INTO _migrations (name, applied_at) VALUES ($1, $2)', [BASELINE, new Date().toISOString()]);
    log(`  record ${BASELINE} without running it: this database already has the ${REPLACED_BY_BASELINE.length} migrations it replaces`);
    return true;
  });
}

/**
 * Apply the pending migrations through a db from lib/db/client.ts (or the PGlite look-alike).
 * Returns the names of the files applied.
 */
async function migrate(db: Db, { dir = DEFAULT_DIR, log = () => {} }: { dir?: string; log?: (message: string) => void } = {}): Promise<string[]> {
  // _migrations is public too, so it gets the same lock-down as the app's tables.
  await db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    await c.query('CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at text NOT NULL)');
    await c.query('ALTER TABLE _migrations ENABLE ROW LEVEL SECURITY');
    await c.query(`DO $$
      DECLARE r text;
      BEGIN
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON TABLE public._migrations FROM %I', r);
          END IF;
        END LOOP;
      END
      $$`);
  });

  const { rows } = await db.query('SELECT name FROM _migrations');
  const done = new Set(rows.map((r) => String(r.name)));
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  if (files.includes(BASELINE) && !done.has(BASELINE) && (await recordBaselineIfReplaced(db, done, log))) done.add(BASELINE);

  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) {
      log(`  skip  ${file}`);
      continue;
    }
    const sql = readFileSync(join(dir, file), 'utf8');
    try {
      const ran = await db.tx(async (c) => {
        await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
        // A DDL that queues behind a long reader (pg_dump of the weekly backup holds a lock on every table) would
        // stall every query of the app behind it: give up after 5 s instead. The build fails and is retried.
        await c.query("SET LOCAL lock_timeout = '5s'");
        // Another build may have applied it while this one waited for the lock.
        const again = await c.query('SELECT 1 FROM _migrations WHERE name = $1', [file]);
        if ((again.rowCount ?? 0) > 0) return false;
        await c.query(sql);
        await c.query('INSERT INTO _migrations (name, applied_at) VALUES ($1, $2)', [file, new Date().toISOString()]);
        return true;
      });
      if (!ran) {
        log(`  skip  ${file}`);
        continue;
      }
      log(`  apply ${file}`);
    } catch (err) {
      throw new Error(`applying ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
    applied.push(file);
  }
  return applied;
}

async function main() {
  loadLocalEnv();
  const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (!url) {
    console.error('Missing DATABASE_URL_DIRECT (or DATABASE_URL)');
    process.exit(1);
  }
  const dir = process.env.MIGRATIONS_DIR ? resolve(process.env.MIGRATIONS_DIR) : DEFAULT_DIR;
  if (process.env.MIGRATIONS_DIR) console.log(`  using migrations from ${dir}`);

  const db = createDb(url);
  try {
    const applied = await migrate(db, { dir, log: console.log });
    console.log(applied.length === 0 ? 'Nothing to migrate.' : `Done. ${applied.length} migration(s) applied.`);
  } finally {
    await db.close();
  }
}

export { BASELINE, DEFAULT_DIR, migrate, nextMigrationNumber, REPLACED_BY_BASELINE };

if (import.meta.main) {
  main().catch((err) => {
    console.error(`  ERROR ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
