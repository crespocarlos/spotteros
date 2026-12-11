import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadInstance } from '../../frontend/brand-config.ts';
import { validateBank } from '../exercises/validate.ts';
import { checkLogo } from '../icons.ts';
import { describeConflicts, patchKept, previousReleaseTag, SIM_CONFIG, SIM_CUES, SIM_EXERCISE_ID, SIM_LOGO, setCues, simulateMerge, surfaceDecision } from './downstream-sim.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const EXERCISES = readFileSync(join(ROOT, 'data', 'exercises.json'), 'utf8');
/** No variables a git hook sets (a pre-commit run of the tests), so each git call acts on the repository of its cwd. */
const cleanGitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_PREFIX'].includes(name)),
);

test('the previous release is the highest vX.Y.Z in version order; pre-releases and other tags do not count', () => {
  assert.equal(previousReleaseTag(['v0.3.0', 'v0.10.0', 'v0.9.1', 'v1.0.0-rc.1', 'nightly', '']), 'v0.10.0');
  assert.equal(previousReleaseTag(['v1.0.0', 'v0.3.0']), 'v1.0.0');
  assert.equal(previousReleaseTag(['v2.0.0-rc.1', 'release-1']), null);
  assert.equal(previousReleaseTag([]), null);
});

test("setCues changes one line, the chosen exercise's cues, and nothing else", () => {
  const patched = setCues(EXERCISES, SIM_EXERCISE_ID, SIM_CUES);
  const before = EXERCISES.split('\n');
  const after = patched.split('\n');
  assert.equal(after.length, before.length);
  assert.equal(after.filter((line, i) => line !== before[i]).length, 1);
  type Row = { id: string; cues: string };
  const rows = JSON.parse(patched) as Row[];
  const original = JSON.parse(EXERCISES) as Row[];
  assert.equal(rows.find((r) => r.id === SIM_EXERCISE_ID)?.cues, SIM_CUES);
  assert.deepEqual(
    rows.filter((r) => r.id !== SIM_EXERCISE_ID),
    original.filter((r) => r.id !== SIM_EXERCISE_ID),
  );
  assert.throws(() => setCues(EXERCISES, 'no-such-exercise', 'x'), /no exercise "no-such-exercise"/);
  assert.throws(() => setCues('[\n  {\n    "id": "a",\n    "name": "A"\n  },\n  {\n    "id": "b",\n    "cues": "B"\n  }\n]', 'a', 'x'), /"a" has no one-line "cues"/);
});

