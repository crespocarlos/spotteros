import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { main } from './setup.ts';
import { type Answers, checklist, type Files, type PlanResult, planSetup } from './setup-plan.ts';

const ROOT = join(import.meta.dirname, '..');
const PASSWORD = 'pw-Very#Secret';
// A `#` starts a comment in an unquoted env value: the key must come back whole.
const KEY = 'sk-ant-model#key-123';
const VALUES = {
  VITE_SUPABASE_URL: 'https://abcdefgh.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'sb_publishable_abc',
  DATABASE_URL: `postgresql://postgres.abcdefgh:${encodeURIComponent(PASSWORD)}@aws-0-eu.pooler.supabase.com:6543/postgres`,
  DATABASE_URL_DIRECT: `postgresql://postgres.abcdefgh:${encodeURIComponent(PASSWORD)}@aws-0-eu.pooler.supabase.com:5432/postgres`,
};
const FILES: Files = {
  exampleConfig: readFileSync(join(ROOT, 'instance', 'spotter.config.example.json'), 'utf8'),
  config: null,
  envExample: readFileSync(join(ROOT, '.env.example'), 'utf8'),
  envFile: null,
};
const BASE: Answers = { brand: { name: 'Lift Club' }, overwriteConfig: false, envTarget: 'local', values: { ...VALUES, COACH_API_KEY: KEY }, noKey: false, migrate: 'ask', doctor: true };

/** The checklist the CLI prints after the commands, given whether migrate ran and exited 0. */
const steps = (plan: PlanResult, answers: Answers, migrated = false): string[] => (plan.ok ? checklist(answers, { ...plan.state, migrated }) : []);
/** Everything the CLI may print about a plan. */
const printable = (plan: PlanResult, answers: Answers = BASE): string =>
  (plan.ok ? [...plan.notes, ...plan.writes.map((w) => w.preview), ...plan.commands.map((c) => `${c.label} ${c.confirm ?? ''}`), ...steps(plan, answers, true)] : plan.errors).join('\n');
const envOf = (plan: PlanResult): Record<string, string | undefined> => {
  assert.ok(plan.ok, printable(plan));
  const write = plan.writes.find((w) => w.path.startsWith('.env'));
  assert.ok(write, 'an env file is written');
  return parseEnv(write.content);
};

test('a fresh copy: the config from the example and .env.local with every value, read back unchanged', () => {
  const plan = planSetup(BASE, FILES);
  assert.ok(plan.ok, printable(plan));
  assert.deepEqual(
    plan.writes.map((w) => [w.path, w.mode.toString(8), w.overwrite]),
    [
      ['instance/spotter.config.json', '644', false],
      ['.env.local', '600', false],
    ],
  );
  const config = JSON.parse(plan.writes[0]?.content ?? '') as { brand: unknown; operator: unknown };
  assert.deepEqual(config.brand, { name: 'Lift Club', shortName: 'Lift Club' });
  assert.ok(config.operator, 'the example operator facts are kept');
  const env = envOf(plan);
  for (const [name, value] of Object.entries(VALUES)) assert.equal(env[name], value, name);
  assert.equal(env.COACH_API_KEY, KEY);
  assert.equal(env.VITE_SUPPORT_EMAIL, undefined, 'the placeholder address of the example is not kept');
  assert.equal(env.COACH_FALLBACK_ONLY, undefined);
  assert.deepEqual(
    plan.commands.map((c) => [c.kind, c.args.join(' '), Boolean(c.confirm)]),
    [
      ['migrate', '--yes', true],
      ['doctor', '', false],
    ],
  );
  assert.match(plan.commands[0]?.confirm ?? '', /aws-0-eu\.pooler\.supabase\.com:5432\/postgres/);
});

test('secrets never appear in anything printed, in any outcome', () => {
  const bad = planSetup({ ...BASE, values: { ...VALUES, DATABASE_URL: `mysql://u:${PASSWORD}@h/db`, COACH_API_KEY: `${KEY} x` } }, FILES);
  const kept = planSetup(BASE, { ...FILES, envFile: `DATABASE_URL_DIRECT=${VALUES.DATABASE_URL_DIRECT}\nCOACH_API_KEY=${KEY}\n` });
  const production: Answers = { ...BASE, envTarget: 'production' };
  const outcomes: [PlanResult, Answers][] = [
    [planSetup(BASE, FILES), BASE],
    [planSetup(production, FILES), production],
    [bad, BASE],
    [kept, BASE],
  ];
  for (const [plan, answers] of outcomes) {
    const out = printable(plan, answers);
    for (const secret of [PASSWORD, encodeURIComponent(PASSWORD), KEY]) assert.ok(!out.includes(secret), `printed a secret: ${out}`);
  }
  assert.equal(bad.ok, false);
});

