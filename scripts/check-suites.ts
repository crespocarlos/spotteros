#!/usr/bin/env node
/**
 * Fails when a test suite's glob matches no file. `node --test "<glob>"` exits 0 with zero tests
 * when nothing matches, so a rename or a wrong extension would turn a suite into a silent pass.
 *
 *   node scripts/check-suites.ts
 *
 * It also fails when a `node --test` script is not run by name from `test:node` (so `npm test` would skip it).
 *
 * The globs are read from the `test:*` scripts of the root package.json (the quoted argument of
 * `node --test`), so a new suite is covered without editing this file.
 */
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

/** The quoted globs after `node --test` in each `test:*` script, keyed by script name. */
export function suiteGlobs(scripts: Record<string, string>): Map<string, string[]> {
  const suites = new Map<string, string[]>();
  for (const [name, command] of Object.entries(scripts)) {
    if (!name.startsWith('test:')) continue;
    const globs = [...command.matchAll(/node --test((?:\s+"[^"]+")+)/g)].flatMap((m) => [...(m[1] ?? '').matchAll(/"([^"]+)"/g)].map((g) => g[1] ?? ''));
    if (globs.length > 0) suites.set(name, globs);
  }
  return suites;
}

/** The `node --test` suites (`test:*` scripts) that the aggregate `test:node` script does not run by name. */
export function suitesMissingFromTestNode(scripts: Record<string, string>): string[] {
  const aggregate = scripts['test:node'] ?? '';
  return Object.entries(scripts)
    .filter(([name, command]) => name.startsWith('test:') && name !== 'test:node' && /^node --test\b/.test(command))
    .filter(([name]) => !new RegExp(`\\bnpm run ${name}(?![\\w:-])`).test(aggregate))
    .map(([name]) => name);
}

function main(): void {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const suites = suiteGlobs(pkg.scripts);
  const empty: string[] = [];
  for (const [name, globs] of suites) {
    for (const glob of globs) {
      const files = globSync(glob, { cwd: ROOT });
      console.log(`${name}: ${glob} -> ${files.length} file${files.length === 1 ? '' : 's'}`);
      if (files.length === 0) empty.push(`${name}: "${glob}"`);
    }
  }
  for (const name of suitesMissingFromTestNode(pkg.scripts)) empty.push(`${name} is a node --test script that test:node does not run`);
  if (suites.size === 0) empty.push('no test:* script with a node --test glob was found in package.json');
  if (empty.length > 0) {
    console.error(`test suite problems:\n  ${empty.join('\n  ')}`);
    process.exit(1);
  }
}

if (import.meta.main) main();
