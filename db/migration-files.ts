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

/** The template's whole schema up to 018 in one file: 001 to 018 were folded into it, so new files start at 019. */
export const BASELINE = '000_schema_v1.sql';

/** The highest number folded into BASELINE: a template migration never takes 001 to 018 again. */
const FOLDED_INTO_BASELINE = 18;

/**
 * The number of the next migration file in `dir`, zero-padded: one above the highest on disk, and at least 019. A
 * deployment's own folder (`instance/migrations/`, its own sequence from 001) passes `floor` 0; a missing folder holds nothing.
 */
export function nextMigrationNumber(dir: string, floor: number = FOLDED_INTO_BASELINE): string {
  const highest = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .map((f) => Number(f.split('_')[0]))
    .reduce((a, b) => Math.max(a, b), floor);
  return String(highest + 1).padStart(3, '0');
}

/**
 * The generated syncs of the two catalog tables (db/gen-equipment-migration.ts, db/gen-guidance-migration.ts): the
 * deployment overlay that feeds each, the file names of its syncs and the command that writes the next one.
 */
export const CATALOG_SYNCS = {
  equipment: { overlay: 'equipment.json', file: /^\d{3}_equipment_catalog\.sql$/, command: 'node db/gen-equipment-migration.ts --next' },
  guidance: { overlay: 'exercises.json', file: /^\d{3}_(?:guidance_sync|exercise_guidance)\.sql$/, command: 'node db/gen-guidance-migration.ts --next' },
} as const;

export type CatalogSync = keyof typeof CATALOG_SYNCS;

/** The last file of `dir` whose name matches `pattern`, or null (also for a missing folder). */
export const lastMatching = (dir: string, pattern: RegExp): string | null =>
  existsSync(dir)
    ? (readdirSync(dir)
        .filter((f) => pattern.test(f))
        .sort()
        .at(-1) ?? null)
    : null;

/** A sync's text with LF line endings, so a checkout that wrote CRLF (Windows, core.autocrlf) compares equal to the generator's output. */
export const readSyncText = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

/**
 * Whether a catalog's syncs belong in the deployment's `instance/migrations/`: it has the overlay, or had one and wrote
 * a sync there (so deleting the overlay still writes one more sync, back to the template's list).
 */
export function instanceMode(kind: CatalogSync, { instanceRoot = join(INSTANCE_DIR, '..'), instanceDir = INSTANCE_DIR }: { instanceRoot?: string; instanceDir?: string } = {}): boolean {
  const { overlay, file } = CATALOG_SYNCS[kind];
  return existsSync(join(instanceRoot, overlay)) || lastMatching(instanceDir, file) !== null;
}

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

/** A misnamed file or a group sharing a number: the names `_migrations` would record them under, and what to say. */
export interface NameProblem {
  names: string[];
  message: string;
}

/**
 * The `.sql` files of `dir` in the order they apply, and its name problems: a `.sql` file whose name does not start
 * with three digits and an underscore (it would sort after every numbered one), and two files with the same number
 * (a merge that brought the template's next migration next to a deployment's own). `instance` picks the prefix and the
 * fix. A missing directory holds nothing; other files (a README) are ignored. Gaps are allowed: the baseline leaves
 * 001 to 018 unused.
 */
function folder(dir: string, instance: boolean): { files: string[]; problems: NameProblem[] } {
  if (!existsSync(dir)) return { files: [], problems: [] };
  const files = readdirSync(dir)
    .filter((f) => SQL_FILE.test(f))
    .sort();
  const { unnamed, duplicates } = nameProblems(files);
  const recorded = (names: string[]): string[] => names.map((f) => (instance ? `${INSTANCE_PREFIX}${f}` : f));
  const fix = (what: string): string => (instance ? what : "move yours to instance/migrations/: a migration of your deployment's own never goes in db/migrations/");
  return {
    files,
    problems: [
      ...unnamed.map((f) => ({ names: recorded([f]), message: `${dir}: ${f} is not named NNN_description.sql (${fix('rename it')})` })),
      ...duplicates.map((same) => ({ names: recorded(same), message: `${dir}: ${same.length} files numbered ${same[0]?.slice(0, 3)}: ${same.join(', ')} (${fix('renumber one')})` })),
    ],
  };
}

/** The refusal for name problems; the runner adds what it did not do (`done`). */
export const nameRefusal = (problems: readonly NameProblem[], done = ''): Error =>
  new Error(`${problems.map((p) => p.message).join('; ')}.${done} docs/runbooks/migrations.md, "Your own migrations".`);

/** The SQL of the migrations of `dirs`, comments left out. Refuses a folder with a name problem. */
function sqlOf(dirs: readonly string[]): string[] {
  return dirs.flatMap((dir) => {
    const { files, problems } = folder(dir, dir === INSTANCE_DIR);
    if (problems.length > 0) throw nameRefusal(problems);
    return files.map((file) => readFileSync(join(dir, file), 'utf8').replace(/--[^\n]*/g, ''));
  });
}

const created = (dirs: readonly string[], kind: RegExp): string[] => [...new Set(sqlOf(dirs).flatMap((sql) => [...sql.matchAll(kind)].map((m) => String(m[1]))))].sort();

/** The tables the migrations of `dirs` create (`create table [if not exists] [public.]name`), sorted. */
export const createdTables = (dirs: readonly string[]): string[] => created(dirs, /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi);

/** The names of the functions the migrations of `dirs` create (`create [or replace] function [public.]name`), sorted. */
export const createdFunctions = (dirs: readonly string[]): string[] => created(dirs, /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi);

/** One migration to apply: the file on disk and the name `_migrations` records it under. */
export interface MigrationFile {
  name: string;
  path: string;
  instance: boolean;
}

/** Every migration in the order the runner applies them, `dir` first, then `instanceDir` (when given) under its prefix, and the name problems of both. */
export function migrationPlan(dir: string, instanceDir: string | null): { files: MigrationFile[]; problems: NameProblem[] } {
  const upstream = folder(dir, false);
  const own = instanceDir === null ? { files: [], problems: [] } : folder(instanceDir, true);
  return {
    files: [
      ...upstream.files.map((file) => ({ name: file, path: join(dir, file), instance: false })),
      ...own.files.map((file) => ({ name: `${INSTANCE_PREFIX}${file}`, path: join(instanceDir ?? '', file), instance: true })),
    ],
    problems: [...upstream.problems, ...own.problems],
  };
}

/** The plan's files, refusing any name problem: for the read-only callers (tests). */
export function plannedMigrations(dir: string, instanceDir: string | null): MigrationFile[] {
  const { files, problems } = migrationPlan(dir, instanceDir);
  if (problems.length > 0) throw nameRefusal(problems);
  return files;
}
