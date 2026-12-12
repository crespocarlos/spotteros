import { PublicError } from '../../lib/errors.ts';
import { shortId } from '../../lib/identity/resolve.ts';
import { addDays } from '../../lib/util/days.ts';
import { DEFAULT_MAX_USERS_PER_RUN, PERSON_RESERVE_MS, REQUEST_URGENT_AFTER_DAYS } from '../config.ts';
import { todayIn } from '../dates.ts';
import type { DuePerson } from '../history/due.ts';
import { dueUsers, NEW_PROFILE_WINDOW_HOURS, newUsers } from '../history/due.ts';
import { deploymentLanguage } from '../i18n/index.ts';
import type { GenerateResult } from '../model/generate.ts';
import type { ModelClient } from '../model/llm.ts';
import { dollars, priceOf } from '../model/prices.ts';
import type { Db, Skeleton } from '../types.ts';
import { NoValidPlanError, RunError } from '../types.ts';
import { saveBlock } from './persist.ts';
import { buildForUser } from './run.ts';
import { loadEquipmentLabels, planToSchedule } from './schedule.ts';

/** A Postgres SQLSTATE: its class starts with a digit or F, H, P or X, so a Node errno code (`EPIPE`) never matches. */
const SQLSTATE = /^[0-9FHPX][0-9A-Z]{4}$/;
/** A system code printed as it is (`ECONNREFUSED`, `ERR_TLS_CERT_ALTNAME_INVALID`); any other code is not printed. */
const SYSTEM_CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
/** The SQLSTATE classes a run can meet, in a few words (the first two characters of the code). */
const SQLSTATE_CLASSES: Readonly<Record<string, string>> = {
  '08': 'connection exception',
  '22': 'data exception',
  '23': 'integrity constraint violation',
  '25': 'invalid transaction state',
  '28': 'invalid authorization',
  '40': 'transaction rollback',
  '42': 'syntax error or access rule violation',
  '53': 'insufficient resources',
  '54': 'program limit exceeded',
  '55': 'object not in prerequisite state',
  '57': 'operator intervention',
  '58': 'system error',
  P0: 'PL/pgSQL error',
  XX: 'internal error',
};

const codeOf = (error: unknown): string => {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : '';
};
const isUniqueViolation = (error: unknown): boolean => codeOf(error) === '23505';
/** The full message of an error: for a local terminal only (`BatchOptions.detail`), as it can carry values from the database. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Why a person or the run failed, safe for a public alert issue: only a `PublicError` prints its message; anything else
 * prints its rule names, SQLSTATE and class, plain code or type, since a message can quote database values.
 */
export function reasonOf(error: unknown): string {
  if (error instanceof PublicError) return error.message;
  if (error instanceof NoValidPlanError) return `no valid plan (${[...new Set(error.violations.map((v) => v.rule))].join(', ')})`;
  const code = codeOf(error);
  if (SQLSTATE.test(code)) return `database error ${code} (${SQLSTATE_CLASSES[code.slice(0, 2)] ?? 'other'})`;
  if (code) return SYSTEM_CODE.test(code) ? `system error ${code}` : 'system error';
  const type = typeof error === 'object' && error !== null ? error.constructor?.name || 'Object' : typeof error;
  return `unexpected error (${type})`;
}

/** One block saved (or, in a dry run, that would be saved), as printed in the run's JSON summary. `person` is a short id everywhere below. */
interface SavedBlock {
  person: string;
  blockNumber: number;
  title: string;
  phase: Skeleton['phase'];
  from_date: string;
  to_date: string;
  mode: 'model' | 'fallback-only';
  model: string | null;
  attempts: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  fallbackCause: GenerateResult['fallbackCause'];
  /** The rule of each warning left on the plan (`volume`, `disliked_repaired`, ...): their details name exercises and the person's ratings. */
  warnings: string[];
  /** How many slots nothing fitted for this profile. */
  unreachable: number;
  /** Tokens the model calls of this person used, summed over every attempt (0 without a model). */
  inputTokens: number;
  outputTokens: number;
  /** Dollars at the list price of the model; null when no price is known for it. An estimate: the bill is your model provider's. */
  estimatedUsd: number | null;
}

/** More people are due than `COACH_MAX_USERS_PER_RUN` allows: the run refuses to start. */
export class RunLimitError extends RunError {}

