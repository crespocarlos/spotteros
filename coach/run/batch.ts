import { PublicError } from '../../lib/errors.ts';
import { shortId } from '../../lib/identity/resolve.ts';
import { loadBank } from '../bank.ts';
import { DEFAULT_MAX_USERS_PER_RUN, PERSON_RESERVE_MS, REQUEST_URGENT_AFTER_DAYS } from '../config.ts';
import { addDays, todayIn } from '../dates.ts';
import type { DuePerson } from '../history/due.ts';
import { dueUsers, NEW_PROFILE_WINDOW_HOURS, newUsers } from '../history/due.ts';
import { deploymentLanguage } from '../i18n/index.ts';
import type { GenerateResult } from '../model/generate.ts';
import type { ModelClient } from '../model/llm.ts';
import { dollars, priceOf } from '../model/prices.ts';
import type { Db, Skeleton } from '../types.ts';
import { NoValidPlanError, RunError } from '../types.ts';
import { enrichForUser } from './enrich.ts';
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
 * Why a person or the run failed, fit for the Actions log, the job summary and the alert issue (public on a public
 * repository). Only a `PublicError` (`RunError`, `ResolveError`, the database URL and `DATABASE_TLS` refusals) prints its message; they name a person by short
 * id only. No valid plan is its rule names (the details name exercises and injury tags), a database error its
 * SQLSTATE and class (its message can quote values: `22P02` quotes the input, a failed login names the user), any
 * other coded error its code when the code is plain (its message can name the host), and anything else its type.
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
  /** Live schedules that got (or, in a dry run, would get) what a new block carries (`enrichForUser`). */
  enriched: EnrichedSchedule[];
  /**
   * Schedules enrichment left alone: `refused` (`enrichForUser` found it unsafe: its block row differs, indexes are
   * partly stored, no block number or dates) or `failed` (an error, including the step's own
   * setup, with person `''`). Each is an alert reason (`alerts.ts`).
   */
  enrichSkipped: { person: string; status: 'refused' | 'failed'; reason: string }[];
  /**
   * Due people the run's time budget did not reach: never started because less than `PERSON_RESERVE_MS` was left, or
   * started and the budget ran out during their model calls (`fallbackCause: 'budget'`; nothing saved). Their block
   * stays as it is, so the next run reaches them first (`dueUsers` order).
   * `urgent`: the live block ends today or earlier, or there is none, so the person was already due on the
   * previous daily run and is still waiting (an alert); otherwise only informational. `requested`: due because they
   * asked for a new block; urgent then also when the request is more than `REQUEST_URGENT_AFTER_DAYS` old.
   */
  deferred: { person: string; urgent: boolean; requested?: true }[];
}

/** One schedule enriched, as printed in the run's JSON summary. */
interface EnrichedSchedule {
  person: string;
  title: string;
  /** The block it now names; null in a dry run that would insert one. */
  blockId: number | null;
  insertedBlock: boolean;
  /** How many exercise names no bank entry matches: they stay without an id and without alternatives. */
  unresolved: number;
}

export interface BatchOptions {
  allExpired: boolean;
  /**
   * Only people waiting for their first block or one they asked for within the window (`newUsers`), for the frequent scheduled run: no enrichment, and a
   * deferral never alerts (the next frequent run is minutes away). The cap and the time budget apply as with `allExpired`.
   */
  newOnly?: boolean;
  /** `allowed_users.id` of the one person to build for; '' with `allExpired`, `newOnly` or `enrichOnly` for everyone. */
  personId: string;
  fallbackOnly: boolean;
  model: string;
  dryRun: boolean;
  /** Only enrich live schedules (`enrichSchedules`): no block is built and no model is called. */
  enrichOnly?: boolean;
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

/** Who this run builds for: nobody (enrich-only), first blocks or a block requested in the last 3 hours (new-only), everyone due, or the one person. */
async function peopleToBuild(db: Db, args: BatchOptions, now: Date): Promise<DuePerson[]> {
  if (args.enrichOnly) return [];
  if (args.newOnly) return newUsers(db, now);
  if (args.allExpired) return dueUsers(db, args.today ?? now);
  // One `--user` person has no due date to read: if the budget ever deferred them, it is worth a look.
  return [{ id: args.personId, toDate: null, today: '', requestedAt: null }];
}

export async function runBatch(db: Db, args: BatchOptions): Promise<Summary> {
  const now = args.now ?? new Date();
  /** The calendar day of a person in their own zone (UTC while unset), unless a fixed date was given. */
  const todayFor = (timezone: string | null): string => args.today ?? todayIn(timezone, now);
  const say = args.log ?? (() => {});
  const sayDetail = (who: string, error: unknown) => {
    if (args.detail) say(`${who}: in full: ${messageOf(error)}`);
  };
  const build = args.build ?? buildForUser;
  const clock = args.clock ?? Date.now;
  const { deadline } = args;
  const timeLeft = deadline === undefined ? undefined : () => deadline - clock();
  const due = await peopleToBuild(db, args, now);
  const ids = due.map((p) => p.id);
  const dueList = ids.map(shortId).join(', ');
  const limit = args.maxUsers ?? DEFAULT_MAX_USERS_PER_RUN;
  const everyone = !args.enrichOnly && (args.allExpired || args.newOnly === true);
  if (everyone && ids.length > limit && args.newOnly) {
    throw new RunLimitError(
      `${ids.length} people finished onboarding or asked for a new block in the last ${NEW_PROFILE_WINDOW_HOURS} hours, above COACH_MAX_USERS_PER_RUN=${limit}: nothing was built. If that many are expected, run again with a higher limit or leave them to the daily run; otherwise find out who enrolled them or why so many asked (waiting: ${dueList})`,
    );
  }
  if (everyone && ids.length > limit) {
    throw new RunLimitError(
      `${ids.length} people are due (${due.filter((p) => p.requestedAt !== null).length} of them asked for a new block), above COACH_MAX_USERS_PER_RUN=${limit}: nothing was built. If that many blocks are expected, run again with a higher limit; otherwise find out why so many schedules ended or so many people asked (due: ${dueList})`,
    );
  }
  if (everyone && ids.length === 0)
    say(args.newOnly ? 'nobody is waiting for a first or requested block: nothing to do' : 'no schedule has expired or ends tomorrow, and nobody asked for a new block: nothing to do');
  else if (everyone) say(`due: ${dueList}`);
  if (args.dryRun) say('dry run: everything runs except the save');
  const summary: Summary = {
    dryRun: args.dryRun,
    saved: [],
    skipped: [],
    failed: [],
    usage: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0 },
    enriched: [],
    enrichSkipped: [],
    deferred: [],
  };
  const labels = loadEquipmentLabels();

