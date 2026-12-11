// The schema baseline: a fresh database runs it; a database that applied every migration it replaced records it
// without running it; a database with only part of that history is refused and nothing is applied.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BASELINE, nextMigrationNumber, REPLACED_BY_BASELINE } from '../baseline.ts';
import { DEFAULT_DIR, migrate, runMigrations } from '../migrate.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';

const LATER = '019_later.sql';

/** A migrations directory with the real baseline and one later migration. */
function baselineDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'baseline-'));
  copyFileSync(join(DEFAULT_DIR, BASELINE), join(dir, BASELINE));
  writeFileSync(join(dir, LATER), 'create table later_thing (id int);');
  return dir;
}

/** A database with `_migrations` and nothing else; `history` names are recorded as applied, `schema` runs the baseline SQL by hand. */
async function databaseWith(history: readonly string[], { schema = false } = {}): Promise<ScratchDb> {
  const db = await makeScratchDb({ dir: mkdtempSync(join(tmpdir(), 'baseline-empty-')) });
  if (schema) await db.query(readFileSync(join(DEFAULT_DIR, BASELINE), 'utf8'));
  for (const name of history) await db.query('insert into _migrations (name, applied_at) values ($1, $2)', [name, '2026-01-01T00:00:00.000Z']);
  return db;
}

const recorded = async (db: ScratchDb): Promise<string[]> => (await db.query('select name from _migrations order by name')).rows.map((r) => String(r.name));
const exists = async (db: ScratchDb, table: string): Promise<boolean> => (await db.query('select to_regclass($1) is not null as t', [table])).rows[0]?.t === true;

test('a fresh database runs the baseline, then the later migrations', async () => {
  const db = await databaseWith([]);
  try {
    assert.deepEqual(await migrate(db, { dir: baselineDir() }), [BASELINE, LATER]);
    assert.ok(await exists(db, 'allowed_users'));
    assert.ok(await exists(db, 'later_thing'));
  } finally {
    await db.close();
  }
});

test('a database with every replaced migration gets the baseline row only, then the later migrations', async () => {
  // The schema is already there, as the old files left it: running the baseline again would fail on the first create table.
  const db = await databaseWith(REPLACED_BY_BASELINE, { schema: true });
  const lines: string[] = [];
  try {
    assert.deepEqual(await migrate(db, { dir: baselineDir(), log: (m) => lines.push(m) }), [LATER]);
    assert.deepEqual(await recorded(db), [BASELINE, ...REPLACED_BY_BASELINE, LATER].sort());
    assert.deepEqual(
      lines.filter((l) => /without running it/.test(l)),
      [`  record ${BASELINE} without running it: this database already has the ${REPLACED_BY_BASELINE.length} migrations it replaces`],
    );
  } finally {
    await db.close();
  }
});

test('the command plans the baseline of such a database as recorded only, and still writes the row only with --yes', async () => {
  const db = await databaseWith(REPLACED_BY_BASELINE, { schema: true });
  const dir = baselineDir();
  const remote = 'postgres://u:p@db.example.com:5432/postgres';
  try {
    const lines: string[] = [];
    assert.equal(await runMigrations(db, { url: remote, yes: false, dir, log: (m) => lines.push(m) }), 1);
    assert.ok(lines.some((l) => l.includes(`record ${BASELINE}`) && l.includes('not run')));
    assert.deepEqual(await recorded(db), [...REPLACED_BY_BASELINE].sort());
    assert.equal(await runMigrations(db, { url: remote, yes: true, dir }), 0);
    assert.deepEqual(await recorded(db), [BASELINE, ...REPLACED_BY_BASELINE, LATER].sort());
  } finally {
    await db.close();
  }
});

test('the command refuses part of the replaced history at the plan, even with --yes, and names the catch-up', async () => {
  const behind = REPLACED_BY_BASELINE.slice(0, 16);
  const db = await databaseWith(behind);
  try {
    const lines: string[] = [];
    assert.equal(await runMigrations(db, { url: 'postgres://u:p@db.example.com:5432/postgres', yes: true, dir: baselineDir(), log: (m) => lines.push(m) }), 1);
    assert.ok(lines.some((l) => /missing: 017_delete_revokes_invite\.sql, 018_terms_version_digest\.sql\. Nothing was applied/.test(l) && l.includes('--prod --yes')));
    assert.deepEqual(await recorded(db), [...behind]);
  } finally {
    await db.close();
  }
});

test('two runners on such a database record the baseline once', async () => {
  const db = await databaseWith(REPLACED_BY_BASELINE, { schema: true });
  const dir = baselineDir();
  try {
    const [a, b] = await Promise.all([migrate(db, { dir }), migrate(db, { dir })]);
    assert.deepEqual([...a, ...b], [LATER]);
    assert.deepEqual(await recorded(db), [BASELINE, ...REPLACED_BY_BASELINE, LATER].sort());
  } finally {
    await db.close();
  }
});

test('a database with part of the replaced history is refused, names what is missing, and nothing is applied', async () => {
  const behind = REPLACED_BY_BASELINE.slice(0, 16);
  const db = await databaseWith(behind);
  try {
    await assert.rejects(migrate(db, { dir: baselineDir() }), /missing: 017_delete_revokes_invite\.sql, 018_terms_version_digest\.sql\. Nothing was applied/);
    assert.deepEqual(await recorded(db), [...behind]);
    assert.equal(await exists(db, 'allowed_users'), false);
    assert.equal(await exists(db, 'later_thing'), false);
  } finally {
    await db.close();
  }
});

test('the recovery: part of the replaced history, migrated from a directory without the baseline (a v0.3.0 checkout), gets the missing files', async () => {
  const behind = REPLACED_BY_BASELINE.slice(0, 16);
  const missing = REPLACED_BY_BASELINE.slice(16);
  // Stand-ins named like the real files: the applied ones would fail if run again, the missing ones leave a table.
  const old = mkdtempSync(join(tmpdir(), 'baseline-v030-'));
  for (const name of behind) writeFileSync(join(old, name), 'select 1/0;');
  for (const name of missing) writeFileSync(join(old, name), `create table seen_${name.slice(0, 3)} (id int);`);
  const db = await databaseWith(behind);
  try {
    assert.deepEqual(await migrate(db, { dir: old }), missing);
    assert.ok(await exists(db, 'seen_017'));
    assert.ok(await exists(db, 'seen_018'));
    // The next build, with the baseline, records it without running it.
    assert.deepEqual(await migrate(db, { dir: baselineDir() }), [LATER]);
    assert.ok((await recorded(db)).includes(BASELINE));
  } finally {
    await db.close();
  }
});

test('a new migration never takes the number of a replaced one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'baseline-next-'));
  copyFileSync(join(DEFAULT_DIR, BASELINE), join(dir, BASELINE));
  assert.equal(nextMigrationNumber(dir), '019');
  writeFileSync(join(dir, LATER), '');
  assert.equal(nextMigrationNumber(dir), '020');
});