export interface Summary {
  dryRun: boolean;
  saved: SavedBlock[];
  /** People who got no block this run and why: another run saved it first, or the model was down and the live block has days left. */
  skipped: { person: string; reason: string /** false: the live block has more than 2 days left, so this is informational and does not alert. */; urgent?: boolean }[];
  /** People who got no block, and why. */
  failed: { person: string; reason: string }[];
  /** Tokens and estimated dollars of the whole run. */
  usage: { inputTokens: number; outputTokens: number; estimatedUsd: number | null };
  /**
   * Due people the time budget did not reach (nothing saved; the next run takes them first). `urgent` alerts: they were
   * already due on the previous run; `requested`: due because they asked, urgent once the request is old.
   */
  deferred: { person: string; urgent: boolean; requested?: true }[];
}

export interface BatchOptions {
  allExpired: boolean;
  /**
   * Only people waiting for their first block or one they asked for within the window (`newUsers`), for the frequent scheduled run: a
   * deferral never alerts (the next frequent run is minutes away). The cap and the time budget apply as with `allExpired`.
   */
  newOnly?: boolean;
  /** `allowed_users.id` of the one person to build for; '' with `allExpired` or `newOnly` for everyone. */
  personId: string;
  fallbackOnly: boolean;
  model: string;
  dryRun: boolean;
  /** `--all-expired` and `--new-only` refuse to start when more people than this are due (default 25). */
  maxUsers?: number | undefined;
  /** Weeks in each block built (`blockWeeks(process.env.COACH_BLOCK_WEEKS)`, parsed by the CLI at startup); when omitted `buildForUser` reads its own `env`. */
  weeks?: number | undefined;
  /** A model client to use instead of the one `COACH_PROVIDER` selects (tests). */
  client?: ModelClient | undefined;
  /** Replaces `buildForUser` (tests). */
  build?: typeof buildForUser;
  /** One `YYYY-MM-DD` to use as today for everyone (tests, a fixed re-run). Default: each person's own day, from `now`. */
  today?: string;
  /** The instant the run reads as now, in each person's time zone; defaults to the real clock. */
  now?: Date;
  /** Milliseconds since the epoch, read for the time budget; defaults to `Date.now` (tests pass a fake clock). */
  clock?: () => number;
  /** When the run's time budget ends, in `clock` milliseconds (`COACH_TIME_BUDGET_MINUTES` after the CLI started); unset: no budget. */
  deadline?: number | undefined;
  log?: (message: string) => void;
  /** Where a fallback is reported at warn level; defaults to `log`. */
  warn?: (message: string) => void;
  /** Also log the full message of each failure (`messageOf`), which can carry database values: a local terminal only, never under Actions. */
  detail?: boolean;
}

/** Estimated dollars of one person's calls; null for a model with no known price (a run without a model uses none). */
function costOf(model: string | null, inputTokens: number, outputTokens: number): number | null {
  if (model === null || (inputTokens === 0 && outputTokens === 0)) return 0;
  try {
    return dollars(inputTokens, outputTokens, priceOf(model, {}));
  } catch {
    return null;
  }
}

/** Whether a request for a new block (UTC `YYYY-MM-DD HH:MI:SS`) is more than `REQUEST_URGENT_AFTER_DAYS` old on `today`. */
const requestIsOld = (requestedAt: string | null, today: string): boolean => requestedAt !== null && requestedAt.slice(0, 10) < addDays(today, -REQUEST_URGENT_AFTER_DAYS);

/**
 * A deferred person; urgent when the block ends on their today or earlier (or there is none): they were due on the
 * previous daily run too. A person due because they asked for a new block keeps their current block meanwhile, so
 * their deferral is urgent only once the request is more than `REQUEST_URGENT_AFTER_DAYS` old.
 */
const deferral = (p: DuePerson): Summary['deferred'][number] => {
  const blockOver = p.toDate === null || p.toDate <= p.today;
  if (p.requestedAt === null) return { person: shortId(p.id), urgent: blockOver };
  return { person: shortId(p.id), urgent: blockOver || requestIsOld(p.requestedAt, p.today), requested: true };
};

/** Who this run builds for: first blocks or a block requested in the last 3 hours (new-only), everyone due, or the one person. */
async function peopleToBuild(db: Db, args: BatchOptions, now: Date): Promise<DuePerson[]> {
  if (args.newOnly) return newUsers(db, now);
  if (args.allExpired) return dueUsers(db, args.today ?? now);
  // One `--user` person has no due date to read: if the budget ever deferred them, it is worth a look.
  return [{ id: args.personId, toDate: null, today: '', requestedAt: null }];
}

