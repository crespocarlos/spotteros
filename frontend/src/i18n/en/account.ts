// The words of the screens opened now and then, away from a workout: export and delete, the privacy notice, the
// terms gate, importing workouts, the admin page and asking for a new block. One shared lazy chunk
// (`i18n-account`), loaded on demand. One export per message: `import * as account` (docs/i18n.md).
//
// The privacy notice and the terms gate are part of the accepted terms: a change to their words needs a
// `TEMPLATE_TERMS_VERSION` bump in constants/copy.ts, or a deliberate new hash in termsText.test.tsx.
import { brand } from '../../brand.ts'
import type { Operator } from '../../operatorFacts.ts'
import { formatNumber, plural } from '../format.ts'

// ---------- "Export my data" and "Delete my account" (`AccountData`) ----------

export const loading = 'Loading…'
export const close = 'Close'
export const cancel = 'Cancel'
export const signOut = 'Sign out'
export const preparing = 'Preparing…'

export const exportTitle = 'Export my data'
export const exportIntro =
  'Saves one file with everything stored about you: your profile, plans, workouts, sets and the invite you used. Your workouts also come as a spreadsheet (CSV): one row per set, weights in kilograms and pounds.'
export const exportFailed = 'Could not export your data. Check your connection and try again.'
/** The middle of the saved file's name, by kind: `<app>-<word>-<date>.json` or `.csv`. Data. */
export const exportFileWord = { json: 'data', csv: 'workouts' }
export const exportSaved = (name: string) => `Saved as ${name}.`
export const exportAsked =
  'Your browser was asked to save the file. If nothing happened, copy it from the box below.'
export const exportCopyLabel = 'Your data as text'
export const downloadJson = 'Download my data'
export const downloadCsv = 'Download workouts as CSV'

export const deleteTitle = 'Delete my account'
/** `retention` is the deployment's backup sentence (`DELETION_RETENTION`). */
export const deleteBody = (retention: string) =>
  `This permanently deletes your profile, plans, workouts and sets, and your sign-in. It cannot be undone. Nothing about you stays in the app, and the invite you used is deleted too. Export your data first if you want a copy. ${retention}`
/** The word a person types to confirm. */
export const confirmWord = 'delete'
export const confirmLabel = (word: string) => `Type ${word} to confirm`
export const confirmError = (word: string) => `Type ${word} to confirm.`
export const deleteFailed = 'Could not delete your account. Nothing may have changed: try again.'
export const deleting = 'Deleting…'
export const deleteSubmit = 'Delete my account and data'

/** The account is deleted but the sign-in could not be removed. */
export const signInKeptTitle = 'Your data is deleted'
/** `contact` is `emailContact` or `accountAskInviter`. */
export const signInKeptBody = (contact: string) =>
  `Your profile, plans and workouts are gone. Your sign-in account could not be removed automatically. ${contact} and it will be removed: the owner can finish it from the dashboard. Signing out clears this device.`
export const emailContact = (address: string) => `Email ${address}`
export const accountAskInviter = 'Ask the person who invited you'

// ---------- the privacy notice (`PrivacyBody`; `deletionRetention` also for `operator.ts`) ----------
// In plain English. DRAFT: the operator reviews every sentence before it is final (docs/privacy-review.md lists
// what to confirm). The deployment facts it states (who runs the app, which companies handle the data, the
// backups) come from the `operator` object of the instance config, never from an edit here.

interface PrivacySection {
  title: string
  /** Paragraphs. */
  body: string[]
}

/** The title of the section the support address follows. */
export const contactTitle = 'Contact'

/**
 * What happens to a deleted person's data in backups: ONE sentence, used by the privacy notice and the delete
 * sheet. It names the operator's own backup only when `backups.enabled` says there is one.
 */
export const deletionRetention = (op: Operator): string => {
  const { database, backups } = op
  const remain = `copies of deleted data may remain there for a limited time set by ${database}'s plan`
  return backups.enabled
    ? `${database} keeps its own backups of the database, and the owner keeps an encrypted weekly backup for ${backups.retentionDays} days; ${remain} and, in the owner's backup, for up to ${backups.retentionDays} days.`
    : `${database} keeps its own backups of the database; ${remain}.`
}

/**
 * The notice for one set of operator facts. `google`: the build offers Google sign-in, so Google is named; without
 * it the build's terms version carries a digest (`noticeDigest`, frontend/operator-config.ts).
 */
