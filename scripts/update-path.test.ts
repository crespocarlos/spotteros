import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BASELINE, REPLACED_BY_BASELINE } from '../db/baseline.ts';
import type { CatalogSync } from '../db/migration-files.ts';
import { DEFAULT_OPERATOR } from '../frontend/src/operatorFacts.ts';
import { diagnose } from './doctor.ts';
import { type CatalogMode, catalogReminder, divergedOutsideSurface, exposureOf, overlayProblems, planUpgrade, postMergeMigrationProblems, SURFACE, type UpgradeState } from './upgrade.ts';
import { isTemplateUrl } from './upstream.ts';

const state = (over: Partial<UpgradeState> = {}): UpgradeState => ({
  dirty: false,
  branch: 'main',
  hasUpstream: true,
  target: 'v1.1.0',
  targetError: null,
  from: 'v1.0.0',
  sections: [],
  notes: [],
  seenRequired: [],
  related: true,
  behind: 3,
  newMigrations: [],
  overlayProblems: [],
  changedMigrations: [],
  migrationProblems: [],
  missingReplacedMigrations: [],
  missingDeletedHere: [],
  changedFiles: [],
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
  assert.deepEqual(planUpgrade(state({ behind: 0 })).lines, ['already up to date with v1.1.0']);
});

test('upgrade runs the migration runner checks on db/migrations/ as the merge would leave it, and names the fix', () => {
  const base = ['000_schema_v1.sql', '019_invite_first.sql'];
  const template = new Set([...base, '020_guidance_sync.sql']);
  const cases: { name: string; mine: string[]; differing?: string[]; problems: string[] }[] = [
    { name: 'nothing of yours', mine: base, problems: [] },
    { name: 'the same file, already merged once', mine: [...base, '020_guidance_sync.sql'], problems: [] },
    {
      name: 'a hand-written file with the next number',
      mine: [...base, '020_my_table.sql'],
      problems: ['2 files numbered 020 (020_guidance_sync.sql, 020_my_table.sql): move db/migrations/020_my_table.sql to instance/migrations/'],
    },
    {
      name: 'a generated sync of the same name, other content',
      mine: [...base, '020_guidance_sync.sql'],
      differing: ['020_guidance_sync.sql'],
      problems: [
        "your 020_guidance_sync.sql differs from the template's file of that name: delete db/migrations/020_guidance_sync.sql, merge, then on every database that applied it run `delete from _migrations where name = '020_guidance_sync.sql'` before the deploy (so the template's file runs), then run node db/gen-guidance-migration.ts --next",
      ],
    },
    {
      name: 'a generated equipment sync with the next number',
      mine: [...base, '020_equipment_catalog.sql'],
      problems: ['2 files numbered 020 (020_equipment_catalog.sql, 020_guidance_sync.sql): delete db/migrations/020_equipment_catalog.sql, merge, then run node db/gen-equipment-migration.ts --next'],
    },
    {
      name: 'a duplicate or misnamed file already on the branch',
      mine: [...base, '019_mine.sql', 'extra.sql'],
      problems: [
        'extra.sql is not named NNN_description.sql: move db/migrations/extra.sql to instance/migrations/',
        '2 files numbered 019 (019_invite_first.sql, 019_mine.sql): move db/migrations/019_mine.sql to instance/migrations/',
      ],
    },
  ];
  for (const { name, mine, differing = [], problems } of cases) assert.deepEqual(postMergeMigrationProblems({ mine, incoming: ['020_guidance_sync.sql'], template, differing }), problems, name);
  const plan = planUpgrade(state({ migrationProblems: ['2 files numbered 020 (020_guidance_sync.sql, 020_my_table.sql): move db/migrations/020_my_table.sql to instance/migrations/'] }));
  assert.match(plan.blockers.join('\n'), /every build would refuse db\/migrations\/: 2 files numbered 020/);
  assert.deepEqual(plan.lines, []);
});

