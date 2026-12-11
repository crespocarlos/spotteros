import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DOCTOR_NAMES } from './doctor.ts';
import { changelogSections } from './upgrade.ts';
import { loadUpgradeNotes, parseUpgradeNotes, parseUpgradeNotesText } from './upgrade-notes.ts';

const notes = loadUpgradeNotes();
const rename = { from: 'OLD_KEY', to: 'NEW_KEY', where: ['github-secret'] };

test('the upgrade notes file is refused, with the path of the problem, unless every entry is well formed', () => {
  // [case, the file, the error]
  const rows: [string, unknown, RegExp][] = [
    ['not an object', [], /upgrade-notes\.json: must be an object/],
    ['an unknown top-level key', { notes: [], extra: 1 }, /unknown key extra/],
    ['no notes', {}, /missing notes/],
    ['a bad version', { notes: [{ version: '1.2.0', renamed: [rename] }] }, /notes\[0\]\.version: must be vX\.Y\.Z or Unreleased/],
    [
      'a version twice',
      {
        notes: [
          { version: 'v1.0.0', renamed: [rename] },
          { version: 'v1.0.0', renamed: [rename] },
        ],
      },
      /notes\[1\]\.version: v1\.0\.0 has two entries/,
    ],
    ['an unknown entry key', { notes: [{ version: 'v1.0.0', renames: [rename] }] }, /notes\[0\]: unknown key renames/],
    ['an empty entry', { notes: [{ version: 'v1.0.0' }] }, /notes\[0\]: lists no renamed, required or removed name/],
    ['a lower-case name', { notes: [{ version: 'v1.0.0', renamed: [{ ...rename, to: 'new_key' }] }] }, /notes\[0\]\.renamed\[0\]\.to: must be a variable name/],
    ['a rename to itself', { notes: [{ version: 'v1.0.0', renamed: [{ ...rename, to: 'OLD_KEY' }] }] }, /renamed\[0\]: from and to are the same name/],
    ['an unknown place', { notes: [{ version: 'v1.0.0', required: [{ name: 'X', where: ['vercel'] }] }] }, /required\[0\]\.where\[0\]: must be one of env, github-secret/],
    ['no place', { notes: [{ version: 'v1.0.0', removed: [{ name: 'X', where: [] }] }] }, /removed\[0\]\.where: must name at least one/],
    ['a place twice', { notes: [{ version: 'v1.0.0', removed: [{ name: 'X', where: ['env', 'env'] }] }] }, /removed\[0\]\.where: repeats a place/],
    ['a missing field', { notes: [{ version: 'v1.0.0', renamed: [{ from: 'A', where: ['env'] }] }] }, /renamed\[0\]: missing to/],
  ];
  for (const [name, file, error] of rows) assert.throws(() => parseUpgradeNotes(file), { message: error }, name);
  assert.throws(() => parseUpgradeNotesText('{ "notes": [ }'), /upgrade-notes\.json: not valid JSON/);
  assert.deepEqual(parseUpgradeNotes({ notes: [{ version: 'Unreleased', renamed: [rename] }] }), [{ version: 'Unreleased', renamed: [rename], required: [], removed: [] }]);
});

test("the template's upgrade notes name the incident's rename, and each entry's names appear in that release's CHANGELOG section", () => {
  assert.ok(
    notes.some((n) => n.version === 'v0.2.0' && n.renamed.some((r) => r.from === 'ANTHROPIC_API_KEY' && r.to === 'COACH_API_KEY' && r.where.includes('github-secret'))),
    'ANTHROPIC_API_KEY to COACH_API_KEY in v0.2.0',
  );
  const sections = changelogSections(readFileSync(join(import.meta.dirname, '..', 'CHANGELOG.md'), 'utf8'));
  for (const note of notes) {
    const section = sections.find(({ heading }) => (note.version === 'Unreleased' ? /^Unreleased\b/i.test(heading) : heading.startsWith(`${note.version} `)));
    assert.ok(section, `${note.version} has a CHANGELOG.md section`);
    const names = [...note.renamed.flatMap((r) => [r.from, r.to]), ...note.required.map((r) => r.name), ...note.removed.map((r) => r.name)];
    for (const name of names) assert.match(section?.body ?? '', new RegExp(`\\b${name}\\b`), `the ${note.version} section of CHANGELOG.md names ${name}`);
  }
});

test("every name the upgrade notes require, and every new name of a rename, is one doctor's checks look at, in that place", () => {
  for (const note of notes) {
    const asked = [...note.renamed.map((r) => ({ name: r.to, where: r.where })), ...note.required];
    for (const { name, where } of asked) {
      for (const place of where) assert.ok(DOCTOR_NAMES[place].has(name), `${note.version}: doctor checks no ${place} named ${name} (WORKFLOW_NEEDS, BUILD_ENV, NETLIFY_ENV in scripts/doctor.ts)`);
    }
  }
});