export const sections = (op: Operator, google: boolean): PrivacySection[] => [
  {
    title: `What ${brand.name} is`,
    body: [
      `${brand.name} is ${op.description}. It makes you a new training block every few weeks and keeps your workouts in one place.`,
    ],
  },
  {
    title: 'Not medical advice',
    body: [
      `${brand.name} gives general training guidance. It is not medical advice and it does not know your medical history. If you have an injury or a health condition, check with a doctor or physio before you start, and stop if something hurts.`,
      'The plans are written by a computer program (an AI model) from your answers. It can be wrong. You are responsible for how you train.',
      'Before you start, the app asks one health question. Your answer is not stored or sent anywhere: only that you accepted this notice is kept.',
    ],
  },
  {
    title: 'What is stored about you',
    body: [
      'Your name and email address, and the date you accepted this notice.',
      'Your training profile: experience, goal, days a week, session length, equipment, injuries and the notes you type.',
      'Your plans (a new training block every few weeks), the coach notes written for them, and your workouts: when you trained, how long, which exercises, the weight, repetitions and effort you logged.',
      'Your phone also keeps a copy of your current plan, the workout in progress and the sign-in itself, so the app opens quickly and works with a weak connection. Signing out or deleting your account clears them.',
      'When the app breaks it may send the owner a short error report: the screen you were on, the kind of error and the app version, never anything you typed. At most 20 different errors a day are kept, with your account, for up to 90 days (older ones are cleared whenever the app sends a new report), and they are removed when you delete it.',
      'There are no advertisements and no analytics or tracking tools.',
    ],
  },
  {
    title: 'Who else handles it',
    body: [
      `${op.database} hosts the database and the sign-in, and sends the email with your sign-in code. Everything listed above is stored there.`,
      ...(op.mailProvider ? [`The sign-in email is sent through ${op.mailProvider}.`] : []),
      `${op.hosting} serves the app to your phone. Like any web host it sees technical details of each request, such as your IP address.`,
      `${op.model.company} runs the AI model${op.model.product ? ` (${op.model.product})` : ''} that writes your block. It receives your training answers, your notes, a summary of how your recent workouts went and the notes you left about workouts. It does not receive your name or your email address.`,
      ...(google
        ? [
            'Google is contacted when the sign-in screen opens, to draw the Google button, whichever way you sign in.',
          ]
        : []),
      'YouTube (in its no-cookie mode) is contacted only when you press play on an exercise video.',
    ],
  },
  {
    title: 'How long it is kept',
    body: [
      'Your data is kept until you delete your account. Old blocks and workouts stay so your progress and charts keep working.',
      'When you delete your account the data is removed at once, together with your sign-in. Nothing is kept about you except what the next sentence says.',
      deletionRetention(op),
      'Failed attempts to use an invite code are kept for one day, to stop guessing.',
    ],
  },
  {
    title: 'Your choices',
    body: [
      'In Settings, "Export my data" gives you a file with everything stored about you, and "Delete my account" removes it all, including your sign-in. Both take a few seconds.',
      'You can also ask by email, using the address below.',
    ],
  },
  {
    title: contactTitle,
    body: ['Questions about your data, or a request you cannot make in the app:'],
  },
  {
    title: 'Changes',
    body: [
      'If this notice changes in a way that matters, the app asks you to read and accept it again.',
    ],
  },
]

export const updated = 'December 2026'
export const lastUpdated = (date: string) => `Last updated ${date}`
/** Instead of the address, when the build has none. */
export const privacyAskInviter = 'Ask the person who invited you.'
/** The subject of the email the contact link starts (after the app's name). */
export const supportSubject = 'Privacy'

// ---------- the terms gate before onboarding (`TermsGate`): the health question and the line a person ticks ----------
// Part of the accepted terms, with the notice above and `disclaimer` in session.ts.

export const termsTitle = 'One thing before you start'
/** What the gate says the first time it appears for someone who was already using the app and never accepted any version. */
export const addedIntro =
  'We added a privacy notice and a health disclaimer. Please read and continue.'
/** What the gate says to someone who accepted an older version: the notice changed. */
export const returningIntro = 'We updated the privacy notice. Please read and continue.'
/** The one line the person ticks before onboarding. */
export const label = 'I have read the privacy notice and understand this is not medical advice.'
export const readNotice = 'Read the privacy notice'
export const continueLabel = 'Continue'
export const saving = 'Saving…'
export const otherAccount = 'Use a different account'
export const saveFailed = 'Could not save that. Check your connection and try again.'
// What stops Continue, first unmet first.
export const missingAnswer = 'Answer the health question to continue.'
export const missingAcknowledge = 'Tick "I understand" to continue.'
export const missingTick = 'Tick the box to continue.'

export const screeningTitle = 'A health question'
/**
 * The answer is never stored or sent: a "yes" only asks for `screeningAck` before Continue, and the server keeps
 * the accepted terms version, as for every line here.
 */
export const screeningQuestion =
  'Has a doctor told you to avoid exercise, or do you have a heart condition, chest pain or fainting when you are active, or an injury that limits how you move?'