  /** Add tokens the model already used to the run's total (a person who then failed or was skipped cost money too). */
  const count = (model: string | null, used: { inputTokens: number; outputTokens: number }): number | null => {
    const cost = costOf(model, used.inputTokens, used.outputTokens);
    summary.usage.inputTokens += used.inputTokens;
    summary.usage.outputTokens += used.outputTokens;
    summary.usage.estimatedUsd = summary.usage.estimatedUsd === null || cost === null ? null : summary.usage.estimatedUsd + cost;
    return cost;
  };

  // Enrichment first: a live `Workout N` with no block row gets its `legacy` row before a due person's next block is
  // numbered, so the history is recorded and the numbering continues after N. A new-only run skips it: a first block has
  // no schedule to enrich, and a requester's live schedule was already enriched by a daily run (every daily run enriches
  // every live schedule, and every block the coach saves has its row), so only a legacy schedule not yet seen by any
  // daily run since the upgrade could be replaced without its `legacy` row (accepted: the window is one day, once).
  try {
    if (!args.newOnly) {
      await enrichSchedules(db, summary, { personId: args.allExpired || (args.enrichOnly && !args.personId) ? null : args.personId, dryRun: args.dryRun, labels, say, sayDetail });
    }
  } catch (error) {
    // The step's setup (the people query, the bank) failed: the block step still runs.
    summary.enrichSkipped.push({ person: '', status: 'failed', reason: reasonOf(error) });
    say(`enrichment did not run: ${reasonOf(error)}`);
    sayDetail('enrichment', error);
  }

  // A new-only run is followed by another within the hour, and the daily run alerts for anyone still without a block.
  const defer = (p: DuePerson): Summary['deferred'][number] => (args.newOnly ? { ...deferral(p), urgent: false } : deferral(p));

