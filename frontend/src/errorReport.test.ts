// What an error report may say (errorReport.ts): where, what kind, which build, never what was typed.
import assert from 'node:assert/strict'
import test from 'node:test'
import { buildReport } from './errorReport.ts'

const ctx = { hash: '#/plan', build: 'abc123' }

test('a report holds the route, the scope and kind, a short stack and the build', () => {
  const error = new TypeError("Cannot read properties of undefined (reading 'days')")
  error.stack =
    "TypeError: Cannot read properties of undefined (reading 'days')\n    at f (https://cebola.example/assets/index-x.js:1:2345)\n    at g (https://cebola.example/assets/index-x.js:1:99)"
  const report = buildReport('render', error, ctx)
  assert.deepEqual(report, {
    route: '#/plan',
    message: "render: TypeError: Cannot read properties of undefined (reading 'days')",
    stack: 'at f (/assets/index-x.js:1:2345) | at g (/assets/index-x.js:1:99)',
    build: 'abc123',
  })
})

test('no free text: a JSON syntax error is cut to its kind, ids and addresses are blanked, a query string never leaves the route', () => {
  const syntax = buildReport(
    'data.json',
    new SyntaxError('Unexpected token h in JSON at position 3: "hello my knee hurts"'),
    ctx,
  )
  assert.equal(syntax?.message, 'data.json: SyntaxError')
  const rows = buildReport(
    'data',
    new Error('duplicate key (user_id)=(0b9f1c52-aaaa-4bbb-8ccc-123456789abc) for ana@example.com'),
    { hash: '#/progress?name=Ana&note=x', build: '' },
  )
  assert.equal(rows?.message, 'data: Error: duplicate key (user_id)=(<id>) for <email>')
  assert.equal(rows?.route, '#/progress')
  assert.ok(!JSON.stringify(rows).includes('ana@example.com'))
})

test('a thrown string, an object with a message, and a thing with nothing to say all become a report', () => {
  assert.equal(
    buildReport('window.rejection', 'boom', ctx)?.message,
    'window.rejection: Error: boom',
  )
  assert.equal(
    buildReport('x', { name: 'AuthSessionMissingError', message: 'Auth session missing!' }, ctx)
      ?.message,
    'x: AuthSessionMissingError: Auth session missing!',
  )
  assert.equal(buildReport('x', undefined, ctx)?.message, 'x: undefined')
})

test('every field is cut to the bounds the server holds (route 200, message 300, stack 1000, build 64)', () => {
  const error = new Error('m'.repeat(900))
  error.stack = `Error\n${'at f (file.js:1:1) '.repeat(200)}`
  const report = buildReport('s', error, { hash: `#/${'r'.repeat(500)}`, build: 'b'.repeat(200) })
  assert.equal(report?.message.length, 300)
  assert.equal(report?.stack.length, 1000)
  assert.equal(report?.route.length, 200)
  assert.equal(report?.build.length, 64)
})

test('noise is dropped: a cross-origin "Script error." and a ResizeObserver loop', () => {
  assert.equal(buildReport('window.error', 'Script error.', ctx), null)
  assert.equal(
    buildReport(
      'window.error',
      'ResizeObserver loop completed with undelivered notifications.',
      ctx,
    ),
    null,
  )
})

test('benign failures are not reported: a dropped connection, an aborted request, an extension error', () => {
  for (const text of [
    'Load failed',
    'Failed to fetch',
    'The operation was aborted.',
    'NetworkError when attempting to fetch resource.',
  ]) {
    assert.equal(buildReport('reject', new TypeError(text), ctx), null, text)
  }
  const abort = new Error('signal timed out')
  abort.name = 'AbortError'
  assert.equal(buildReport('data', abort, ctx), null)
  const ext = new Error('x is not a function')
  ext.stack = 'Error: x\n    at f (chrome-extension://abcdef/content.js:1:2)'
  assert.equal(buildReport('error', ext, ctx), null)
  assert.ok(
    buildReport('error', new TypeError('x is not a function'), ctx),
    'a real defect still reports',
  )
})

test('the global handlers keep the error name and 80 characters with numbers and quoted strings blanked; other scopes keep the scrubbed message', () => {
  const typed = new Error(
    'Failing row contains (42, "my left knee hurts since 2025", \'Ana Costa\') and then a very long tail of words that goes on and on',
  )
  const global = buildReport('reject', typed, ctx)
  assert.equal(
    global?.message.startsWith('reject: Error: Failing row contains (#, "", "") and then'),
    true,
    global?.message,
  )
  assert.ok(!/knee|Ana|42|2025/.test(global?.message ?? ''))
  assert.ok((global?.message.length ?? 0) <= 'reject: Error: '.length + 80)
  assert.equal(
    buildReport('error', new Error('failed 12 times'), ctx)?.message,
    'error: Error: failed # times',
  )
  assert.equal(
    buildReport('render', new Error('failed 12 times'), ctx)?.message,
    'render: Error: failed 12 times',
  )
})
