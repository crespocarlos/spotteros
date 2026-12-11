/**
 * The schema baseline and the migrations it replaced. No dependency beyond node:fs, so `npm run upgrade` and the gen
 * scripts read it without loading the database client. db/migrate.ts applies the rules (docs/runbooks/migrations.md).
 */
import { existsSync, readdirSync } from 'node:fs';

/** The file that holds the whole schema of the migrations it replaced. Sorts before every other name. */
export const BASELINE = '000_schema_v1.sql';

/** The migrations BASELINE replaced, exactly as a database that applied them recorded them in `_migrations`. Never edit. */
export const REPLACED_BY_BASELINE: readonly string[] = [
  '001_baseline.sql',
  '002_rls_tables.sql',
  '003_profile.sql',
  '004_enrollment.sql',
  '005_sets.sql',
  '006_exercise_guidance.sql',
  '007_terms.sql',
  '008_invites.sql',
  '009_export_delete.sql',
  '010_bounds.sql',
  '011_client_errors.sql',
  '012_timezone.sql',
  '013_exercise_choice.sql',
  '014_allowed_users_id.sql',
  '015_drop_slug.sql',
  '016_admin.sql',
  '017_delete_revokes_invite.sql',
  '018_terms_version_digest.sql',
];

/**
 * The number of the next migration file in `dir`, zero-padded: one above the highest on disk, and never one of the
 * numbers the replaced migrations took (a database that applied them records those names). A deployment's own folder
 * (`instance/migrations/`, its own sequence from 001) passes `floor` 0; a missing folder holds nothing.
 */
export function nextMigrationNumber(dir: string, floor: number = REPLACED_BY_BASELINE.length): string {
  const highest = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .map((f) => Number(f.split('_')[0]))
    .reduce((a, b) => Math.max(a, b), floor);
  return String(highest + 1).padStart(3, '0');
}
