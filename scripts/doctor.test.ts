import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadInstance } from '../frontend/brand-config.ts';
import { DEFAULT_OPERATOR } from '../frontend/src/operatorFacts.ts';
import { type Check, type DoctorInput, diagnose, fails, type GhApi, type GhResult, gatherInstance, readGitHub } from './doctor.ts';
import type { UpgradeNote } from './upgrade-notes.ts';

const base: DoctorInput = {
  nodeVersion: '22.22.1',
  env: {},
  instance: { brand: 'Spotter', operator: DEFAULT_OPERATOR, source: 'own file', icons: 'logo' },
  remotes: ['origin', 'upstream'],
  github: { skipped: 'not under test' },
  notes: [],
};
const ORIGIN = 'https://github.com/someone/their-fit.git';
const list = (key: string, names: string[], total = names.length): GhResult => ({ ok: true, json: { total_count: total, [key]: names.map((name) => ({ name, value: 'value-never-printed' })) } });
const notFound: GhResult = { ok: false, status: 404, message: 'gh api failed: gh: Not Found (HTTP 404)' };
/** A fake `gh api`: canned answers by path, and the paths it was asked for. */
const fakeGh = (answers: Record<string, GhResult>): GhApi & { calls: string[]; answers: Record<string, GhResult> } => {
  const calls: string[] = [];
  const gh = (path: string): GhResult => {
    calls.push(path);
    return answers[path.split('?')[0] ?? ''] ?? notFound;
  };
  return Object.assign(gh, { calls, answers });
};
const byName = (checks: Check[], name: string): Check | undefined => checks.find((c) => c.name === name);

