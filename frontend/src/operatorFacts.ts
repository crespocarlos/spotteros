/**
 * The facts about a deployment that the privacy notice and the delete sheet state: who runs it and which
 * companies handle the data. They come from the `operator` object of `instance/spotter.config.json`
 * (frontend/operator-config.ts checks it; instance/README.md lists the keys). Pure and free of browser and
 * build-time globals, so the build's parser and the node tests import it too.
 */
export interface Operator {
  /** Completes "<name> is ...", without a full stop. */
  description: string
  /** The company that runs the AI model, and the model's product name ('' leaves it out). */
  model: { company: string; product: string }
  /** The company that serves the app. */
  hosting: string
  /** The company that hosts the database and the sign-in. */
  database: string
  /** The company that sends the sign-in email when custom SMTP is on; '' means the database company's own mailer. */
  mailProvider: string
  /** The operator's own encrypted weekly backup (`backup.yml`) and how many days a copy is kept. */
  backups: { enabled: boolean; retentionDays: number }
}

/** The template's facts. Nothing the app ships imports this: a build carries only its own facts (`operator.ts`). */
export const DEFAULT_OPERATOR: Operator = {
  description: 'a small, invite-only training app run by one person for friends',
  model: { company: 'Anthropic', product: 'Claude' },
  hosting: 'Netlify',
  database: 'Supabase',
  mailProvider: '',
  backups: { enabled: true, retentionDays: 30 },
}

/**
 * What happens to a deleted person's data in backups: ONE sentence, used by the privacy notice and the delete
 * sheet. It names the operator's own backup only when `backups.enabled` says there is one.
 */
export function deletionRetention(op: Operator): string {
  const { database, backups } = op
  const remain = `copies of deleted data may remain there for a limited time set by ${database}'s plan`
  return backups.enabled
    ? `${database} keeps its own backups of the database, and the owner keeps an encrypted weekly backup for ${backups.retentionDays} days; ${remain} and, in the owner's backup, for up to ${backups.retentionDays} days.`
    : `${database} keeps its own backups of the database; ${remain}.`
}
