// exercise_guidance mirrors the guidance in data/exercises.json (with the deployment's instance/exercises.json applied),
// enrolled people can read it, anon cannot.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import bank from '../../data/exercises.json' with { type: 'json' };
import { parseGuidance } from '../../frontend/src/utils/guidanceGuard.ts';
import { loadBank } from '../../lib/catalog/load.ts';
import { GUIDANCE_FIELDS } from '../../scripts/exercises/guidance.ts';
import { BASELINE } from '../baseline.ts';
import { contentOf, contentVersion, diffSql, guidanceRows, latestMigratedVersion, nextInstanceMigration, nextMigration, syncSql } from '../gen-guidance-migration.ts';
import { DEFAULT_DIR } from '../migrate.ts';
import { INSTANCE_DIR } from '../migration-files.ts';
import { asAnon, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person } from './fixtures.ts';

let db: ScratchDb;
let enrolled: string;
let removed: string;
test.before(async () => {
  db = await makeRlsDb(INSTANCE_DIR);
  enrolled = await person(db, 1);
  removed = await person(db, 2, { removed: true });
});
test.after(() => db.close());

const tableRows = async (on: ScratchDb) => (await on.query('select exercise_id, content_version, content from exercise_guidance order by exercise_id')).rows;

test("the table equals the bank (the deployment's merged bank): one row per entry with guidance, the same JSON, one content version", async () => {
  const merged = loadBank();
  const rows = await tableRows(db);
  const names = new Map(merged.map((e) => [e.id, e.name]));
  const entries = merged.filter((e) => e.guidance !== undefined);
  assert.ok(entries.length >= 64, 'every main and secondary exercise has guidance');
  assert.deepEqual(
    rows.map((r) => r.exercise_id),
    entries.map((e) => e.id).sort(),
  );
  for (const r of rows) {
    assert.deepEqual(JSON.parse(r.content), contentOf(entries.find((e) => e.id === r.exercise_id) as (typeof entries)[number], names), r.exercise_id);
    assert.equal(r.content_version, contentVersion(guidanceRows(merged)));
  }
});

test('the migrations on disk leave the table at the version of the bank (edit the bank, run gen-guidance-migration --next)', () => {
  assert.equal(latestMigratedVersion(), contentVersion());
  assert.equal(nextMigration(), null, 'nothing to generate');
  assert.equal(nextInstanceMigration(), null, 'nothing to generate for instance/exercises.json either (after an overlay edit or a template sync: run --next)');
});

