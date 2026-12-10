import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suiteGlobs, suitesMissingFromTestNode } from './check-suites.ts';

test('suiteGlobs reads every quoted glob after node --test', () => {
  const globs = suiteGlobs({ 'test:a': 'node --test "a/*.test.ts" "b/*.test.ts"', 'test:ui': 'vitest run', build: 'node --test "x"' });
  assert.deepEqual([...globs], [['test:a', ['a/*.test.ts', 'b/*.test.ts']]]);
});

test('a node --test script that test:node does not run is reported', () => {
  const scripts = {
    'test:node': 'npm run test:db && npm run test:lib',
    'test:db': 'node --test "db/*.test.ts"',
    'test:lib': 'node --test "lib/*.test.ts"',
    'test:extra': 'node --test "extra/*.test.ts"',
    'test:ui': 'vitest run',
  };
  assert.deepEqual(suitesMissingFromTestNode(scripts), ['test:extra']);
});

test('a script name that only prefixes another does not count as run', () => {
  const scripts = { 'test:node': 'npm run test:db-extra', 'test:db': 'node --test "db/*.test.ts"', 'test:db-extra': 'node --test "e/*.test.ts"' };
  assert.deepEqual(suitesMissingFromTestNode(scripts), ['test:db']);
});
