import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BASELINE, REPLACED_BY_BASELINE } from '../db/baseline.ts';
import { DEFAULT_OPERATOR } from '../frontend/src/operatorFacts.ts';
import { diagnose } from './doctor.ts';
import { divergedOutsideSurface, migrationNumberClashes, planUpgrade, SURFACE, sensitiveChanges, type UpgradeState } from './upgrade.ts';
import { isTemplateUrl } from './upstream.ts';

const state = (over: Partial<UpgradeState> = {}): UpgradeState => ({
  dirty: false,
  branch: 'main',
  hasUpstream: true,
  related: true,
  behind: 3,
  newMigrations: [],
  changedMigrations: [],
  numberClashes: [],
  missingReplacedMigrations: [],
  missingDeletedHere: [],
  sensitiveFiles: [],
  divergedFiles: [],
  ...over,
});

test('upstream:link accepts only GitHub repository addresses, never a flag or another host', () => {
  assert.ok(isTemplateUrl('https://github.com/crespocarlos/spotteros.git'));
  assert.ok(isTemplateUrl('https://github.com/someone/their-fork'));
  assert.ok(isTemplateUrl('git@github.com:someone/their-fork.git'));
  for (const bad of ['--upload-pack=touch x', 'https://example.com/a/b.git', '../local', 'file:///tmp/repo', 'https://github.com/a/b/c.git', '']) assert.ok(!isTemplateUrl(bad), bad);
});

test('upgrade refuses before it touches anything: no remote, detached HEAD or a dirty tree', () => {
  const plan = planUpgrade(state({ hasUpstream: false, branch: null, dirty: true }));
  assert.equal(plan.blockers.length, 3);
  assert.deepEqual(plan.lines, []);
});

test('upgrade tells new migrations apart from changed ones, and says when there is nothing to do', () => {
  const plan = planUpgrade(state({ behind: 1, newMigrations: ['016_x.sql'], changedMigrations: ['014_allowed_users_id.sql'] }));
  assert.match(plan.lines.join('\n'), /1 new commit\b/);
  assert.match(plan.lines.join('\n'), /1 new migration .*016_x\.sql/);
  assert.match(plan.lines.join('\n'), /warning: .* changed migrations you already have: 014_allowed_users_id\.sql/);
  assert.deepEqual(planUpgrade(state({ behind: 0 })).lines, ['already up to date with the template']);
});

