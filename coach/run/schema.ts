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

/**
 * Stops a run that writes blocks while the deployment's catalog syncs are still to write (`catalogSyncProblems`,
 * db/catalog-sync.ts): `npm run migrate` refuses then, so the deploy failed and the live app is the previous one. A
 * language change committed without its guidance sync would otherwise have the coach write blocks in the new language
 * under the old screens. The same check as the deploy's, so the coach and the app move together.
 *
 * A run that writes no block passes: `--enrich-only` builds none, and `--dry-run` saves nothing, so it returns the
 * warning to print instead (null when nothing is missing).
 */
export function requireCatalogSynced(problems: readonly string[], run: { dryRun: boolean; enrichOnly: boolean }): string | null {
  if (problems.length === 0 || run.enrichOnly) return null;
  const missing = problems.join('; ');
  if (run.dryRun) return `a real run would refuse to start until the catalog syncs are written (commit the sync with the language or overlay change): ${missing}`;
  throw new PublicError(`the deploy refuses to migrate until the catalog syncs are written, so no block is written either (commit the sync with the language or overlay change): ${missing}`);
}
