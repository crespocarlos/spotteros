// The in-app admin page (`#/admin`, the `AdminPage` lazy chunk): people, invites, errors and admin activity.
// One export per message: `import * as admin` lets the bundler shorten every name (docs/i18n.md).
import { plural } from '../format.ts'

export const title = 'Admin'
export const description =
  'People, invites and errors for this deployment. Raw data is in Supabase Studio (docs/admin.md).'
export const loading = 'Loading…'
export const forbidden =
  'This page is for the people who run this deployment. Your account is not one of them.'
export const tryAgain = 'Try again'
export const cancel = 'Cancel'

export const failedAccess = 'Could not check your access.'
export const failedPeople = 'Could not load people.'
export const failedInvites = 'Could not load invites.'
export const failedErrors = 'Could not load errors.'
export const failedActivity = 'Could not load activity.'

/** What the database says when it refuses, in words for the screen (adminApi.ts). Data: by refusal code. */
export const reasons: Readonly<Record<string, string>> = {
  invalid_name: 'The name must be 1 to 100 characters.',
  invalid_days: 'Days must be from 1 to 30.',
  rate_limited: 'Too many invites in the last hour. Try again later.',
  not_open: 'That invite is already used, revoked or expired.',
  unknown_person: 'That person is not on the list.',
  is_admin: 'An admin cannot be removed here. Take the admin flag away first (docs/admin.md).',
  already_removed: 'That person is already removed.',
}
export const refused = 'The database refused.'
export const unexpectedAnswer = 'unexpected answer'

export const peopleTitle = (count: number) => `People (${count})`
export const adminBadge = 'admin'
/** Data: by a person's state. */
export const personStates = {
  active: 'Active',
  invited: 'Invited, not signed in yet',
  removed: 'Removed',
}
/** `state` is one of `personStates`; `lastWorkout` a `YYYY-MM-DD` date or null. */
export const personLine = (shortId: string, state: string, lastWorkout: string | null) =>
  `${shortId} · ${state}${lastWorkout ? ` · last workout ${lastWorkout}` : ''}`
export const remove = 'Remove'
export const removeLabel = (name: string) => `Remove ${name}`
export const removeConfirm = (name: string, shortId: string) =>
  `Remove ${name} (${shortId})? They lose access now. Their data stays.`
export const removeNow = 'Remove now'
export const checkFailed = 'Could not check that person.'
export const removeFailed = 'Could not remove that person.'

export const invitesTitle = 'Invites'
export const inviteNameLabel = 'Name of the person'
export const inviteDaysLabel = 'Valid for (days)'
export const inviteDaysHint = '1 to 30. The code is used once.'
export const createInvite = 'Create invite'
export const createFailed = 'Could not create the invite. Check the list below before trying again.'
export const revokeFailed = 'Could not revoke the invite.'
/** The note above a new code: `createdLead`, then `createdOnce` in bold, then `createdTail`. */
export const createdLead = (name: string) => `Invite for ${name}. `
export const createdOnce = 'This code is shown once.'
export const createdTail = ' It is not stored, only a fingerprint of it is. Send it to them now.'
export const validUntil = (date: string) => `Valid until ${date}.`
export const copyCode = 'Copy code'
export const copied = 'Copied'
export const done = 'Done'
/** Data: by an invite's status. */
export const inviteStatuses = { open: 'open', used: 'used', revoked: 'revoked', expired: 'expired' }
export const until = (date: string) => ` · until ${date}`
export const revoke = 'Revoke'
export const revokeLabel = (name: string) => `Revoke the invite for ${name}`

export const errorsTitle = 'App errors, last 7 days'
export const noErrors = 'No errors reported.'
/** `lastSeen` is `YYYY-MM-DD HH:MM`. */
export const errorLine = (occurrences: number, people: number, lastSeen: string) =>
  `${occurrences}× · ${plural(people, { one: `${people} person`, other: `${people} people` })} · last ${lastSeen}`
export const activityTitle = 'Admin activity'
export const noActivity = 'Nothing yet.'
/** Data: by the action code of the activity log. */
export const actions: Readonly<Record<string, string>> = {
  create_invite: 'created invite',
  revoke_invite: 'revoked invite',
  remove_person: 'removed person',
}
/** `at` is `YYYY-MM-DD HH:MM`; `action` is one of `actions` (or the raw code); `target` may be null. */
export const activityLine = (at: string, who: string, action: string, target: string | null) =>
  `${at} · ${who} ${action}${target ? ` ${target}` : ''}`
