#!/usr/bin/env node
/**
 * `npm run setup`: the local, mechanical part of docs/self-hosting.md for a fresh copy, then the rest as a numbered checklist.
 *
 *   npm run setup                                   # asks, shows what it will write, asks again before writing
 *   npm run setup -- --dry-run                      # asks, prints what it would write and run, writes nothing
 *   VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... DATABASE_URL=... DATABASE_URL_DIRECT=... \
 *     npm run setup -- --yes --name "Lift Club" [--short-name ...] [--accent #rrggbb] [--no-key] [--migrate] [--no-doctor]
 *
 * It writes `instance/spotter.config.json` (from the example; an existing one only with --overwrite-config) and `.env.local`
 * (`.env.production` with --env production or prod; without the flag it asks, and --yes takes local), mode 600, never over
 * an existing env file: doctor says what one lacks. With --yes the variables come from the shell under their own names, never
 * from flags, so no secret lands in the shell history or the process list; nothing typed for a password or key is echoed or printed back.
 * Without --short-name, a name over 12 characters gets a short name made from its leading words (printed before anything is written).
 *
 * It reads no env file but the one it would write, and that only for its database host. It touches a database only through
 * `npm run migrate`, and only after the printed host is confirmed (interactive) or `--migrate` is given (--yes). Then it runs
 * `npm run doctor` (read only). `--root <dir>` points it at another checkout's files, for tests; commands are then skipped unless
 * the test injects its own runner. Ctrl-C or Ctrl-D at a prompt cancels with status 130.
 *
 *   npm run setup -- --github [--dry-run] [--yes] [--overwrite] [--allow-public]
 *
 * does only the GitHub part instead: the secrets and variables the workflows read, from `.env.production` (scripts/setup-github.ts).
 * It reads that file, writes nothing on this machine, and sets on GitHub only after you confirm (or with --yes).
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface, type Interface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { deriveShortName } from '../frontend/brand-config.ts';
import { gatherOrigin } from './doctor.ts';
import { type GhRun, ghCli, runGitHub } from './setup-github.ts';
import {
  type Answers,
  type BrandAnswers,
  buildConfig,
  CONFIG_PATH,
  type Command,
  checklist,
  checkValue,
  ENV_NAMES,
  type EnvName,
  type EnvTarget,
  envPath,
  type Files,
  planSetup,
  SECRET,
} from './setup-plan.ts';
import { UPSTREAM_REMOTE } from './upstream.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const SCRIPTS: Record<Command['kind'], string> = { migrate: join(REPO_ROOT, 'db', 'migrate.ts'), doctor: join(REPO_ROOT, 'scripts', 'doctor.ts') };
/** Removed from the environment of `migrate`, so it reads the file whose host was confirmed rather than a shell value. */
const DATABASE_VARIABLES = ['DATABASE_URL', 'DATABASE_URL_DIRECT', 'DATABASE_CA', 'DATABASE_TLS', 'SPOTTER_NO_DOTENV'];
const PROMPTS: Record<EnvName, string> = {
  VITE_SUPABASE_URL: 'Supabase project URL (VITE_SUPABASE_URL, https://<ref>.supabase.co)',
  VITE_SUPABASE_ANON_KEY: 'Supabase anon or publishable key (VITE_SUPABASE_ANON_KEY; never the service role key)',
  DATABASE_URL: 'Transaction pooler URL, port 6543 (DATABASE_URL; not shown while typed)',
  DATABASE_URL_DIRECT: 'Session pooler URL, port 5432 (DATABASE_URL_DIRECT; not shown while typed)',
  VITE_SUPPORT_EMAIL: 'Support email address (VITE_SUPPORT_EMAIL; empty to set later)',
  VITE_OTP_LENGTH: "Digits of the emailed sign-in code, Supabase's Email OTP length (VITE_OTP_LENGTH)",
  COACH_API_KEY: 'Model API key (COACH_API_KEY; not shown while typed; empty for none)',
};
const ENV_FILE_CHOICES: Readonly<Record<string, EnvTarget>> = { local: 'local', production: 'production', prod: 'production' };
/** The exit status of a run stopped with Ctrl-C (128 + SIGINT). */
const CANCELLED = 130;

/** Runs one command and resolves to its exit status. */
export type Runner = (command: Command) => Promise<number>;

