import assert from 'node:assert/strict'
import test from 'node:test'
import { launchWarnings } from '../build-warnings.ts'

test('a build without a support address warns loudly and says where to set it', () => {
  for (const env of [
    {},
    { VITE_SUPPORT_EMAIL: '' },
    { VITE_SUPPORT_EMAIL: '  ' },
    { VITE_SUPPORT_EMAIL: 'not an address' },
    { VITE_SUPPORT_EMAIL: 'a@b.c?cc=x@y.z' },
  ]) {
    const lines = launchWarnings(env)
    assert.ok(lines.length >= 2 && lines.every((l) => l.startsWith('!!!')), JSON.stringify(env))
    assert.ok(
      lines.join('\n').includes('VITE_SUPPORT_EMAIL') &&
        lines.join('\n').includes('docs/self-hosting.md, "Variables"'),
    )
  }
})

test('a build with a support address says nothing', () => {
  assert.deepEqual(launchWarnings({ VITE_SUPPORT_EMAIL: 'help@example.org' }), [])
})

test("a deployment with its own config and no logo is told its icons are the template's example", () => {
  const lines = launchWarnings({ VITE_SUPPORT_EMAIL: 'help@example.org' }, true).join('\n')
  assert.match(lines, /example logo/)
  assert.ok(lines.includes('instance/logo.svg') && lines.includes('instance/icons/'))
})
