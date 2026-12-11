// The privacy notice, in plain English. DRAFT: the operator reviews every sentence before it is final
// (docs/privacy-review.md lists what to confirm). The deployment facts it states (who runs the app, which
// companies handle the data, the backups) come from the `operator` object of the instance config, never from
// an edit here. Change `TEMPLATE_TERMS_VERSION` in constants/copy.ts when a change to these words must be
// accepted again (termsText.test.tsx asks). Loaded by the privacy page and, for `deletionRetention`, by
// `operator.ts` (lazy chunks).
import { brand } from '../../brand.ts'
import type { Operator } from '../../operatorFacts.ts'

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
export const askInviter = 'Ask the person who invited you.'
/** The subject of the email the contact link starts (after the app's name). */
export const supportSubject = 'Privacy'
