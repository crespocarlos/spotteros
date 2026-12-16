import assert from 'node:assert/strict'
import test from 'node:test'
import { exampleConfigRefusal, launchWarnings } from '../build-warnings.ts'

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

test('a build without its own config warns loudly; a Netlify production build refuses it', () => {
  const env = { VITE_SUPPORT_EMAIL: 'help@example.org' }
  const lines = launchWarnings(env, false, true).join('\n')
  assert.match(lines, /^!!! WARNING: there is no instance\/spotter\.config\.json/)
  assert.ok(lines.includes('git add -f instance/spotter.config.json'))
  const netlify = { ...env, NETLIFY: 'true', CONTEXT: 'production' }
  assert.match(
    exampleConfigRefusal(netlify, true) ?? '',
    /needs its own instance\/spotter\.config\.json/,
  )
  assert.equal(exampleConfigRefusal(netlify, false), null, 'its own config builds')
  for (const other of [env, { ...env, NETLIFY: 'true', CONTEXT: 'deploy-preview' }]) {
    assert.equal(exampleConfigRefusal(other, true), null, 'local, CI and the demo only warn')
  }
})
