/**
 * Where migrations live and which files count, with no dependency beyond node:fs, so db/migrate.ts, the tests and
 * scripts/smoke.ts read the same list without loading the database client (docs/runbooks/migrations.md).
 *
 * Two spaces, applied in this order, each in filename order:
 *   1. the template's, `db/migrations/NNN_name.sql`, recorded in `_migrations` as `NNN_name.sql`;
 *   2. the deployment's own, `instance/migrations/NNN_name.sql`, recorded as `instance/NNN_name.sql`, so its numbers
 *      never meet the template's. The template ships no such folder; a missing folder holds nothing.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The template's migrations. */
export const DEFAULT_DIR = join(import.meta.dirname, 'migrations');

/** A deployment's own migrations. The template never creates this folder and does not git-ignore it: a deployment commits its files as usual. */
export const INSTANCE_DIR = join(import.meta.dirname, '..', 'instance', 'migrations');

/** What a deployment's migration is recorded as in `_migrations`, before its file name. */
const INSTANCE_PREFIX = 'instance/';

/** A migration file name: three digits, an underscore, a description. */
const NAME = /^(\d{3})_[\w.-]+\.sql$/;

/** A file the checks look at: any case of `.sql`, so `001_x.SQL` is refused by NAME instead of skipped. */
export const SQL_FILE = /\.sql$/i;

/** Of a set of `.sql` names: those not named `NNN_description.sql`, and each group of two or more sharing a number (sorted). */
export function nameProblems(names: readonly string[]): { unnamed: string[]; duplicates: string[][] } {
  const sorted = [...new Set(names)].sort();
  const byNumber = new Map<string, string[]>();
  for (const file of sorted.filter((f) => NAME.test(f))) byNumber.set(file.slice(0, 3), [...(byNumber.get(file.slice(0, 3)) ?? []), file]);
  return { unnamed: sorted.filter((f) => !NAME.test(f)), duplicates: [...byNumber.values()].filter((same) => same.length > 1) };
}

/**
 * The `.sql` files of `dir` in the order they apply. Refuses, naming the files, a `.sql` file whose name does not
 * start with three digits and an underscore (it would sort after every numbered one) and two files with the same
 * number (a merge that brought the template's next migration next to a deployment's own). A missing directory
 * holds nothing; other files (a README) are ignored. Gaps are allowed: the baseline leaves 001 to 018 unused.
 */
function migrationFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => SQL_FILE.test(f))
    .sort();
  const { unnamed, duplicates } = nameProblems(files);
  const problems = [
    ...(unnamed.length > 0 ? [`not named NNN_description.sql: ${unnamed.join(', ')}`] : []),
    ...duplicates.map((same) => `${same.length} files numbered ${same[0]?.slice(0, 3)}: ${same.join(', ')}`),
  ];
  if (problems.length > 0) {
    throw new Error(
      `${dir}: ${problems.join('; ')}. Nothing was applied. A migration of your deployment's own goes in instance/migrations/, never in db/migrations/: docs/runbooks/migrations.md, "Your own migrations".`,
    );
  }
  return files;
}

/** The tables the migrations of `dirs` create (`create table [if not exists] [public.]name`, comments left out), sorted. */
export function createdTables(dirs: readonly string[]): string[] {
  const names = new Set<string>();
  for (const path of dirs.flatMap((dir) => migrationFiles(dir).map((file) => join(dir, file)))) {
    const sql = readFileSync(path, 'utf8').replace(/--[^\n]*/g, '');
    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi)) names.add(String(m[1]));
  }
  return [...names].sort();
}

/** One migration to apply: the file on disk and the name `_migrations` records it under. */
export interface MigrationFile {
  name: string;
  path: string;
  instance: boolean;
}

/** Every migration in the order the runner applies them: `dir` first, then `instanceDir` (when given) under its prefix. */
export function plannedMigrations(dir: string, instanceDir: string | null): MigrationFile[] {
  const upstream = migrationFiles(dir).map((file) => ({ name: file, path: join(dir, file), instance: false }));
  const own = instanceDir === null ? [] : migrationFiles(instanceDir).map((file) => ({ name: `${INSTANCE_PREFIX}${file}`, path: join(instanceDir, file), instance: true }));
  return [...upstream, ...own];
}