test('plans refuse, keep or adapt', async (t) => {
  const cases: { name: string; answers?: Partial<Answers>; files?: Partial<Files>; check: (plan: PlanResult, answers: Answers) => void }[] = [
    {
      name: 'an existing env file is kept, and migrate reads its host',
      files: { envFile: 'VITE_SUPABASE_URL=https://x.supabase.co\nDATABASE_URL=postgresql://u:p@localhost/db\n' },
      check: (plan) => {
        assert.ok(plan.ok);
        assert.ok(!plan.writes.some((w) => w.path === '.env.local'));
        assert.match(plan.commands[0]?.confirm ?? '', /localhost\/db/);
      },
    },
    {
      name: 'with doctor skipped, one line says to run it (doctor alone judges which names are missing)',
      answers: { doctor: false, envTarget: 'production' },
      check: (plan) => {
        assert.ok(plan.ok);
        assert.ok(!plan.commands.some((c) => c.kind === 'doctor'));
        assert.match(plan.notes.join('\n'), /run `npm run doctor -- --prod`/);
      },
    },
    {
      name: 'an existing config is kept unless replacing is asked',
      files: { config: '{"brand":{"name":"Mine","shortName":"Mine"}}' },
      check: (plan) => {
        assert.ok(plan.ok);
        assert.ok(!plan.writes.some((w) => w.path.startsWith('instance/')));
      },
    },
    {
      name: 'replacing a config keeps its operator and theme',
      answers: { overwriteConfig: true },
      files: { config: '{"brand":{"name":"Mine","shortName":"Mine"},"theme":{"mode":"light"},"operator":{"hosting":"Fly"}}' },
      check: (plan) => {
        assert.ok(plan.ok);
        const config = JSON.parse(plan.writes[0]?.content ?? '') as Record<string, unknown>;
        assert.deepEqual([plan.writes[0]?.overwrite, config.theme, config.operator], [true, { mode: 'light' }, { hosting: 'Fly' }]);
      },
    },
    {
      name: 'no-key mode writes COACH_FALLBACK_ONLY and says so in step 8',
      answers: { noKey: true, values: VALUES },
      check: (plan, answers) => {
        assert.equal(envOf(plan).COACH_FALLBACK_ONLY, 'true');
        assert.ok(steps(plan, answers).some((item) => item.startsWith('8. No model key')));
      },
    },
    { name: 'a key and no-key mode together are refused', answers: { noKey: true }, check: (plan) => assert.ok(!plan.ok && /not both/.test(plan.errors.join())) },
    {
      name: 'a missing required value is refused by name',
      answers: { values: { ...VALUES, DATABASE_URL_DIRECT: '' } },
      check: (plan) => assert.ok(!plan.ok && plan.errors.includes('DATABASE_URL_DIRECT is required')),
    },
    {
      name: 'a brand name parseBrand refuses is refused with its message',
      answers: { brand: { name: 'A <b> Club' } },
      check: (plan) => assert.ok(!plan.ok && /brand\.name must not contain/.test(plan.errors.join())),
    },
    {
      name: 'a name too long for the short name, with none given: one is derived, written and shown',
      answers: { brand: { name: 'The Long Lifting Club' } },
      check: (plan) => {
        assert.ok(plan.ok, printable(plan));
        const config = JSON.parse(plan.writes[0]?.content ?? '') as { brand: unknown };
        assert.deepEqual(config.brand, { name: 'The Long Lifting Club', shortName: 'The Long' });
        assert.match(plan.notes.join('\n'), /brand\.shortName: "The Long"/);
      },
    },
    {
      name: 'a short name given over 12 characters is still refused',
      answers: { brand: { name: 'The Long Lifting Club', shortName: 'Long Lifting Club' } },
      check: (plan) => assert.ok(!plan.ok && /brand\.shortName is longer than 12/.test(plan.errors.join())),
    },
    {
      name: 'an accent below the contrast rules is written as given, with the build warning and the nearest passing colour; one that is not a colour is refused',
      answers: { brand: { name: 'Lift', accent: '#111111' } },
      check: (plan, answers) => {
        assert.ok(plan.ok);
        assert.equal((JSON.parse(plan.writes[0]?.content ?? '') as { theme: { accent: string } }).theme.accent, '#111111');
        assert.match(plan.notes.join('\n'), /theme\.accent .*nearest passing theme\.accent is #[0-9a-f]{6}.*the build warns/);
        const refused = planSetup({ ...answers, brand: { name: 'Lift', accent: '#11111' } }, FILES);
        assert.ok(!refused.ok && /theme\.accent must be a colour/.test(refused.errors.join()));
      },
    },
    {
      name: 'a service role key is refused as the anon key',
      answers: { values: { ...VALUES, VITE_SUPABASE_ANON_KEY: `x.${Buffer.from('{"role":"service_role"}').toString('base64url')}.y` } },
      check: (plan) => assert.ok(!plan.ok && /service role/.test(plan.errors.join())),
    },
    {
      name: 'production writes .env.production and drops step 3, and step 4 only once migrate succeeded',
      answers: { envTarget: 'production', migrate: 'yes' },
      check: (plan, answers) => {
        assert.ok(plan.ok);
        assert.ok(plan.writes.some((w) => w.path === '.env.production'));
        assert.deepEqual(plan.commands[0]?.args, ['--prod', '--yes']);
        assert.equal(plan.commands[0]?.confirm, undefined, '--migrate already said yes');
        const numbers = (migrated: boolean) => steps(plan, answers, migrated).map((item) => /^(\d+)\./.exec(item)?.[1] ?? 'soon after');
        assert.deepEqual(numbers(true), ['1', '2', '5', '6', '7', '8', '9', '10', '11', '12', 'soon after']);
        assert.deepEqual(numbers(false), ['1', '2', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'soon after'], 'a migrate that failed keeps step 4');
      },
    },
    {
      name: 'production with the migrate offered but not run (declined, or a dry run) keeps step 4',
      answers: { envTarget: 'production', migrate: 'ask' },
      check: (plan, answers) => {
        assert.ok(plan.ok && plan.commands[0]?.confirm, 'the host is asked about first');
        assert.ok(steps(plan, answers, false).some((item) => item.startsWith('4. Migrate production')));
      },
    },
    {
      name: 'a migrated local database does not count as production migrated',
      check: (plan, answers) => assert.ok(steps(plan, answers, true).some((item) => item.startsWith('4. Migrate production'))),
    },
    {
      name: 'no name and no config: nothing written there, step 2 stays on the list',
      answers: { brand: undefined, migrate: 'no', doctor: false },
      check: (plan, answers) => {
        assert.ok(plan.ok);
        assert.deepEqual(plan.commands, []);
        assert.match(steps(plan, answers)[1] ?? '', /^2\. Name it/);
      },
    },
  ];
  for (const c of cases) {
    const answers: Answers = { ...BASE, ...c.answers };
    await t.test(c.name, () => c.check(planSetup(answers, { ...FILES, ...c.files }), answers));
  }
});

test('every checklist line ends with a link to a heading that exists, in every variant', () => {
  /** GitHub's heading anchors: lower case, punctuation dropped, spaces to hyphens. */
  const anchors = (doc: string): Set<string> =>
    new Set(
      [...readFileSync(join(ROOT, doc), 'utf8').matchAll(/^#{1,6} (.+)$/gm)].map((m) =>
        (m[1] ?? '')
          .toLowerCase()
          .replace(/[^\p{L}\p{N} _-]/gu, '')
          .replace(/ /g, '-'),
      ),
    );
  const variants: Answers[] = [BASE, { ...BASE, noKey: true, values: VALUES }, { ...BASE, values: VALUES }, { ...BASE, envTarget: 'production', brand: undefined }];
  for (const answers of variants) {
    for (const item of steps(planSetup(answers, FILES), answers)) {
      const link = / See (\S+)#(\S+)$/.exec(item);
      assert.ok(link, `no doc link at the end: ${item}`);
      const [, doc = '', anchor = ''] = link;
      assert.ok(anchors(doc).has(anchor), `${doc} has no heading #${anchor}`);
    }
  }
});

/** A temp checkout holding only the two example files setup reads. */
function tempCheckout(): string {
  const dir = mkdtempSync(join(tmpdir(), 'spotter-setup-'));
  mkdirSync(join(dir, 'instance'));
  copyFileSync(join(ROOT, 'instance', 'spotter.config.example.json'), join(dir, 'instance', 'spotter.config.example.json'));
  copyFileSync(join(ROOT, '.env.example'), join(dir, '.env.example'));
  return dir;
}

test('the command loop: a failed migrate fails the run and keeps step 4, a good one drops it', async (t) => {
  const cases = [
    { name: 'migrate exits 1', migrate: 1, status: 1, step4: true },
    { name: 'migrate exits 0', migrate: 0, status: 0, step4: false },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const dir = tempCheckout();
      const saved = { ...process.env };
      Object.assign(process.env, VALUES, { COACH_API_KEY: KEY });
      const log = t.mock.method(console, 'log', () => {});
      try {
        const ran: string[] = [];
        const status = await main(['--root', dir, '--yes', '--env', 'prod', '--migrate'], async (command) => {
          ran.push(`${command.kind} ${command.args.join(' ')}`);
          return command.kind === 'migrate' ? c.migrate : 0;
        });
        const out = log.mock.calls.map((call) => call.arguments.join(' ')).join('\n');
        assert.deepEqual(ran, ['migrate --prod --yes', 'doctor --prod']);
        assert.equal(status, c.status, out);
        assert.equal(/^ {2}4\. Migrate production/m.test(out), c.step4, out);
      } finally {
        log.mock.restore();
        for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
        Object.assign(process.env, saved);
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

test('the CLI with --yes writes into a temp checkout, never over an env file, and prints no secret', async () => {
  const dir = tempCheckout();
  try {
    const cli = (args: string[]) =>
      new Promise<{ status: number | null; out: string }>((resolve) => {
        const child = spawn(process.execPath, [join(ROOT, 'scripts', 'setup.ts'), '--root', dir, '--yes', ...args], {
          env: { PATH: process.env.PATH ?? '', ...VALUES, COACH_API_KEY: KEY },
        });
        let out = '';
        child.stdout.on('data', (c: Buffer) => (out += c));
        child.stderr.on('data', (c: Buffer) => (out += c));
        child.on('close', (status) => resolve({ status, out }));
      });

    const dry = await cli(['--dry-run', '--name', 'Lift Club']);
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /would write \.env\.local/);
    assert.ok(!existsSync(join(dir, '.env.local')) && !existsSync(join(dir, 'instance', 'spotter.config.json')), 'a dry run writes nothing');
    // Through a real `node` process: Node itself would take a flag named `--env-file`, even after the script, and stop.
    const prod = await cli(['--dry-run', '--env', 'Prod']);
    assert.equal(prod.status, 0, prod.out);
    assert.match(prod.out, /would write \.env\.production/);

    const first = await cli(['--name', 'Lift Club']);
    assert.equal(first.status, 0, first.out);
    assert.equal(statSync(join(dir, '.env.local')).mode & 0o777, 0o600);
    assert.equal(parseEnv(readFileSync(join(dir, '.env.local'), 'utf8')).DATABASE_URL, VALUES.DATABASE_URL);
    assert.match(first.out, /commands: skipped/);

    writeFileSync(join(dir, '.env.local'), 'VITE_SUPABASE_URL=https://kept.supabase.co\n');
    const again = await cli(['--name', 'Other']);
    assert.equal(again.status, 0, again.out);
    assert.equal(readFileSync(join(dir, '.env.local'), 'utf8'), 'VITE_SUPABASE_URL=https://kept.supabase.co\n');
    assert.match(again.out, /\.env\.local: kept/);
    assert.match(readFileSync(join(dir, 'instance', 'spotter.config.json'), 'utf8'), /Lift Club/, 'the config is not replaced without --overwrite-config');

    for (const out of [dry.out, prod.out, first.out, again.out]) for (const secret of [PASSWORD, encodeURIComponent(PASSWORD), KEY]) assert.ok(!out.includes(secret), out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
