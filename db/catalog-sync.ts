/**
 * Whether a deployment's catalog syncs in `instance/migrations/` leave `equipment_catalog` and `exercise_guidance` at the
 * merged lists; `npm run migrate` refuses while one is behind. Touches no database.
 *
 *   node db/catalog-sync.ts     exit 1 with the commands to run when a sync is still to write (the check migrate runs)
 */
import { INSTANCE_ROOT, loadBank, loadEquipment } from '../lib/catalog/load.ts';
import { nextInstanceMigration as nextEquipmentSync } from './gen-equipment-migration.ts';
import { guidanceInInstance, guidanceRows, nextInstanceMigration as nextGuidanceSync } from './gen-guidance-migration.ts';
import { CATALOG_SYNCS, DEFAULT_DIR, INSTANCE_DIR, instanceMode } from './migration-files.ts';

interface Where {
  instanceRoot?: string;
  dir?: string;
  instanceDir?: string;
}

/** One line per catalog whose next sync of the deployment's is still to write, naming the command; empty when none is. */
export function catalogSyncProblems({ instanceRoot = INSTANCE_ROOT, dir = DEFAULT_DIR, instanceDir = INSTANCE_DIR }: Where = {}): string[] {
  const where = { instanceRoot, instanceDir };
  const behind = (kind: 'equipment' | 'guidance', table: string): string =>
    `${table} is behind data/${CATALOG_SYNCS[kind].overlay} with instance/${CATALOG_SYNCS[kind].overlay}: run ${CATALOG_SYNCS[kind].command} and commit the file it writes`;
  const problems: string[] = [];
  if (
    instanceMode('equipment', where) &&
    nextEquipmentSync(
      loadEquipment(instanceRoot).map((e) => e.key),
      dir,
      instanceDir,
    ) !== null
  )
    problems.push(behind('equipment', 'equipment_catalog'));
  if (guidanceInInstance(where) && nextGuidanceSync(guidanceRows(loadBank(instanceRoot)), dir, instanceDir) !== null) problems.push(behind('guidance', 'exercise_guidance'));
  return problems;
}

if (import.meta.main) {
  const problems = catalogSyncProblems();
  for (const line of problems) console.error(`error: ${line}`);
  if (problems.length > 0) process.exit(1);
  console.log('the catalog syncs of instance/migrations/ are up to date');
}
