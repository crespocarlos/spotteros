#!/usr/bin/env node
/**
 * The exercise guidance lives in two places that must agree: the `guidance` object of each entry in
 * data/exercises.json (reviewed in the repository, read by the validator) and the `exercise_guidance`
 * table (what the app loads). A test fails when they differ.
 *
 *   node db/gen-guidance-migration.ts            print the SQL that makes the table equal the bank
 *   node db/gen-guidance-migration.ts --next     write db/migrations/NNN_*.sql (the next number) when the
 *                                                 bank's guidance changed since the last guidance migration
 *
 * The row is the bank's guidance with two changes: its keys are sorted (so reordering the JSON never
 * changes the version) and each alternative is `{ id, name }` with the bank's real name, so the app
 * can show it and open it without the bank. The first migration creates the table and inserts every
 * row; a later one upserts only the rows that changed since the previous guidance migration, deletes
 * the ones that are gone and gives every other row the new version. Every row always carries the same
 * `content_version` (a hash of all the guidance), so the app asks for one value and downloads the
 * rows only when it changed. Each migration lists a hash per row in its header (`-- row <id> <hash>`):
 * that is what the next one compares with. Run `--next` after editing the guidance in the bank, then
 * `node db/migrate.ts`. It touches no database.
 *
 * A deployment with `instance/exercises.json`, a language other than English (or a sync of its own already) gets its sync in
 * `instance/migrations/` instead, for the merged bank (lib/catalog/load.ts): see `nextInstanceMigration`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalogLanguage, INSTANCE_ROOT, loadBank, translationPath } from '../lib/catalog/load.ts';
import { nextMigrationNumber } from './baseline.ts';
import { CATALOG_SYNCS, INSTANCE_DIR, instanceMode, lastMatching, readSyncText } from './migration-files.ts';

/**
 * Whether the deployment's guidance syncs go in `instance/migrations/`: `instanceMode`, or a deployment in another
 * language, whose guidance is the template's translation (`data/i18n/<language>/exercises.json`), not the English the
 * template's own syncs write.
 */
export const guidanceInInstance = ({ instanceRoot = INSTANCE_ROOT, instanceDir = INSTANCE_DIR }: { instanceRoot?: string; instanceDir?: string } = {}): boolean =>
  instanceMode('guidance', { instanceRoot, instanceDir }) || translationPath('exercises.json', catalogLanguage(instanceRoot)) !== null;

const MIGRATIONS = join(import.meta.dirname, 'migrations');
const VERSION_LINE = /^-- content_version: ([0-9a-f]{16})$/m;
const ROW_LINE = /^-- row (\S+) ([0-9a-f]{16})$/gm;

interface GuidanceRow {
  exercise_id: string;
  /** The guidance as compact JSON text, keys sorted, alternatives as `{ id, name }`. */
  content: string;
}

interface BankEntry {
  id: string;
  name?: string;
  guidance?: unknown;
}

/** The value with every object's keys sorted, so equal content gives equal text. A NUL character is refused (jsonb cannot hold it). */
function canonical(value: unknown, where: string): unknown {
  if (typeof value === 'string') {
    if (value.includes('\u0000')) throw new Error(`${where}: the guidance contains a NUL character (\\u0000), which Postgres cannot store in jsonb`);
    return value;
  }
  if (Array.isArray(value)) return value.map((v, i) => canonical(v, `${where}[${i}]`));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k], `${where}.${k}`)]),
    );
  }
  return value;
}

/** What the table holds for an entry: its guidance, with each alternative as `{ id, name }`. */
export function contentOf(entry: BankEntry, names: ReadonlyMap<string, string>): Record<string, unknown> {
  const g = entry.guidance as Record<string, unknown>;
  const alternatives = (Array.isArray(g.alternatives) ? g.alternatives : []).map((id: unknown) => {
    const name = names.get(String(id));
    if (name === undefined) throw new Error(`${entry.id}: alternative "${String(id)}" is not in the bank`);
    return { id: String(id), name };
  });
  return canonical({ ...g, alternatives }, entry.id) as Record<string, unknown>;
}

