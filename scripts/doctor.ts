#!/usr/bin/env node
/**
 * Checks that this checkout is set up to build and run, and says what is missing. Read only: it prints names of
 * variables, never their values, and changes nothing.
 *
 *   npm run doctor                 # exits 1 only for a failure; warnings are advice
 *   npm run doctor -- --strict     # warnings fail too
 *
 * Like the other command-line tools it reads the repository's `.env.local`, or `.env.production` with `--prod`
 * (`SPOTTER_NO_DOTENV=1` skips both), and stops when a plain `.env` is still there.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { blockWeeks, MAX_BLOCK_WEEKS, MIN_BLOCK_WEEKS } from '../coach/config.ts';
import { loadBrand, loadOperator } from '../frontend/brand-config.ts';
import { DEFAULT_OPERATOR, type Operator } from '../frontend/src/operatorFacts.ts';
import { loadLocalEnv } from '../lib/env/load-env.ts';
import { type IconSource, iconSource } from './icons.ts';
import { UPSTREAM_REMOTE } from './upstream.ts';

export type Level = 'ok' | 'warn' | 'fail';
export interface Check {
  level: Level;
  name: string;
  detail: string;
}

export interface DoctorInput {
  nodeVersion: string;
  env: Record<string, string | undefined>;
  /** The brand, the operator facts the privacy notice states and where they came from, or the message of the error that stopped loading them. */
  instance: { brand: string; operator: Operator; source: 'own file' | 'template example'; icons: IconSource } | { error: string };
  /** The git remotes, or null when this is not a git checkout. */
  remotes: string[] | null;
}

const MIN_NODE_MAJOR = 22;
const MIN_NODE_MINOR = 18;

/** Variables the app build needs, and variables only the coach and the operator tools need. */
const BUILD_ENV: [string, string][] = [
  ['VITE_SUPABASE_URL', 'the app cannot reach your Supabase project'],
  ['VITE_SUPABASE_ANON_KEY', 'the app cannot reach your Supabase project'],
  ['VITE_SUPPORT_EMAIL', 'launch-blocking: the support links and the crash screen lose their contact'],
];
const OPERATOR_ENV: [string, string][] = [['DATABASE_URL', 'the coach and the admin tools cannot reach the database']];

