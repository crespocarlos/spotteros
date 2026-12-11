import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCases } from '../evals/cases.ts';
import { generateCase, scheduleFor } from '../evals/generate.ts';
import { evaluate } from '../evals/report.ts';
import type { Plan } from '../types.ts';

const CLI = fileURLToPath(new URL('./generate.ts', import.meta.url));
/** Nothing listens on port 9 of the loopback address: any connection attempt would fail the run. */
const UNREACHABLE = 'postgres://nobody:nothing@127.0.0.1:9/none';
/** A profile on which every applicable validator passes (`coach/evals/report.md`). */
const PROFILE = 'intermediate-powerbuilding-5d-gym';

function cli(args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const { COACH_API_KEY: _k, COACH_MODEL: _m, COACH_PROVIDER: _p, COACH_BLOCK_WEEKS: _w, ...rest } = process.env;
  return new Promise((resolve) => {
    const child = spawn('node', [CLI, ...args], { env: { ...rest, SPOTTER_NO_DOTENV: '1', DATABASE_URL: UNREACHABLE } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('--fallback-only --profile plans with no database and the plan passes the eval validators', async () => {
  const run = await cli(['--fallback-only', '--profile', PROFILE]);
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout) as { mode: string; blockNumber: number; plan: Plan };
  assert.equal(out.mode, 'fallback-only');

  const c = loadCases().find((x) => x.name === PROFILE);
  assert.ok(c);
  const g = generateCase(c);
  assert.equal(out.blockNumber, c.blockNumber);
  const { verdicts } = evaluate({ ...g, plan: out.plan, ...scheduleFor(g, g.skeleton, out.plan) });
  const failed = Object.entries(verdicts).filter(([, v]) => v.applicable && !v.pass);
  assert.deepEqual(failed, []);
});

test('an unknown profile exits 1 and names every available profile', async () => {
  const run = await cli(['--fallback-only', '--profile', 'no-such-profile']);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  for (const c of loadCases()) assert.ok(run.stderr.includes(c.name), `${c.name} is listed`);
});

test('--profile never reaches a model or a person', async () => {
  for (const args of [
    ['--profile', PROFILE],
    ['--fallback-only', '--profile', PROFILE, '--user', 'someone'],
  ]) {
    const run = await cli(args);
    assert.equal(run.status, 1, args.join(' '));
    assert.equal(run.stdout, '', args.join(' '));
  }
});