test("the simulated deployment's files pass the checks the build and the bank validator apply", () => {
  const dir = mkdtempSync(join(tmpdir(), 'downstream-sim-config-'));
  try {
    writeFileSync(join(dir, 'spotter.config.json'), JSON.stringify(SIM_CONFIG));
    const instance = loadInstance(pathToFileURL(`${dir}/`));
    assert.deepEqual(instance.brand, SIM_CONFIG.brand);
    assert.equal(instance.theme.mode, 'light');
    assert.equal(instance.operator.facts.model.company, SIM_CONFIG.operator.model.company);
    assert.equal(instance.operator.facts.backups.enabled, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.doesNotThrow(() => checkLogo(SIM_LOGO));
  const equipment = (JSON.parse(readFileSync(join(ROOT, 'data', 'equipment.json'), 'utf8')) as { key: string }[]).map((e) => e.key);
  assert.deepEqual(validateBank(JSON.parse(setCues(EXERCISES, SIM_EXERCISE_ID, SIM_CUES)), equipment), []);
});

test('a conflict on a file the deployment owns reads as a broken contract, one on the patched data file as a patch hit', () => {
  const [owned, patched] = describeConflicts(['instance/spotter.config.json', 'data/exercises.json']);
  assert.match(owned ?? '', /^error: conflict in instance\/spotter\.config\.json: a file a deployment owns/);
  assert.match(patched ?? '', /^error: conflict in data\/exercises\.json: the template changed the lines the simulated deployment patched/);
});

// A small template repository: the release tag, then one template commit per case on its own branch.
test('simulateMerge: a clean template change or an edit to another exercise merges; tracking an owned file or rewriting the patched cues fails', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'downstream-sim-repo-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'template');
  const git = (...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      env: cleanGitEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const write = (path: string, text: string): void => {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const bank = (cues: string, dipCues = 'Lean forward.'): string =>
    `[\n  {\n    "id": "dip",\n    "cues": "${dipCues}"\n  },\n  {\n    "id": "${SIM_EXERCISE_ID}",\n    "cues": "${cues}"\n  },\n  {\n    "id": "row",\n    "cues": "Pull."\n  }\n]\n`;

  mkdirSync(repo);
  git('init', '--quiet', '--initial-branch=main');
  write('.gitignore', 'instance/spotter.config.json\ninstance/logo.svg\n');
  write('instance/README.md', 'instance\n');
  write('data/exercises.json', bank('Body straight.'));
  write('README.md', 'template\n');
  git('add', '.');
  git('commit', '--quiet', '-m', 'release');
  git('tag', 'v1.0.0');
  const branch = (name: string, change: () => void): string => {
    git('checkout', '--quiet', '-b', name, 'v1.0.0');
    change();
    git('add', '-f', '.');
    git('commit', '--quiet', '-m', name);
    return git('rev-parse', 'HEAD');
  };
  const clean = branch('clean', () => write('README.md', 'template, later\n'));
  const owned = branch('owned', () => write('instance/logo.svg', '<svg viewBox="0 0 1 1"/>\n'));
  const patched = branch('patched', () => write('data/exercises.json', bank('Body in one line.')));
  const otherExercise = branch('other-exercise', () => write('data/exercises.json', bank('Body straight.', 'Lean forward, chest up.')));

  const run = (head: string, n: number) => simulateMerge(repo, 'v1.0.0', head, join(root, `wt-${n}`));
  const ok = run(clean, 1);
  assert.equal(ok.ok, true, ok.ok ? '' : ok.errors.join('\n'));
  assert.equal(readFileSync(join(root, 'wt-1', 'README.md'), 'utf8'), 'template, later\n');
  assert.equal(JSON.parse(readFileSync(join(root, 'wt-1', 'instance', 'spotter.config.json'), 'utf8')).brand.name, SIM_CONFIG.brand.name);

  const broken = run(owned, 2);
  assert.equal(broken.ok, false);
  assert.match(broken.ok ? '' : broken.errors.join('\n'), /conflict in instance\/logo\.svg: a file a deployment owns/);

  const hit = run(patched, 3);
  assert.equal(hit.ok, false);
  assert.match(hit.ok ? '' : hit.errors.join('\n'), /conflict in data\/exercises\.json: the template changed the lines/);

  // The template's edit to another exercise merges beside the deployment's patch.
  const other = run(otherExercise, 4);
  assert.equal(other.ok, true, other.ok ? '' : other.errors.join('\n'));
  const merged = JSON.parse(readFileSync(join(root, 'wt-4', 'data', 'exercises.json'), 'utf8')) as { id: string; cues: string }[];
  assert.deepEqual(
    merged.map((r) => r.cues),
    ['Lean forward, chest up.', SIM_CUES, 'Pull.'],
  );
});

test('the merged bank passes when it parses and keeps the cues of SIM_EXERCISE_ID, whatever else changed', () => {
  assert.deepEqual(
    patchKept(
      JSON.stringify([
        { id: 'other', cues: 'Changed by the template.' },
        { id: SIM_EXERCISE_ID, cues: SIM_CUES },
      ]),
    ),
    [],
  );
  assert.match(patchKept(JSON.stringify([{ id: SIM_EXERCISE_ID, cues: 'The template wins.' }])).join(''), /lost the deployment's cues/);
  assert.match(patchKept(JSON.stringify([])).join(''), /lost the deployment's cues/);
  assert.match(patchKept('[{').join(''), /no longer parses/);
});

test('the base decides deployment (skip); a change that starts tracking a surface file fails; otherwise the simulation runs', () => {
  const template = ['README.md', 'instance/spotter.config.example.json', 'instance/README.md', 'data/exercises.json'];
  const config = 'instance/spotter.config.json';
  const icon = 'instance/icons/favicon.ico';
  const cases: [string, string[] | null, string[], ReturnType<typeof surfaceDecision>][] = [
    ['neither tracks', template, template, { action: 'run' }],
    ['no parent, HEAD clean', null, template, { action: 'run' }],
    ['base tracks', [...template, config], [...template, config], { action: 'skip', files: [config] }],
    ['only HEAD tracks', template, [...template, icon, config, ''], { action: 'fail', files: [icon, config] }],
    ['no parent, HEAD tracks', null, [...template, config], { action: 'fail', files: [config] }],
  ];
  for (const [name, base, head, expected] of cases) assert.deepEqual(surfaceDecision(base, head), expected, name);
});