/** What one run shares while it visits each person. */
interface RunContext {
  db: Db;
  args: BatchOptions;
  now: Date;
  summary: Summary;
  say: (message: string) => void;
  timeLeft: (() => number) | undefined;
  labels: ReturnType<typeof loadEquipmentLabels>;
}

type Built = Awaited<ReturnType<typeof buildForUser>>;

const costText = (cost: number | null): string => (cost === null ? 'no price known for this model' : `about $${cost.toFixed(4)}`);

/** Throws when a run for everyone has more people due than `COACH_MAX_USERS_PER_RUN` allows. */
function refuseOverLimit(args: BatchOptions, due: DuePerson[]): void {
  const limit = args.maxUsers ?? DEFAULT_MAX_USERS_PER_RUN;
  if (!(args.allExpired || args.newOnly === true) || due.length <= limit) return;
  const dueList = due.map((p) => shortId(p.id)).join(', ');
  if (args.newOnly) {
    throw new RunLimitError(
      `${due.length} people onboarded or asked for a new block in the last ${NEW_PROFILE_WINDOW_HOURS} hours, above COACH_MAX_USERS_PER_RUN=${limit}: nothing was built. Raise the limit if expected, else find out why (docs/coach.md#block-automation; waiting: ${dueList})`,
    );
  }
  const asked = due.filter((p) => p.requestedAt !== null).length;
  throw new RunLimitError(
    `${due.length} people are due (${asked} of them asked for a new block), above COACH_MAX_USERS_PER_RUN=${limit}: nothing was built. Raise the limit if expected, else find out why (docs/coach.md#block-automation; due: ${dueList})`,
  );
}

function announceDue(say: RunContext['say'], args: BatchOptions, due: DuePerson[]): void {
  if (args.allExpired || args.newOnly === true) {
    if (due.length === 0)
      say(args.newOnly ? 'nobody is waiting for a first or requested block: nothing to do' : 'no schedule has expired or ends tomorrow, and nobody asked for a new block: nothing to do');
    else say(`due: ${due.map((p) => shortId(p.id)).join(', ')}`);
  }
  if (args.dryRun) say('dry run: everything runs except the save');
}

/** Adds tokens the model already used to the run's total (a person who then failed or was skipped cost money too) and returns their cost. */
function addUsage(summary: Summary, model: string | null, used: { inputTokens: number; outputTokens: number }): number | null {
  const cost = costOf(model, used.inputTokens, used.outputTokens);
  summary.usage.inputTokens += used.inputTokens;
  summary.usage.outputTokens += used.outputTokens;
  summary.usage.estimatedUsd = summary.usage.estimatedUsd === null || cost === null ? null : summary.usage.estimatedUsd + cost;
  return cost;
}

/** A new-only run's deferral never alerts: another run follows within the hour, and the daily run alerts for anyone still waiting. */
const deferOf = (args: BatchOptions, p: DuePerson): Summary['deferred'][number] => (args.newOnly ? { ...deferral(p), urgent: false } : deferral(p));

/**
 * The skip for a model outage while the current block still has days left (no month-long plan without briefs yet; the next
 * run tries again), or null. A requester's skip is urgent too once the request is old, as for a deferral.
 */
function outageSkip(args: BatchOptions, built: Built, entry: DuePerson, liveUntil: string | null, today: string): Summary['skipped'][number] | null {
  if (!(args.allExpired || args.newOnly) || built.mode !== 'model' || built.result.fallbackCause !== 'unavailable' || liveUntil === null || liveUntil < today) return null;
  return {
    person: shortId(entry.id),
    reason: `the model is unavailable (${built.result.fallbackReason}); the current block runs until ${liveUntil}, so the next run tries again`,
    urgent: liveUntil <= addDays(today, 2) || requestIsOld(entry.requestedAt, today),
  };
}

function savedBlock(person: string, built: Built, schedule: ReturnType<typeof planToSchedule>, used: { inputTokens: number; outputTokens: number }, cost: number | null): SavedBlock {
  const r = built.result;
  return {
    person,
    blockNumber: built.blockNumber,
    title: schedule.title,
    phase: built.phase,
    from_date: schedule.from_date,
    to_date: schedule.to_date,
    mode: built.mode,
    model: r.model,
    attempts: r.attempts,
    fallbackUsed: r.fallbackUsed,
    fallbackReason: r.fallbackReason,
    fallbackCause: r.fallbackCause,
    warnings: r.warnings.map((w) => w.rule),
    unreachable: r.unreachable.length,
    inputTokens: used.inputTokens,
    outputTokens: used.outputTokens,
    estimatedUsd: cost,
  };
}