/** The checks for one checkout. Pure, so a test can run it. */
export function diagnose(input: DoctorInput): Check[] {
  const checks: Check[] = [];
  const [major = 0, minor = 0] = input.nodeVersion.split('.').map(Number);
  const nodeOk = major > MIN_NODE_MAJOR || (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR);
  checks.push({
    level: nodeOk ? 'ok' : 'fail',
    name: 'node',
    detail: nodeOk ? `Node ${input.nodeVersion}` : `Node ${input.nodeVersion} is too old: this project needs ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR} or newer (.nvmrc)`,
  });

  if ('error' in input.instance) {
    checks.push({ level: 'fail', name: 'instance config', detail: input.instance.error });
  } else {
    checks.push({ level: 'ok', name: 'instance config', detail: `brand "${input.instance.brand}" from the ${input.instance.source}` });
    // A deployment with its own config and no logo of its own gets the template's example icons: advice, the build still works.
    const exampleIcons = input.instance.source === 'own file' && input.instance.icons === 'example';
    checks.push({
      level: exampleIcons ? 'warn' : 'ok',
      name: 'icons',
      detail: exampleIcons
        ? "rendered from the template's example logo: add instance/logo.svg, or a ready-made set in instance/icons/ (instance/README.md)"
        : { prebuilt: 'the ready-made set in instance/icons/', logo: 'rendered from instance/logo.svg', example: "rendered from the template's example logo" }[input.instance.icons],
    });
    const { model, hosting, database, mailProvider, backups } = input.instance.operator;
    checks.push({
      level: 'ok',
      name: 'operator',
      detail: `the privacy notice names: model ${model.company}${model.product ? ` (${model.product})` : ''}, hosting ${hosting}, database ${database}, sign-in email by ${mailProvider || database}, ${backups.enabled ? `own backup kept ${backups.retentionDays} days` : 'no own backup'}`,
    });
    // The notice must name the company that receives people's answers. Only a variable set here is seen: one set
    // as a GitHub repository variable alone is not.
    const provider = (input.env.COACH_PROVIDER ?? '').trim();
    if (provider !== '' && provider !== 'anthropic' && model.company === DEFAULT_OPERATOR.model.company) {
      checks.push({
        level: 'fail',
        name: 'operator.model.company',
        detail: `COACH_PROVIDER is not anthropic, but the privacy notice still says ${model.company} runs the model: set operator.model.company (and operator.model.product) in instance/spotter.config.json (instance/README.md)`,
      });
    }
  }

  for (const [name, consequence] of BUILD_ENV) {
    const set = (input.env[name] ?? '').trim() !== '';
    checks.push({ level: set ? 'ok' : 'warn', name, detail: set ? 'set' : `not set: ${consequence}` });
  }
  for (const [name, consequence] of OPERATOR_ENV) {
    const set = (input.env[name] ?? '').trim() !== '';
    checks.push({ level: set ? 'ok' : 'warn', name, detail: set ? 'set' : `not set: ${consequence}` });
  }
  // The model key is one name for every provider.
  const provider = (input.env.COACH_PROVIDER ?? '').trim();
  const other = provider === 'openai-compatible';
  if (provider !== '' && provider !== 'anthropic' && !other) {
    checks.push({ level: 'warn', name: 'COACH_PROVIDER', detail: 'must be anthropic or openai-compatible; every coach command stops on any other value (docs/coach.md)' });
  }
  const hasKey = (input.env.COACH_API_KEY ?? '').trim() !== '';
  checks.push({
    level: hasKey ? 'ok' : 'warn',
    name: 'COACH_API_KEY',
    detail: hasKey ? 'set' : 'not set: you bring your own key. Without it only a manual `coach:run --fallback-only` works; the scheduled run needs it (docs/self-hosting.md)',
  });
  if (other) {
    for (const name of ['COACH_BASE_URL', 'COACH_MODEL']) {
      const set = (input.env[name] ?? '').trim() !== '';
      checks.push({ level: set ? 'ok' : 'warn', name, detail: set ? 'set' : 'not set: COACH_PROVIDER=openai-compatible needs it (docs/coach.md)' });
    }
  }

  // Optional: only a value that is set can be wrong. The check never prints it, like every other one.
  if ((input.env.COACH_BLOCK_WEEKS ?? '').trim() !== '') {
    try {
      blockWeeks(input.env.COACH_BLOCK_WEEKS);
      checks.push({ level: 'ok', name: 'COACH_BLOCK_WEEKS', detail: 'set' });
    } catch {
      checks.push({
        level: 'warn',
        name: 'COACH_BLOCK_WEEKS',
        detail: `must be a whole number from ${MIN_BLOCK_WEEKS} to ${MAX_BLOCK_WEEKS}; every coach run that builds a block stops on any other value (docs/coach.md)`,
      });
    }
  }

  if (input.remotes !== null) {
    const linked = input.remotes.includes(UPSTREAM_REMOTE);
    checks.push({
      level: linked ? 'ok' : 'warn',
      name: 'template remote',
      detail: linked ? `"${UPSTREAM_REMOTE}" is set` : `no "${UPSTREAM_REMOTE}" remote: run npm run upstream:link to be able to take template updates`,
    });
  }
  return checks;
}

function gatherInstance(): DoctorInput['instance'] {
  const dir = new URL('../instance/', import.meta.url);
  try {
    const brand = loadBrand(dir);
    return { brand: brand.name, operator: loadOperator(dir).facts, source: existsSync(new URL('spotter.config.json', dir)) ? 'own file' : 'template example', icons: iconSource(dir) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

function gatherRemotes(): string[] | null {
  try {
    return execFileSync('git', ['remote'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n')
      .filter((r) => r !== '');
  } catch {
    return null;
  }
}

function main(): void {
  loadLocalEnv();
  const strict = process.argv.includes('--strict');
  const checks = diagnose({ nodeVersion: process.versions.node, env: process.env, instance: gatherInstance(), remotes: gatherRemotes() });
  const mark: Record<Level, string> = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' };
  for (const check of checks) console.log(`${mark[check.level]}  ${check.name}: ${check.detail}`);
  const failed = checks.filter((c) => c.level === 'fail').length;
  const warned = checks.filter((c) => c.level === 'warn').length;
  console.log(`${failed} failure${failed === 1 ? '' : 's'}, ${warned} warning${warned === 1 ? '' : 's'}`);
  if (failed > 0 || (strict && warned > 0)) process.exit(1);
}

if (import.meta.main) main();
