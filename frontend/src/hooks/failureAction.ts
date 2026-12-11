import type { DataFailure, FailureKind } from '../data'

/**
 * What the app does with a data failure:
 *   sign_out            the token is still rejected: sign out, keep local progress
 *   unavailable         the sign-in service is failing: keep the session, offer a retry
 *   not_enrolled, email_not_verified, account_conflict, removed: show that screen
 *   none                nothing for the app to do: offline keeps what is on the device, and
 *                       not found, an invalid profile and other errors are the caller's to show
 */
export type FailureAction =
  | 'sign_out'
  | 'unavailable'
  | 'not_enrolled'
  | 'removed'
  | 'email_not_verified'
  | 'account_conflict'
  | 'none'

// A Record over every FailureKind: adding a kind to data.ts fails the type check until it is listed.
const ACTIONS: Record<FailureKind, FailureAction> = {
  signed_out: 'sign_out',
  auth_unavailable: 'unavailable',
  not_enrolled: 'not_enrolled',
  email_not_verified: 'email_not_verified',
  account_conflict: 'account_conflict',
  removed: 'removed',
  offline: 'none',
  not_found: 'none',
  invalid_schedule: 'none',
  schedule_too_new: 'none',
  invalid_profile: 'none',
  sets_conflict: 'none',
  // Only the sign-in screen meets it (before there is a session): it shows the invite field.
  invite_required: 'none',
  error: 'none',
}

export const failureAction = (failure: DataFailure): FailureAction => ACTIONS[failure.kind]