/** Builds one person's block and saves it unless a dry run, recording the outcome in `ctx.summary`. */
async function buildPerson(ctx: RunContext, entry: DuePerson): Promise<void> {
  const { db, args, summary, say } = ctx;
  const person = shortId(entry.id);
  say(`--- ${person} ---`);
  try {
    const built = await (args.build ?? buildForUser)(db, {
      personId: entry.id,
      fallbackOnly: args.fallbackOnly,
      model: args.model,
      client: args.client,
      ...(args.weeks === undefined ? {} : { weeks: args.weeks }),
      log: say,
      warn: args.warn ?? say,
      detail: args.detail,
      timeLeft: ctx.timeLeft,
    });
    // Counted as soon as the model has answered: a save that then fails, or a person who is skipped, still cost these tokens.
    const used = built.result.usage ?? { inputTokens: 0, outputTokens: 0 };
    const cost = addUsage(summary, built.result.model, used);
    say(`${person}: ${used.inputTokens} input and ${used.outputTokens} output tokens, ${costText(cost)}`);
    // The budget ran out during this person's model calls: not an outage, and no fallback is saved; the next run takes them first.
    if (built.mode === 'model' && built.result.fallbackCause === 'budget') {
      summary.deferred.push(deferOf(args, entry));
      say(`time budget: ${person} deferred to the next run (it ran out during the model calls)`);
      return;
    }
    const today = args.today ?? todayIn(built.timezone ?? null, ctx.now);
    const current = await db.query('SELECT to_date FROM schedules WHERE user_id = $1', [built.userId]);
    const skip = outageSkip(args, built, entry, (current.rows[0]?.to_date as string | null | undefined) ?? null, today);
    if (skip) {
      summary.skipped.push(skip);
      return;
    }
    // The block replaces the live one as soon as it is saved, so it starts today.
    const schedule = planToSchedule({
      skeleton: built.skeleton,
      plan: built.plan,
      bank: built.bank,
      equipmentLabels: ctx.labels,
      fromDate: today,
      adjustments: built.adjustments,
      swap: built.swap,
      inputs: built.inputs,
      language: deploymentLanguage(),
    });
    if (!args.dryRun) {
      await saveBlock(db, {
        userId: built.userId,
        skeleton: built.skeleton,
        plan: built.plan,
        schedule,
        result: built.result,
        noteIds: built.noteIds,
        requestAt: built.request?.at ?? null,
      });
    }
    summary.saved.push(savedBlock(person, built, schedule, used, cost));
  } catch (error) {
    recordFailure(ctx, person, error);
  }
}

function recordFailure(ctx: RunContext, person: string, error: unknown): void {
  const { args, summary, say } = ctx;
  // The model ran, then no valid plan could be made from its answers or the fallback: those tokens were still spent.
  if (error instanceof NoValidPlanError && error.usage) {
    const cost = addUsage(summary, args.fallbackOnly ? null : args.model, error.usage);
    say(`${person}: ${error.usage.inputTokens} input and ${error.usage.outputTokens} output tokens before no valid plan was found, ${costText(cost)}`);
  }
  if (isUniqueViolation(error)) {
    summary.skipped.push({ person, reason: 'this block number was already saved by another run' });
    return;
  }
  summary.failed.push({ person, reason: reasonOf(error) });
  if (args.detail) say(`${person}: in full: ${messageOf(error)}`);
}

export async function runBatch(db: Db, args: BatchOptions): Promise<Summary> {
  const now = args.now ?? new Date();
  const say = args.log ?? (() => {});
  const clock = args.clock ?? Date.now;
  const { deadline } = args;
  const timeLeft = deadline === undefined ? undefined : () => deadline - clock();
  const due = await peopleToBuild(db, args, now);
  refuseOverLimit(args, due);
  announceDue(say, args, due);
  const summary: Summary = { dryRun: args.dryRun, saved: [], skipped: [], failed: [], usage: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0 }, deferred: [] };
  const ctx: RunContext = { db, args, now, summary, say, timeLeft, labels: loadEquipmentLabels() };
  for (const [index, entry] of due.entries()) {
    // Worth starting only while one full call and the database work fit (a heuristic: each call is also cut to the budget).
    if (timeLeft !== undefined && timeLeft() < PERSON_RESERVE_MS) {
      const rest = due.slice(index).map((p) => deferOf(args, p));
      summary.deferred.push(...rest);
      say(`time budget: ${rest.length} deferred to the next run: ${rest.map((d) => d.person).join(', ')}`);
      break;
    }
    await buildPerson(ctx, entry);
  }
  return summary;
}
