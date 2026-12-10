import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadLocalEnv } from './load-env.ts';

const withFile = (text: string): string => {
  const file = join(mkdtempSync(join(tmpdir(), 'env-')), '.env');
  writeFileSync(file, text);
  return file;
};

test('loads a variable the file defines, never overrides one that is already set (even empty), and a missing file is fine', (t) => {
  const saved = { ...process.env };
  t.after(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });
  delete process.env.SPOTTER_NO_DOTENV;
  delete process.env.LOAD_ENV_NEW;
  process.env.LOAD_ENV_SET = 'from-shell';
  process.env.LOAD_ENV_EMPTY = '';
  const file = withFile('LOAD_ENV_NEW=from-file\nLOAD_ENV_SET=from-file\nLOAD_ENV_EMPTY=from-file\n');
  assert.equal(loadLocalEnv(file), true);
  assert.equal(process.env.LOAD_ENV_NEW, 'from-file');
  assert.equal(process.env.LOAD_ENV_SET, 'from-shell');
  assert.equal(process.env.LOAD_ENV_EMPTY, '');
  assert.equal(loadLocalEnv(join(tmpdir(), 'no-such-dir', '.env')), false);
});

test('the old switch name stops the command instead of reading the file', (t) => {
  const saved = { old: process.env.CEBOLA_NO_DOTENV, now: process.env.SPOTTER_NO_DOTENV };
  t.after(() => {
    delete process.env.CEBOLA_NO_DOTENV;
    delete process.env.LOAD_ENV_OLD_NAME;
    if (saved.old !== undefined) process.env.CEBOLA_NO_DOTENV = saved.old;
    if (saved.now !== undefined) process.env.SPOTTER_NO_DOTENV = saved.now;
  });
  delete process.env.SPOTTER_NO_DOTENV;
  process.env.CEBOLA_NO_DOTENV = '1';
  assert.throws(() => loadLocalEnv(withFile('LOAD_ENV_OLD_NAME=x\n')), /SPOTTER_NO_DOTENV/);
  assert.equal(process.env.LOAD_ENV_OLD_NAME, undefined);
});

test('SPOTTER_NO_DOTENV=1 skips the file', (t) => {
  const saved = process.env.SPOTTER_NO_DOTENV;
  t.after(() => {
    delete process.env.LOAD_ENV_SKIPPED;
    if (saved === undefined) delete process.env.SPOTTER_NO_DOTENV;
    else process.env.SPOTTER_NO_DOTENV = saved;
  });
  process.env.SPOTTER_NO_DOTENV = '1';
  assert.equal(loadLocalEnv(withFile('LOAD_ENV_SKIPPED=x\n')), false);
  assert.equal(process.env.LOAD_ENV_SKIPPED, undefined);
});
