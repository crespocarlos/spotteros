// The card that says the next block is late (`PlanOverdueBody`, a lazy chunk).
// One export per message: consumers `import * as planOverdue` (docs/i18n.md).

export const title = 'Your next block is late'
/** `ago` is a plain-words time (`relativeDay`): "3 days ago". */
export const body = (ago: string) =>
  `Your block ended ${ago} and the next one has not arrived yet. You can keep training: the workouts of this block repeat until the new one is ready.`
/** The subject of the email the support link starts (after the app's name). */
export const supportSubject = 'My next block is late'
export const emailSupport = 'Email support'
