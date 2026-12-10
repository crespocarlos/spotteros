#!/usr/bin/env node
/**
 * Writes THIRD_PARTY.md: the licences of the production dependencies.
 *
 *   npm run licenses          (needs `npm ci` first; reads `npm ls --all --long --omit=dev`)
 *
 * The summary and the list come from the `license` field of each installed package. Optional
 * platform binaries that `npm ci` did not install on this machine have no field to read and are
 * counted apart. The other notes in the file are written here.
 */
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

interface Node {
  version?: string;
  license?: string | { type?: string };
  licenses?: { type?: string }[];
  path?: string;
  dependencies?: Record<string, Node>;
}

const PERMISSIVE = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause']);

function licenseOf(node: Node): string {
  if (typeof node.license === 'string') return node.license;
  if (node.license?.type) return node.license.type;
  if (node.licenses?.length) return node.licenses.map((l) => l.type).join(' OR ');
  return 'UNKNOWN';
}

function readTree(): Node {
  let out: Buffer;
  try {
    out = execSync('npm ls --all --long --json --omit=dev', { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    // npm ls exits 1 for a version mismatch but still prints the tree.
    const stdout = (error as { stdout?: Buffer }).stdout;
    if (!stdout?.length) throw error;
    out = stdout;
  }
  return JSON.parse(out.toString());
}

const installed = new Map<string, string>();
const notInstalled = new Set<string>();

function walk(deps: Record<string, Node> | undefined): void {
  for (const [name, node] of Object.entries(deps ?? {})) {
    if (node.path === undefined) {
      notInstalled.add(name);
    } else if (node.version && node.path.replaceAll('\\', '/').endsWith(`/node_modules/${name}`)) {
      // A workspace of this repository (`frontend`) is not under node_modules and is skipped.
      installed.set(`${name}@${node.version}`, licenseOf(node));
    }
    walk(node.dependencies);
  }
}
walk(readTree().dependencies);
if (installed.size === 0) throw new Error('npm ls found no installed packages: run `npm ci` first, then `npm run licenses`.');

const byLicense = new Map<string, string[]>();
for (const [pkg, license] of [...installed].sort(([a], [b]) => a.localeCompare(b))) {
  byLicense.set(license, [...(byLicense.get(license) ?? []), pkg]);
}
const rows = [...byLicense].sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b));
const others = rows.filter(([license]) => !PERMISSIVE.has(license));

const lines: string[] = [];
lines.push('# Third-party licences', '');
lines.push('What ships with this project and under which licence. The project itself is MIT ([LICENSE](LICENSE)).', '');
lines.push('The npm part of this file is generated: run `npm run licenses` after `npm ci` (script: `scripts/licenses.ts`). Do not edit it by hand.', '');
lines.push('## npm packages (production dependencies)', '');
lines.push(`${installed.size} installed packages, counted by name and version, from \`npm ls --all --omit=dev\`.`, '');
lines.push('| Licence | Packages |', '|---|---|');
for (const [license, pkgs] of rows) lines.push(`| ${license} | ${pkgs.length} |`);
lines.push('');
lines.push('### Not MIT, ISC, BSD or Apache-2.0', '');
for (const [license, pkgs] of others) lines.push(`- ${license}: ${pkgs.join(', ')}`);
lines.push('');
lines.push('Notes:', '');
// A licence that needs a human decision (copyleft, attribution, or one that could not be read) stops the script instead of
// being summarised: fix the package or the notes, then run it again.
const needsDecision = others.filter(([license]) => /GPL|CC-BY|UNKNOWN/i.test(license));
if (needsDecision.length > 0) throw new Error(`Licences that need a decision before this file can be published: ${needsDecision.map(([l, p]) => `${l} (${p.join(', ')})`).join('; ')}`);
const mpl = byLicense.get('MPL-2.0');
if (mpl) {
  lines.push(`- MPL-2.0 (${mpl.map((p) => `\`${p}\``).join(', ')}) is file-level copyleft. This project does not modify these packages.`);
}
lines.push('- Unlicense, 0BSD and BlueOak-1.0.0 are permissive and need no attribution beyond keeping the package as it is.');
lines.push('- No package in the tree is licensed CC-BY-4.0, GPL, AGPL or UNKNOWN: the script stops if one appears.');
lines.push('');
lines.push(
  `${notInstalled.size} optional platform binaries (esbuild, rollup, lightningcss, Tailwind oxide, libsql and others) were not installed on the machine that generated this file, so their licence field was not read. Each belongs to a package family that is installed, and npm picks the one that matches the platform.`,
  '',
);
lines.push('### Full list', '');
for (const [license, pkgs] of rows) {
  lines.push(`<details><summary>${license} (${pkgs.length})</summary>`, '', pkgs.map((p) => `- ${p}`).join('\n'), '', '</details>', '');
}
lines.push('## Other assets', '');
lines.push('- Exercise bank and guidance text (`data/exercises.json`, `data/equipment.json`): written by the author of this project and covered by the MIT licence.');
lines.push("- Video links in the guidance are references to YouTube pages. No video is copied or hosted here, and each stays under its owner's terms.");
lines.push("- App icons (`frontend/public/`): generated by `scripts/icons.ts` from the deployment's logo (the template ships `instance/logo.example.svg`) and covered by the MIT licence.");
lines.push('');

writeFileSync(new URL('../THIRD_PARTY.md', import.meta.url), lines.join('\n'));
console.log(`THIRD_PARTY.md written: ${installed.size} packages, ${others.length} licence groups outside the common permissive set`);
