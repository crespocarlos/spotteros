// The logger warns once per scope AND message start, and `error` hands the failure to the reporter.
import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { logger, setErrorReporter } from './logger.ts'

afterEach(() => {
  setErrorReporter(null)
  mock.restoreAll()
})

test('the same failure under a scope warns once; a different message under the same scope warns again', () => {
  const warn = mock.method(console, 'warn', () => undefined)
  logger.warn('scope-a', new Error('first'))
  logger.warn('scope-a', new Error('first'))
  logger.warn('scope-a', new Error('second'))
  logger.warn('scope-a')
  logger.warn('scope-a')
  assert.equal(warn.mock.callCount(), 3)
})

test('messages are told apart by their first 80 characters only', () => {
  const warn = mock.method(console, 'warn', () => undefined)
  const head = 'h'.repeat(80)
  logger.warn('scope-b', new Error(`${head} tail one`))
  logger.warn('scope-b', new Error(`${head} tail two`))
  assert.equal(warn.mock.callCount(), 1)
})

test('error warns and hands the failure to the registered reporter, every time', () => {
  mock.method(console, 'warn', () => undefined)
  const seen: string[] = []
  setErrorReporter((scope) => void seen.push(scope))
  logger.error('scope-c', new Error('x'))
  logger.error('scope-c', new Error('x'))
  assert.deepEqual(seen, ['scope-c', 'scope-c'])
})
