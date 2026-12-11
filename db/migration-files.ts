/**
 * Where migrations live and which files count, with no dependency beyond node:fs, so db/migrate.ts, the tests and
 * scripts/smoke.ts read the same list without loading the database client (docs/runbooks/migrations.md).
 *
 * Two spaces, applied in this order, each in filename order:
 *   1. the template's, `db/migrations/NNN_name.sql`, recorded in `_migrations` as `NNN_name.sql`;
 *   2. the deployment's own, `instance/migrations/NNN_name.sql`, recorded as `instance/NNN_name.sql`, so its numbers
 *      never meet the template's. The template ships no such folder; a missing folder holds nothing.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The template's migrations. */
export const DEFAULT_DIR = join(import.meta.dirname, 'migrations');

/** A deployment's own migrations (git-ignored by the template, kept downstream with `git add -f`). */
export const INSTANCE_DIR = join(import.meta.dirname, '..', 'instance', 'migrations');

/** What a deployment's migration is recorded as in `_migrations`, before its file name. */
const INSTANCE_PREFIX = 'instance/';

/** A migration file name: three digits, an underscore, a description. */
const NAME = /^(\d{3})_[\w.-]+\.sql$/;

/**
 * The `.sql` files of `dir` in the order they apply. Refuses, naming the files, a `.sql` file whose name does not
 * start with three digits and an underscore (it would sort after every numbered one) and two files with the same
 * number (a merge that brought the template's next migration next to a deployment's own). A missing directory
 * holds nothing; other files (a README) are ignored. Gaps are allowed: the baseline leaves 001 to 018 unused.
 */
export function migrationFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const problems: string[] = [];
  const unnamed = files.filter((f) => !NAME.test(f));
  if (unnamed.length > 0) problems.push(`not named NNN_description.sql: ${unnamed.join(', ')}`);
  const byNumber = new Map<string, string[]>();
  for (const file of files.filter((f) => NAME.test(f))) {
    const number = file.slice(0, 3);
    byNumber.set(number, [...(byNumber.get(number) ?? []), file]);
  }
  for (const [number, same] of byNumber) if (same.length > 1) problems.push(`${same.length} files numbered ${number}: ${same.join(', ')}`);
  if (problems.length > 0) {
    throw new Error(
      `${dir}: ${problems.join('; ')}. Nothing was applied. A migration of your deployment's own goes in instance/migrations/, never in db/migrations/: docs/runbooks/migrations.md, "Your own migrations".`,
    );
  }
  return files;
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