test('the preview lists the variables the releases in between renamed, require or stopped reading, without a second stop', () => {
  const notes = [
    {
      version: 'v1.1.0',
      renamed: [{ from: 'OLD_KEY', to: 'NEW_KEY', where: ['env' as const, 'github-secret' as const] }],
      required: [{ name: 'NEW_FLAG', where: ['github-variable' as const] }],
      removed: [],
    },
    { version: 'v1.0.5', renamed: [], required: [], removed: [{ name: 'GONE', where: ['env' as const] }] },
  ];
  const plan = planUpgrade(state({ notes }));
  assert.match(
    plan.lines.join('\n'),
    /^variables, v1\.0\.0 to v1\.1\.0 .*npm run doctor.*\n - v1\.1\.0: OLD_KEY renamed to NEW_KEY \(env, github-secret\)\n - v1\.1\.0: NEW_FLAG newly required \(github-variable\)\n - v1\.0\.5: GONE no longer read, delete it \(env\)$/m,
  );
  assert.deepEqual(plan.required, [], 'only a "Required action" line stops --apply');
  assert.doesNotMatch(planUpgrade(state()).lines.join('\n'), /^variables/m);
  const broken = planUpgrade(state({ notes: { error: 'notes[0].version: must be vX.Y.Z or Unreleased' } }));
  assert.match(broken.lines.join('\n'), /warning: the template's scripts\/upgrade-notes\.json at v1\.1\.0 could not be read \(notes\[0\]\.version: .*\): read the changelog/);
  assert.deepEqual(broken.blockers, []);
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
    notes: [],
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

test('every changed file is named under where it runs and with what, before the merge; only docs are left out, and an unknown file is unclassified, never safe', () => {
  const where = (file: string) => {
    const { groups, docs, unclassified } = exposureOf([file]);
    return groups[0]?.runs ?? (docs.length > 0 ? 'docs' : unclassified.length > 0 ? 'unclassified' : '');
  };
  for (const [file, runs] of [
    ['package-lock.json', /npm ci/],
    ['.husky/pre-commit', /npm ci/],
    ['.github/workflows/generate-workout.yml', /GitHub Actions.*COACH_API_KEY/],
    ['netlify.toml', /Netlify production build.*DATABASE_URL_DIRECT/],
    ['frontend/vite.config.ts', /Netlify production build/],
    ['scripts/icons.ts', /Netlify production build/],
    ['db/migrations/020_x.sql', /database owner/],
    ['instance/migrations/100_x.sql', /^migrations, run as the database owner/],
    ['instance/rls-expected.json', /npm ci/],
    ['db/migrate.ts', /DATABASE_URL_DIRECT/],
    ['coach/run/run.ts', /COACH_API_KEY and DATABASE_URL/],
    ['scripts/admin/people.ts', /env files on your machine/],
    ['frontend/src/App.tsx', /browsers/],
    ['e2e/today.spec.ts', /npm ci/],
    ['playwright.config.ts', /npm ci/],
    ['instance/spotter.config.example.json', /Netlify production build/],
    ['coach/model/prompts/system.md', /COACH_API_KEY/],
    ['docs/coach.md', /^docs$/],
    ['README.md', /^docs$/],
    ['AGENTS.md', /coding agent/],
    ['docs/x/AGENTS.md', /coding agent/],
    ['GEMINI.md', /coding agent/],
    ['.github/copilot-instructions.md', /coding agent/],
    ['.claude/settings.json', /coding agent/],
    ['.github/pull_request_template.md', /^docs$/],
    ['.gitignore', /env files .*out of commits/],
    ['.gitattributes', /line endings/],
    ['.python-version', /^unclassified$/],
    ['tools/new.sh', /^unclassified$/],
  ] as const)
    assert.match(where(file), runs, file);
  const lines = planUpgrade(state({ changedFiles: ['coach/run/run.ts', 'tools/new.sh', 'docs/x.md'] })).lines.join('\n');
  assert.match(lines, /before merging, read the code .*git diff HEAD\.\.\.upstream-tags\/v1\.1\.0/);
  assert.match(lines, / - the coach .*: coach\/run\/run\.ts\n - unclassified, .*: tools\/new\.sh\n - not run \(docs\): 1 file$/m);
  // Only the app's files are capped; every file that runs with a secret is named.
  const many = (dir: string) => Array.from({ length: 13 }, (_, i) => `${dir}/f${i}.ts`);
  const long = planUpgrade(state({ changedFiles: [...many('coach'), ...many('frontend/src')] })).lines.join('\n');
  assert.match(long, /coach\/f12\.ts/);
  assert.match(long, /browsers.*\(first 12 of 13\): frontend\/src\/f0\.ts/);
  assert.doesNotMatch(long, /frontend\/src\/f12\.ts/);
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

test('a template catalog sync reminds a deployment that overlays that catalog: firmly with a sync of its own, conditionally without', () => {
  const both: Record<CatalogSync, CatalogMode> = { equipment: 'own-sync', guidance: 'own-sync' };
  const cases: [string[], Record<CatalogSync, CatalogMode>, RegExp | null][] = [
    [['021_equipment_catalog.sql'], both, /equipment sync that runs after yours .*run node db\/gen-equipment-migration\.ts --next and commit what it writes.*refuses until then/],
    [['021_guidance_sync.sql', '022_equipment_catalog.sql'], both, /equipment and guidance sync .*gen-equipment-migration\.ts --next and node db\/gen-guidance-migration\.ts --next/],
    [
      ['021_guidance_sync.sql'],
      { equipment: 'own-sync', guidance: 'overlay' },
      /guidance sync and you overlay that list: .*gen-guidance-migration\.ts --next and commit any file it writes \(it writes one only/,
    ],
    [['021_guidance_sync.sql'], { equipment: 'own-sync', guidance: null }, null],
    [['021_invite_codes.sql'], both, null],
    [[], both, null],
  ];
  for (const [incoming, modes, expected] of cases) {
    const reminder = catalogReminder(incoming, modes);
    if (expected === null) assert.equal(reminder, null, incoming.join(', '));
    else assert.match(reminder ?? '', expected);
  }
});

test("an overlay the target's lists would break blocks the merge with the entry and its fix; no overlay or no list there, nothing", () => {
  const bank = JSON.stringify([
    { id: 'push-up', name: 'Push-up' },
    { id: 'wall-pull-up', name: 'Wall Pull-up' },
  ]);
  const items = JSON.stringify([{ key: 'barbell', label: 'Barbell', category: 'Free Weights' }]);
  const ownWall = { add: [{ id: 'wall-pull-up', name: 'My Wall Pull-up' }] };
  const cases: [string, 'exercises.json' | 'equipment.json', string | null, unknown, RegExp | null][] = [
    [
      'the template now ships an id the overlay adds',
      'exercises.json',
      bank,
      ownWall,
      /add\[0\]: "wall-pull-up" is a template entry.*give your entry another one.*under "override" \(history logged under an id stays with that id\)/,
    ],
    [
      'the template removed an id the overlay overrides',
      'exercises.json',
      bank,
      { override: { 'ring-row': { cues: 'x' } } },
      /override "ring-row": no template entry has this id.*removed or renamed it: drop that override/,
    ],
    ['the template now ships a key the overlay adds', 'equipment.json', items, { add: [{ key: 'barbell', label: 'Bar', category: 'Other' }] }, /"barbell" is a template entry.*another one/],
    ['the overlay still merges', 'exercises.json', bank, { override: { 'push-up': { cues: 'Ours.' } } }, null],
    ['no overlay', 'exercises.json', bank, undefined, null],
    ['no such file at the target', 'exercises.json', null, ownWall, null],
  ];
  for (const [label, name, templateText, overlay, expected] of cases) {
    const problems = overlayProblems(name, templateText, overlay);
    if (expected === null) assert.deepEqual(problems, [], label);
    else assert.match(problems.join('\n'), expected, label);
  }
  const plan = planUpgrade(state({ overlayProblems: overlayProblems('exercises.json', bank, ownWall) }));
  assert.match(plan.blockers.join('\n'), /after the merge the build, npm run migrate and the coach would refuse your overlay: .*wall-pull-up/);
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
      writeFileSync(join(dir, 'db', 'migrations', '001_a.sql'), 'm1\n');
      writeFileSync(join(dir, 'db', 'migrations', '002_b.sql'), 'm2\n');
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

    renameSync(join(template, 'db', 'migrations', '001_a.sql'), join(template, 'db', 'migrations', '001_renamed.sql'));
    rmSync(join(template, 'db', 'migrations', '002_b.sql'));
    writeFileSync(join(template, 'db', 'migrations', '003_c.sql'), 'm3\n');
    writeFileSync(join(template, 'f.txt'), 'a\nb\n');
    writeFileSync(join(template, 'package.json'), '{}\n');
    commit(template, 'two');

    const planned = upgrade(mine);
    assert.match(planned.out, /1 new commit\b/);
    assert.match(planned.out, /new migrations? .*001_renamed\.sql, 003_c\.sql/);
    assert.match(planned.out, /changed migrations you already have: 001_a\.sql, 002_b\.sql/);
    assert.match(planned.out, / - npm ci .*: package\.json/);

    assert.equal(upgrade(mine, '--apply').code, 0);
    assert.equal(readFileSync(join(mine, 'f.txt'), 'utf8'), 'a\nb\n');
    assert.match(upgrade(mine).out, /already up to date/);

    // Both sides add a migration with the next number, and a generated sync of one name with different content.
    writeFileSync(join(mine, 'db', 'migrations', '004_mine.sql'), 'own\n');
    writeFileSync(join(mine, 'db', 'migrations', '005_guidance_sync.sql'), 'own sync\n');
    commit(mine, 'own migrations');
    writeFileSync(join(template, 'db', 'migrations', '004_theirs.sql'), 'theirs\n');
    writeFileSync(join(template, 'db', 'migrations', '005_guidance_sync.sql'), 'their sync\n');
    commit(template, 'three');
    const blocked = upgrade(mine);
    assert.match(blocked.out, /2 files numbered 004 \(004_mine\.sql, 004_theirs\.sql\): move db\/migrations\/004_mine\.sql to instance\/migrations\//);
    assert.match(
      blocked.out,
      /your 005_guidance_sync\.sql differs .*: delete db\/migrations\/005_guidance_sync\.sql, merge, then .*delete from _migrations where name = '005_guidance_sync\.sql'.*, then run node db\/gen-guidance-migration\.ts --next/,
    );
    assert.doesNotMatch(blocked.out, /new commit/);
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
    assert.match(bridged.out, /lacks 017_delete_revokes_invite\.sql, 018_terms_version_digest\.sql: .*git checkout upstream-tags\/v0\.3\.0 -- db\/migrations\/017_delete_revokes_invite\.sql/);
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

// Upgrades to a release tag: a template with four tagged releases and an unreleased change, and a deployment on v1.0.0.
const RELEASES = [
  ['v0.9.0', '- Added the start.'],
  ['v1.0.0', '- Added a.'],
  ['v1.1.0', '- Added b.'],
  ['v1.2.0', '- **Required action, before you merge:** rename the secret OLD_KEY to NEW_KEY.\n- Added c.'],
] as const;

/**
 * Runs `fn` with a template (tags v0.9.0 to v1.2.0, then an untagged "Unreleased" commit with a required action) and a
 * deployment on v1.0.0 that recorded it (unless `recorded` is false). The deployment owns tags of its own: v5.0.0, and
 * v1.2.0 on its own commit, which would make a plain `git fetch --tags` refuse to clobber it.
 */
function withTaggedTemplate(fn: (mine: string, template: string) => void, recorded = true): void {
  const root = mkdtempSync(join(tmpdir(), 'upgrade-'));
  try {
    const template = join(root, 'template');
    const mine = join(root, 'mine');
    mkdirSync(template);
    git(template, 'init', '-q', '-b', 'main');
    writeFileSync(join(template, '.gitignore'), 'instance/template-version\n');
    let changelog = '';
    for (const [tag, notes] of RELEASES) {
      changelog = `## ${tag} (2026-12-11): release\n\n${notes}\n\n${changelog}`;
      // v1.1.0 was tagged with an "Unreleased" section left in: a tag target never shows it nor stops on it.
      const unreleased = tag === 'v1.1.0' ? '## Unreleased\n\n- Required action: never shown for a tag.\n\n' : '';
      writeFileSync(join(template, 'CHANGELOG.md'), `# Changelog\n\n${unreleased}${changelog}`);
      writeFileSync(join(template, `${tag}.txt`), `${tag}\n`);
      if (tag === 'v1.2.0') {
        // The notes start at v1.2.0; its "Unreleased" entry, like a CHANGELOG section, shows only for main.
        mkdirSync(join(template, 'scripts'));
        const notes = [
          { version: 'Unreleased', required: [{ name: 'NEW_FLAG', where: ['github-variable'] }] },
          { version: 'v1.2.0', renamed: [{ from: 'OLD_KEY', to: 'NEW_KEY', where: ['github-secret'] }] },
          { version: 'v1.0.0', removed: [{ name: 'ANCIENT', where: ['env'] }] },
        ];
        writeFileSync(join(template, 'scripts', 'upgrade-notes.json'), JSON.stringify({ notes }));
      }
      commit(template, tag);
      git(template, 'tag', '-a', tag, '-m', tag);
    }
    writeFileSync(join(template, 'CHANGELOG.md'), `# Changelog\n\n## Unreleased\n\n- Required action: set NEW_FLAG.\n- Added d.\n\n${changelog}`);
    commit(template, 'unreleased');

    git(root, 'clone', '-q', template, mine);
    git(mine, 'remote', 'rename', 'origin', 'upstream');
    git(mine, 'reset', '-q', '--hard', 'v1.0.0');
    if (recorded) {
      mkdirSync(join(mine, 'instance'));
      writeFileSync(join(mine, 'instance', 'template-version'), 'v1.0.0\n');
      git(mine, 'add', '-f', 'instance/template-version');
    }
    writeFileSync(join(mine, 'own.txt'), 'mine\n');
    git(mine, 'add', 'own.txt');
    git(mine, 'commit', '-q', '-m', 'own');
    git(mine, 'tag', 'v5.0.0');
    git(mine, 'tag', '-f', 'v1.2.0', 'HEAD');
    fn(mine, template);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('upgrade --to refuses a tag older than the recorded version, an unknown tag and a moved one, before it merges anything', () => {
  withTaggedTemplate((mine, template) => {
    const before = git(mine, 'rev-parse', 'HEAD');
    for (const [to, refusal] of [
      ['v0.9.0', /error: v0\.9\.0 is older than the version you are on \(v1\.0\.0\)/],
      ['v9.9.9', /error: unknown tag v9\.9\.9: the template's release tags are .*v1\.2\.0/],
      ['v5.0.0', /error: unknown tag v5\.0\.0/],
      ['latest', /error: unknown tag latest/],
    ] as const) {
      const result = upgrade(mine, '--to', to, '--apply', '--ack-required');
      assert.equal(result.code, 1, to);
      assert.match(result.out, refusal, to);
    }
    assert.equal(git(mine, 'rev-parse', 'HEAD'), before, 'nothing was merged');
    // A release tag the template moved fails the fetch instead of changing what was previewed.
    git(template, 'tag', '-f', '-a', 'v1.1.0', '-m', 'moved', 'v0.9.0');
    const moved = upgrade(mine);
    assert.equal(moved.code, 1);
    assert.match(moved.out, /\[rejected\].*upstream-tags\/v1\.1\.0/);
    assert.match(moved.out, /fix: the template moved a release tag/);
    assert.equal(git(mine, 'rev-parse', 'HEAD'), before, 'nothing was merged');
  });
});

test('the preview prints the CHANGELOG sections after the recorded version up to the target, and the default target is the latest tag', () => {
  withTaggedTemplate((mine) => {
    for (const [args, shown, hidden] of [
      [['--to', 'v1.1.0'], ['v1.1.0'], ['v0.9.0', 'v1.0.0', 'v1.2.0', 'Unreleased']],
      [[], ['v1.1.0', 'v1.2.0'], ['v1.0.0', 'Unreleased']],
      [['--to', 'main'], ['v1.1.0', 'v1.2.0', 'Unreleased'], ['v1.0.0']],
    ] as const) {
      const { code, out } = upgrade(mine, ...args);
      assert.equal(code, 0, args.join(' '));
      for (const heading of shown) assert.match(out, new RegExp(`^## ${heading}\\b`, 'm'), `${args.join(' ')} shows ${heading}`);
      for (const heading of hidden) assert.doesNotMatch(out, new RegExp(`^## ${heading}\\b`, 'm'), `${args.join(' ')} hides ${heading}`);
    }
    // The target's upgrade notes, over the same range: v1.1.0 has no notes file, a release never shows "Unreleased".
    const variables = (...args: string[]) =>
      upgrade(mine, ...args)
        .out.split('\n')
        .filter((line) => / - (v\d|Unreleased).*(renamed|required|no longer read)/.test(line));
    assert.deepEqual(variables('--to', 'v1.1.0'), []);
    assert.deepEqual(variables(), [' - v1.2.0: OLD_KEY renamed to NEW_KEY (github-secret)']);
    assert.deepEqual(variables('--to', 'main'), [' - Unreleased: NEW_FLAG newly required (github-variable)', ' - v1.2.0: OLD_KEY renamed to NEW_KEY (github-secret)']);
  });
});

test('a "Required action" in between stops --apply until --ack-required; a merge records the version it took; an unreleased one merged before does not stop it again', () => {
  withTaggedTemplate((mine, template) => {
    const before = git(mine, 'rev-parse', 'HEAD');
    const stopped = upgrade(mine, '--apply');
    assert.equal(stopped.code, 1);
    assert.match(stopped.out, /^ - v1\.2\.0: \*\*Required action, before you merge:\*\* rename the secret OLD_KEY/m);
    assert.match(stopped.out, /error: nothing merged: 1 required action up to v1\.2\.0/);
    assert.equal(git(mine, 'rev-parse', 'HEAD'), before, 'nothing was merged');

    assert.match(stopped.out, /fix: .*npm run upgrade -- --to v1\.2\.0 --apply --ack-required/, 'the fix pins the previewed target');

    const recorded = () => git(mine, 'show', 'HEAD:instance/template-version');
    const editChangelog = (from: string, to: string, message: string) => {
      const file = join(template, 'CHANGELOG.md');
      writeFileSync(file, readFileSync(file, 'utf8').replace(from, to));
      commit(template, message);
    };
    const OLD_KEY = '- **Required action, before you merge:** rename the secret OLD_KEY to NEW_KEY.\n';
    // Unreleased gains the same text v1.2.0 had: merged under an older release is not merged under Unreleased.
    const sameTextUnreleased = () => editChangelog('- Required action: set NEW_FLAG.\n', `- Required action: set NEW_FLAG.\n${OLD_KEY}`, 'same text');
    const laterCommit = () => {
      writeFileSync(join(template, 'e.txt'), 'e\n');
      commit(template, 'more unreleased');
    };
    // Unreleased becomes v1.3.0 with its lines unchanged: both were merged through main already.
    const release = () => {
      editChangelog('## Unreleased', '## v1.3.0 (2026-12-12): release', 'v1.3.0');
      git(template, 'tag', '-a', 'v1.3.0', '-m', 'v1.3.0');
    };
    // code 0: the pattern is the recorded version; code 1: the output.
    for (const [args, setup, code, pattern] of [
      [['--to', 'v1.1.0', '--apply'], null, 0, /^v1\.1\.0$/],
      [['--apply', '--ack-required'], null, 0, /^v1\.2\.0$/],
      [['--to', 'main', '--apply'], sameTextUnreleased, 1, /^ - Unreleased: \*\*Required action, before you merge:\*\* rename the secret OLD_KEY/m],
      [['--to', 'main', '--apply', '--ack-required'], null, 0, /^v1\.2\.0-2-g[0-9a-f]+$/],
      [['--to', 'main', '--apply'], laterCommit, 0, /^v1\.2\.0-3-g[0-9a-f]+$/],
      [[], null, 1, /error: v1\.2\.0 is older than the version you are on \(v1\.2\.0-3-g/],
      [['--apply'], release, 0, /^v1\.3\.0$/],
      [['--to', 'v1.2.0'], null, 1, /error: v1\.2\.0 is older than the version you are on \(v1\.3\.0\)/],
    ] as const) {
      setup?.();
      const result = upgrade(mine, ...args);
      assert.equal(result.code, code, `${args.join(' ')}: ${result.out}`);
      assert.match(code === 0 ? recorded() : result.out, pattern, args.join(' '));
      assert.equal(git(mine, 'status', '--porcelain'), '', 'the version file is committed with the merge');
    }
    assert.equal(readFileSync(join(mine, 'own.txt'), 'utf8'), 'mine\n');
  });
});

test('a first upgrade with no recorded version counts from the template releases in its history, never its own tags, and never from a file an aborted merge left', () => {
  withTaggedTemplate((mine) => {
    const preview = upgrade(mine);
    assert.equal(preview.code, 0);
    assert.match(preview.out, /you are on v1\.0\.0\)/);
    assert.match(preview.out, /^## v1\.2\.0\b/m);
    assert.match(upgrade(mine, '--apply').out, /error: nothing merged: 1 required action up to v1\.2\.0/);

    writeFileSync(join(mine, 'CHANGELOG.md'), 'mine\n');
    commit(mine, 'own changelog');
    const conflicted = upgrade(mine, '--to', 'v1.1.0', '--apply');
    assert.equal(conflicted.code, 1);
    assert.match(conflicted.out, /conflicting file.*\n - CHANGELOG\.md/);
    git(mine, 'merge', '--abort');
    // `git merge --abort` removes the staged file; one left in the working tree any other way (ignored, so the tree is clean) is not a merge.
    mkdirSync(join(mine, 'instance'), { recursive: true });
    writeFileSync(join(mine, 'instance', 'template-version'), 'v1.1.0\n');
    assert.equal(git(mine, 'status', '--porcelain'), '');
    assert.match(upgrade(mine, '--to', 'v1.1.0').out, /you are on v1\.0\.0\)/);
  }, false);
});

test('a bridge records the template main that "Use this template" copied, or with --to the release the repository was made from', () => {
  withTaggedTemplate((mine, template) => {
    for (const [args, merged, version] of [
      [[], 'upstream/main', /^v1\.2\.0-1-g[0-9a-f]+$/],
      [['--to', 'v1.1.0'], 'upstream-tags/v1.1.0', /^v1\.1\.0$/],
    ] as const) {
      const copy = join(mine, '..', `copy-${args.length}`);
      mkdirSync(copy);
      git(copy, 'init', '-q', '-b', 'main');
      writeFileSync(join(copy, 'own.txt'), 'mine\n');
      commit(copy, 'own');
      git(copy, 'remote', 'add', 'upstream', template);
      const result = upgrade(copy, ...args, '--bridge', '--yes');
      assert.equal(result.code, 0, `${args.join(' ')}: ${result.out}`);
      assert.equal(git(copy, 'rev-parse', 'HEAD^2'), git(copy, 'rev-parse', `${merged}^{commit}`), args.join(' '));
      assert.match(git(copy, 'show', 'HEAD:instance/template-version'), version, args.join(' '));
    }
  });
});