/** One row per bank entry that has guidance, sorted by id. By default the template's bank (data/exercises.json). */
export function guidanceRows(entries: readonly BankEntry[] = loadBank(null)): GuidanceRow[] {
  const names = new Map(entries.map((e) => [e.id, e.name ?? e.id]));
  return entries
    .filter((e) => e.guidance !== undefined)
    .map((e) => ({ exercise_id: e.id, content: JSON.stringify(contentOf(e, names)) }))
    .sort((a, b) => (a.exercise_id < b.exercise_id ? -1 : 1));
}

/** A short hash of one row. */
export const rowVersion = (r: GuidanceRow): string => createHash('sha256').update(`${r.exercise_id}\n${r.content}\n`).digest('hex').slice(0, 16);

/** A short hash of every row: changes whenever any guidance text changes, one value for the whole table. */
export function contentVersion(rows: readonly GuidanceRow[] = guidanceRows()): string {
  const hash = createHash('sha256');
  for (const r of rows) hash.update(`${r.exercise_id}\n${r.content}\n`);
  return hash.digest('hex').slice(0, 16);
}

const quote = (s: string): string => {
  if (s.includes('$g$')) throw new Error('guidance text may not contain "$g$"');
  return `$g$${s}$g$`;
};

const idLiteral = (id: string): string => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error(`unexpected exercise id "${id}"`);
  return `'${id}'`;
};

const CREATE = `create table exercise_guidance (
  exercise_id     text primary key check (exercise_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  content_version text not null check (content_version ~ '^[0-9a-f]{16}$'),
  content         text not null check (jsonb_typeof(content::jsonb) = 'object')
);

alter table exercise_guidance enable row level security;
revoke all on table exercise_guidance from anon, authenticated;
grant select on exercise_guidance to authenticated;

-- Read-only for people who are enrolled; nothing writes it but a migration.
create policy exercise_guidance_select on exercise_guidance for select to authenticated
  using ((select public.is_enrolled()));

`;

const rowValues = (rows: readonly GuidanceRow[], version: string): string => rows.map((r) => `  (${idLiteral(r.exercise_id)}, '${version}', ${quote(r.content)})`).join(',\n');

const UPSERT = 'on conflict (exercise_id) do update set content_version = excluded.content_version, content = excluded.content;';

/** SQL that makes the table equal the rows: upsert every row with the new version, drop what is gone (everything, for no rows). */
export function syncSql(rows: readonly GuidanceRow[] = guidanceRows(), version: string = contentVersion(rows)): string {
  if (rows.length === 0) return 'delete from exercise_guidance;\n';
  const ids = rows.map((r) => idLiteral(r.exercise_id)).join(', ');
  return `insert into exercise_guidance (exercise_id, content_version, content) values\n${rowValues(rows, version)}\n${UPSERT}\n\ndelete from exercise_guidance where exercise_id not in (${ids});\n`;
}

/** SQL for a later migration: upsert the changed rows, delete the removed ids, give every other row the new version. */
export function diffSql(changed: readonly GuidanceRow[], removed: readonly string[], version: string): string {
  const parts: string[] = [];
  if (changed.length > 0) parts.push(`insert into exercise_guidance (exercise_id, content_version, content) values\n${rowValues(changed, version)}\n${UPSERT}\n`);
  if (removed.length > 0) parts.push(`delete from exercise_guidance where exercise_id in (${removed.map(idLiteral).join(', ')});\n`);
  parts.push(`update exercise_guidance set content_version = '${version}' where content_version <> '${version}';\n`);
  return parts.join('\n');
}

interface Migration {
  file: string;
  version: string;
  /** The hash of each row after this migration (empty for one written before the header listed them). */
  rows: Map<string, string>;
}

/** The guidance migrations on disk, oldest first, with the version each one writes. */
function guidanceMigrations(dir: string): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort()
    .flatMap((file) => {
      const text = readFileSync(join(dir, file), 'utf8');
      const version = VERSION_LINE.exec(text)?.[1];
      if (!version) return [];
      const rows = new Map([...text.matchAll(ROW_LINE)].map((m) => [m[1] as string, m[2] as string]));
      return [{ file, version, rows }];
    });
}