  for (const [index, entry] of due.entries()) {
    const personId = entry.id;
    // Worth starting only while one full call and the database work fit (a heuristic: each call is also cut to the budget).
    if (timeLeft !== undefined && timeLeft() < PERSON_RESERVE_MS) {
      const rest = due.slice(index).map(defer);
      summary.deferred.push(...rest);
      say(`time budget: ${rest.length} deferred to the next run: ${rest.map((d) => d.person).join(', ')}`);
      break;
    }
    const person = shortId(personId);
    say(`--- ${person} ---`);
    try {
      const built = await build(db, {
        personId,
        fallbackOnly: args.fallbackOnly,
        model: args.model,
        client: args.client,
        ...(args.weeks === undefined ? {} : { weeks: args.weeks }),
        log: say,
        warn: args.warn ?? say,
        detail: args.detail,
        timeLeft,
      });
      // Counted as soon as the model has answered: a save that then fails, or a person who is skipped, still cost these tokens.
      const used = built.result.usage ?? { inputTokens: 0, outputTokens: 0 };
      const cost = count(built.result.model, used);
      say(`${person}: ${used.inputTokens} input and ${used.outputTokens} output tokens, ${cost === null ? 'no price known for this model' : `about $${cost.toFixed(4)}`}`);
      // The budget ran out during this person's model calls: not an outage, and no fallback is saved; the next run takes them first.
      if (built.mode === 'model' && built.result.fallbackCause === 'budget') {
        summary.deferred.push(defer(entry));
        say(`time budget: ${person} deferred to the next run (it ran out during the model calls)`);
        continue;
      }
      const today = todayFor(built.timezone ?? null);
      const current = await db.query('SELECT to_date FROM schedules WHERE user_id = $1', [built.userId]);
      const liveUntil = (current.rows[0]?.to_date as string | null | undefined) ?? null;
      // The model could not be reached or answered with an HTTP error: do not set a month-long plan
      // without briefs while the person's current block still has days left. The run is daily, so it
      // tries again tomorrow; once the block has ended (or there is none) the fallback is saved.
      // The same for a requested block in a new-only run (a first block has no live one). A requester's skip is
      // urgent too once the request is old, as for a deferral (`requestIsOld`).
      if ((args.allExpired || args.newOnly) && built.mode === 'model' && built.result.fallbackCause === 'unavailable' && liveUntil !== null && liveUntil >= today) {
        summary.skipped.push({
          person,
          reason: `the model is unavailable (${built.result.fallbackReason}); the current block runs until ${liveUntil}, so the next run tries again`,
          urgent: liveUntil <= addDays(today, 2) || requestIsOld(entry.requestedAt, today),
        });
        continue;
      }
      // The block replaces the live one as soon as it is saved, so it starts today.
      const fromDate = today;
      const schedule = planToSchedule({
        skeleton: built.skeleton,
        plan: built.plan,
        bank: built.bank,
        equipmentLabels: labels,
        fromDate,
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
      const r = built.result;
      summary.saved.push({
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
      });
    } catch (error) {
      // The model ran, then no valid plan could be made from its answers or the fallback: those tokens were still spent.
      if (error instanceof NoValidPlanError && error.usage) {
        const cost = count(args.fallbackOnly ? null : args.model, error.usage);
        say(
          `${person}: ${error.usage.inputTokens} input and ${error.usage.outputTokens} output tokens before no valid plan was found, ${cost === null ? 'no price known for this model' : `about $${cost.toFixed(4)}`}`,
        );
      }
      if (isUniqueViolation(error)) summary.skipped.push({ person, reason: 'this block number was already saved by another run' });
      else {
        summary.failed.push({ person, reason: reasonOf(error) });
        sayDetail(person, error);
      }
    }
  }
  // A schedule enrichment left alone is replaced by the block saved (or, in a dry run, that would be saved) for the
  // same person: nothing is left to alert about.
  const replaced = new Set(summary.saved.map((s) => s.person));
  summary.enrichSkipped = summary.enrichSkipped.filter((e) => !replaced.has(e.person));
  return summary;
}

/**
 * Before the block step: give every live schedule that lacks them (`needsEnrichment`) what a new block carries, each
 * person in their own transaction (`enrichForUser`), so one failure stops no one else. `personId` limits it to one person.
 * No model call, and not counted toward `COACH_MAX_USERS_PER_RUN`. A schedule that has the fields is read and left alone.
 */
async function enrichSchedules(
  db: Db,
  summary: Summary,
  {
    personId,
    dryRun,
    labels,
    say,
    sayDetail,
  }: { personId: string | null; dryRun: boolean; labels: Readonly<Record<string, string>>; say: (message: string) => void; sayDetail: (who: string, error: unknown) => void },
): Promise<void> {
  const people = await db.query(
    `SELECT au.id, au.user_id FROM allowed_users au JOIN schedules s ON s.user_id = au.user_id
     WHERE au.removed_at IS NULL AND au.user_id IS NOT NULL AND ($1::uuid IS NULL OR au.id = $1::uuid) ORDER BY au.id`,
    [personId],
  );
  const bank = loadBank();
  for (const row of people.rows) {
    const who = shortId(row.id);
    try {
      const outcome = await enrichForUser(db, { userId: String(row.user_id), person: who, equipmentLabels: labels, bank, dryRun });
      if (outcome.status === 'enriched') {
        summary.enriched.push({ person: who, title: outcome.title, blockId: outcome.blockId, insertedBlock: outcome.insertedBlock, unresolved: outcome.unresolved.length });
        say(`${who}: ${dryRun ? 'would enrich' : 'enriched'} ${outcome.title}${outcome.insertedBlock ? ' (a legacy block row added)' : ''}`);
      } else if (outcome.status === 'refused') {
        summary.enrichSkipped.push({ person: who, status: 'refused', reason: outcome.reason });
        say(`${who}: not enriched: ${outcome.reason}`);
      }
    } catch (error) {
      summary.enrichSkipped.push({ person: who, status: 'failed', reason: reasonOf(error) });
      say(`${who}: enrichment failed: ${reasonOf(error)}`);
      sayDetail(who, error);
    }
  }
}