test('doctor fails only on an old Node or a bad instance config, and advises on the rest without printing values', () => {
  const ok: DoctorInput = {
    ...base,
    env: { VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon-secret', VITE_SUPPORT_EMAIL: 'a@b.co', DATABASE_URL: 'postgres://u:pw@h/db', COACH_API_KEY: 'sk-secret' },
    github: { skipped: 'gh is not installed' },
  };
  const instance = { brand: 'Spotter', operator: DEFAULT_OPERATOR, source: 'own file' as const, icons: 'logo' as const };
  const clean = diagnose(ok);
  // GitHub not read here is its own warning (below); everything else is clean.
  assert.ok(clean.filter((c) => c.name !== 'github').every((c) => c.level === 'ok' || c.level === 'info'));
  assert.ok(!JSON.stringify(clean).includes('secret') && !JSON.stringify(clean).includes('pw@'));

  const bad = diagnose({ ...ok, nodeVersion: '20.11.0', env: {}, instance: { error: 'instance config: brand.name must be a non-empty string' }, remotes: ['origin'] });
  assert.deepEqual(
    bad.filter((c) => c.level === 'fail').map((c) => c.name),
    ['node', 'instance config'],
  );
  // The patch counts: npm ci refuses 22.22.0 (engine-strict), so doctor does too.
  const nodeLevel = (nodeVersion: string) => byName(diagnose({ ...ok, nodeVersion }), 'node')?.level;
  assert.deepEqual(['22.18.0', '22.22.0', '22.22.1', '22.23.0', '24.0.0'].map(nodeLevel), ['fail', 'fail', 'ok', 'ok', 'ok']);
  // One key name for every provider.
  assert.equal(byName(diagnose({ ...ok, env: { ...ok.env, COACH_API_KEY: 'k', COACH_PROVIDER: 'openai-compatible' } }), 'COACH_API_KEY')?.level, 'ok');
  // Another provider while the notice still names the template's model company is a failure that names the key to set.
  const noticeCheck = (operator = DEFAULT_OPERATOR) =>
    byName(diagnose({ ...ok, env: { ...ok.env, COACH_PROVIDER: 'openai-compatible' }, instance: { ...instance, operator } }), 'operator.model.company');
  assert.equal(noticeCheck()?.level, 'fail');
  assert.equal(noticeCheck({ ...DEFAULT_OPERATOR, model: { company: 'Mistral AI', product: '' } }), undefined);
  // A deployment (its own config) with no logo and no ready-made icons is told it shows the template's example logo.
  const iconsCheck = (icons: 'example' | 'logo' | 'prebuilt') => byName(diagnose({ ...ok, instance: { ...instance, icons } }), 'icons');
  assert.equal(iconsCheck('example')?.level, 'info');
  assert.match(iconsCheck('example')?.detail ?? '', /instance\/logo\.svg.*instance\/icons\//);
  assert.equal(iconsCheck('prebuilt')?.level, 'ok');
  // COACH_BLOCK_WEEKS is checked only when set, and its value is never printed.
  const weeksCheck = (value: string) => byName(diagnose({ ...ok, env: { ...ok.env, COACH_BLOCK_WEEKS: value } }), 'COACH_BLOCK_WEEKS');
  assert.equal(weeksCheck('')?.level, undefined, 'empty is the default and needs no check');
  assert.equal(weeksCheck('6')?.level, 'ok');
  const badWeeks = weeksCheck('12');
  assert.equal(badWeeks?.level, 'warn');
  assert.match(badWeeks?.detail ?? '', /2 to 8/);
  assert.doesNotMatch(badWeeks?.detail ?? '', /12/);
  assert.equal(byName(bad, 'template remote')?.level, 'info');
  assert.equal(
    diagnose({ ...ok, remotes: null }).some((c) => c.name === 'template remote'),
    false,
  );
});

test('doctor warns while a catalog sync of instance/migrations/ is still to write (strict fails), and fails on a broken overlay', () => {
  const cases: [DoctorInput['catalog'], Check['level'] | undefined, RegExp][] = [
    [undefined, undefined, /^$/],
    [{ problems: [] }, 'ok', /syncs match/],
    [{ problems: ['run node db/gen-equipment-migration.ts --next'] }, 'warn', /gen-equipment-migration\.ts --next: until then npm run migrate, and so the deploy, refuses/],
    [{ error: 'instance/exercises.json: override "x": no template entry has this id' }, 'fail', /no template entry.*the build and the coach stop/],
  ];
  for (const [catalog, level, detail] of cases) {
    const check = byName(diagnose(catalog === undefined ? base : { ...base, catalog }), 'catalog');
    assert.equal(check?.level, level);
    assert.match(check?.detail ?? '', detail);
  }
});

test('doctor warns on a theme colour below a contrast rule, with the build message, the ratio, the floor and the nearest passing colour, and fails on one that is not a colour', () => {
  const path = mkdtempSync(join(tmpdir(), 'doctor-'));
  try {
    const write = (theme: Record<string, string>) => writeFileSync(join(path, 'spotter.config.json'), JSON.stringify({ brand: { name: 'Fit', shortName: 'Fit' }, theme }));
    const dir = pathToFileURL(`${path}/`);
    write({ accent: '#ffff00' });
    const instance = gatherInstance(dir);
    assert.ok(!('error' in instance), 'the build accepts the config');
    assert.deepEqual(instance.warnings, loadInstance(dir).warnings, 'the lines the build prints');
    const check = byName(diagnose({ ...base, instance }), 'theme contrast');
    assert.equal(check?.level, 'warn');
    assert.match(check?.detail ?? '', /theme\.accent .*contrast 1\.\d\d, needs 4\b.*nearest passing theme\.accent is #[0-9a-f]{6}/);
    assert.equal(byName(diagnose({ ...base, instance }), 'instance config')?.level, 'ok');

    write({ accent: '#ffff0' });
    const broken = gatherInstance(dir);
    assert.ok('error' in broken, 'not a colour: the build stops');
    assert.throws(() => loadInstance(dir), { message: broken.error }, 'the message the build stops with');
    assert.equal(byName(diagnose({ ...base, instance: broken }), 'instance config')?.level, 'fail');
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
  // The build reaches the instance config only through loadInstance, the function doctor calls.
  const vite = readFileSync(join(import.meta.dirname, '..', 'frontend', 'vite.config.ts'), 'utf8');
  assert.match(vite, /\bloadInstance\(/);
  assert.doesNotMatch(vite, /\b(loadBrand|loadTheme|loadOperator|parseBrand|parseTheme|parseOperator)\(/);
});

test('a build in another language gets one line saying its privacy notice translation is a draft; English gets none', () => {
  assert.equal(byName(diagnose(base), 'language'), undefined);
  const line = byName(diagnose({ ...base, instance: { ...base.instance, language: 'pt-BR' } }), 'language');
  assert.equal(line?.level, 'info', 'advice: a reviewed translation must not fail doctor --strict');
  assert.match(line?.detail ?? '', /pt-BR: the privacy notice translation is a draft/);
});

test('doctor reads GitHub through gh and reports missing workflow secrets, a public repository, Issues off and the schedule switch, by name only', () => {
  const gh = fakeGh({
    'repos/someone/their-fit': { ok: true, json: { private: false, has_issues: false } },
    'repos/someone/their-fit/actions/secrets': list('secrets', ['DATABASE_URL']),
    'repos/someone/their-fit/actions/variables': list('variables', ['COACH_MODEL']),
    'repos/someone/their-fit/environments/backup/secrets': list('secrets', ['BACKUP_DATABASE_URL']),
    // No answer for the production environment: a 404, which with readable repository secrets means it does not exist.
  });
  const github = readGitHub(ORIGIN, gh);
  assert.ok(gh.calls.every((p) => p.startsWith('repos/someone/their-fit')));
  const checks = diagnose({ ...base, github });
  const level = (name: string) => byName(checks, name)?.level;

  assert.equal(level('github repository'), 'warn');
  assert.match(byName(checks, 'github repository')?.detail ?? '', /public: .*Actions logs .*alert issues.*backup artifacts/);
  assert.equal(level('github issues'), 'warn');
  assert.match(byName(checks, 'github generate-workout.yml')?.detail ?? '', /fails without secret COACH_API_KEY:/);
  assert.doesNotMatch(byName(checks, 'github generate-workout.yml')?.detail ?? '', /DATABASE_URL/);
  assert.match(byName(checks, 'github smoke.yml')?.detail ?? '', /VITE_SUPABASE_ANON_KEY, VITE_SUPABASE_URL/);
  // An environment secret counts; an environment that is not there (404) is named, with the secrets it needs.
  assert.equal(level('github backup.yml'), 'warn');
  assert.doesNotMatch(byName(checks, 'github backup.yml')?.detail ?? '', /BACKUP_DATABASE_URL/);
  assert.equal(level('github migrate.yml'), 'warn');
  assert.match(byName(checks, 'github migrate.yml')?.detail ?? '', /needs the GitHub environment "production" with secret DATABASE_URL_DIRECT: create it/);
  assert.equal(level('github ENABLE_SCHEDULED'), 'info');
  assert.doesNotMatch(JSON.stringify(checks), /value-never-printed/);

  // Any other failure to read an environment (403) is "check by hand"; a list longer than one page is said, not paged.
  const forbidden = fakeGh({
    ...gh.answers,
    'repos/someone/their-fit/environments/production/secrets': { ok: false, status: 403, message: 'gh api failed: gh: Forbidden (HTTP 403)' },
    'repos/someone/their-fit/actions/secrets': list('secrets', ['DATABASE_URL'], 150),
  });
  const partial = diagnose({ ...base, github: readGitHub(ORIGIN, forbidden) });
  assert.equal(byName(partial, 'github migrate.yml')?.level, 'info');
  assert.match(byName(partial, 'github migrate.yml')?.detail ?? '', /could not be read \(HTTP 403\): check by hand/);
  assert.match(byName(partial, 'github secrets')?.detail ?? '', /more than 100 secrets listed: only the first page was read/);
  assert.equal(forbidden.calls.filter((p) => p.includes('page=2')).length, 0);

  // No backup promised: the backup secrets are not asked for.
  const noBackup = { ...DEFAULT_OPERATOR, backups: { enabled: false, retentionDays: 30 } };
  assert.equal(byName(diagnose({ ...base, github, instance: { ...base.instance, operator: noBackup } }), 'github backup.yml')?.level, 'info');
});

test('doctor compares the backup retention the backup job sees with the days the privacy notice promises, with what GitHub can keep and with the freshness check', () => {
  // `value`: the repository variable (undefined: a 404, unset); `envValue`: the same variable of the environment "backup".
  const retention = (days: number, value: string | undefined, isPrivate = true, envValue?: string): Check | undefined => {
    const variable = (v: string | undefined): Record<string, GhResult> => (v === undefined ? {} : { BACKUP_RETENTION_DAYS: { ok: true, json: { name: 'BACKUP_RETENTION_DAYS', value: v } } });
    const answers: Record<string, GhResult> = { 'repos/someone/their-fit': { ok: true, json: { private: isPrivate, has_issues: true } } };
    for (const [n, a] of Object.entries(variable(value))) answers[`repos/someone/their-fit/actions/variables/${n}`] = a;
    for (const [n, a] of Object.entries(variable(envValue))) answers[`repos/someone/their-fit/environments/backup/variables/${n}`] = a;
    const operator = { ...DEFAULT_OPERATOR, backups: { enabled: true, retentionDays: days } };
    return byName(diagnose({ ...base, github: readGitHub(ORIGIN, fakeGh(answers)), instance: { ...base.instance, operator } }), 'github BACKUP_RETENTION_DAYS');
  };
  const cases: [Check | undefined, Check['level'], RegExp][] = [
    [retention(30, '45', true, '30'), 'ok', /keeps the backup 30 days, as the privacy notice says$/],
    [retention(7, '7'), 'warn', /kept 7 days, but smoke\.yml's weekly check counts a backup up to 10 days old as fresh/],
    [retention(30, undefined), 'ok', /keeps the backup 30 days, as the privacy notice says$/],
    [retention(60, undefined), 'warn', /promises 60 days, but backup\.yml keeps the backup 30 \(the workflow's default.*set the repository variable BACKUP_RETENTION_DAYS to 60/],
    [retention(60, '45'), 'warn', /keeps the backup 45: set the repository variable BACKUP_RETENTION_DAYS to 60/],
    [retention(60, 'sixty'), 'warn', /must be a whole number of days/],
    [retention(120, '120', false), 'warn', /at most 90 days in a public repository \(400 in a private one\)/],
    [retention(500, '500'), 'warn', /at most 400 days in a private repository/],
    [retention(120, '120'), 'ok', /"Artifact and log retention" allows 120 days/],
  ];
  for (const [check, level, detail] of cases) {
    assert.equal(check?.level, level, check?.detail);
    assert.match(check?.detail ?? '', detail);
  }
});

test('doctor warns when the own config is missing, or on disk but not tracked by git', () => {
  const own = (instance: Partial<Extract<DoctorInput['instance'], { brand: string }>>) => byName(diagnose({ ...base, instance: { ...base.instance, ...instance } }), 'own config');
  assert.match(own({ source: 'template example' })?.detail ?? '', /^no instance\/spotter\.config\.json: .*npm run setup/);
  assert.match(own({ tracked: false })?.detail ?? '', /not tracked by git .*git add -f instance\/spotter\.config\.json/);
  assert.equal(own({ tracked: true }), undefined);
  assert.equal(own({}), undefined, 'unknown (no git): no warning');

  // gatherInstance asks git: untracked, then tracked.
  const path = mkdtempSync(join(tmpdir(), 'doctor-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: path });
    writeFileSync(join(path, 'spotter.config.json'), JSON.stringify({ brand: { name: 'Fit', shortName: 'Fit' } }));
    const dir = pathToFileURL(`${path}/`);
    assert.equal((gatherInstance(dir) as { tracked?: boolean }).tracked, false);
    execFileSync('git', ['add', 'spotter.config.json'], { cwd: path });
    assert.equal((gatherInstance(dir) as { tracked?: boolean }).tracked, true);
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
});

test('without gh, or signed out, doctor warns that GitHub was not checked and goes on', () => {
  const unavailable = fakeGh({ 'repos/someone/their-fit': { ok: false, message: 'gh (the GitHub CLI) is not installed' } });
  const checks = diagnose({ ...base, github: readGitHub(ORIGIN, unavailable) });
  const github = checks.filter((c) => c.name.startsWith('github'));
  // A warning, so `--strict` cannot pass without GitHub having been checked.
  assert.equal(github.length, 1);
  assert.equal(github[0]?.level, 'warn');
  assert.match(github[0]?.detail ?? '', /^GitHub not checked: gh \(the GitHub CLI\) is not installed\. Sign in with `gh auth login`.*"origin"/);
  assert.ok(byName(checks, 'netlify'), 'the checks after it still run');
});

test('the no-key mode: COACH_FALLBACK_ONLY=true here, or the repository variable on GitHub, makes a missing COACH_API_KEY no warning', () => {
  const local: [Record<string, string>, Check['level'], RegExp][] = [
    [{}, 'warn', /^not set: you bring your own key\. Without one, set COACH_FALLBACK_ONLY=true/],
    [{ COACH_FALLBACK_ONLY: 'true' }, 'info', /^not needed: COACH_FALLBACK_ONLY=true/],
    [{ COACH_FALLBACK_ONLY: 'true', COACH_API_KEY: 'k' }, 'info', /^set, but not used by coach:run/],
    [{ COACH_FALLBACK_ONLY: 'false' }, 'warn', /^not set/],
    [{ COACH_API_KEY: 'k' }, 'ok', /^set$/],
  ];
  for (const [env, level, detail] of local) {
    const check = byName(diagnose({ ...base, env }), 'COACH_API_KEY');
    assert.equal(check?.level, level, JSON.stringify(env));
    assert.match(check?.detail ?? '', detail);
  }
  assert.equal(byName(diagnose({ ...base, env: { COACH_FALLBACK_ONLY: 'yes' } }), 'COACH_FALLBACK_ONLY')?.level, 'warn');
  // No openai-compatible settings asked for when no model is called.
  assert.equal(byName(diagnose({ ...base, env: { COACH_FALLBACK_ONLY: 'true', COACH_PROVIDER: 'openai-compatible' } }), 'COACH_BASE_URL'), undefined);

  const repo = (variables: string[]) =>
    readGitHub(
      ORIGIN,
      fakeGh({
        'repos/someone/their-fit': { ok: true, json: { private: true, has_issues: true } },
        'repos/someone/their-fit/actions/secrets': list('secrets', ['DATABASE_URL']),
        'repos/someone/their-fit/actions/variables': list('variables', variables),
      }),
    );
  const without = byName(diagnose({ ...base, github: repo([]) }), 'github generate-workout.yml');
  assert.equal(without?.level, 'warn');
  assert.match(without?.detail ?? '', /fails without secret COACH_API_KEY/);
  const withMode = byName(diagnose({ ...base, github: repo(['COACH_FALLBACK_ONLY']) }), 'github generate-workout.yml');
  assert.equal(withMode?.level, 'ok');
  assert.match(withMode?.detail ?? '', /secret DATABASE_URL found; no COACH_API_KEY: runs with no key only if COACH_FALLBACK_ONLY is exactly true \(doctor does not read values\)/);
  assert.equal(byName(diagnose({ ...base, github: repo(['COACH_FALLBACK_ONLY']) }), 'github COACH_FALLBACK_ONLY'), undefined, 'no key: nothing to warn about');
});

test('the no-key variable beside a COACH_API_KEY secret is advice (info): doctor cannot read the value, so the key may be unused', () => {
  const github = readGitHub(
    ORIGIN,
    fakeGh({
      'repos/someone/their-fit': { ok: true, json: { private: true, has_issues: true } },
      'repos/someone/their-fit/actions/secrets': list('secrets', ['COACH_API_KEY', 'DATABASE_URL']),
      'repos/someone/their-fit/actions/variables': list('variables', ['COACH_FALLBACK_ONLY']),
    }),
  );
  const checks = diagnose({ ...base, github });
  const check = byName(checks, 'github COACH_FALLBACK_ONLY');
  assert.equal(check?.level, 'info');
  assert.match(check?.detail ?? '', /if it is true the key is unused; delete the variable to use the model$/);
  assert.equal(byName(checks, 'github generate-workout.yml')?.level, 'ok');
  assert.equal(fails(check ? [check] : [], true), false, 'advice: --strict does not fail on it');
});

test('Google sign-in is optional: an unset client id is info, never a warning', () => {
  const cases: [string | undefined, Check['level'], RegExp][] = [
    ['id.apps.googleusercontent.com', 'ok', /^set: Google sign-in on/],
    [undefined, 'info', /^Google sign-in off/],
    ['  ', 'info', /^Google sign-in off/],
  ];
  for (const [value, level, detail] of cases) {
    const env = value === undefined ? {} : { VITE_GOOGLE_CLIENT_ID: value };
    const check = byName(diagnose({ ...base, env }), 'VITE_GOOGLE_CLIENT_ID');
    assert.equal(check?.level, level, String(value));
    assert.match(check?.detail ?? '', detail);
  }
});

test('a variable renamed by the upgrade notes and still set under its old name only is a warning (a failure with --strict), here and on GitHub', () => {
  // ANTHROPIC_API_KEY became COACH_API_KEY in v0.2.0, in the env and as a GitHub secret.
  const notes: UpgradeNote[] = [{ version: 'v0.2.0', renamed: [{ from: 'ANTHROPIC_API_KEY', to: 'COACH_API_KEY', where: ['env', 'github-secret'] }], required: [], removed: [] }];
  const gh = (secrets: string[], production: string[] = []) =>
    readGitHub(
      ORIGIN,
      fakeGh({
        'repos/someone/their-fit': { ok: true, json: { private: true, has_issues: true } },
        'repos/someone/their-fit/actions/secrets': list('secrets', secrets),
        'repos/someone/their-fit/actions/variables': list('variables', ['ENABLE_SCHEDULED']),
        'repos/someone/their-fit/environments/production/secrets': list('secrets', production),
      }),
    );
  const renameChecks = (input: Partial<DoctorInput>) => diagnose({ ...base, notes, ...input }).filter((c) => /^(renamed|github secret|github variable) /.test(c.name));
  // [case, input, the rename checks: name and level]
  const rows: [string, Partial<DoctorInput>, [string, string][]][] = [
    ['old name only, locally', { env: { ANTHROPIC_API_KEY: 'sk-old-value' } }, [['renamed COACH_API_KEY', 'warn']]],
    ['old secret only, on GitHub', { github: gh(['ANTHROPIC_API_KEY', 'DATABASE_URL']) }, [['github secret COACH_API_KEY', 'warn']]],
    ['old secret only, in a GitHub environment', { github: gh(['DATABASE_URL'], ['ANTHROPIC_API_KEY']) }, [['github secret COACH_API_KEY', 'warn']]],
    ['both names, locally and on GitHub', { env: { ANTHROPIC_API_KEY: 'a', COACH_API_KEY: 'b' }, github: gh(['ANTHROPIC_API_KEY', 'COACH_API_KEY']) }, []],
    ['the new name only', { env: { COACH_API_KEY: 'b' }, github: gh(['COACH_API_KEY']) }, []],
    ['neither name: the missing key is the plain checks', { env: {}, github: gh(['DATABASE_URL']) }, []],
    ['an empty old name is not set', { env: { ANTHROPIC_API_KEY: ' ' } }, []],
  ];
  for (const [name, input, expected] of rows) {
    assert.deepEqual(
      renameChecks(input).map((c) => [c.name, c.level]),
      expected,
      name,
    );
  }

  const local = renameChecks({ env: { ANTHROPIC_API_KEY: 'sk-old-value' } })[0];
  assert.match(local?.detail ?? '', /^missing; you still have the variable ANTHROPIC_API_KEY \(renamed to COACH_API_KEY in v0\.2\.0.*\): rename ANTHROPIC_API_KEY to COACH_API_KEY in your env file/);
  const remote = renameChecks({ github: gh(['ANTHROPIC_API_KEY']) })[0];
  assert.match(
    remote?.detail ?? '',
    /you still have the secret ANTHROPIC_API_KEY \(renamed to COACH_API_KEY in v0\.2\.0.*GitHub cannot rename a secret: add COACH_API_KEY .*then delete ANTHROPIC_API_KEY/,
  );
  assert.doesNotMatch(JSON.stringify(diagnose({ ...base, notes, env: { ANTHROPIC_API_KEY: 'sk-old-value' } })), /sk-old-value|value-never-printed/);

  // A warning: advice without --strict, a failure with it.
  const only = [local].filter((c): c is Check => c !== undefined);
  assert.equal(fails(only, false), false);
  assert.equal(fails(only, true), true);

  // GitHub unread: no rename is claimed there, only the one "not checked" warning.
  assert.deepEqual(renameChecks({ github: { skipped: 'gh is not installed' } }), []);
});

test('doctor checks the newly required names of the upgrade notes itself, here and on GitHub, and reports removed names apart', () => {
  const notes: UpgradeNote[] = [
    {
      version: 'v2.0.0',
      renamed: [{ from: 'OLD_SITE', to: 'VITE_SUPPORT_EMAIL', where: ['netlify'] }],
      required: [
        { name: 'NEW_LOCAL', where: ['env'] },
        { name: 'NEW_SECRET', where: ['github-secret'] },
        { name: 'NEW_FLAG', where: ['github-variable'] },
        { name: 'NEW_SITE', where: ['netlify'] },
      ],
      removed: [{ name: 'GONE_VAR', where: ['env'] }],
    },
  ];
  const github = (secrets: string[], variables: string[]) =>
    readGitHub(
      ORIGIN,
      fakeGh({
        'repos/someone/their-fit': { ok: true, json: { private: true, has_issues: true } },
        'repos/someone/their-fit/actions/secrets': list('secrets', secrets),
        'repos/someone/their-fit/actions/variables': list('variables', variables),
      }),
    );
  const noteChecks = (input: Partial<DoctorInput>) =>
    diagnose({ ...base, notes, ...input })
      .filter((c) => /^(required|removed|renamed|github secret|github variable) /.test(c.name))
      .map((c) => [c.name, c.level]);
  // [case, input, the note checks: name and level]
  const rows: [string, Partial<DoctorInput>, [string, string][]][] = [
    [
      'all missing, a removed one still set',
      { env: { GONE_VAR: 'x' }, github: github([], []) },
      [
        ['required NEW_LOCAL', 'warn'],
        ['github secret NEW_SECRET', 'warn'],
        ['github variable NEW_FLAG', 'warn'],
        ['removed GONE_VAR', 'info'],
      ],
    ],
    ['all set', { env: { NEW_LOCAL: 'x' }, github: github(['NEW_SECRET'], ['NEW_FLAG']) }, []],
    ['GitHub unread: only the env is checked', { github: { skipped: 'gh is not installed' } }, [['required NEW_LOCAL', 'warn']]],
  ];
  for (const [name, input, expected] of rows) assert.deepEqual(noteChecks(input), expected, name);

  const checks = diagnose({ ...base, notes, env: { GONE_VAR: 'x' }, github: github([], []) });
  assert.match(byName(checks, 'required NEW_LOCAL')?.detail ?? '', /^missing: a variable required since v2\.0\.0; set it in your env file/);
  assert.match(byName(checks, 'github secret NEW_SECRET')?.detail ?? '', /required since v2\.0\.0; add it as a repository secret/);
  assert.match(byName(checks, 'removed GONE_VAR')?.detail ?? '', /no longer read since v2\.0\.0: you can delete it/);
  // A warning: advice without --strict, a failure with it.
  const required = checks.filter((c) => c.name === 'required NEW_LOCAL');
  assert.equal(fails(required, false), false);
  assert.equal(fails(required, true), true);
  // Netlify unread (no CLI): its required and renamed names join the line of what to check there by hand.
  assert.match(
    byName(checks, 'netlify')?.detail ?? '',
    /check .*VITE_OTP_LENGTH; that these newly required ones are set: NEW_SITE \(v2\.0\.0\); and that no old name is left: OLD_SITE is now VITE_SUPPORT_EMAIL \(v2\.0\.0\)$/,
  );
  assert.doesNotMatch(byName(diagnose(base), 'netlify')?.detail ?? '', /old name|newly required/);

  const broken = diagnose({ ...base, notes: { error: 'scripts/upgrade-notes.json: not valid JSON' } });
  assert.equal(byName(broken, 'upgrade notes')?.level, 'warn');
  assert.match(byName(broken, 'upgrade notes')?.detail ?? '', /renamed and required variables not checked/);
});

test('doctor finds the repository behind each form of a GitHub origin, and names an unknown one without its credentials', () => {
  const read = (origin: string) => {
    const gh = fakeGh({ 'repos/someone/their-fit': { ok: false, message: 'reached' } });
    const result = readGitHub(origin, gh);
    return { asked: gh.calls[0] ?? null, skipped: 'skipped' in result ? result.skipped : '' };
  };
  const rows: [string, string | null][] = [
    ['https://github.com/someone/their-fit.git', 'repos/someone/their-fit'],
    ['https://x-access-token:tok123@github.com/someone/their-fit', 'repos/someone/their-fit'],
    ['git@github.com:someone/their-fit.git', 'repos/someone/their-fit'],
    ['ssh://git@github.com/someone/their-fit.git', 'repos/someone/their-fit'],
    ['git@gh-work:someone/their-fit.git', null],
    ['https://user:tok123@gitlab.com/someone/their-fit.git', null],
  ];
  for (const [origin, asked] of rows) {
    const result = read(origin);
    assert.equal(result.asked, asked, origin);
    if (asked === null) {
      assert.match(result.skipped, /is not a GitHub repository address; an ssh host alias .* is not recognised/, origin);
      assert.doesNotMatch(result.skipped, /tok123/, origin);
    }
  }
  assert.match(read('git@gh-work:someone/their-fit.git').skipped, /\(git@gh-work:someone\/their-fit\.git\)/);
});
