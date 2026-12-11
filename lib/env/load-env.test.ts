import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadLocalEnv } from './load-env.ts';

/** A directory holding the given env files. */
const withFiles = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'env-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

const quiet = { log: () => {} };

/** Run with a clean copy of process.env, restored after the test. */
const isolateEnv = (t: test.TestContext): void => {
  const saved = { ...process.env };
  t.after(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });
  delete process.env.SPOTTER_NO_DOTENV;
  delete process.env.CEBOLA_NO_DOTENV;
};

test('reads .env.local by default, never overrides a variable already set (even empty), and a missing file is fine', (t) => {
  isolateEnv(t);
  delete process.env.LOAD_ENV_NEW;
  process.env.LOAD_ENV_SET = 'from-shell';
  process.env.LOAD_ENV_EMPTY = '';
  const dir = withFiles({ '.env.local': 'LOAD_ENV_NEW=local\nLOAD_ENV_SET=local\nLOAD_ENV_EMPTY=local\n', '.env.production': 'LOAD_ENV_NEW=production\n' });
  const argv = ['node', 'cli.ts', '--user', 'x'];
  assert.equal(loadLocalEnv({ argv, dir, ...quiet }), '.env.local');
  assert.equal(process.env.LOAD_ENV_NEW, 'local');
  assert.equal(process.env.LOAD_ENV_SET, 'from-shell');
  assert.equal(process.env.LOAD_ENV_EMPTY, '');
  assert.deepEqual(argv, ['node', 'cli.ts', '--user', 'x']);
  assert.equal(loadLocalEnv({ argv: [], dir: join(tmpdir(), 'no-such-dir'), ...quiet }), null);
});

test('--prod reads .env.production instead, and is removed from the arguments the command parses', (t) => {
  isolateEnv(t);
  delete process.env.LOAD_ENV_WHICH;
  const dir = withFiles({ '.env.local': 'LOAD_ENV_WHICH=local\n', '.env.production': 'LOAD_ENV_WHICH=production\n' });
  const argv = ['node', 'cli.ts', '--prod', '--user', 'x'];
  const lines: string[] = [];
  assert.equal(loadLocalEnv({ argv, dir, log: (l) => lines.push(l) }), '.env.production');
  assert.equal(process.env.LOAD_ENV_WHICH, 'production');
  assert.deepEqual(argv, ['node', 'cli.ts', '--user', 'x']);
  assert.equal(lines.length, 1);
  assert.ok(lines[0]?.includes('.env.production') && !lines[0].includes('LOAD_ENV_WHICH'), 'one line naming the file, never a variable');
});

test('--prod without a .env.production stops the command instead of running on the shell alone', (t) => {
  isolateEnv(t);
  assert.throws(() => loadLocalEnv({ argv: ['--prod'], dir: withFiles({ '.env.local': 'LOAD_ENV_UNUSED=1\n' }), ...quiet }), /\.env\.production/);
  assert.equal(process.env.LOAD_ENV_UNUSED, undefined);
});

test('a plain .env stops the command before any file is read', (t) => {
  isolateEnv(t);
  delete process.env.LOAD_ENV_OLD_FILE;
  const dir = withFiles({ '.env': 'LOAD_ENV_OLD_FILE=x\n', '.env.local': 'LOAD_ENV_OLD_FILE=local\n' });
  assert.throws(() => loadLocalEnv({ argv: [], dir, ...quiet }), /\.env\.production/);
  assert.throws(() => loadLocalEnv({ argv: ['--prod'], dir, ...quiet }), /\.env\.production/);
  assert.equal(process.env.LOAD_ENV_OLD_FILE, undefined);
});

test('the old switch name stops the command instead of reading the file', (t) => {
  isolateEnv(t);
  delete process.env.LOAD_ENV_OLD_NAME;
  process.env.CEBOLA_NO_DOTENV = '1';
  assert.throws(() => loadLocalEnv({ argv: [], dir: withFiles({ '.env.local': 'LOAD_ENV_OLD_NAME=x\n' }), ...quiet }), /SPOTTER_NO_DOTENV/);
  assert.equal(process.env.LOAD_ENV_OLD_NAME, undefined);
});

test('SPOTTER_NO_DOTENV=1 skips every file and still removes --prod', (t) => {
  isolateEnv(t);
  delete process.env.LOAD_ENV_SKIPPED;
  process.env.SPOTTER_NO_DOTENV = '1';
  const argv = ['--prod'];
  assert.equal(loadLocalEnv({ argv, dir: withFiles({ '.env': 'LOAD_ENV_SKIPPED=x\n', '.env.production': 'LOAD_ENV_SKIPPED=x\n' }), ...quiet }), null);
  assert.equal(process.env.LOAD_ENV_SKIPPED, undefined);
  assert.deepEqual(argv, []);
});
