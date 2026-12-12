import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadInstance } from '../../frontend/brand-config.ts';
import { loadEquipment } from '../../lib/catalog/load.ts';
import { loadValidBank } from '../../lib/catalog/validate.ts';
import { checkLogo } from '../icons.ts';
import {
  describeConflicts,
  gitEnv,
  previousReleaseTag,
  SIM_CONFIG,
  SIM_CUES,
  SIM_EQUIPMENT,
  SIM_EXERCISE_ID,
  SIM_EXERCISES,
  SIM_ITEM,
  SIM_LOGO,
  simulateMerge,
  trackedSurface,
} from './downstream-sim.ts';

test('the previous release is the highest vX.Y.Z in version order; pre-releases and other tags do not count', () => {
  assert.equal(previousReleaseTag(['v0.3.0', 'v0.10.0', 'v0.9.1', 'v1.0.0-rc.1', 'nightly', '']), 'v0.10.0');
  assert.equal(previousReleaseTag(['v1.0.0', 'v0.3.0']), 'v1.0.0');
  assert.equal(previousReleaseTag(['v2.0.0-rc.1', 'release-1']), null);
  assert.equal(previousReleaseTag([]), null);
});

test("the simulated deployment's files pass the checks the build, the loader and the bank validator apply", () => {
  const dir = mkdtempSync(join(tmpdir(), 'downstream-sim-config-'));
  try {
    writeFileSync(join(dir, 'spotter.config.json'), JSON.stringify(SIM_CONFIG));
    writeFileSync(join(dir, 'exercises.json'), JSON.stringify(SIM_EXERCISES));
    writeFileSync(join(dir, 'equipment.json'), JSON.stringify(SIM_EQUIPMENT));
    const instance = loadInstance(pathToFileURL(`${dir}/`));
    assert.deepEqual(instance.brand, SIM_CONFIG.brand);
    assert.equal(instance.theme.mode, 'light');
    assert.equal(instance.operator.facts.model.company, SIM_CONFIG.operator.model.company);
    assert.equal(instance.operator.facts.backups.enabled, false);
    assert.equal(loadValidBank(dir).find((e) => e.id === SIM_EXERCISE_ID)?.cues, SIM_CUES);
    assert.deepEqual(loadEquipment(dir).at(-1), SIM_ITEM);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.doesNotThrow(() => checkLogo(SIM_LOGO));
});

test('a conflict reads as a broken contract: the deployment writes only files it owns', () => {
  const [owned, other] = describeConflicts(['instance/exercises.json', 'data/exercises.json']);
  assert.match(owned ?? '', /^error: conflict in instance\/exercises\.json: a file a deployment owns/);
  assert.match(other ?? '', /^error: conflict in data\/exercises\.json: .*DOWNSTREAM_FILES and SURFACE disagree/);
});

// A small template repository: the release tag, then one template commit per case on its own branch.
test('simulateMerge: a template change, even to the overridden exercise, merges; tracking an owned file fails', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'downstream-sim-repo-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'template');
  const git = (...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      env: gitEnv(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const write = (path: string, text: string): void => {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const bank = (cues: string): string => `[\n  {\n    "id": "${SIM_EXERCISE_ID}",\n    "cues": "${cues}"\n  }\n]\n`;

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
  const sameExercise = branch('same-exercise', () => write('data/exercises.json', bank('Body in one line.')));
  const owned = branch('owned', () => write('instance/exercises.json', '{}\n'));

  const run = (head: string, n: number) => simulateMerge(repo, 'v1.0.0', head, join(root, `wt-${n}`));
  const ok = run(clean, 1);
  assert.equal(ok.ok, true, ok.ok ? '' : ok.errors.join('\n'));
  assert.equal(readFileSync(join(root, 'wt-1', 'README.md'), 'utf8'), 'template, later\n');
  assert.equal(JSON.parse(readFileSync(join(root, 'wt-1', 'instance', 'spotter.config.json'), 'utf8')).brand.name, SIM_CONFIG.brand.name);

  // The template rewrites the cues the deployment overrides: no conflict, since the override lives in instance/.
  const same = run(sameExercise, 2);
  assert.equal(same.ok, true, same.ok ? '' : same.errors.join('\n'));
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'wt-2', 'instance', 'exercises.json'), 'utf8')), SIM_EXERCISES);

  const broken = run(owned, 3);
  assert.equal(broken.ok, false);
  assert.match(broken.ok ? '' : broken.errors.join('\n'), /conflict in instance\/exercises\.json: a file a deployment owns/);
});

test('HEAD tracking a surface file fails the run; the example files do not', () => {
  const template = ['README.md', 'instance/spotter.config.example.json', 'instance/logo.example.svg', 'instance/README.md', 'data/exercises.json', ''];
  const cases: [string[], string[]][] = [
    [template, []],
    [[...template, 'instance/spotter.config.json'], ['instance/spotter.config.json']],
    [
      [...template, 'instance/logo.svg', 'instance/icons/favicon.ico', 'instance/equipment.json'],
      ['instance/logo.svg', 'instance/icons/favicon.ico', 'instance/equipment.json'],
    ],
  ];
  for (const [files, expected] of cases) assert.deepEqual(trackedSurface(files), expected);
});
