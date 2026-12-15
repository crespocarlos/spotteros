// A deployment's own migrations (instance/migrations/) and the file checks, through the real runner on scratch databases.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { migrate, runMigrations } from '../migrate.ts';
import { BASELINE, nextMigrationNumber } from '../migration-files.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';

const LOCAL = 'postgres://postgres@127.0.0.1:5432/postgres';

/** A temporary directory holding `files` (name to SQL). */
function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
  return dir;
}

/** A database with an empty `_migrations` table and nothing else. */
const emptyDb = (): Promise<ScratchDb> => makeScratchDb({ dir: folder({}) });
const recorded = async (db: ScratchDb): Promise<string[]> => (await db.query('select name from _migrations order by applied_at, name')).rows.map((r) => String(r.name));
const tables = async (db: ScratchDb): Promise<string[]> =>
  (await db.query("select tablename from pg_tables where schemaname = 'public' and tablename <> '_migrations' order by 1")).rows.map((r) => String(r.tablename));

test('instance migrations apply after every template one, under their own name, so the same number in both spaces never collides', async () => {
  // The instance file alters a table the template's 020 creates: run in any other order, it fails.
  const dir = folder({ '019_a.sql': 'create table a (id int);', '020_b.sql': 'create table b (id int);' });
  const instanceDir = folder({ '019_own.sql': 'alter table b add column note text;', '001_first.sql': 'create table own (id int);' });
  const db = await emptyDb();
  try {
    assert.deepEqual(await migrate(db, { dir, instanceDir }), ['019_a.sql', '020_b.sql', 'instance/001_first.sql', 'instance/019_own.sql']);
    assert.deepEqual((await recorded(db)).sort(), ['019_a.sql', '020_b.sql', 'instance/001_first.sql', 'instance/019_own.sql']);
    assert.deepEqual(await tables(db), ['a', 'b', 'own']);
    // A second run finds nothing to do.
    assert.deepEqual(await migrate(db, { dir, instanceDir }), []);
  } finally {
    await db.close();
  }
});

test('a template migration that arrives after the instance ones were applied still applies, and nothing runs twice', async () => {
  const dir = folder({ '019_a.sql': 'create table a (id int);' });
  const instanceDir = folder({ '001_own.sql': 'create table own (id int);' });
  const db = await emptyDb();
  try {
    await migrate(db, { dir, instanceDir });
    writeFileSync(join(dir, '020_later.sql'), 'create table later (id int);');
    writeFileSync(join(instanceDir, '002_own_later.sql'), 'create table own_later (id int);');
    assert.deepEqual(await migrate(db, { dir, instanceDir }), ['020_later.sql', 'instance/002_own_later.sql']);
    assert.deepEqual(await tables(db), ['a', 'later', 'own', 'own_later']);
  } finally {
    await db.close();
  }
});

test('the plan lists the instance migrations after the template ones, labelled, and writes nothing without --yes', async () => {
  const dir = folder({ '019_a.sql': 'create table a (id int);' });
  const instanceDir = folder({ '001_own.sql': 'create table own (id int);' });
  const db = await emptyDb();
  try {
    const lines: string[] = [];
    assert.equal(await runMigrations(db, { url: 'postgres://u:p@db.example.com:5432/postgres', yes: false, dir, instanceDir, log: (m) => lines.push(m) }), 1);
    assert.deepEqual(lines.slice(1, 4), ['pending: 2', '  019_a.sql', "  instance/001_own.sql (this deployment's own)"]);
    assert.deepEqual(await recorded(db), []);
  } finally {
    await db.close();
  }
});

test('migrate() applies no instance migrations unless instanceDir is given (only the command passes instance/migrations/)', async () => {
  const db = await emptyDb();
  try {
    assert.deepEqual(await migrate(db, { dir: folder({ '019_a.sql': 'create table a (id int);' }) }), ['019_a.sql']);
  } finally {
    await db.close();
  }
});

