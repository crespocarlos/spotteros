import { PublicError } from '../../lib/errors.ts';
import type { Db } from '../types.ts';

/**
 * The newest template migration this coach reads or writes (the requests for a new block: `preferences.block_request_*`,
 * `blocks.requested_at`). Raise it when the coach starts to need a newer one.
 */
export const REQUIRED_MIGRATION = '022_block_requests.sql';

/**
 * Stops the run before anyone is selected when the database lacks `REQUIRED_MIGRATION`: otherwise every person would
 * fail on a missing column, one by one. One query. A database with no `_migrations` table was never migrated.
 */
export async function requireSchema(db: Db): Promise<void> {
  let applied = false;
  try {
    applied = (await db.query('SELECT 1 FROM _migrations WHERE name = $1', [REQUIRED_MIGRATION])).rows.length > 0;
  } catch (error) {
    // 42P01: no _migrations table. Anything else (the database is unreachable) is the run's own failure.
    if ((error as { code?: unknown }).code !== '42P01') throw error;
  }
  if (!applied) throw new PublicError(`migration ${REQUIRED_MIGRATION} is not applied: run npm run migrate`);
}