interface Options {
  root: string;
  yes: boolean;
  dryRun: boolean;
  name?: string;
  shortName?: string;
  accent?: string;
  overwriteConfig: boolean;
  /** Absent: asked, or local with --yes. */
  envTarget?: EnvTarget;
  noKey: boolean;
  migrate: boolean;
  doctor: boolean;
  /** Only the GitHub secrets and variables, from `.env.production`. */
  github: boolean;
  /** With --github: replace names already set. */
  overwrite: boolean;
  /** With --github: set secrets on a public repository too. */
  allowPublic: boolean;
}

/** Stops the run at a prompt (Ctrl-C or Ctrl-D), with the status of an interrupted command. */
function cancel(): never {
  process.stdout.write('\nsetup cancelled\n');
  process.exit(CANCELLED);
}

/** Output that can stop echoing while a secret is typed. */
class Echo extends Writable {
  muted = false;
  override _write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
    if (!this.muted) process.stdout.write(chunk);
    done();
  }
}

/**
 * One readline interface on the terminal. History is off, so a masked answer cannot be recalled in clear with the up arrow. Close it
 * before a child process inherits the terminal: an open interface keeps it in raw mode, where Ctrl-C never reaches the child.
 */
class Prompter {
  private readonly echo = new Echo();
  private readonly rl: Interface = createInterface({ input: process.stdin, output: this.echo, terminal: Boolean(process.stdin.isTTY), historySize: 0 });
  private closed = false;
  private pending = 0;

  constructor() {
    // Ctrl-C at a prompt: leave the terminal as it was (echo on, raw mode off) and stop with the usual status.
    this.rl.on('SIGINT', () => {
      this.close();
      cancel();
    });
    // Ctrl-D (end of input) closes the interface under a pending question, which would otherwise never settle.
    this.rl.on('close', () => {
      if (this.closed || this.pending === 0) return;
      this.echo.muted = false;
      cancel();
    });
  }

  private async question(prompt: string): Promise<string> {
    this.pending += 1;
    try {
      return await this.rl.question(prompt);
    } finally {
      this.pending -= 1;
    }
  }

  /** A choice from `choices` (case and spaces ignored), asked again until one matches. */
  async choice<T extends string>(question: string, choices: Readonly<Record<string, T>>, fallback: string): Promise<T> {
    for (;;) {
      const answer = (await this.text(question, fallback)).toLowerCase();
      const picked = choices[answer];
      if (picked !== undefined) return picked;
      console.log(`  answer one of: ${Object.keys(choices).join(', ')}`);
    }
  }