// Each bad layout is refused by the plan and by the runner, before any file of either space runs.
const REFUSED: { name: string; dir: Record<string, string>; instance: Record<string, string>; error: RegExp }[] = [
  {
    name: 'two template files with the same number (a merge of the next template migration next to your own)',
    dir: { '019_a.sql': 'create table a (id int);', '020_theirs.sql': 'create table theirs (id int);', '020_mine.sql': 'create table mine (id int);' },
    instance: {},
    error: /2 files numbered 020: 020_mine\.sql, 020_theirs\.sql \(move yours to instance\/migrations\/.*\)\. Nothing was applied\./,
  },
  {
    name: 'two instance files with the same number',
    dir: { '019_a.sql': 'create table a (id int);' },
    instance: { '001_x.sql': 'create table x (id int);', '001_y.sql': 'create table y (id int);' },
    error: /2 files numbered 001: 001_x\.sql, 001_y\.sql \(renumber one\)\. Nothing was applied\./,
  },
  {
    name: 'a .sql file not named NNN_description.sql',
    dir: { '019_a.sql': 'create table a (id int);', 'add_table.sql': 'create table c (id int);', '21_short.sql': 'create table d (id int);', '022_upper.SQL': 'create table e (id int);' },
    instance: {},
    error: /022_upper\.SQL is not named NNN_description\.sql.*21_short\.sql is not named.*add_table\.sql is not named/,
  },
];

test('a duplicate whose files are all applied only warns; one with a pending file is refused', async () => {
  const dir = folder({ '020_mine.sql': 'create table mine (id int);', '020_theirs.sql': 'create table theirs (id int);' });
  const cases: { name: string; applied: string[]; refused: boolean }[] = [
    { name: 'both 020 files applied', applied: ['020_mine.sql', '020_theirs.sql'], refused: false },
    { name: 'one 020 file pending', applied: ['020_mine.sql'], refused: true },
  ];
  for (const { name, applied, refused } of cases) {
    const db = await emptyDb();
    try {
      for (const file of applied) await db.query('insert into _migrations (name, applied_at) values ($1, $2)', [file, '2026-01-01']);
      const lines: string[] = [];
      if (refused) await assert.rejects(migrate(db, { dir }), /2 files numbered 020.*Nothing was applied/, name);
      else assert.deepEqual(await migrate(db, { dir, log: (m) => lines.push(m) }), [], name);
      assert.equal(
        lines.some((l) => /warning: .*2 files numbered 020.*already applied/.test(l)),
        !refused,
        name,
      );
      assert.deepEqual(await tables(db), [], name);
    } finally {
      await db.close();
    }
  }
});

for (const { name, dir, instance, error } of REFUSED) {
  test(`refused before anything is applied: ${name}`, async () => {
    const db = await emptyDb();
    const sources = { dir: folder(dir), instanceDir: folder(instance) };
    try {
      await assert.rejects(runMigrations(db, { url: LOCAL, yes: true, ...sources }), error);
      await assert.rejects(migrate(db, sources), error);
      assert.deepEqual(await recorded(db), []);
      assert.deepEqual(await tables(db), []);
    } finally {
      await db.close();
    }
  });
}

test('a README beside the instance migrations is ignored', async () => {
  const db = await emptyDb();
  try {
    const instanceDir = folder({ 'README.md': '# mine', '001_own.sql': 'create table own (id int);' });
    assert.deepEqual(await migrate(db, { dir: folder({}), instanceDir }), ['instance/001_own.sql']);
  } finally {
    await db.close();
  }
});

test('a new template migration never takes 001 to 018 (folded into the baseline); an instance one starts at 001', () => {
  const dir = folder({ [BASELINE]: '' });
  assert.equal(nextMigrationNumber(dir), '019');
  writeFileSync(join(dir, '019_later.sql'), '');
  assert.equal(nextMigrationNumber(dir), '020');
  assert.equal(nextMigrationNumber(folder({}), 0), '001');
});
