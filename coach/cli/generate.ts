import { createDb } from '../../lib/db/client.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import type { Language } from '../../lib/i18n/language.ts';
import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { loadCases } from '../evals/cases.ts';
import { caseLanguage, planCase } from '../evals/generate.ts';
import { coachWords, dayTitle, deploymentLanguage } from '../i18n/index.ts';
import { defaultModelOf, modelSetupProblem, providerOf } from '../model/provider.ts';
import { buildForUser } from '../run/run.ts';
import type { Db, Plan, Skeleton } from '../types.ts';

const USAGE = `usage: generate --user <id|id-prefix|email> [--fallback-only] [--model <id>]
       generate --fallback-only --profile <eval profile>   (no database, no key)
       generate --profile list`;

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}
const say = (message: string) => console.error(message);

interface Args {
  user: string;
  profile: string;
  fallbackOnly: boolean;
  /** Null when `--model` was not given: the default depends on `COACH_PROVIDER`, read only on the `--user` path. */
  model: string | null;
}

function parseArgs(argv: string[]): Args {
  let user = '';
  let profile = '';
  let fallbackOnly = false;
  let model: string | null = null;
  // A flag value that is missing or is another flag is an error, as in coach:eval and coach:run.
  const need = (i: number, flag: string): string => {
    const v = argv[i + 1];
    if (v === undefined || v === '' || v.startsWith('--')) fail(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--fallback-only') fallbackOnly = true;
    else if (arg === '--user') user = need(i++, arg);
    else if (arg === '--profile') profile = need(i++, arg);
    else if (arg === '--model') model = need(i++, arg);
    else fail(`unknown argument: ${arg}`);
  }
  if (profile) {
    if (user) fail('--profile and --user cannot go together');
    // A model run on an eval profile would spend money; `npm run coach:eval -- --judge` is the guarded way to do that.
    if (!fallbackOnly && profile !== 'list') fail('--profile needs --fallback-only: a profile plan uses no model (to try a model, use coach:eval --judge)');
    return { user, profile, fallbackOnly, model };
  }
  if (!user) fail('--user is required');
  return { user, profile, fallbackOnly, model };
}

/** The plan as a reader wants it: per day, each slot with the exercise chosen. The title is the one the person sees, in `language`. */
function describePlan(skeleton: Skeleton, plan: Plan, names: Map<string, string>, language: Language) {
  const words = coachWords(language);
  return skeleton.days.map((day) => ({
    index: day.index,
    title: dayTitle(day.title, words),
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
  if (name === 'list') {
    console.log(cases.map((x) => x.name).join('\n'));
    return;
  }
  if (!c) {
    console.error([`no eval profile named ${name}; available:`, ...cases.map((x) => `  ${x.name}`)].join('\n'));
    process.exit(1);
  }
  // The eval's own block (four weeks, whatever COACH_BLOCK_WEEKS says), so this prints exactly the plan coach:eval scores.
  const { generated: g, fallback } = planCase(c);
  say(`eval profile ${c.name}: block ${c.blockNumber}, phase ${c.phase}, ${g.history.length} past blocks`);
  say('fallback only: no model call');
  const names = new Map(g.bank.map((e) => [e.id, e.name]));
  const { warnings, unreachable } = fallback;
  console.log(
    JSON.stringify(
      {
        profile: c.name,
        description: c.description,
        blockNumber: c.blockNumber,
        phase: c.phase,
        adjustments: g.adjustments,
        // What the person reads at the start of the block ("What changed and why"), in the block's language.
        language: g.schedule.language,
        whatChanged: (g.schedule.adaptations ?? []).map((a) => a.text),
        mode: 'fallback-only',
        fallbackUsed: true,
        fallbackReason: 'requested with --fallback-only',
        warnings,
        unreachable,
        days: describePlan(g.skeleton, g.plan, names, caseLanguage(g.case)),
        plan: g.plan,
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  loadLocalEnv();
  const args = parseArgs(process.argv.slice(2));
  // Before the provider check: a profile plan uses no model, so a bad COACH_PROVIDER must not stop it.
  if (args.profile) {
    runProfile(args.profile);
    return;
  }
  try {
    providerOf(process.env);
  } catch (error) {
    fail((error as Error).message);
  }
  const { user, fallbackOnly } = args;
  const model = args.model ?? defaultModelOf(process.env);
  if (!model && !fallbackOnly) fail('--model needs an id (or set COACH_MODEL)');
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
  const days = describePlan(built.skeleton, built.plan, names, deploymentLanguage());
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