  async text(question: string, fallback = ''): Promise<string> {
    const answer = (await this.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim();
    return answer === '' ? fallback : answer;
  }

  async secret(question: string): Promise<string> {
    process.stdout.write(`${question}: `);
    this.echo.muted = true;
    try {
      return (await this.question('')).trim();
    } finally {
      this.echo.muted = false;
      process.stdout.write('\n');
    }
  }

  async yesNo(question: string, fallback: boolean): Promise<boolean> {
    const answer = (await this.question(`${question} ${fallback ? '[Y/n]' : '[y/N]'} `)).trim().toLowerCase();
    if (answer === '') return fallback;
    return answer === 'y' || answer === 'yes';
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.echo.muted = false;
    this.rl.close();
  }
}

function parseOptions(argv: string[]): Options {
  const { values } = parseArgs({
    args: argv,
    options: {
      root: { type: 'string' },
      yes: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      name: { type: 'string' },
      'short-name': { type: 'string' },
      accent: { type: 'string' },
      'overwrite-config': { type: 'boolean', default: false },
      // Not `--env-file`: Node itself takes that flag anywhere on its command line, even after the script, and loads the file it names.
      env: { type: 'string' },
      'no-key': { type: 'boolean', default: false },
      migrate: { type: 'boolean', default: false },
      'no-doctor': { type: 'boolean', default: false },
      github: { type: 'boolean', default: false },
      overwrite: { type: 'boolean', default: false },
      'allow-public': { type: 'boolean', default: false },
    },
    strict: true,
  });
  const flag = values.env;
  const target = flag === undefined ? undefined : ENV_FILE_CHOICES[flag.trim().toLowerCase()];
  if (flag !== undefined && target === undefined) throw new Error(`--env must be one of: ${Object.keys(ENV_FILE_CHOICES).join(', ')}`);
  return {
    root: resolve(values.root ?? REPO_ROOT),
    yes: values.yes,
    dryRun: values['dry-run'],
    ...(values.name !== undefined ? { name: values.name } : {}),
    ...(values['short-name'] !== undefined ? { shortName: values['short-name'] } : {}),
    ...(values.accent !== undefined ? { accent: values.accent } : {}),
    overwriteConfig: values['overwrite-config'],
    ...(target !== undefined ? { envTarget: target } : {}),
    noKey: values['no-key'] || process.env.COACH_FALLBACK_ONLY === 'true',
    migrate: values.migrate,
    doctor: !values['no-doctor'],
    github: values.github,
    overwrite: values.overwrite,
    allowPublic: values['allow-public'],
  };
}

/** `--github`: the GitHub secrets and variables from `.env.production`, the only file it reads. */
async function setupGitHub(options: Options, gh: GhRun): Promise<number> {
  // Development values must never reach the secrets the scheduled jobs and the production migration use.
  if (options.envTarget !== undefined) {
    console.error('error: --github always reads .env.production: leave out --env');
    return 1;
  }
  const path = envPath('production');
  return runGitHub(
    {
      envFile: { path, text: readIfThere(join(options.root, path)) },
      origin: gatherOrigin(options.root),
      upstream: gatherOrigin(options.root, UPSTREAM_REMOTE),
      yes: options.yes,
      dryRun: options.dryRun,
      overwrite: options.overwrite,
      allowPublic: options.allowPublic,
    },
    { gh, ...(process.stdin.isTTY ? { confirm } : {}), log: (line) => console.log(line) },
  );
}

const readIfThere = (path: string): string | null => (existsSync(path) ? readFileSync(path, 'utf8') : null);

function readFiles(root: string, target: EnvTarget): Files {
  return {
    exampleConfig: readFileSync(join(root, 'instance', 'spotter.config.example.json'), 'utf8'),
    config: readIfThere(join(root, CONFIG_PATH)),
    envExample: readFileSync(join(root, '.env.example'), 'utf8'),
    envFile: readIfThere(join(root, envPath(target))),
  };
}

/** --yes: everything from flags and the shell's variables. */
function answersFromShell(options: Options): Answers {
  const values: Partial<Record<EnvName, string>> = {};
  for (const name of ENV_NAMES) {
    const value = process.env[name];
    if (value !== undefined && value !== '') values[name] = value;
  }
  const brand: BrandAnswers | undefined =
    options.name === undefined ? undefined : { name: options.name, ...(options.shortName ? { shortName: options.shortName } : {}), ...(options.accent ? { accent: options.accent } : {}) };
  return {
    ...(brand ? { brand } : {}),
    overwriteConfig: options.overwriteConfig,
    envTarget: options.envTarget ?? 'local',
    values,
    noKey: options.noKey,
    migrate: options.migrate ? 'yes' : 'no',
    doctor: options.doctor,
  };
}

async function askBrand(ask: Prompter, options: Options, files: Files): Promise<{ brand?: BrandAnswers; overwrite: boolean }> {
  const overwrite = files.config !== null && (options.overwriteConfig || (await ask.yesNo(`${CONFIG_PATH} is already there. Replace its name (its operator facts and theme are kept)?`, false)));
  if (files.config !== null && !overwrite) return { overwrite };
  for (;;) {
    const name = await ask.text('Product name (empty to skip)', options.name ?? '');
    if (name === '') return { overwrite };
    const shortName = await ask.text('Short name for the home screen, at most 12 characters', options.shortName ?? deriveShortName(name));
    const accent = await ask.text('Accent colour (#rrggbb; empty keeps the current one)', options.accent ?? '');
    const brand: BrandAnswers = { name, shortName, ...(accent ? { accent } : {}) };
    try {
      buildConfig(brand, files);
      return { brand, overwrite };
    } catch (error) {
      console.log(`  ${(error as Error).message}`);
    }
  }
}

async function askValue(ask: Prompter, name: EnvName, required: boolean, fallback = ''): Promise<string> {
  for (;;) {
    const value = SECRET.includes(name) ? await ask.secret(PROMPTS[name]) : await ask.text(PROMPTS[name], fallback);
    if (value === '' && !required) return '';
    const problem = value === '' ? `${name} is required` : checkValue(name, value);
    if (!problem) return value;
    console.log(`  ${problem}`);
  }
}

async function answersFromPrompts(ask: Prompter, options: Options): Promise<Answers> {
  console.log('Setup writes the instance config and one env file on this machine. It changes nothing remote unless you answer yes.\n');
  const envTarget: EnvTarget = options.envTarget ?? (await ask.choice('Which env file: local (.env.local, development) or production (.env.production)', ENV_FILE_CHOICES, 'local'));
  const files = readFiles(options.root, envTarget);
  const { brand, overwrite } = await askBrand(ask, options, files);
  const values: Partial<Record<EnvName, string>> = {};
  let noKey = options.noKey;
  if (files.envFile === null) {
    console.log(`\n${envPath(envTarget)} (from the Supabase project's Connect dialog and Project Settings):`);
    for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'DATABASE_URL', 'DATABASE_URL_DIRECT'] as const) values[name] = await askValue(ask, name, true);
    const email = await askValue(ask, 'VITE_SUPPORT_EMAIL', false);
    if (email) values.VITE_SUPPORT_EMAIL = email;
    values.VITE_OTP_LENGTH = await askValue(ask, 'VITE_OTP_LENGTH', true, '6');
    if (!noKey) {
      const key = await askValue(ask, 'COACH_API_KEY', false);
      if (key) values.COACH_API_KEY = key;
      else noKey = await ask.yesNo('No key: plan every block without a model (COACH_FALLBACK_ONLY=true)?', true);
    }
  }
  return { ...(brand ? { brand } : {}), overwriteConfig: overwrite, envTarget, values, noKey, migrate: options.migrate ? 'yes' : 'ask', doctor: options.doctor };
}

