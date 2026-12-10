import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failureAction } from './failureAction.ts'

// A rejected token signs out, a failing sign-in service keeps the session, each enrollment problem
// has its own blocked screen, and everything else is left to the caller.
const table = [
  ['signed_out', 'sign_out'],
  ['auth_unavailable', 'unavailable'],
  ['not_enrolled', 'not_enrolled'],
  ['email_not_verified', 'email_not_verified'],
  ['account_conflict', 'account_conflict'],
  ['removed', 'removed'],
  ['offline', 'none'],
  ['not_found', 'none'],
  ['invalid_profile', 'none'],
  ['error', 'none'],
] as const

test('every failure kind maps to its action', () => {
  for (const [kind, action] of table) assert.equal(failureAction({ kind }), action, kind)
})
