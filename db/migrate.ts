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
 * A deployment's own migrations (instance/migrations/, db/migration-files.ts) apply after every template one, in
 * filename order, recorded as `instance/NNN_name.sql`. Two files with the same number in one directory, or a `.sql`
 * file not named `NNN_description.sql`, stop the run before anything is written.
 *
 * Usage:
 *   node db/migrate.ts [--prod] [--yes]
 *   MIGRATIONS_DIR=<dir> node db/migrate.ts   # apply only that directory, no instance migrations (tests, the v0.3.0 catch-up)
 *
 * Reads DATABASE_URL_DIRECT (the direct connection, port 5432), else DATABASE_URL: from the shell, else from
 * .env.local, or .env.production with --prod (lib/env/load-env.ts). It prints the host and the pending files
 * before it writes anything. A host other than this machine needs --yes to apply them (the Netlify build and
 * migrate.yml pass it); nothing pending needs no --yes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Db } from '../lib/db/client.ts';
import { createDb, dbHost, isLocalUrl } from '../lib/db/client.ts';
import { loadLocalEnv } from '../lib/env/load-env.ts';
import { BASELINE, REPLACED_BY_BASELINE } from './baseline.ts';
import { catalogSyncProblems } from './catalog-sync.ts';
import type { MigrationFile, NameProblem } from './migration-files.ts';
import { DEFAULT_DIR, INSTANCE_DIR, migrationPlan, nameRefusal } from './migration-files.ts';

/** Where the migrations come from: `dir`, then `instanceDir` when given. Only the command (`main`) passes instance/migrations/. */
interface Sources {
  dir?: string | undefined;
  instanceDir?: string | undefined;
}

// Held for the length of each migration transaction, so two builds that overlap apply a file once.
const LOCK_KEY = 727274;

/** How much of the history the baseline replaced this database recorded: none, all, or only some (refused). */
function replacedHistory(done: ReadonlySet<string>): 'none' | 'all' | 'some' {
  const recorded = REPLACED_BY_BASELINE.filter((name) => done.has(name)).length;
  return recorded === 0 ? 'none' : recorded === REPLACED_BY_BASELINE.length ? 'all' : 'some';
}

/** Why a database with only part of the replaced history is refused, and the catch-up command. */
function partialHistoryRefusal(done: ReadonlySet<string>): string {
  const recorded = REPLACED_BY_BASELINE.filter((name) => done.has(name));
  const missing = REPLACED_BY_BASELINE.filter((name) => !done.has(name));
  return (
    `this database applied ${recorded.length} of the ${REPLACED_BY_BASELINE.length} migrations that ${BASELINE} replaces; missing: ${missing.join(', ')}. ` +
    'Nothing was applied. Apply them from the template release v0.3.0 (the last with those files), against this same database: ' +
    '`git fetch upstream --tags && git worktree add ../spotter-v0.3.0 v0.3.0`, then `MIGRATIONS_DIR=../spotter-v0.3.0/db/migrations node db/migrate.ts --prod --yes`, then deploy again. ' +
    'docs/runbooks/migrations.md, "The schema baseline".'
  );
}

/**
 * Before the baseline runs on a database that already has some history: record it without running it when every
 * replaced migration is recorded, refuse when only some are. Returns whether the baseline row was written.
 */
