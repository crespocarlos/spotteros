// The deploy guard for a deployment's catalog syncs: catalogSyncProblems names the --next to run, and the runner refuses.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadBank, loadEquipment } from '../../lib/catalog/load.ts';
import { catalogSyncProblems } from '../catalog-sync.ts';
import { nextInstanceMigration, syncSql } from '../gen-equipment-migration.ts';
import { guidanceRows, nextInstanceMigration as nextGuidanceSync } from '../gen-guidance-migration.ts';
import { DEFAULT_DIR, runMigrations } from '../migrate.ts';
import { makeScratchDb } from '../testing/scratch.ts';

/** A deployment: an instance folder with `overlays`, its own empty migrations folder, and a copy of the template's migrations. */
function deployment(overlays: Record<string, unknown>): { instanceRoot: string; instanceDir: string; dir: string } {
  const instanceRoot = mkdtempSync(join(tmpdir(), 'catalog-'));
  for (const [name, content] of Object.entries(overlays)) writeFileSync(join(instanceRoot, name), JSON.stringify(content));
  const dir = mkdtempSync(join(tmpdir(), 'catalog-template-'));
  for (const file of readdirSync(DEFAULT_DIR)) copyFileSync(join(DEFAULT_DIR, file), join(dir, file));
  return { instanceRoot, instanceDir: join(instanceRoot, 'migrations'), dir };
}

const WALL = { add: [{ key: 'climbing_wall', label: 'Climbing Wall', category: 'Other' }] };

test('no overlay, or one the database does not see (labels, cues), needs no sync', () => {
  assert.deepEqual(catalogSyncProblems(deployment({})), []);
  assert.deepEqual(catalogSyncProblems(deployment({ 'equipment.json': { override: { barbell: { label: 'Bar' } } }, 'exercises.json': { override: { 'goblet-squat': { cues: 'Sit down.' } } } })), []);
});

test('a sync still to write is named with its command, until it is written; a later template sync asks again', () => {
  const where = deployment({ 'equipment.json': WALL, 'exercises.json': { override: { 'goblet-squat': { name: 'Bell Squat' } } } });
  const problems = catalogSyncProblems(where);
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? '', /equipment_catalog .*run node db\/gen-equipment-migration\.ts --next/);
  assert.match(problems[1] ?? '', /exercise_guidance .*run node db\/gen-guidance-migration\.ts --next/);

  const keys = loadEquipment(where.instanceRoot).map((e) => e.key);
  const ours = nextInstanceMigration(keys, where.dir, where.instanceDir);
  assert.ok(ours);
  mkdirSync(where.instanceDir);
  writeFileSync(join(where.instanceDir, ours.name), ours.sql);
  assert.equal(catalogSyncProblems(where).length, 1, 'the equipment sync is written; the guidance one is not');

  writeFileSync(join(where.dir, '099_equipment_catalog.sql'), syncSql());
  assert.match(catalogSyncProblems(where)[0] ?? '', /gen-equipment-migration/, "the template's new sync runs after ours on an existing database");
});

test('a language other than English needs a guidance sync of its own (the translated guidance), and so does switching back', () => {
  const example = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'instance', 'spotter.config.example.json'), 'utf8'));
  const where = deployment({ 'spotter.config.json': { ...example, language: 'pt-BR' } });
  const problems = catalogSyncProblems(where);
  assert.equal(problems.length, 1, 'the equipment sync carries keys only: a language needs none');
  assert.match(problems[0] ?? '', /exercise_guidance .*gen-guidance-migration\.ts --next/);

  const ours = nextGuidanceSync(guidanceRows(loadBank(where.instanceRoot)), where.dir, where.instanceDir);
  assert.ok(ours);
  assert.match(ours.sql, /Agachamento/, 'the sync carries the translated guidance');
  mkdirSync(where.instanceDir);
  writeFileSync(join(where.instanceDir, ours.name), ours.sql);
  assert.deepEqual(catalogSyncProblems(where), []);

  writeFileSync(join(where.instanceRoot, 'spotter.config.json'), JSON.stringify({ ...example, language: 'en' }));
  assert.match(catalogSyncProblems(where)[0] ?? '', /gen-guidance-migration/, 'back to English: one more sync, to the template text');
});

test('migrate refuses before applying anything while a sync is still to write, even on this machine with --yes', async () => {
  const db = await makeScratchDb({ dir: mkdtempSync(join(tmpdir(), 'catalog-empty-')) });
  try {
    const lines: string[] = [];
    const code = await runMigrations(db, {
      url: 'postgres://postgres@127.0.0.1:5432/postgres',
      yes: true,
      catalogProblems: catalogSyncProblems(deployment({ 'equipment.json': WALL })),
      log: (m) => lines.push(m),
    });
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /Refused, nothing applied: .*gen-equipment-migration\.ts --next/);
    assert.equal((await db.query('select count(*)::int as n from _migrations')).rows[0]?.n, 0);
  } finally {
    await db.close();
  }
});
