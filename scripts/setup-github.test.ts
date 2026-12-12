import assert from 'node:assert/strict';
import test from 'node:test';
import { type Existing, type GhRun, type GhRunResult, type GitHubOptions, githubTargets, planGitHub, runGitHub, type Target } from './setup-github.ts';

const ORIGIN = 'git@github.com:someone/their-fit.git';
const REPO = 'someone/their-fit';
/** Dummy values, each unique, so any of them in an argument or a printed line is caught. */
const VALUES: Record<string, string> = {
  VITE_SUPABASE_URL: 'https://dummyref.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'dummy-anon-value',
  DATABASE_URL: 'postgresql://u:dummy-pw-1@h:6543/postgres',
  DATABASE_URL_DIRECT: 'postgresql://u:dummy-pw-2@h:5432/postgres',
  BACKUP_DATABASE_URL: 'postgresql://u:dummy-pw-3@h:5432/postgres',
  COACH_FALLBACK_ONLY: 'true',
  ENABLE_SCHEDULED: 'true',
  VITE_SUPPORT_EMAIL: 'dummy@example.com',
};
const ENV_TEXT = Object.entries(VALUES)
  .map(([name, value]) => `${name}=${value}`)
  .join('\n');
const placeOfName = (targets: Target[], name: string) => {
  const t = targets.find((x) => x.name === name);
  return t === undefined ? undefined : `${t.kind}${t.environment ? `@${t.environment}` : ''}`;
};

test('each workflow secret goes to the one environment that reads it, else to the repository; variables to the repository; ENABLE_SCHEDULED never', () => {
  const targets = githubTargets();
  const rows: [string, string | undefined][] = [
    ['DATABASE_URL_DIRECT', 'secret@production'],
    ['BACKUP_DATABASE_URL', 'secret@backup'],
    ['BACKUP_AGE_PUBLIC_KEY', 'secret@backup'],
    // Read by migrate.yml (production), backup.yml (backup) and generate-workout.yml (no environment): the repository.
    ['DATABASE_CA', 'secret'],
    ['DATABASE_URL', 'secret'],
    ['COACH_API_KEY', 'secret'],
    ['VITE_SUPABASE_URL', 'secret'],
    ['COACH_FALLBACK_ONLY', 'variable'],
    ['BACKUP_RETENTION_DAYS', 'variable'],
    ['ENABLE_SCHEDULED', undefined],
    // Build-only names no workflow reads.
    ['VITE_SUPPORT_EMAIL', undefined],
  ];
  for (const [name, place] of rows) assert.equal(placeOfName(targets, name), place, name);
});

test('the plan sets what the env file holds and GitHub lacks, skips what is set unless --overwrite, and an environment that does not exist', () => {
  const targets: Target[] = [
    { name: 'DATABASE_URL', kind: 'secret' },
    { name: 'DATABASE_URL_DIRECT', kind: 'secret', environment: 'production' },
    { name: 'BACKUP_DATABASE_URL', kind: 'secret', environment: 'backup' },
    { name: 'COACH_API_KEY', kind: 'secret' },
    { name: 'COACH_FALLBACK_ONLY', kind: 'variable' },
  ];
  const existing: Existing = { secret: ['DATABASE_URL'], 'secret@production': [], 'secret@backup': { error: 'HTTP 404', notFound: true }, variable: [] };
  const held = ['DATABASE_URL', 'DATABASE_URL_DIRECT', 'BACKUP_DATABASE_URL', 'COACH_FALLBACK_ONLY', 'ENABLE_SCHEDULED'];
  const plan = planGitHub(targets, held, existing, false);
  assert.deepEqual(
    plan.set.map((t) => [t.name, t.replace]),
    [
      ['DATABASE_URL_DIRECT', false],
      ['COACH_FALLBACK_ONLY', false],
    ],
  );
  assert.deepEqual(
    plan.skipped.map((s) => [s.target.name, s.why]),
    [
      ['DATABASE_URL', 'already set (--overwrite replaces it)'],
      ['BACKUP_DATABASE_URL', 'the environment backup does not exist: create it first (docs/runbooks/github-settings.md)'],
    ],
  );
  assert.deepEqual(plan.absent, ['COACH_API_KEY']);
  assert.deepEqual(plan.held, ['ENABLE_SCHEDULED']);
  assert.deepEqual(
    planGitHub(targets, held, existing, true).set.map((t) => [t.name, t.replace]),
    [
      ['DATABASE_URL', true],
      ['DATABASE_URL_DIRECT', false],
      ['COACH_FALLBACK_ONLY', false],
    ],
  );

  // An environment secret already set at the repository level is never copied into the environment, even with --overwrite.
  const atRepository = planGitHub(targets, held, { ...existing, secret: ['DATABASE_URL', 'DATABASE_URL_DIRECT'] }, true);
  assert.ok(!atRepository.set.some((t) => t.name === 'DATABASE_URL_DIRECT'));
  assert.deepEqual(atRepository.skipped.find((s) => s.target.name === 'DATABASE_URL_DIRECT')?.why, 'set at the repository level; leave it there, or delete it first and rerun');
});

