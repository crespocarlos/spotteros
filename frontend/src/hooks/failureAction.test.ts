import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failureAction } from './failureAction.ts'

test('a rejected token signs out, and a failing sign-in service keeps the session', () => {
  assert.equal(failureAction({ kind: 'signed_out' }), 'sign_out')
  assert.equal(failureAction({ kind: 'auth_unavailable' }), 'unavailable')
})

test('each enrollment problem has its own blocked screen', () => {
  for (const kind of [
    'not_enrolled',
    'email_not_verified',
    'account_conflict',
    'removed',
  ] as const) {
    assert.equal(failureAction({ kind }), kind)
  }
})

test('offline, not found, an invalid profile and other errors are left to the caller', () => {
  for (const kind of ['offline', 'not_found', 'invalid_profile', 'error'] as const) {
    assert.equal(failureAction({ kind }), 'none')
  }
})
