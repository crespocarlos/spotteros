#!/usr/bin/env node
/**
 * Postgres migration runner.
 * Applies any unapplied db/migrations/*.sql files in filename order, each in one transaction, and
 * records them in a _migrations table in the database itself, so it is idempotent.
 *
 * A deployment's own migrations (instance/migrations/, db/migration-files.ts) apply after every template one, in
 * filename order, recorded as `instance/NNN_name.sql`. Two files with the same number in one directory, or a `.sql`
 * file not named `NNN_description.sql`, stop the run before anything is written.
 *
 * Usage:
 *   node db/migrate.ts [--prod] [--yes]
 *   MIGRATIONS_DIR=<dir> node db/migrate.ts   # apply only that directory, no instance migrations (tests)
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

/** The migrations that `_migrations` does not record, in order. Only reads: a database never migrated has no table yet. */
async function pendingMigrations(db: Db, sources: Sources, log: (message: string) => void): Promise<MigrationFile[]> {
  const { files, problems } = migrationPlan(sources.dir ?? DEFAULT_DIR, sources.instanceDir ?? null);
  const done = await recorded(db);
  checkNames(problems, done, log);
  return files.filter((f) => !done.has(f.name));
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
 * Nothing is written before that check. Any run is refused, even with `yes`, while `catalogProblems` (catalog-sync.ts) lists a sync of the deployment's still to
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
  const pending = await pendingMigrations(db, { dir, instanceDir }, log);
  if (pending.length === 0) {
    log('Nothing to migrate.');
    return 0;
  }
  log(`pending: ${pending.length}`);
  for (const f of pending) log(f.instance ? `  ${f.name} (this deployment's own)` : `  ${f.name}`);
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
