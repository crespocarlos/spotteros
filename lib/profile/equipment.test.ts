import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import fromJson from '../../data/equipment.json' with { type: 'json' };

test('frontend/src/constants/equipment.ts lists exactly the items of data/equipment.json', async () => {
  const file = path.join(import.meta.dirname, '..', '..', 'frontend', 'src', 'constants', 'equipment.ts');
  const mod = await import(pathToFileURL(file).href);
  const list = mod.EQUIPMENT_LIST;
  assert.ok(Array.isArray(list), 'equipment.ts must export EQUIPMENT_LIST');
  assert.deepEqual(
    list.map(({ key, label, category }) => ({ key, label, category })),
    fromJson.map(({ key, label, category }) => ({ key, label, category })),
  );
});