test("a deployment's sync rewrites the whole table, follows the template's latest, and a later template sync asks for a new one", async () => {
  // The template's guidance migrations as they are today (the baseline and every later sync), so the bank matches the last one.
  const dir = mkdtempSync(join(tmpdir(), 'guidance-template-'));
  const guidanceFiles = readdirSync(DEFAULT_DIR)
    .filter((f) => /^-- content_version: /m.test(readFileSync(join(DEFAULT_DIR, f), 'utf8')))
    .sort();
  for (const file of guidanceFiles) copyFileSync(join(DEFAULT_DIR, file), join(dir, file));
  const latest = guidanceFiles.at(-1) ?? BASELINE;
  const instanceDir = join(mkdtempSync(join(tmpdir(), 'guidance-instance-')), 'migrations');
  const rows = guidanceRows();
  assert.equal(nextInstanceMigration(rows, dir, instanceDir), null, 'an overlay that leaves the guidance as it is needs no sync');
  const ours = rows.map((r, i) => (i === 0 ? { ...r, content: r.content.replace('"draft"', '"reviewed"') } : r));
  const first = nextInstanceMigration(ours, dir, instanceDir);
  assert.ok(first);
  assert.equal(first.name, '001_guidance_sync.sql', "the deployment's own sequence");
  assert.ok(first.sql.includes(`after ${latest}: the whole table`), first.sql.split('\n')[0]);
  assert.equal(first.sql.match(/\$g\$\{/g)?.length, rows.length, 'every row, not a diff');
  mkdirSync(instanceDir);
  writeFileSync(join(instanceDir, first.name), first.sql);
  assert.equal(nextInstanceMigration(ours, dir, instanceDir), null, 'written once');
  // The template then changes the same row and ships its own sync.
  const template = nextMigration(
    dir,
    rows.map((r, i) => (i === 0 ? { ...r, content: r.content.replace('"draft"', '"changed"') } : r)),
  );
  assert.ok(template);
  writeFileSync(join(dir, template.name), template.sql);
  const second = nextInstanceMigration(ours, dir, instanceDir);
  assert.ok(second, 'the template sync asks for a new one');
  assert.equal(second.name, '002_guidance_sync.sql');
  assert.match(second.sql, new RegExp(`after ${template.name}`));
  // A database that applied ours before the template's: the template sync writes its text over ours, the new one puts it back.
  const copy = await makeRlsDb();
  try {
    await copy.query(first.sql);
    await copy.query(template.sql);
    assert.equal(JSON.parse((await tableRows(copy))[0]?.content).status, 'changed');
    await copy.query(second.sql);
    assert.deepEqual(
      (await tableRows(copy)).map((r) => [r.exercise_id, r.content_version, JSON.parse(r.content)]),
      ours.map((r) => [r.exercise_id, contentVersion(ours), JSON.parse(r.content)]),
    );
  } finally {
    await copy.close();
  }
});

test('the alternatives are stored as the bank id with the real bank name', () => {
  const flat = guidanceRows().find((r) => r.exercise_id === 'flat-barbell-bench-press');
  const alternatives = JSON.parse(flat?.content ?? '{}').alternatives;
  assert.ok(alternatives.length > 0);
  for (const a of alternatives) assert.equal(a.name, (bank as { id: string; name: string }[]).find((e) => e.id === a.id)?.name);
  assert.throws(() => guidanceRows([{ id: 'a-b', name: 'A B', guidance: { alternatives: ['nope'] } }]), /not in the bank/);
});

test('an edit to the guidance changes the version and yields the next numbered migration, which writes only that row', () => {
  const rows = guidanceRows();
  const edited = rows.map((r, i) => (i === 0 ? { ...r, content: r.content.replace('"draft"', '"reviewed"') } : r));
  assert.notEqual(contentVersion(edited), contentVersion(rows));
  const next = nextMigration(DEFAULT_DIR, edited);
  assert.ok(next);
  assert.match(next.name, /^0(?:1[1-9]|[2-9]\d)_guidance_sync\.sql$/, 'the number after the last migration on disk');
  assert.ok(!/create table/i.test(next.sql));
  assert.match(next.sql, /on conflict \(exercise_id\) do update/);
  assert.equal(next.sql.match(/\$g\$\{/g)?.length, 1, 'one changed row, not the whole table');
  assert.match(next.sql, /update exercise_guidance set content_version = '[0-9a-f]{16}' where content_version <>/);
  assert.ok(!/delete from/.test(next.sql), 'nothing was removed');
  assert.equal(syncSql(rows).match(/\$g\$\{/g)?.length, rows.length);
});

test('a later migration changes the table to the new bank, and removes an exercise that lost its guidance', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'guidance-'));
  copyFileSync(join(DEFAULT_DIR, BASELINE), join(dir, BASELINE));
  const rows = guidanceRows();
  const kept = rows.slice(1).map((r, i) => (i === 0 ? { ...r, content: JSON.stringify({ ...JSON.parse(r.content), status: 'reviewed' }) } : r));
  const next = nextMigration(dir, kept);
  assert.ok(next);
  assert.equal(next.sql.match(/\$g\$\{/g)?.length, 1, 'only the edited row is written');
  assert.match(next.sql, new RegExp(`delete from exercise_guidance where exercise_id in \\('${rows[0]?.exercise_id}'\\)`));
  writeFileSync(join(dir, next.name), next.sql);
  // A third migration compares with the second one's header, so an unchanged bank asks for nothing.
  assert.equal(nextMigration(dir, kept), null);
  // The same SQL applied on top of the real table gives the new rows, the new version everywhere and drops the old one.
  const copy = await makeRlsDb();
  try {
    await copy.query(next.sql);
    const now = (await copy.query('select exercise_id, content_version, content from exercise_guidance order by exercise_id')).rows;
    assert.deepEqual(
      now.map((r) => r.exercise_id),
      kept.map((r) => r.exercise_id),
    );
    assert.ok(now.every((r) => r.content_version === contentVersion(kept)));
    assert.equal(JSON.parse(now[0]?.content).status, 'reviewed');
    assert.deepEqual(
      now.map((r) => JSON.parse(r.content)),
      kept.map((r) => JSON.parse(r.content)),
    );
  } finally {
    await copy.close();
  }
});

test('an empty bank gives valid SQL that clears the table', async () => {
  assert.equal(syncSql([]), 'delete from exercise_guidance;\n');
  assert.ok(!/not in \(\)/.test(syncSql([])));
  const copy = await makeRlsDb();
  try {
    await copy.query(syncSql([]));
    assert.equal((await copy.query('select count(*)::int as n from exercise_guidance')).rows[0]?.n, 0);
    assert.equal(diffSql([], ['a-b'], '0123456789abcdef').includes("in ('a-b')"), true);
  } finally {
    await copy.close();
  }
});

test('the version does not depend on the order of the keys in the bank', () => {
  const a = { id: 'a-b', name: 'A B', guidance: { status: 'draft', summary: 'x', alternatives: [], nested: { one: 1, two: 2 } } };
  const b = { id: 'a-b', name: 'A B', guidance: { nested: { two: 2, one: 1 }, alternatives: [], summary: 'x', status: 'draft' } };
  assert.deepEqual(guidanceRows([a]), guidanceRows([b]));
  assert.equal(contentVersion(guidanceRows([a])), contentVersion(guidanceRows([b])));
});

test('a NUL character in any guidance string is refused with a clear error', () => {
  const entry = { id: 'a-b', name: 'A B', guidance: { status: 'draft', steps: ['one', 'tw\u0000o'], alternatives: [] } };
  assert.throws(() => guidanceRows([entry]), /a-b\.steps\[1\].*NUL/);
});

test('every bank entry survives parseGuidance: no validated field is dropped, so the four copies of the schema cannot drift', () => {
  const names = new Map((bank as { id: string; name: string }[]).map((e) => [e.id, e.name]));
  const entries = (bank as { id: string; name: string; guidance?: Record<string, unknown> }[]).filter((e) => e.guidance !== undefined);
  assert.ok(entries.length >= 64);
  for (const e of entries) {
    const content = contentOf(e, names);
    const parsed = parseGuidance(content) as Record<string, unknown> | null;
    assert.ok(parsed, e.id);
    for (const field of GUIDANCE_FIELDS) {
      if (field in content) assert.deepEqual(parsed[field], content[field], `${e.id}.${field}`);
    }
    for (const field of Object.keys(parsed)) assert.ok(field in content, `${e.id}.${field} came from nowhere`);
  }
});

test('parseGuidance keeps every field of the schema when all of them are present (videos and review fields included)', () => {
  const content = {
    status: 'reviewed',
    needs_review: true,
    reviewed_by: 'reviewer',
    reviewed_at: '2026-01-02',
    summary: 'A press.',
    setup: ['Sit.', 'Plant your feet.'],
    steps: ['One.', 'Two.', 'Three.'],
    mistakes: ['Bounce.', 'Flare.'],
    breathing: 'Out.',
    safety: 'Stop if you feel sharp pain.',
    find_it: 'The bench.',
    search_terms: ['bench'],
    alternatives: [{ id: 'push-up', name: 'Push-up' }],
    videos: [{ id: 'dQw4w9WgXcQ', title: 'T', channel: 'C', verified_by: 'reviewer', verified_at: '2026-01-02', start_s: 5 }],
  };
  assert.deepEqual(Object.keys(content).sort(), [...GUIDANCE_FIELDS].sort(), 'the sample covers every field the validator knows');
  assert.deepEqual(parseGuidance(content), content);
});

test('an enrolled person reads it, a removed person and a request with no sign-in read nothing, anon is refused', async () => {
  const seen = await asUser(db, enrolled, (c) => c.query('select count(*)::int as n from exercise_guidance'));
  assert.equal(seen.rows[0]?.n, guidanceRows(loadBank()).length);
  const gone = await asUser(db, removed, (c) => c.query('select count(*)::int as n from exercise_guidance'));
  assert.equal(gone.rows[0]?.n, 0);
  await assert.rejects(
    asAnon(db, (c) => c.query('select * from exercise_guidance')),
    /permission denied/,
  );
});

test('nobody can write it through the Data API', async () => {
  for (const sql of ["insert into exercise_guidance values ('x-y', '0123456789abcdef', '{}')", "update exercise_guidance set content = '{}'", 'delete from exercise_guidance']) {
    await assert.rejects(
      asUser(db, enrolled, (c) => c.query(sql)),
      /permission denied/,
      sql,
    );
  }
});