export const screeningYes = 'Yes'
export const screeningNo = 'No'
/** Shown after a "yes". */
export const screeningAdvice =
  'Check with a doctor before you start, and show them the kind of training you plan to do. You can still continue.'
/** The tick a "yes" needs before Continue. */
export const screeningAck = 'I understand, and I will check with a doctor first.'

// ---------- "Import workouts" from a Strong or Hevy export (`ImportHistory`, its parser and its calls) ----------
// Not here: the titles an import stores on its workouts (`IMPORT_BLOCK_TITLE`, utils/importCsv.ts), which are data.

/** "1 workout", "1,200 workouts". */
const count = (n: number, one: string, other: string): string =>
  plural(n, { one: `${formatNumber(n)} ${one}`, other: `${formatNumber(n)} ${other}` })
const workouts = (n: number): string => count(n, 'workout', 'workouts')
const sets = (n: number): string => count(n, 'set', 'sets')

export const importTitle = 'Import workouts'
export const importIntro =
  'Add your past workouts from a Strong or Hevy export (a CSV file of at most 5 MB). They show in your history and progress, and your coach reads them. Exercises the app does not know are left out.'
export const fileLabel = 'CSV file'
export const unitLabel = 'Weights in this file are in'
export const unitHint =
  'This file does not record its unit: Strong writes weights in the unit the app was set to. Choose it before you import.'
export const chooseUnit = 'Choose a unit'
export const kilograms = 'Kilograms (kg)'
export const pounds = 'Pounds (lb)'
export const importing = 'Importing…'
export const importButton = (n: number) => `Import ${workouts(n)}`
export const tooLarge = 'This file is larger than 5 MB. Export a shorter date range and try again.'
export const unreadable = 'Could not read this file. Choose the CSV file again.'

/** The parser's answers (utils/importCsv.ts). */
export const unknownHeader =
  'This file is not a Strong or Hevy export. Export your workouts as CSV from Strong or Hevy and choose that file.'
export const emptyFile = 'This file has no workouts in it.'

/** The server's refusal (importApi.ts). */
export const tooMany =
  'You have imported as many workouts as the app keeps (5,000). Nothing more can be added.'
export const importRefused = 'The import was refused.'
export const addedBeforeRefusal = (added: number) =>
  ` ${workouts(added)} from this file were added.`
export const notFinished = (added: number) =>
  `Could not finish the import${added > 0 ? ` (${workouts(added)} added)` : ''}. Check your connection and import the same file again: workouts already added are not added twice.`
export const added = (created: number, existing: number) =>
  `Added ${workouts(created)}.${
    existing > 0
      ? plural(existing, {
          one: ` ${workouts(existing)} from this file was already there.`,
          other: ` ${workouts(existing)} from this file were already there.`,
        })
      : ''
  }`

export const summaryToImport = (workoutCount: number, setCount: number) =>
  `${workouts(workoutCount)}, ${sets(setCount)} to import.`
/** `names` are the first few unrecognised exercises as written in the file; `more` is how many others. */
export const summaryUnmatched = (
  exercises: number,
  setCount: number,
  names: string[],
  more: number,
) =>
  `${count(exercises, 'exercise', 'exercises')} not recognised, so their ${sets(setCount)} will be left out: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
export const noName = '(no name)'
export const summaryWarmups = (n: number) => `${count(n, 'warm-up set', 'warm-up sets')} left out.`
export const summaryOtherSkipped = (n: number) =>
  `${count(n, 'row', 'rows')} left out: no reps or time, a value out of range, or a date that could not be read.`

export const removeAsk = (source: string) =>
  `Remove every workout imported from ${source}, with its sets? Workouts you logged in the app stay. You can import the file again afterwards.`
export const removeButton = (source: string) => `Remove workouts imported from ${source}`
export const removing = 'Removing…'
export const importRemoveFailed =
  'Could not remove the workouts. Check your connection and try again.'
export const removeDone = (n: number) => `Removed ${workouts(n)}.`

// ---------- the in-app admin page (`#/admin`, `AdminPage`): people, invites, errors and admin activity ----------

export const adminTitle = 'Admin'
export const description =
  'People, invites and errors for this deployment. Raw data is in Supabase Studio (docs/admin.md).'
export const forbidden =
  'This page is for the people who run this deployment. Your account is not one of them.'
export const tryAgain = 'Try again'

export const failedAccess = 'Could not check your access.'
export const failedPeople = 'Could not load people.'
export const failedInvites = 'Could not load invites.'
export const failedErrors = 'Could not load errors.'
export const failedActivity = 'Could not load activity.'

