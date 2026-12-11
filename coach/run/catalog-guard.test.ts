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

  assert.throws(
    () => requireCatalogSynced(catalogSyncProblems(where)),
    (error: unknown) => error instanceof PublicError && /no block is written.*gen-guidance-migration\.ts --next/.test(error.message),
  );

  const sync = nextInstanceMigration(guidanceRows(loadBank(instanceRoot)), dir, where.instanceDir);
  assert.ok(sync);
  mkdirSync(where.instanceDir);
  writeFileSync(join(where.instanceDir, sync.name), sync.sql);
  assert.doesNotThrow(() => requireCatalogSynced(catalogSyncProblems(where)));
});
