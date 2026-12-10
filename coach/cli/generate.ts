import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { defaultModelOf, modelSetupProblem, providerOf } from '../model/provider.ts';
import { buildForUser } from '../run/run.ts';
import type { Db, Plan, Skeleton } from '../types.ts';

const USAGE = 'usage: generate --user <id|id-prefix|email> [--fallback-only] [--model <id>]';

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}
const say = (message: string) => console.error(message);

function parseArgs(argv: string[]): { user: string; fallbackOnly: boolean; model: string } {
  let user = '';
  let fallbackOnly = false;
  let model = defaultModelOf(process.env);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--fallback-only') fallbackOnly = true;
    else if (arg === '--user') user = argv[++i] ?? '';
    else if (arg === '--model') model = argv[++i] ?? '';
    else fail(`unknown argument: ${arg}`);
  }
  if (!user) fail('--user is required');
  if (!model && !fallbackOnly) fail('--model needs an id (or set COACH_MODEL)');
  return { user, fallbackOnly, model };
}

/** The plan as a reader wants it: per day, each slot with the exercise chosen. */
function describePlan(skeleton: Skeleton, plan: Plan, names: Map<string, string>) {
  return skeleton.days.map((day) => ({
    index: day.index,
    title: day.title,
    kind: day.kind,
    estimatedMinutes: Math.round(day.estimatedMinutes * 10) / 10,
    brief: plan.briefs?.[day.index] ?? null,
    exercises: day.slots.map((slot) => {
      const id = plan.slots.find((p) => p.day === day.index && p.slot === slot.slot)?.exerciseId ?? null;
      return { slot: slot.slot, role: slot.role, pattern: slot.pattern, sets: slot.sets, reps: `${slot.repMin}-${slot.repMax}`, exerciseId: id, name: id ? (names.get(id) ?? id) : null };
    }),
  }));
}

async function main(): Promise<void> {
  loadLocalEnv();
  try {
    providerOf(process.env);
  } catch (error) {
    fail((error as Error).message);
  }
  const { user, fallbackOnly, model } = parseArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) fail('DATABASE_URL is required');
  const setupProblem = fallbackOnly ? null : modelSetupProblem(process.env, model);
  if (setupProblem) fail(setupProblem);

  const db = createDb(url);
  try {
    await run(db, { personId: (await resolveUser(db, user)).id, fallbackOnly, model });
  } finally {
    await db.close();
  }
}

async function run(db: Db, { personId, fallbackOnly, model }: { personId: string; fallbackOnly: boolean; model: string }): Promise<void> {
  const built = await buildForUser(db, { personId, fallbackOnly, model, log: say });
  const names = new Map(built.bank.map((e) => [e.id, e.name]));
  const common = { person: shortId(personId), blockNumber: built.blockNumber, phase: built.phase, adjustments: built.adjustments };
  const days = describePlan(built.skeleton, built.plan, names);
  if (built.mode === 'fallback-only') {
    const { warnings, unreachable, fallbackUsed, fallbackReason } = built.result;
    console.log(JSON.stringify({ ...common, mode: 'fallback-only', fallbackUsed, fallbackReason, warnings, unreachable, days, plan: built.plan }, null, 2));
    return;
  }
  console.log(JSON.stringify({ ...common, mode: 'model', ...built.result, days, plan: built.plan }, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
