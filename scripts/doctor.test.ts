import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadInstance } from '../frontend/brand-config.ts';
import { DEFAULT_OPERATOR } from '../frontend/src/operatorFacts.ts';
import { type Check, type DoctorInput, diagnose, type GhApi, type GhResult, gatherInstance, readGitHub } from './doctor.ts';

const base: DoctorInput = {
  nodeVersion: '22.18.0',
  env: {},
  instance: { brand: 'Spotter', operator: DEFAULT_OPERATOR, source: 'own file', icons: 'logo' },
  remotes: ['origin', 'upstream'],
  github: { skipped: 'not under test' },
};
const ORIGIN = 'https://github.com/someone/their-fit.git';
const list = (key: string, names: string[]): GhResult => ({ ok: true, json: { total_count: names.length, [key]: names.map((name) => ({ name, value: 'value-never-printed' })) } });
const notFound: GhResult = { ok: false, status: 404, message: 'gh api failed: gh: Not Found (HTTP 404)' };
/** A fake `gh api`: canned answers by path, and the paths it was asked for. */
const fakeGh = (answers: Record<string, GhResult>): GhApi & { calls: string[] } => {
  const calls: string[] = [];
  const gh = (path: string): GhResult => {
    calls.push(path);
    return answers[path.split('?')[0] ?? ''] ?? notFound;
  };
  return Object.assign(gh, { calls });
};
const byName = (checks: Check[], name: string): Check | undefined => checks.find((c) => c.name === name);

test('doctor stops on a theme the build rejects, with the build message, the ratio, the floor and the nearest passing colour', () => {
  const path = mkdtempSync(join(tmpdir(), 'doctor-'));
  try {
    writeFileSync(join(path, 'spotter.config.json'), JSON.stringify({ brand: { name: 'Fit', shortName: 'Fit' }, theme: { accent: '#ffff00' } }));
    const dir = pathToFileURL(`${path}/`);
    const instance = gatherInstance(dir);
    assert.ok('error' in instance, 'the config is rejected');
    assert.match(instance.error, /theme\.accent .*contrast 1\.\d\d, needs 4\b.*nearest passing theme\.accent is #[0-9a-f]{6}/);
    assert.throws(() => loadInstance(dir), { message: instance.error }, 'the message the build stops with');
    assert.equal(byName(diagnose({ ...base, instance }), 'instance config')?.level, 'fail');
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
  // The build reaches the instance config only through loadInstance, the function doctor calls.
  const vite = readFileSync(join(import.meta.dirname, '..', 'frontend', 'vite.config.ts'), 'utf8');
  assert.match(vite, /\bloadInstance\(/);
  assert.doesNotMatch(vite, /\b(loadBrand|loadTheme|loadOperator|parseBrand|parseTheme|parseOperator)\(/);
});

test('doctor reads GitHub through gh and reports missing workflow secrets, a public repository, Issues off and the schedule switch, by name only', () => {
  const gh = fakeGh({
    'repos/someone/their-fit': { ok: true, json: { private: false, has_issues: false } },
    'repos/someone/their-fit/actions/secrets': list('secrets', ['DATABASE_URL']),
    'repos/someone/their-fit/actions/variables': list('variables', ['COACH_MODEL']),
    'repos/someone/their-fit/environments/backup/secrets': list('secrets', ['BACKUP_DATABASE_URL']),
    // The production environment does not exist: a 404, so its secrets are unknown, not missing.
  });
  const github = readGitHub(ORIGIN, gh);
  assert.ok(gh.calls.every((p) => p.startsWith('repos/someone/their-fit')));
  const checks = diagnose({ ...base, github });
  const level = (name: string) => byName(checks, name)?.level;

  assert.equal(level('github repository'), 'warn');
  assert.match(byName(checks, 'github repository')?.detail ?? '', /public: .*Actions logs .*alert issues.*backup artifacts/);
  assert.equal(byName(diagnose({ ...base, github, strict: true }), 'github repository')?.level, 'fail', 'an error under --strict');
  assert.equal(level('github issues'), 'warn');
  assert.match(byName(checks, 'github generate-workout.yml')?.detail ?? '', /fails without secret COACH_API_KEY:/);
  assert.doesNotMatch(byName(checks, 'github generate-workout.yml')?.detail ?? '', /DATABASE_URL/);
  assert.match(byName(checks, 'github smoke.yml')?.detail ?? '', /VITE_SUPABASE_ANON_KEY, VITE_SUPABASE_URL/);
  // An environment secret counts; one in an environment that could not be read is "could not read", not missing.
  assert.equal(level('github backup.yml'), 'warn');
  assert.doesNotMatch(byName(checks, 'github backup.yml')?.detail ?? '', /BACKUP_DATABASE_URL/);
  assert.equal(level('github migrate.yml'), 'info');
  assert.match(byName(checks, 'github migrate.yml')?.detail ?? '', /could not be read \(HTTP 404\)/);
  assert.equal(level('github ENABLE_SCHEDULED'), 'info');
  assert.doesNotMatch(JSON.stringify(checks), /value-never-printed/);

  // No backup promised: the backup secrets are not asked for.
  const noBackup = { ...DEFAULT_OPERATOR, backups: { enabled: false, retentionDays: 30 } };
  assert.equal(byName(diagnose({ ...base, github, instance: { ...base.instance, operator: noBackup } }), 'github backup.yml')?.level, 'info');
});

test('without gh, signed out, or without a GitHub origin, doctor says GitHub was not checked and goes on', () => {
  const unavailable = fakeGh({ 'repos/someone/their-fit': { ok: false, message: 'gh (the GitHub CLI) is not installed' } });
  const checks = diagnose({ ...base, github: readGitHub(ORIGIN, unavailable) });
  const github = checks.filter((c) => c.name.startsWith('github'));
  assert.deepEqual(
    github.map((c) => [c.level, c.detail]),
    [['info', 'GitHub not checked: gh (the GitHub CLI) is not installed']],
  );
  assert.ok(byName(checks, 'netlify'), 'the checks after it still run');

  const elsewhere = fakeGh({});
  assert.deepEqual(readGitHub('https://gitlab.com/someone/their-fit.git', elsewhere), { skipped: 'the git remote "origin" is not a GitHub repository' });
  assert.deepEqual(elsewhere.calls, []);
});
