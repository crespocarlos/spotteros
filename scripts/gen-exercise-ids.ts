#!/usr/bin/env node
/**
 * Writes frontend/src/generated/exercise-ids.json: every exercise name, alias and legacy name of
 * the bank mapped to the bank id, so the app can key a block saved before schedules carried `id`
 * by name. Keys are normalized the way `normalizeName` does (lower case, letters and digits only);
 * the app applies the same rule to the name it looks up.
 *
 * It reads the template's bank alone, never a deployment's `instance/exercises.json`: the map only
 * serves blocks saved before ids, whose names are the template's, and a tracked file that stayed the
 * template's never conflicts on upgrade. A deployment's own entries always reach a block with their id.
 *
 *   node scripts/gen-exercise-ids.ts            # write the file
 *   node scripts/gen-exercise-ids.ts --check    # exit 1 when the file is missing or differs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadBank } from '../lib/catalog/load.ts';
import legacyNames from './exercises/legacy-names.json' with { type: 'json' };
import { normalizeName } from './exercises/validate.ts';

const ROOT = join(import.meta.dirname, '..');
const OUTPUT = join(ROOT, 'frontend', 'src', 'generated', 'exercise-ids.json');

interface Entry {
  id: string;
  name: string;
  aliases: string[];
}

/** The map as the file holds it (keys sorted). Throws when a label belongs to two exercises or a legacy name matches none. */
export function buildExerciseIds(entries: readonly Entry[] = loadBank(null), legacy: readonly string[] = legacyNames): Record<string, string> {
  const map = new Map<string, string>();
  for (const entry of entries) {
    for (const label of [entry.name, ...entry.aliases]) {
      const key = normalizeName(label);
      const known = map.get(key);
      if (known !== undefined && known !== entry.id) throw new Error(`"${label}" names both ${known} and ${entry.id}`);
      map.set(key, entry.id);
    }
  }
  for (const name of legacy) {
    if (!map.has(normalizeName(name))) throw new Error(`the legacy name "${name}" matches no bank entry`);
  }
  return Object.fromEntries([...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export const serialize = (map: Record<string, string>): string => `${JSON.stringify(map, null, 2)}\n`;

function main(argv: string[]): void {
  const next = serialize(buildExerciseIds());
  if (argv.includes('--check')) {
    let current = '';
    try {
      current = readFileSync(OUTPUT, 'utf8');
    } catch {
      // missing: reported below
    }
    if (current !== next) {
      console.error('frontend/src/generated/exercise-ids.json is missing or out of date: run `npm run gen:exercise-ids`');
      process.exit(1);
    }
    console.log('exercise-ids.json is up to date');
    return;
  }
  writeFileSync(OUTPUT, next);
  console.log(`wrote ${OUTPUT}`);
}

if (import.meta.main) main(process.argv.slice(2));