async function recordBaselineIfReplaced(db: Db, done: ReadonlySet<string>, log: (message: string) => void): Promise<boolean> {
  const history = replacedHistory(done);
  if (history === 'none') return false;
  if (history === 'some') throw new Error(partialHistoryRefusal(done));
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
async function migrate(db: Db, { dir = DEFAULT_DIR, instanceDir, log = () => {} }: Sources & { log?: (message: string) => void } = {}): Promise<string[]> {
  // Read and check the files before writing anything, even the _migrations table.
  const { files, problems } = migrationPlan(dir, instanceDir ?? null);
  if (problems.length > 0) checkNames(problems, await recorded(db), log);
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
  if (files.some((f) => f.name === BASELINE && !f.instance) && !done.has(BASELINE) && (await recordBaselineIfReplaced(db, done, log))) done.add(BASELINE);

  const applied: string[] = [];
  for (const { name: file, path } of files) {
    if (done.has(file)) {
      log(`  skip  ${file}`);
      continue;
    }
    const sql = readFileSync(path, 'utf8');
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

/** The migrations that `_migrations` does not record, in order, and what it does record. Only reads: a database never migrated has no table yet. */
async function pendingMigrations(db: Db, sources: Sources, log: (message: string) => void): Promise<{ pending: MigrationFile[]; done: Set<string> }> {
  const { files, problems } = migrationPlan(sources.dir ?? DEFAULT_DIR, sources.instanceDir ?? null);
  const done = await recorded(db);
  checkNames(problems, done, log);
  return { pending: files.filter((f) => !done.has(f.name)), done };
}

/** What `_migrations` records. Only reads: a database never migrated has no table yet. */
async function recorded(db: Db): Promise<Set<string>> {
  const table = await db.query("SELECT to_regclass('public._migrations') IS NOT NULL AS present");
  const done = new Set<string>();
  if (table.rows[0]?.present === true) for (const r of (await db.query('SELECT name FROM _migrations')).rows) done.add(String(r.name));
  return done;
}

/**
 * Refuses a name problem with a file this database has not applied. One whose files are all applied (a duplicate that
 * reached production before this check) only warns: refusing it would stop every build with nothing left to run.
 */
function checkNames(problems: readonly NameProblem[], done: ReadonlySet<string>, log: (message: string) => void): void {
  const blocking = problems.filter((p) => p.names.some((name) => !done.has(name)));
  if (blocking.length > 0) throw nameRefusal(blocking, ' Nothing was applied.');
  for (const p of problems) log(`  warning: ${p.message}; all of them are already applied, so they stay as they are`);
}

/**
 * The command: print the host and the plan, then apply it, unless the host is not this machine and `yes` is false.
 * Nothing is written before that check. A database with only part of the history the baseline replaced is refused
 * even with `yes`. So is any run while `catalogProblems` (catalog-sync.ts) lists a sync of the deployment's still to
 * write: applying would leave its equipment or guidance at the template's. Returns the exit code.
 */
async function runMigrations(
  db: Db,
  { url, yes, dir = DEFAULT_DIR, instanceDir, catalogProblems = [], log = () => {} }: Sources & { url: string; yes: boolean; catalogProblems?: readonly string[]; log?: (message: string) => void },
): Promise<number> {
  log(`database: ${dbHost(url)}`);
  if (catalogProblems.length > 0) {
    log(`Refused, nothing applied: ${catalogProblems.join('; ')}. docs/runbooks/migrations.md, "Your own migrations".`);
    return 1;
  }
  const { pending, done } = await pendingMigrations(db, { dir, instanceDir }, log);
  if (pending.length === 0) {
    log('Nothing to migrate.');
    return 0;
  }
  const isBaseline = (f: MigrationFile): boolean => f.name === BASELINE && !f.instance;
  const history = pending.some(isBaseline) ? replacedHistory(done) : 'none';
  const span = `${REPLACED_BY_BASELINE[0]?.slice(0, 3)}-${REPLACED_BY_BASELINE.at(-1)?.slice(0, 3)}`;
  log(`pending: ${pending.length}`);
  for (const f of pending) {
    if (isBaseline(f) && history === 'all') log(`  record ${BASELINE} (already applied as ${span}; its SQL is not run)`);
    else log(f.instance ? `  ${f.name} (this deployment's own)` : `  ${f.name}`);
  }
  if (history === 'some') {
    log(`Refused: ${partialHistoryRefusal(done)}`);
    return 1;
  }
  if (!isLocalUrl(url) && !yes) {
    log('Nothing was applied: this database is not on this machine. Read the host above, then run again with --yes.');
    return 1;
  }
  const applied = await migrate(db, { dir, instanceDir, log });
  log(applied.length === 0 ? 'Nothing to migrate.' : `Done. ${applied.length} migration(s) applied.`);
  return 0;
}

async function main() {
  loadLocalEnv();
  const yes = process.argv.slice(2).includes('--yes');
  const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (!url) {
    console.error('Missing DATABASE_URL_DIRECT (or DATABASE_URL)');
    process.exit(1);
  }
  const dir = process.env.MIGRATIONS_DIR ? resolve(process.env.MIGRATIONS_DIR) : DEFAULT_DIR;
  if (process.env.MIGRATIONS_DIR) console.log(`  using migrations from ${dir} (and none from instance/migrations/)`);

  const db = createDb(url);
  try {
    // MIGRATIONS_DIR applies another folder alone (a catch-up), so the deployment's syncs are not its business.
    const own = !process.env.MIGRATIONS_DIR;
    process.exitCode = await runMigrations(db, { url, yes, dir, instanceDir: own ? INSTANCE_DIR : undefined, catalogProblems: own ? catalogSyncProblems() : [], log: console.log });
  } finally {
    await db.close();
  }
}

export { DEFAULT_DIR, migrate, runMigrations };

if (import.meta.main) {
  main().catch((err) => {
    console.error(`  ERROR ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