/** The version the migrations on disk leave the table at, or null before the first guidance migration. */
export const latestMigratedVersion = (dir: string = MIGRATIONS): string | null => guidanceMigrations(dir).at(-1)?.version ?? null;

/** The file name and text of the next migration, or null when the table already matches the bank. */
export function nextMigration(dir: string = MIGRATIONS, rows: readonly GuidanceRow[] = guidanceRows()): { name: string; sql: string } | null {
  const version = contentVersion(rows);
  const previous = guidanceMigrations(dir);
  const last = previous.at(-1);
  if (last?.version === version) return null;
  const number = nextMigrationNumber(dir);
  const first = last === undefined;
  const note = first ? '-- The how-to text the app shows for an exercise: one row per exercise, the guidance as JSON text.\n' : '';
  const manifest = rows.map((r) => `-- row ${r.exercise_id} ${rowVersion(r)}\n`).join('');
  const header = `-- Generated by db/gen-guidance-migration.ts from the guidance in data/exercises.json.\n-- content_version: ${version}\n${note}${manifest}`;
  if (first) return { name: `${number}_exercise_guidance.sql`, sql: `${header}${CREATE}${syncSql(rows, version)}` };
  const changed = rows.filter((r) => last.rows.get(r.exercise_id) !== rowVersion(r));
  const kept = new Set(rows.map((r) => r.exercise_id));
  const removed = [...last.rows.keys()].filter((id) => !kept.has(id));
  return { name: `${number}_guidance_sync.sql`, sql: `${header}\n${diffSql(changed, removed, version)}` };
}

/**
 * The deployment's next sync for `instance/migrations/`, or null when its syncs already leave the table at the merged
 * bank (none is needed while the merged guidance is the template's). Each one rewrites the whole table, not a diff, and
 * names the template migration it follows: a later template sync (in `db/migrations/`, applied before the deployment's on
 * a fresh database but after them on one that exists) writes the template's text over an override and moves every row
 * to the template's version, so it asks for a new sync of the deployment's.
 */
export function nextInstanceMigration(rows: readonly GuidanceRow[] = guidanceRows(loadBank()), dir: string = MIGRATIONS, instanceDir: string = INSTANCE_DIR): { name: string; sql: string } | null {
  const version = contentVersion(rows);
  const template = guidanceMigrations(dir).at(-1);
  const own = lastMatching(instanceDir, CATALOG_SYNCS.guidance.file);
  if (own === null && template?.version === version) return null;
  const header = `-- Generated by db/gen-guidance-migration.ts from data/exercises.json and instance/exercises.json, after ${template?.file ?? 'no template guidance migration'}: the whole table.\n-- content_version: ${version}\n`;
  const sql = `${header}\n${syncSql(rows, version)}`;
  if (own !== null && readSyncText(join(instanceDir, own)) === sql) return null;
  return { name: `${nextMigrationNumber(instanceDir, 0)}_guidance_sync.sql`, sql };
}

if (import.meta.main) {
  if (!process.argv.includes('--next')) {
    process.stdout.write(syncSql(guidanceRows(loadBank())));
  } else if (guidanceInInstance()) {
    const next = nextInstanceMigration();
    if (next === null) {
      console.log('exercise_guidance is up to date with data/exercises.json and instance/exercises.json: no migration written');
    } else {
      mkdirSync(INSTANCE_DIR, { recursive: true });
      writeFileSync(join(INSTANCE_DIR, next.name), next.sql);
      console.log(`wrote instance/migrations/${next.name}`);
    }
  } else {
    const next = nextMigration();
    if (next === null) {
      console.log('exercise_guidance is up to date with the bank: no migration written');
    } else {
      writeFileSync(join(MIGRATIONS, next.name), next.sql);
      console.log(`wrote db/migrations/${next.name}`);
    }
  }
}
