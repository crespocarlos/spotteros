import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { loadBank } from '../bank.ts';
import { existingBlockNumbers, insertBackfill, missingNumbers, parseLegacyBlocks, planBackfill } from '../history/legacy.ts';
import type { Db } from '../types.ts';

const USAGE = 'usage: backfill-blocks --user <id|id-prefix|email> --dir <folder with current_schedule.md and past_workouts.md> [--dry-run]';

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}

function parseArgs(argv: string[]): { user: string; dir: string; dryRun: boolean } {
  let user = '';
  let dir = '';
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--user') user = argv[++i] ?? '';
    else if (arg === '--dir') dir = argv[++i] ?? '';
    else fail(`unknown argument: ${arg}`);
  }
  if (!user) fail('--user is required');
  if (!dir) fail('--dir is required');
  return { user, dir, dryRun };
}

async function main(): Promise<void> {
  loadLocalEnv();
  const { user, dir: dirArg, dryRun } = parseArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) fail('DATABASE_URL is required');

  const dir = `${resolve(dirArg)}/`;
  const read = (name: string) => {
    try {
      return readFileSync(`${dir}${name}`, 'utf8');
    } catch {
      fail(`cannot read ${dir}${name}`);
    }
  };
  // Current block first, then the past ones, each newest first.
  const blocks = [...parseLegacyBlocks(read('current_schedule.md')), ...parseLegacyBlocks(read('past_workouts.md'))];

  const db = createDb(url);
  try {
    await run(db, user, dryRun, blocks);
  } finally {
    await db.close();
  }
}

async function run(db: Db, reference: string, dryRun: boolean, blocks: ReturnType<typeof parseLegacyBlocks>): Promise<void> {
  const person = await resolveUser(db, reference).catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
  if (person.userId === null) fail(`"${shortId(person.id)}" has not signed in yet; their history can be imported after they have`);
  const userId = person.userId;

  const plan = planBackfill({ blocks, bank: loadBank(), existingNumbers: await existingBlockNumbers(db, userId) });

  console.log(`${dryRun ? 'dry run: ' : ''}${plan.inserts.length} blocks to insert (${blocks.length} parsed)`);
  for (const b of plan.inserts) console.log(`  block ${b.number}: ${b.exercises.length} exercises`);
  console.log(`skipped: ${plan.skipped.map((s) => `${s.number} (${s.reason})`).join('; ') || 'none'}`);
  console.log(`missing numbers: ${missingNumbers(blocks.map((b) => b.number)).join(', ') || 'none'}`);
  const names = [...new Set(plan.unresolved.map((u) => u.name))];
  console.log(`unresolved names: ${names.length === 0 ? 'none' : names.join('; ')}`);

  if (names.length > 0) {
    console.error('refusing to write: these names are unknown or ambiguous in the bank; add them (or an alias) so each matches exactly one entry');
    process.exit(1);
  }
  if (dryRun) return;
  await insertBackfill(db, userId, plan.inserts, new Date().toISOString());
  console.log(`inserted ${plan.inserts.length} blocks`);
}

await main();