/** gh's answer for a missing environment, in the form `gh secret list --env` prints it. */
const ENV_404: GhRunResult = {
  missing: false,
  status: 1,
  stdout: '',
  stderr: 'failed to get secrets: HTTP 404: Not Found (https://api.github.com/repos/someone/their-fit/environments/backup/secrets?per_page=100)',
};

/** A fake gh: signed in, a private repository with both environments, and a log of every argument list and stdin. */
const fakeGh = (overrides: (args: string[]) => GhRunResult | undefined = () => undefined) => {
  const calls: { args: string[]; input: string | undefined }[] = [];
  const gh: GhRun = (args, input) => {
    calls.push({ args, input });
    const answer = overrides(args);
    if (answer) return answer;
    if (args[0] === 'repo') return { missing: false, status: 0, stdout: '{"visibility":"PRIVATE"}', stderr: '' };
    if (args[1] === 'list') return { missing: false, status: 0, stdout: args[0] === 'secret' && !args.includes('--env') ? '[{"name":"DATABASE_URL"}]' : '[]', stderr: '' };
    return { missing: false, status: 0, stdout: '✓ done', stderr: '' };
  };
  return { gh, calls };
};
const options: GitHubOptions = { envFile: { path: '.env.production', text: ENV_TEXT }, origin: ORIGIN, upstream: null, yes: false, dryRun: false, overwrite: false, allowPublic: false };

