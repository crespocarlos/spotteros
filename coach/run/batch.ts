import { shortId } from '../../lib/identity/resolve.ts';
import { loadBank } from '../bank.ts';
import { DEFAULT_MAX_USERS_PER_RUN } from '../config.ts';
import { addDays, todayIn } from '../dates.ts';
import { dueUsers } from '../history/due.ts';
import type { GenerateResult } from '../model/generate.ts';
import type { ModelClient } from '../model/llm.ts';
import { dollars, priceOf } from '../model/prices.ts';
import type { Db, Skeleton } from '../types.ts';
import { NoValidPlanError } from '../types.ts';
import { enrichForUser } from './enrich.ts';
import { saveBlock } from './persist.ts';
import { buildForUser } from './run.ts';
import { loadEquipmentLabels, planToSchedule } from './schedule.ts';

const isUniqueViolation = (error: unknown): boolean => typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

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
  warnings: string[];
  unreachable: string[];
  /** Tokens the model calls of this person used, summed over every attempt (0 without a model). */
  inputTokens: number;
  outputTokens: number;
  /** Dollars at the list price of the model; null when no price is known for it. An estimate: the bill is your model provider's. */
  estimatedUsd: number | null;
}

/** More people are due than `COACH_MAX_USERS_PER_RUN` allows: the run refuses to start. */
export class RunLimitError extends Error {}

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
}

/** One schedule enriched, as printed in the run's JSON summary. */
interface EnrichedSchedule {
  person: string;
  title: string;
  /** The block it now names; null in a dry run that would insert one. */
  blockId: number | null;
  insertedBlock: boolean;
  /** Exercise names no bank entry matches: they stay without an id and without alternatives. */
  unresolved: string[];
}

export interface BatchOptions {
  allExpired: boolean;
  /** `allowed_users.id` of the one person to build for; '' with `allExpired` or `enrichOnly` for everyone. */
  personId: string;
  fallbackOnly: boolean;
  model: string;
  dryRun: boolean;
  /** Only enrich live schedules (`enrichSchedules`): no block is built and no model is called. */
  enrichOnly?: boolean;
  /** `--all-expired` refuses to start when more people than this are due (default 25). */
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
  log?: (message: string) => void;
  /** Where a fallback is reported at warn level; defaults to `log`. */
  warn?: (message: string) => void;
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

export async function runBatch(db: Db, args: BatchOptions): Promise<Summary> {
  const now = args.now ?? new Date();
  /** The calendar day of a person in their own zone (UTC while unset), unless a fixed date was given. */
  const todayFor = (timezone: string | null): string => args.today ?? todayIn(timezone, now);
  const say = args.log ?? (() => {});
  const build = args.build ?? buildForUser;
  const ids = args.enrichOnly ? [] : args.allExpired ? await dueUsers(db, args.today ?? now) : [args.personId];
  const dueList = ids.map(shortId).join(', ');
  const limit = args.maxUsers ?? DEFAULT_MAX_USERS_PER_RUN;
  if (!args.enrichOnly && args.allExpired && ids.length > limit) {
    throw new RunLimitError(
      `${ids.length} people are due, above COACH_MAX_USERS_PER_RUN=${limit}: nothing was built. If that many blocks are expected, run again with a higher limit; otherwise find out why so many schedules ended (due: ${dueList})`,
    );
  }
  if (args.allExpired && !args.enrichOnly) say(ids.length === 0 ? 'no schedule has expired or ends tomorrow: nothing to do' : `due: ${dueList}`);
  if (args.dryRun) say('dry run: everything runs except the save');
  const summary: Summary = { dryRun: args.dryRun, saved: [], skipped: [], failed: [], usage: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0 }, enriched: [], enrichSkipped: [] };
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
  // numbered, so the history is recorded and the numbering continues after N.
  try {
    await enrichSchedules(db, summary, { personId: args.allExpired || (args.enrichOnly && !args.personId) ? null : args.personId, dryRun: args.dryRun, labels, say });
  } catch (error) {
    // The step's setup (the people query, the bank) failed: the block step still runs.
    summary.enrichSkipped.push({ person: '', status: 'failed', reason: messageOf(error) });
    say(`enrichment did not run: ${messageOf(error)}`);
  }

  for (const personId of ids) {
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
      });
      // Counted as soon as the model has answered: a save that then fails, or a person who is skipped, still cost these tokens.
      const used = built.result.usage ?? { inputTokens: 0, outputTokens: 0 };
      const cost = count(built.result.model, used);
      say(`${person}: ${used.inputTokens} input and ${used.outputTokens} output tokens, ${cost === null ? 'no price known for this model' : `about $${cost.toFixed(4)}`}`);
      const today = todayFor(built.timezone ?? null);
      const current = await db.query('SELECT to_date FROM schedules WHERE user_id = $1', [built.userId]);
      const liveUntil = (current.rows[0]?.to_date as string | null | undefined) ?? null;
      // The model could not be reached or answered with an HTTP error: do not set a month-long plan
      // without briefs while the person's current block still has days left. The run is daily, so it
      // tries again tomorrow; once the block has ended (or there is none) the fallback is saved.
      if (args.allExpired && built.mode === 'model' && built.result.fallbackCause === 'unavailable' && liveUntil !== null && liveUntil >= today) {
        summary.skipped.push({
          person,
          reason: `the model is unavailable (${built.result.fallbackReason}); the current block runs until ${liveUntil}, so the next run tries again`,
          urgent: liveUntil <= addDays(today, 2),
        });
        continue;
      }
      // The block replaces the live one as soon as it is saved, so it starts today.
      const fromDate = today;
      const schedule = planToSchedule({ skeleton: built.skeleton, plan: built.plan, bank: built.bank, equipmentLabels: labels, fromDate, adjustments: built.adjustments, swap: built.swap });
      if (!args.dryRun) {
        await saveBlock(db, { userId: built.userId, skeleton: built.skeleton, plan: built.plan, schedule, result: built.result, noteIds: built.noteIds });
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
        warnings: r.warnings.map((w) => `${w.rule}: ${w.detail}`),
        unreachable: r.unreachable.map((u) => u.message),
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
      else summary.failed.push({ person, reason: messageOf(error) });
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
  { personId, dryRun, labels, say }: { personId: string | null; dryRun: boolean; labels: Readonly<Record<string, string>>; say: (message: string) => void },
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
        summary.enriched.push({ person: who, title: outcome.title, blockId: outcome.blockId, insertedBlock: outcome.insertedBlock, unresolved: outcome.unresolved });
        say(`${who}: ${dryRun ? 'would enrich' : 'enriched'} ${outcome.title}${outcome.insertedBlock ? ' (a legacy block row added)' : ''}`);
      } else if (outcome.status === 'refused') {
        summary.enrichSkipped.push({ person: who, status: 'refused', reason: outcome.reason });
        say(`${who}: not enriched: ${outcome.reason}`);
      }
    } catch (error) {
      summary.enrichSkipped.push({ person: who, status: 'failed', reason: messageOf(error) });
      say(`${who}: enrichment failed: ${messageOf(error)}`);
    }
  }
}