/** What the database says when it refuses, in words for the screen (adminApi.ts). Data: by refusal code. */
export const adminReasons: Readonly<Record<string, string>> = {
  invalid_name: 'The name must be 1 to 100 characters.',
  invalid_days: 'Days must be from 1 to 30.',
  rate_limited: 'Too many invites in the last hour. Try again later.',
  not_open: 'That invite is already used, revoked or expired.',
  unknown_person: 'That person is not on the list.',
  is_admin: 'An admin cannot be removed here. Take the admin flag away first (docs/admin.md).',
  already_removed: 'That person is already removed.',
}
export const adminRefused = 'The database refused.'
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
export const adminRemoveFailed = 'Could not remove that person.'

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

// ---------- "Ask for a new block" and "What the coach used for this block" (`BlockRequestSheet`, from Plan) ----------
// The records are data, indexed at runtime.

const REFUSED: Readonly<Record<string, string>> = {
  no_block: 'Your first block is still on its way. You can ask for another once it arrives.',
  invalid: 'That reason was not accepted. Choose one from the list and try again.',
}

/** After "Ask for a new block", and while that request is open. True with and without the first-block run. */
export const requested = 'Requested. Your new block usually arrives within a day.'
/**
 * What the sheet says when `request_new_block` refuses (the codes of db/migrations/022_block_requests.sql);
 * undefined for a code it does not know. `limit` is the server's (`block_request_status`), never a number here.
 */
export const blockRequestRefused = (code: string, limit: number): string | undefined =>
  code === 'limit_reached'
    ? plural(limit, {
        one: 'You have asked for a new block in the last 30 days. You can ask again once it is more than 30 days old.',
        other: `You have asked for ${limit} new blocks in the last 30 days. You can ask again once one of them is more than 30 days old.`,
      })
    : REFUSED[code]

export const blockRequestTitle = 'Ask for a new block'
export const loadFailed = 'Could not check your requests. Try again in a moment.'
export const sendFailed = 'Could not send your request. Try again in a moment.'
export const keepTraining =
  'Keep training on this block until then. What you log stays in your history.'
export const blockRequestIntro =
  'The coach builds a new block for you, usually within a day. It replaces this one from the day it arrives. What you log stays in your history.'
export const why = 'Why? (optional)'
/** The reasons to choose from, by `BlockRequestReason`. */
export const blockRequestReasons = {
  too_hard: 'Too hard',
  too_easy: 'Too easy',
  wrong_equipment: 'Wrong equipment',
  other: 'Something else',
}
/** "You can ask twice in 30 days. 1 left." */
export const budget = (limit: number, left: number) => {
  const times = limit === 1 ? 'once' : limit === 2 ? 'twice' : `${limit} times`
  return `You can ask ${times} in 30 days. ${left === 0 ? 'None left now.' : `${left} left.`}`
}
export const sending = 'Sending…'
export const send = 'Ask for a new block'

// ---------- what the coach used for this block ----------
export const inputsTitle = 'What the coach used for this block'
export const inputsNothing = 'Nothing was recorded for this block.'
/** The reasons in the sentence "Because ...", by `BlockRequestReason`. */
export const reasonWords = {
  too_hard: 'it was too hard',
  too_easy: 'it was too easy',
  wrong_equipment: 'it used the wrong equipment',
  other: 'something else',
}
/** The first-run form's labels (`GOALS`, `EXPERIENCE_OPTIONS` in onboarding/model.ts), copied: BlockRequestSheet.test.tsx keeps them equal. */
export const goals: Readonly<Record<string, string>> = {
  powerbuilding: 'Strength and size',
  hypertrophy: 'Build muscle',
  strength: 'Get stronger',
  fat_loss: 'Lean out',
  maintenance: 'Maintain',
  general_fitness: 'General fitness',
}
export const experience: Readonly<Record<string, string>> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}
export const goalTerm = 'Goal'
export const experienceTerm = 'Experience'
export const daysTerm = 'Days a week'
export const daysRange = (low: number, high: number) =>
  low === high ? `${low}` : `${low} to ${high}`
export const lengthTerm = 'Workout length'
export const minutes = (n: number) => `Up to ${n} minutes`
export const equipmentTerm = 'Equipment'
export const items = (n: number) => plural(n, { one: `${n} item`, other: `${n} items` })
export const adherenceTerm = 'Workouts done last block'
export const percentPlanned = (pct: number) => `${pct}% of planned`
export const effortTerm = 'Average effort'
export const effortOf5 = (n: number) => `${n} of 5`
export const chosenByTerm = 'Exercises chosen by'
export const chosenByModel = 'The coach'
export const chosenByPlanner = 'The standard planner'
export const askedTerm = 'You asked for this block'
export const because = (reason: string) => `Because ${reason}`
export const noReason = 'No reason given'
// The notes reach only the model (the prompt); injuries filter the exercises for both the model and the planner.
export const modelCaption =
  'Your notes and injuries were used too, as you wrote them in your profile.'
export const plannerCaption =
  'Your injuries were used too, to leave out exercises that conflict with them.'
