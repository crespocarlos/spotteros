import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { blockWeeks } from '../config.ts';
import { loadCases } from '../evals/cases.ts';
import { generateCase } from '../evals/generate.ts';
import { defaultModelOf, modelSetupProblem, providerOf } from '../model/provider.ts';
import { buildForUser } from '../run/run.ts';
import type { Db, Plan, Skeleton } from '../types.ts';

const USAGE = `usage: generate --user <id|id-prefix|email> [--fallback-only] [--model <id>]
       generate --fallback-only --profile <eval profile|list>   (no database, no key)`;

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}
const say = (message: string) => console.error(message);

interface Args {
  user: string;
  profile: string;
  fallbackOnly: boolean;
  model: string;
}

function parseArgs(argv: string[]): Args {
  let user = '';
  let profile = '';
  let fallbackOnly = false;
  let model = defaultModelOf(process.env);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--fallback-only') fallbackOnly = true;
    else if (arg === '--user') user = argv[++i] ?? '';
    else if (arg === '--profile') profile = argv[++i] ?? '';
    else if (arg === '--model') model = argv[++i] ?? '';
    else fail(`unknown argument: ${arg}`);
  }
  if (profile) {
    if (user) fail('--profile and --user cannot go together');
    // A model run on an eval profile would spend money; `npm run coach:eval -- --judge` is the guarded way to do that.
    if (!fallbackOnly) fail('--profile needs --fallback-only: a profile plan uses no model (to try a model, use coach:eval --judge)');
    return { user, profile, fallbackOnly, model };
  }
  if (!user) fail('--user is required');
  if (!model && !fallbackOnly) fail('--model needs an id (or set COACH_MODEL)');
  return { user, profile, fallbackOnly, model };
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

/** A plan for one eval profile (`coach/evals/profiles/`) from the deterministic planner, the path `coach:eval` scores; never opens a database. */
function runProfile(name: string): void {
  const cases = loadCases();
  const c = cases.find((x) => x.name === name);
  if (!c) {
    const intro = name === 'list' ? 'eval profiles:' : `no eval profile named ${name}; available:`;
    console.error([intro, ...cases.map((x) => `  ${x.name}`)].join('\n'));
    process.exit(1);
  }
  const g = generateCase(c, blockWeeks(process.env.COACH_BLOCK_WEEKS));
  say(`eval profile ${c.name}: block ${c.blockNumber}, phase ${c.phase}, ${g.history.length} past blocks`);
  say('fallback only: no model call');
  const names = new Map(g.bank.map((e) => [e.id, e.name]));
  const { warnings, unreachable } = g.deterministic;
  console.log(
    JSON.stringify(
      {
        profile: c.name,
        description: c.description,
        blockNumber: c.blockNumber,
        phase: c.phase,
        adjustments: g.adjustments,
        mode: 'fallback-only',
        fallbackUsed: true,
        fallbackReason: 'requested with --fallback-only',
        warnings,
        unreachable,
        days: describePlan(g.skeleton, g.plan, names),
        plan: g.plan,
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  loadLocalEnv();
  try {
    providerOf(process.env);
  } catch (error) {
    fail((error as Error).message);
  }
  const { user, profile, fallbackOnly, model } = parseArgs(process.argv.slice(2));
  if (profile) {
    runProfile(profile);
    return;
  }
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