/** Runs migrate or doctor in this checkout with the terminal inherited; resolves to the exit status. */
function spawnCommand(command: Command): Promise<number> {
  const env = { ...process.env };
  if (command.kind === 'migrate') for (const name of DATABASE_VARIABLES) delete env[name];
  return new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPTS[command.kind], ...command.args], { cwd: REPO_ROOT, env, stdio: 'inherit' });
    child.on('error', () => done(1));
    child.on('close', (code) => done(code ?? 1));
  });
}

/**
 * The whole run; resolves to the exit status. `run` is injected by tests: with one, `--root` keeps the commands, since the runner
 * never reaches this checkout's database or env files.
 */
export async function main(argv: string[] = process.argv.slice(2), run: Runner = spawnCommand, gh: GhRun = ghCli): Promise<number> {
  const options = parseOptions(argv);
  if (options.github) return setupGitHub(options, gh);
  if (!options.yes && !process.stdin.isTTY) {
    console.error('setup: no terminal to ask in. Pass --yes, with the values as flags and shell variables (see the top of scripts/setup.ts).');
    return 2;
  }
  const ask = options.yes ? undefined : new Prompter();
  try {
    const answers = ask ? await answersFromPrompts(ask, options) : answersFromShell(options);
    const plan = planSetup(answers, readFiles(options.root, answers.envTarget));
    if (!plan.ok) {
      for (const error of plan.errors) console.error(`error: ${error}`);
      return 1;
    }
    let migrated = false;
    let failed = false;
    console.log('');
    for (const note of plan.notes) console.log(note);
    for (const write of plan.writes) console.log(`${options.dryRun ? 'would write' : 'write'} ${write.preview}`);
    const commands = options.root === REPO_ROOT || run !== spawnCommand ? plan.commands : [];
    if (commands.length < plan.commands.length) console.log('commands: skipped, --root is not this checkout');
    if (options.dryRun) {
      for (const command of commands) console.log(`would run: ${command.label}${command.confirm ? ' (after asking)' : ''}`);
    } else {
      if (ask && plan.writes.length > 0 && !(await ask.yesNo('Write these files?', true))) {
        console.log('Nothing written.');
        return 1;
      }
      for (const write of plan.writes) {
        writeFileSync(join(options.root, write.path), write.content, { mode: write.mode, flag: write.overwrite ? 'w' : 'wx' });
        console.log(`wrote ${write.path}`);
      }
      // The children inherit the terminal: no interface may hold it in raw mode while they run.
      ask?.close();
      for (const command of commands) {
        if (command.confirm && !(ask && (await confirm(command.confirm)))) {
          console.log(`skipped: ${command.label}`);
          continue;
        }
        console.log(`\n$ ${command.label}`);
        const code = await run(command);
        if (code === 0) {
          if (command.kind === 'migrate') migrated = true;
        } else {
          console.log(`${command.kind}: exit ${code}`);
          failed = true;
        }
      }
    }
    console.log('\nStill to do, by hand (docs/self-hosting.md, Steps):');
    for (const item of checklist(answers, { ...plan.state, migrated })) console.log(`  ${item}`);
    return failed ? 1 : 0;
  } finally {
    ask?.close();
  }
}

/** One question on a fresh interface, closed before the answer is acted on. */
async function confirm(question: string): Promise<boolean> {
  const ask = new Prompter();
  try {
    return await ask.yesNo(question, false);
  } finally {
    ask.close();
  }
}

if (import.meta.main) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(`setup: ${(error as Error).message}`);
      process.exitCode = 1;
    },
  );
}
