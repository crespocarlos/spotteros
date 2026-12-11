import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { catalogSyncProblems } from '../../db/catalog-sync.ts';
import { guidanceRows, nextInstanceMigration } from '../../db/gen-guidance-migration.ts';
import { DEFAULT_DIR } from '../../db/migration-files.ts';
import { loadBank } from '../../lib/catalog/load.ts';
import { PublicError } from '../../lib/errors.ts';
import { requireCatalogSynced } from './schema.ts';

// coach:run waits for the deploy: a language change committed without its guidance sync makes `npm run migrate`
// refuse, so the live app keeps the old language; the coach then writes no block in the new one.

test('a run stops before writing a block while the deploy would refuse the catalog syncs, and goes once the sync is committed', () => {
  const example = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'instance', 'spotter.config.example.json'), 'utf8'));
  const instanceRoot = mkdtempSync(join(tmpdir(), 'guard-'));
  writeFileSync(join(instanceRoot, 'spotter.config.json'), JSON.stringify({ ...example, language: 'pt-BR' }));
  const dir = mkdtempSync(join(tmpdir(), 'guard-template-'));
  for (const file of readdirSync(DEFAULT_DIR)) copyFileSync(join(DEFAULT_DIR, file), join(dir, file));
  const where = { instanceRoot, instanceDir: join(instanceRoot, 'migrations'), dir };

  const real = { dryRun: false, enrichOnly: false };
  const problems = catalogSyncProblems(where);
  assert.throws(
    () => requireCatalogSynced(problems, real),
    (error: unknown) => error instanceof PublicError && /no block is written.*gen-guidance-migration\.ts --next/.test(error.message),
  );
  // A dry run saves nothing: it goes on, with a warning that names the missing sync. Enriching builds no block.
  assert.match(requireCatalogSynced(problems, { dryRun: true, enrichOnly: false }) ?? '', /a real run would refuse.*gen-guidance-migration\.ts --next/);
  assert.equal(requireCatalogSynced(problems, { dryRun: false, enrichOnly: true }), null);

  const sync = nextInstanceMigration(guidanceRows(loadBank(instanceRoot)), dir, where.instanceDir);
  assert.ok(sync);
  mkdirSync(where.instanceDir);
  writeFileSync(join(where.instanceDir, sync.name), sync.sql);
  assert.equal(requireCatalogSynced(catalogSyncProblems(where), real), null);
  assert.equal(requireCatalogSynced(catalogSyncProblems(where), { dryRun: true, enrichOnly: false }), null, 'nothing missing: no warning');
});