test('setup --github hands each value to gh on stdin only: no value in an argument or a printed line, nothing set on a dry run or a no', async () => {
  const lines: string[] = [];
  // The environment `backup` does not exist yet: its secret is skipped, not attempted.
  const { gh, calls } = fakeGh((args) => (args[1] === 'list' && args.includes('backup') ? ENV_404 : undefined));
  const asked: string[] = [];
  const code = await runGitHub(options, {
    gh,
    confirm: async (q) => {
      asked.push(q);
      return true;
    },
    log: (l) => lines.push(l),
  });
  assert.equal(code, 0);
  assert.deepEqual(calls[0]?.args, ['auth', 'status', '--hostname', 'github.com']);
  const sets = calls.filter((c) => c.args[1] === 'set');
  assert.deepEqual(
    sets.map((c) => c.args.join(' ')),
    [
      `secret set DATABASE_URL_DIRECT --repo ${REPO} --env production`,
      `secret set VITE_SUPABASE_ANON_KEY --repo ${REPO}`,
      `secret set VITE_SUPABASE_URL --repo ${REPO}`,
      `variable set COACH_FALLBACK_ONLY --repo ${REPO}`,
    ],
  );
  for (const c of sets) assert.equal(c.input, VALUES[c.args[2] ?? ''], `${c.args[2]}: its value on stdin`);
  assert.deepEqual(asked, [`Set these 4 on ${REPO}?`]);
  const argv = calls.flatMap((c) => c.args).join(' ');
  const printed = lines.join('\n');
  for (const value of Object.values(VALUES).filter((v) => v !== 'true')) {
    assert.ok(!argv.includes(value), `argv holds ${value}`);
    assert.ok(!printed.includes(value), `output holds ${value}`);
  }
  assert.match(printed, /skip secret DATABASE_URL \(repository\): already set/);
  assert.match(printed, /skip ENABLE_SCHEDULED: never set here/);
  assert.match(printed, /skip secret BACKUP_DATABASE_URL \(environment backup\): the environment backup does not exist/);

  // DATABASE_URL_DIRECT already a repository secret: no second copy in the environment.
  const duplicate = fakeGh((args) =>
    args[1] === 'list' && args[0] === 'secret' && !args.includes('--env') ? { missing: false, status: 0, stdout: '[{"name":"DATABASE_URL_DIRECT"}]', stderr: '' } : undefined,
  );
  const dupLines: string[] = [];
  assert.equal(await runGitHub({ ...options, yes: true }, { gh: duplicate.gh, log: (l) => dupLines.push(l) }), 0);
  assert.ok(!duplicate.calls.some((c) => c.args[1] === 'set' && c.args[2] === 'DATABASE_URL_DIRECT'));
  assert.match(dupLines.join('\n'), /skip secret DATABASE_URL_DIRECT \(environment production\): set at the repository level/);

  for (const [extra, confirmAnswer, expected] of [
    [{ dryRun: true }, true, 0],
    [{}, false, 1],
  ] as const) {
    const run = fakeGh();
    const out: string[] = [];
    assert.equal(await runGitHub({ ...options, ...extra }, { gh: run.gh, confirm: async () => confirmAnswer, log: (l) => out.push(l) }), expected);
    assert.equal(run.calls.filter((c) => c.args[1] === 'set').length, 0, JSON.stringify(extra));
  }
});

test('setup --github stops with exit 1 and a clear message without gh, signed out, on the template or a public repository, without a GitHub origin or without the env file', async () => {
  const publicRepo = (args: string[]): GhRunResult | undefined => (args[0] === 'repo' ? { missing: false, status: 0, stdout: '{"visibility":"PUBLIC"}', stderr: '' } : undefined);
  const cases: [Partial<typeof options>, (args: string[]) => GhRunResult | undefined, RegExp][] = [
    [{}, () => ({ missing: true }), /gh \(the GitHub CLI\) is not installed/],
    [
      {},
      (args) => (args[0] === 'auth' ? { missing: false, status: 1, stdout: '', stderr: 'You are not logged into any GitHub hosts' } : undefined),
      /not signed in to github\.com: run `gh auth login`/,
    ],
    [{ origin: 'https://gitlab.com/someone/x.git' }, () => undefined, /not a GitHub repository address/],
    [{ origin: 'git@github.com:crespocarlos/spotteros.git' }, () => undefined, /is the template's repository, not your copy/],
    [{ upstream: 'https://github.com/Someone/Their-Fit.git' }, () => undefined, /is also the git remote "upstream"/],
    [{}, publicRepo, /is public: .*or pass --allow-public/],
    [{ envFile: { path: '.env.production', text: null } }, () => undefined, /no \.env\.production/],
  ];
  for (const [extra, answers, message] of cases) {
    const { gh, calls } = fakeGh(answers);
    const out: string[] = [];
    assert.equal(await runGitHub({ ...options, ...extra, yes: true }, { gh, log: (l) => out.push(l) }), 1);
    assert.match(out.join('\n'), message);
    assert.equal(calls.filter((c) => c.args[1] === 'set').length, 0);
  }
  // --allow-public lets a public repository through.
  assert.equal(await runGitHub({ ...options, allowPublic: true, dryRun: true }, { gh: fakeGh(publicRepo).gh, log: () => undefined }), 0);
});