test('a new template migration that takes the number of one of yours is found before the merge', () => {
  const cases: { mine: string[]; incoming: string[]; clashes: string[] }[] = [
    { mine: ['000_schema_v1.sql', '019_invite_first.sql', '020_my_table.sql'], incoming: ['020_guidance_sync.sql'], clashes: ['020_guidance_sync.sql and 020_my_table.sql'] },
    { mine: ['000_schema_v1.sql', '019_invite_first.sql'], incoming: ['020_guidance_sync.sql'], clashes: [] },
    // The same file on both sides (already merged once) is not a clash.
    { mine: ['020_guidance_sync.sql'], incoming: ['020_guidance_sync.sql'], clashes: [] },
  ];
  for (const { mine, incoming, clashes } of cases) assert.deepEqual(migrationNumberClashes(mine, incoming), clashes, mine.join(', '));
  const plan = planUpgrade(state({ numberClashes: ['020_guidance_sync.sql and 020_my_table.sql'] }));
  assert.match(plan.blockers.join('\n'), /020_guidance_sync\.sql and 020_my_table\.sql.*instance\/migrations\//);
  assert.deepEqual(plan.lines, []);
});

test('a repository with no shared history is pointed at the one-time bridge instead of a merge', () => {
  const plan = planUpgrade(state({ related: false, behind: 40 }));
  assert.deepEqual(plan.blockers, []);
  assert.match(plan.lines.join('\n'), /shares no history/);
  assert.match(plan.lines.join('\n'), /--bridge/);
});

test('doctor fails only on an old Node or a bad instance config, and advises on the rest without printing values', () => {
  const ok = {
    nodeVersion: '22.18.0',
    env: { VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon-secret', VITE_SUPPORT_EMAIL: 'a@b.co', DATABASE_URL: 'postgres://u:pw@h/db', COACH_API_KEY: 'sk-secret' },
    instance: { brand: 'Spotter', operator: DEFAULT_OPERATOR, source: 'template example' as const, icons: 'example' as const },
    remotes: ['origin', 'upstream'],
    github: { skipped: 'gh is not installed' },
  };
  const clean = diagnose(ok);
  // GitHub not read here is its own warning (doctor.test.ts); everything else is clean.
  assert.ok(clean.filter((c) => c.name !== 'github').every((c) => c.level === 'ok' || c.level === 'info'));
  assert.ok(!JSON.stringify(clean).includes('secret') && !JSON.stringify(clean).includes('pw@'));

  const bad = diagnose({ ...ok, nodeVersion: '20.11.0', env: {}, instance: { error: 'instance config: brand.name must be a non-empty string' }, remotes: ['origin'] });
  assert.deepEqual(
    bad.filter((c) => c.level === 'fail').map((c) => c.name),
    ['node', 'instance config'],
  );
  const key = bad.find((c) => c.name === 'COACH_API_KEY');
  assert.equal(key?.level, 'warn');
  assert.match(key?.detail ?? '', /bring your own key/);
  // One key name for every provider.
  const keyLevel = (env: Record<string, string>) => diagnose({ ...ok, env: { ...ok.env, COACH_API_KEY: '', ...env } }).find((c) => c.name === 'COACH_API_KEY')?.level;
  assert.equal(keyLevel({ COACH_API_KEY: 'k' }), 'ok');
  assert.equal(keyLevel({ COACH_API_KEY: 'k', COACH_PROVIDER: 'openai-compatible' }), 'ok');
  // Another provider while the notice still names the template's model company is a failure that names the key to set.
  const noticeCheck = (operator = DEFAULT_OPERATOR) =>
    diagnose({ ...ok, env: { ...ok.env, COACH_PROVIDER: 'openai-compatible' }, instance: { ...ok.instance, operator } }).find((c) => c.name === 'operator.model.company');
  assert.equal(noticeCheck()?.level, 'fail');
  assert.equal(noticeCheck({ ...DEFAULT_OPERATOR, model: { company: 'Mistral AI', product: '' } }), undefined);
  // A deployment (its own config) with no logo and no ready-made icons is told it shows the template's example logo.
  const iconsCheck = (icons: 'example' | 'logo' | 'prebuilt') => diagnose({ ...ok, instance: { ...ok.instance, source: 'own file', icons } }).find((c) => c.name === 'icons');
  assert.equal(iconsCheck('example')?.level, 'warn');
  assert.match(iconsCheck('example')?.detail ?? '', /instance\/logo\.svg.*instance\/icons\//);
  assert.equal(iconsCheck('prebuilt')?.level, 'ok');
  // COACH_BLOCK_WEEKS is checked only when set, and its value is never printed.
  const weeksCheck = (value: string) => diagnose({ ...ok, env: { ...ok.env, COACH_BLOCK_WEEKS: value } }).find((c) => c.name === 'COACH_BLOCK_WEEKS');
  assert.equal(weeksCheck('')?.level, undefined, 'empty is the default and needs no check');
  assert.equal(weeksCheck('6')?.level, 'ok');
  const badWeeks = weeksCheck('12');
  assert.equal(badWeeks?.level, 'warn');
  assert.match(badWeeks?.detail ?? '', /2 to 8/);
  assert.doesNotMatch(badWeeks?.detail ?? '', /12/);
  assert.equal(bad.find((c) => c.name === 'template remote')?.level, 'warn');
  assert.equal(
    diagnose({ ...ok, remotes: null }).some((c) => c.name === 'template remote'),
    false,
  );
});

test('files that run with your credentials are flagged for a read before the merge', () => {
  assert.deepEqual(sensitiveChanges(['frontend/src/App.tsx', 'package.json', '.github/workflows/ci.yml', 'netlify.toml', '.husky/pre-commit', 'package-lock.json', 'docs/x.md']), [
    'package.json',
    '.github/workflows/ci.yml',
    'netlify.toml',
    '.husky/pre-commit',
    'package-lock.json',
  ]);
  assert.match(planUpgrade(state({ sensitiveFiles: ['package.json'] })).lines.join('\n'), /review before merging: .*package\.json/);
});

test('a file both sides changed outside the customization surface is warned about as a likely conflict; the surface never is', () => {
  const both = divergedOutsideSurface(
    ['frontend/src/App.tsx', 'instance/spotter.config.json', 'frontend/index.html', 'README.md'],
    ['frontend/src/App.tsx', 'instance/spotter.config.json', 'frontend/index.html', 'CHANGELOG.md'],
  );
  // A tracked file can conflict; instance/ is not tracked by the template, so it cannot.
  assert.deepEqual(both, ['frontend/src/App.tsx', 'frontend/index.html']);
  assert.match(planUpgrade(state({ divergedFiles: both })).lines.join('\n'), /outside the customization surface.*App\.tsx/);
});

test('the surface the upgrade tool exempts and the "Yours" table of docs/customization-surface.md name the same paths', () => {
  const doc = readFileSync(join(import.meta.dirname, '..', 'docs', 'customization-surface.md'), 'utf8');
  const section = /^## Yours\b[^\n]*\n([\s\S]*?)(?=^## )/m.exec(doc)?.[1] ?? '';
  // The first cell of each table row; a path is a backticked word with a slash or a leading dot.
  const paths = section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .flatMap((line) => [...(line.split('|')[1] ?? '').matchAll(/`([^`\s]+)`/g)].map((m) => String(m[1])))
    .filter((word) => word.includes('/') || word.startsWith('.'));
  assert.ok(paths.length > 0, 'the "Yours" section lists paths in a table');
  for (const path of paths)
    assert.ok(
      SURFACE.some((pattern) => pattern.test(path)),
      `${path} is documented as yours, but SURFACE in scripts/upgrade.ts does not exempt it`,
    );
  for (const pattern of SURFACE)
    assert.ok(
      paths.some((path) => pattern.test(path)),
      `SURFACE exempts ${pattern}, but the "Yours" table names no such path`,
    );
});

// The one-time bridge and the git parsing, against two real repositories in a temporary folder.
const UPGRADE = join(import.meta.dirname, 'upgrade.ts');
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env: ENV, encoding: 'utf8' }).trim();
const commit = (cwd: string, message: string): void => {
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', message);
};
const upgrade = (cwd: string, ...args: string[]) => {
  const result = spawnSync('node', [UPGRADE, ...args], { cwd, env: ENV, encoding: 'utf8' });
  return { code: result.status, out: result.stdout + result.stderr };
};

test('bridge needs --yes, then a later apply merges only what the template changed afterwards; renames and deletes of applied migrations are flagged', () => {
  const root = mkdtempSync(join(tmpdir(), 'upgrade-'));
  try {
    const template = join(root, 'template');
    const mine = join(root, 'mine');
    for (const dir of [template, mine]) {
      mkdirSync(join(dir, 'db', 'migrations'), { recursive: true });
      git(dir, 'init', '-q', '-b', 'main');
      writeFileSync(join(dir, 'f.txt'), 'a\n');
      writeFileSync(join(dir, 'db', 'migrations', '001.sql'), 'm1\n');
      writeFileSync(join(dir, 'db', 'migrations', '002.sql'), 'm2\n');
    }
    commit(template, 'one');
    writeFileSync(join(mine, 'own.txt'), 'mine\n');
    commit(mine, 'own');
    git(mine, 'remote', 'add', 'upstream', template);

    assert.match(upgrade(mine).out, /shares no history/);
    const preview = upgrade(mine, '--bridge');
    assert.match(preview.out, /none of those differences will ever be merged/);
    assert.equal(git(mine, 'rev-list', '--count', 'HEAD'), '1', 'a bare --bridge must not merge');
    assert.match(upgrade(mine, '--bridge', '--yes').out, /bridged/);
    assert.equal(readFileSync(join(mine, 'own.txt'), 'utf8'), 'mine\n');

    renameSync(join(template, 'db', 'migrations', '001.sql'), join(template, 'db', 'migrations', '001_renamed.sql'));
    rmSync(join(template, 'db', 'migrations', '002.sql'));
    writeFileSync(join(template, 'db', 'migrations', '003.sql'), 'm3\n');
    writeFileSync(join(template, 'f.txt'), 'a\nb\n');
    writeFileSync(join(template, 'package.json'), '{}\n');
    commit(template, 'two');

    const planned = upgrade(mine);
    assert.match(planned.out, /1 new commit\b/);
    assert.match(planned.out, /new migrations? .*001_renamed\.sql, 003\.sql/);
    assert.match(planned.out, /changed migrations you already have: 001\.sql, 002\.sql/);
    assert.match(planned.out, /review before merging: .*package\.json/);

    assert.equal(upgrade(mine, '--apply').code, 0);
    assert.equal(readFileSync(join(mine, 'f.txt'), 'utf8'), 'a\nb\n');
    assert.match(upgrade(mine).out, /already up to date/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a branch behind v0.3.0 is blocked, by merge or by bridge, from the template that replaced the migrations with the baseline', () => {
  const root = mkdtempSync(join(tmpdir(), 'upgrade-'));
  try {
    const template = join(root, 'template');
    const mine = join(root, 'mine');
    const migrations = join(template, 'db', 'migrations');
    mkdirSync(migrations, { recursive: true });
    git(template, 'init', '-q', '-b', 'main');
    // The fork took the template when it had 001 to 016, like v0.2.0.
    for (const name of REPLACED_BY_BASELINE.slice(0, 16)) writeFileSync(join(migrations, name), `-- ${name}\n`);
    commit(template, 'v0.2.0');
    git(root, 'clone', '-q', template, mine);
    git(mine, 'remote', 'rename', 'origin', 'upstream');
    // The template then shipped 017 and 018 (v0.3.0) and replaced all 18 with the baseline.
    for (const name of REPLACED_BY_BASELINE.slice(16)) writeFileSync(join(migrations, name), `-- ${name}\n`);
    commit(template, 'v0.3.0');
    for (const name of REPLACED_BY_BASELINE) rmSync(join(migrations, name));
    writeFileSync(join(migrations, BASELINE), '-- baseline\n');
    commit(template, 'baseline');

    const before = git(mine, 'rev-parse', 'HEAD');
    for (const args of [[], ['--apply']]) {
      const result = upgrade(mine, ...args);
      assert.equal(result.code, 1);
      assert.match(result.out, /error: .*lacks 017_delete_revokes_invite\.sql, 018_terms_version_digest\.sql: merge the template tag v0\.3\.0 first/);
    }
    assert.equal(git(mine, 'rev-parse', 'HEAD'), before, 'nothing was merged');

    // A repository with no shared history cannot bridge onto the baseline either: it is told to take the files by hand.
    const unrelated = join(root, 'unrelated');
    mkdirSync(join(unrelated, 'db', 'migrations'), { recursive: true });
    git(unrelated, 'init', '-q', '-b', 'main');
    for (const name of REPLACED_BY_BASELINE.slice(0, 16)) writeFileSync(join(unrelated, 'db', 'migrations', name), `-- ${name}\n`);
    commit(unrelated, 'own');
    git(unrelated, 'remote', 'add', 'upstream', template);
    const bridged = upgrade(unrelated, '--bridge', '--yes');
    assert.equal(bridged.code, 1);
    assert.match(bridged.out, /lacks 017_delete_revokes_invite\.sql, 018_terms_version_digest\.sql: .*git checkout v0\.3\.0 -- db\/migrations\/017_delete_revokes_invite\.sql/);
    assert.equal(git(unrelated, 'rev-list', '--count', 'HEAD'), '1', 'nothing was bridged');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a failed merge-base that is not "no common ancestor" is an error, never a bridge hint', () => {
  const root = mkdtempSync(join(tmpdir(), 'upgrade-'));
  try {
    const mine = join(root, 'mine');
    mkdirSync(mine);
    git(mine, 'init', '-q', '-b', 'main');
    writeFileSync(join(mine, 'f.txt'), 'a\n');
    commit(mine, 'one');
    git(mine, 'remote', 'add', 'upstream', join(root, 'missing'));
    const result = upgrade(mine);
    assert.equal(result.code, 1);
    assert.match(result.out, /git fetch upstream failed/);
    assert.doesNotMatch(result.out, /--bridge/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
