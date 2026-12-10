// The privacy notice, in plain English. DRAFT: the owner reviews every sentence before it is final
// (docs/privacy-review.md lists what to confirm). Change `TERMS_VERSION` in constants/copy.ts when a
// change must be accepted again. Loaded only by the privacy page (a lazy chunk).
import { brand } from '../brand'
import { DELETION_RETENTION, MAIL_PROVIDER } from '../constants/copy'

export interface PrivacySection {
  title: string
  /** Paragraphs. */
  body: string[]
}

export const PRIVACY_UPDATED = 'December 2026'

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    title: `What ${brand.name} is`,
    body: [
      `${brand.name} is a small, invite-only training app run by one person for friends. It makes you a training block every month and keeps your workouts in one place.`,
    ],
  },
  {
    title: 'Not medical advice',
    body: [
      `${brand.name} gives general training guidance. It is not medical advice and it does not know your medical history. If you have an injury or a health condition, check with a doctor or physio before you start, and stop if something hurts.`,
      'The plans are written by a computer program (an AI model) from your answers. It can be wrong. You are responsible for how you train.',
    ],
  },
  {
    title: 'What is stored about you',
    body: [
      'Your name and email address, and the date you accepted this notice.',
      'Your training profile: experience, goal, days a week, session length, equipment, injuries and the notes you type.',
      'Your plans (a new block every month), the coach notes written for them, and your workouts: when you trained, how long, which exercises, the weight, repetitions and effort you logged.',
      'Your phone also keeps a copy of your current plan, the workout in progress and the sign-in itself, so the app opens quickly and works with a weak connection. Signing out or deleting your account clears them.',
      'When the app breaks it may send the owner a short error report: the screen you were on, the kind of error and the app version, never anything you typed. At most 20 different errors a day are kept, with your account, for up to 90 days (older ones are cleared whenever the app sends a new report), and they are removed when you delete it.',
      'There are no advertisements and no analytics or tracking tools.',
    ],
  },
  {
    title: 'Who else handles it',
    body: [
      'Supabase hosts the database and the sign-in, and sends the email with your sign-in code. Everything listed above is stored there.',
      ...(MAIL_PROVIDER ? [`The sign-in email is sent through ${MAIL_PROVIDER}.`] : []),
      'Netlify serves the app to your phone. Like any web host it sees technical details of each request, such as your IP address.',
      'Anthropic runs the AI model (Claude) that writes your block. It receives your training answers, your notes, a summary of how your recent workouts went and the notes you left about workouts. It does not receive your name or your email address.',
      'Google is contacted when the sign-in screen opens, to draw the Google button, whichever way you sign in.',
      'YouTube (in its no-cookie mode) is contacted only when you press play on an exercise video.',
    ],
  },
  {
    title: 'How long it is kept',
    body: [
      'Your data is kept until you delete your account. Old blocks and workouts stay so your progress and charts keep working.',
      'When you delete your account the data is removed at once, together with your sign-in. Nothing is kept about you except what the next sentence says.',
      DELETION_RETENTION,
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
    title: 'Contact',
    body: ['Questions about your data, or a request you cannot make in the app:'],
  },
  {
    title: 'Changes',
    body: [
      'If this notice changes in a way that matters, the app asks you to read and accept it again.',
    ],
  },
]
