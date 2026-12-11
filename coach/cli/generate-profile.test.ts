import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCases } from '../evals/cases.ts';
import { planCase } from '../evals/generate.ts';
import type { Plan } from '../types.ts';

const CLI = fileURLToPath(new URL('./generate.ts', import.meta.url));
/** Nothing listens on port 9 of the loopback address: any connection attempt would fail the run. */
const UNREACHABLE = 'postgres://nobody:nothing@127.0.0.1:9/none';
const PROFILE = 'intermediate-powerbuilding-5d-gym';
const NAMES = loadCases().map((c) => c.name);

function cli(args: string[], extra: Record<string, string> = {}): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const { COACH_API_KEY: _k, COACH_MODEL: _m, COACH_PROVIDER: _p, COACH_BLOCK_WEEKS: _w, ...rest } = process.env;
  return new Promise((resolve) => {
    const child = spawn('node', [CLI, ...args], { env: { ...rest, SPOTTER_NO_DOTENV: '1', DATABASE_URL: UNREACHABLE, ...extra } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('--fallback-only --profile prints the plan coach:eval scores, with no database, whatever the provider and block length settings', async () => {
  const run = await cli(['--fallback-only', '--profile', PROFILE], { COACH_PROVIDER: 'not-a-provider', COACH_BLOCK_WEEKS: '6' });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout) as { mode: string; blockNumber: number; plan: Plan; warnings: unknown; unreachable: unknown };
  const c = loadCases().find((x) => x.name === PROFILE);
  assert.ok(c);
  const { generated, fallback } = planCase(c);
  assert.equal(out.mode, 'fallback-only');
  assert.equal(out.blockNumber, c.blockNumber);
  assert.deepEqual(out.plan, generated.plan);
  assert.deepEqual(out.warnings, fallback.warnings);
  assert.deepEqual(out.unreachable, fallback.unreachable);
});

test('--profile list prints every profile name and exits 0; an unknown name exits 1 and lists them', async () => {
  const list = await cli(['--profile', 'list']);
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(list.stdout.trim().split('\n'), NAMES);

  const unknown = await cli(['--fallback-only', '--profile', 'no-such-profile']);
  assert.equal(unknown.status, 1);
  assert.equal(unknown.stdout, '');
  for (const name of NAMES) assert.ok(unknown.stderr.includes(name), `${name} is listed`);
});

test('--profile never reaches a model or a person, and a flag value that is missing or another flag is refused', async () => {
  for (const args of [
    ['--profile', PROFILE],
    ['--fallback-only', '--profile', PROFILE, '--user', 'someone'],
    ['--profile', '--fallback-only'],
    ['--fallback-only', '--profile'],
  ]) {
    const run = await cli(args);
    assert.equal(run.status, 1, args.join(' '));
    assert.equal(run.stdout, '', args.join(' '));
  }
});
