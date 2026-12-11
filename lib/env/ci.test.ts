import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inCi } from './ci.ts';

test('CI or GITHUB_ACTIONS, set and non-empty, is CI; unset or empty is not', () => {
  const cases: [env: Record<string, string | undefined>, expected: boolean][] = [
    [{}, false],
    [{ CI: '', GITHUB_ACTIONS: '' }, false],
    [{ CI: 'true' }, true],
    [{ GITHUB_ACTIONS: 'true' }, true],
    [{ CI: '1', GITHUB_ACTIONS: undefined }, true],
  ];
  for (const [env, expected] of cases) assert.equal(inCi(env), expected, JSON.stringify(env));
});
