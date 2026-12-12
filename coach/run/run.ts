import { resolveUser, shortId } from '../../lib/identity/resolve.ts';
import { rowToProfile } from '../../lib/profile/row.ts';
import { loadBank } from '../bank.ts';
import { blockWeeks, MAX_SESSION_NOTES } from '../config.ts';
import { loadExclusions, loadFeedback, loadPreferences } from '../history/choices.ts';
import { loadFacts } from '../history/facts.ts';
import { loadBlockHistory, phaseHistory } from '../history/ledger.ts';
import type { BlockRequest } from '../history/request.ts';
import { readRequest, requestLine } from '../history/request.ts';
import { lastTimeFor } from '../history/sets.ts';
import { deploymentLanguage } from '../i18n/index.ts';
import type { GenerateResult } from '../model/generate.ts';
import { generateBlock } from '../model/generate.ts';
import type { ModelClient } from '../model/llm.ts';
import { createModelClient, modelSetupProblem } from '../model/provider.ts';
import { adapt } from '../plan/adapt.ts';
import { nextPhase } from '../plan/phase.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import { needsStableMains } from '../select/candidates.ts';
import { chooseDeterministic, seedFor } from '../select/fallback.ts';
import { dislikedIds } from '../select/preferences.ts';
import { ratingsUsed, withRatings } from '../select/ratingsUsed.ts';
import { prepareSkeleton } from '../select/repair.ts';
import type { SwapContext } from '../select/swapOptions.ts';
import type { AdaptResult, BankEntry, Db, Plan, Profile, Skeleton, Violation, Warning } from '../types.ts';
import { RunError } from '../types.ts';
import type { CoachInputs } from './schedule.ts';
import { titleNumber } from './schedule.ts';

/** How a plan was chosen, in one shape for a model run and a fallback-only run. */
interface RunResult {
  /** Null for a run without a model. */
  model: string | null;
  promptVersion: string | null;
  inputHash: string | null;
  usage: GenerateResult['usage'] | null;
  attempts: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  fallbackCause: GenerateResult['fallbackCause'];
  warnings: Violation[];
  fixedSlots: string[];
  unreachable: Warning[];
}

export interface BuiltBlock {
  /** The short id of the person (`shortId`): safe in logs and in the run summary. */
  person: string;
  userId: string;
  /** The person's IANA time zone (`preferences.timezone`); null while the app has not sent one (the coach then counts days in UTC). */
  timezone: string | null;
  blockNumber: number;
  phase: Skeleton['phase'];
  adjustments: AdaptResult;
  mode: 'model' | 'fallback-only';
  skeleton: Skeleton;
  plan: Plan;
  result: RunResult;
  bank: BankEntry[];
  /** The filters the candidates were built with, for the swap options the schedule stores. */
  swap: SwapContext;
  /** The person's open request for a new block (`request_new_block`) as read before planning; null when none. */
  request: BlockRequest | null;
  /** What the block was built from, stored on the schedule as `inputs` ("What the coach used for this block"). */
  inputs: CoachInputs;
  /**
   * Ids of the pending session notes the model was shown (the newest `MAX_SESSION_NOTES` non-blank
   * ones), and only when the plan carries model-written briefs; the save consumes exactly these.
   * A plan chosen without a model consumes nothing, so the notes wait for the next block.
   */
  noteIds: number[];
}

/**
 * The person's saved training profile (`preferences`), checked: every field the planner needs is present and of the
 * right type. `row` is the raw row and `saved` the parsed one (`rowToProfile`), for the notes and the time zone.
 * Throws an `Error` with a message fit to print otherwise.
 */
export async function loadProfile(db: Db, userId: string, person: string): Promise<{ profile: Profile; row: Record<string, unknown>; saved: Record<string, unknown> }> {
  const prefs = await db.query('SELECT * FROM preferences WHERE user_id = $1', [userId]);
  const row = prefs.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new RunError(`"${person}" has no saved training profile`);
  const saved: Record<string, unknown> = { ...rowToProfile(row) };
  const missing = ['experience', 'goal', 'days_min', 'days_max', 'session_minutes', 'equipment'].filter((f) => {
    const v = saved[f];
    return v === null || v === undefined || (Array.isArray(v) && v.length === 0);
  });
  if (missing.length > 0) throw new RunError(`the profile of "${person}" is incomplete; missing: ${missing.join(', ')}`);
  const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
  const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
  const wrong = [
    ['experience', typeof saved.experience === 'string'],
    ['goal', typeof saved.goal === 'string'],
    ['days_min', isInt(saved.days_min)],
    ['days_max', isInt(saved.days_max)],
    ['session_minutes', isInt(saved.session_minutes)],
    ['equipment', isStrings(saved.equipment)],
    ['avoid_equipment', saved.avoid_equipment === null || saved.avoid_equipment === undefined || isStrings(saved.avoid_equipment)],
    ['injuries', saved.injuries === null || saved.injuries === undefined || isStrings(saved.injuries)],
  ]
    .filter(([, ok]) => !ok)
    .map(([field]) => field);
  if (wrong.length > 0) throw new RunError(`the profile of "${person}" has values of the wrong type: ${wrong.join(', ')}`);
  const profile = {
    experience: saved.experience,
    goal: saved.goal,
    days_min: saved.days_min,
    days_max: saved.days_max,
    session_minutes: saved.session_minutes,
    equipment: saved.equipment,
    avoid_equipment: saved.avoid_equipment ?? [],
    injuries: saved.injuries ?? [],
  } as Profile;
  return { profile, row, saved };
}

/** The N of the saved schedule's `Workout N` title; 0 when there is none or it cannot be read. */
function liveNumber(content: unknown): number {
  if (typeof content !== 'string') return 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return 0; // not JSON: it names no number (enrichment reports such a schedule)
  }
  const title = typeof parsed === 'object' && parsed !== null ? (parsed as { title?: unknown }).title : undefined;
  return typeof title === 'string' ? (titleNumber(title) ?? 0) : 0;
}

/**
 * Everything up to a plan for one person, with no write: the profile checks, the block number
 * (the highest of `blocks.number` and the live `Workout N`, plus one) and phase, the facts, the skeleton, the
 * candidates, the pending notes, and then the model (or the deterministic fallback). Throws an
 * `Error` with a message fit to print when the person cannot be planned for.
 */
export async function buildForUser(
  db: Db,
  {
    personId,
    fallbackOnly,
    model,
    client,
    env = process.env,
    weeks,
    log = () => {},
    warn = log,
    detail = false,
    timeLeft,
  }: {
    /** `allowed_users.id` in full. */
    personId: string;
    fallbackOnly: boolean;
    model: string;
    /** A model client to use instead of the one `COACH_PROVIDER` selects (tests). */
    client?: ModelClient | undefined;
    /** Where `COACH_PROVIDER`, the key and the base URL are read from; a test passes its own so a developer's shell cannot change the result. */
    env?: Record<string, string | undefined>;
    /** Weeks in the block; when omitted, `COACH_BLOCK_WEEKS` in `env` (four if unset). A bad value throws before any work. */
    weeks?: number | undefined;
    log?: (message: string) => void;
    /** Where a fallback is reported (warn level); defaults to `log`. */
    warn?: (message: string) => void;
    /** Also report the model API's own message of a fallback (`modelErrorDetail`): a local terminal only, never under CI. */
    detail?: boolean | undefined;
    /** Milliseconds left in the run's time budget, for each model call's timeout (`generateBlock`); unset: no budget. */
    timeLeft?: (() => number) | undefined;
  },
): Promise<BuiltBlock> {
  const blockLength = weeks ?? blockWeeks(env.COACH_BLOCK_WEEKS);
  const person = shortId(personId);
  const { userId } = await resolveUser(db, personId);
  if (userId === null) throw new RunError(`"${person}" has not signed in yet; a block can only be generated after they have`);

  const { profile, row, saved } = await loadProfile(db, userId, person);

  const bank = loadBank();
  const history = await loadBlockHistory(db, userId);
  const highest = await db.query('SELECT MAX(number) AS highest FROM blocks WHERE user_id = $1', [userId]);
  // The live schedule's `Workout N` counts too: one with no block row yet (the batch's enrichment records it first; a
  // dry run or coach:generate does not) must not be followed by a lower number.
  const live = await db.query('SELECT content FROM schedules WHERE user_id = $1', [userId]);
  const blockNumber = Math.max(Number(highest.rows[0]?.highest ?? 0), liveNumber(live.rows[0]?.content)) + 1;
  const phase = nextPhase(phaseHistory(history)[0]);
  const facts = await loadFacts(db, userId, { daysMin: profile.days_min, daysMax: profile.days_max, sessionMinutes: profile.session_minutes });
  const adjustments = adapt(facts);
  // Counts only: the log is public on a public repository, so no training history or exercise of the person goes in it.
  log(`block ${blockNumber}, phase ${phase}, ${history.length} past blocks`);

  // What the person excluded never reaches a pool: the model, the fallback and the swap options all choose from the filtered pools.
  const excluded = [...new Set((await loadExclusions(db, userId)).map((x) => x.exerciseId))].sort();
  if (excluded.length > 0) log(`${excluded.length} excluded exercise${excluded.length === 1 ? '' : 's'}`);

  // The newest rating of each exercise steers the order of every list: candidates, fallback, swap options.
  const preferences = await loadPreferences(db, userId, bank);

  const planned = buildSkeleton({ profile, phase, blockNumber, bank, adjustments, blockWeeks: blockLength });
  const swap: SwapContext = {
    profile,
    history,
    dropCandidates: new Set([...adjustments.dropCandidates, ...excluded]),
    stableMains: needsStableMains(profile, adjustments),
    preferences,
  };
  const prepared = prepareSkeleton({
    skeleton: planned,
    profile,
    bank,
    history,
    stalled: new Set(adjustments.forceRotate),
    dropCandidates: swap.dropCandidates,
    stableMains: swap.stableMains,
    preferences,
    // A main lift the person rated Not for me is not anchored again; its slot is ranked, where it comes last.
    unanchor: dislikedIds(preferences),
  });

  const pending = await db.query('SELECT id::int AS id, text FROM session_notes WHERE user_id = $1 AND consumed_at IS NULL ORDER BY created_at, id', [userId]);
  const notes = {
    injury_note: saved.injury_note as string | null,
    avoid_note: saved.avoid_note as string | null,
    favourites_note: saved.favourites_note as string | null,
    remarks: saved.remarks as string | null,
    sessionNotes: pending.rows.map((r) => String(r.text)),
    exerciseFeedback: await loadFeedback(db, userId),
  };
  // The notes the prompt will send: the same filter and cut as the prompt builder (coach/model/prompt.ts).
  const shownNoteIds = pending.rows
    .filter((r) => String(r.text).trim() !== '')
    .slice(-MAX_SESSION_NOTES)
    .map((r) => Number(r.id));

  const seed = seedFor(userId, blockNumber);
  // The stalled list the person is told about is what the candidates really rotated (never an anchored main lift, capped).
  const applied: AdaptResult = { ...adjustments, forceRotate: prepared.rotatedStalled, ...(excluded.length > 0 ? { excluded } : {}) };
  const timezone = typeof row.timezone === 'string' && row.timezone !== '' ? row.timezone : null;
  const request = readRequest(row, warn);
  if (request) log('a new block was requested');
  const base = { person, userId, timezone, blockNumber, phase, bank, swap, request };
  const inputsFor = (planner: CoachInputs['planner']): CoachInputs => ({
    profile: {
      experience: profile.experience,
      goal: profile.goal,
      days_min: profile.days_min,
      days_max: profile.days_max,
      session_minutes: profile.session_minutes,
      equipment_count: profile.equipment.length,
    },
    adherence: facts.adherence === null ? null : Math.round(facts.adherence * 100) / 100,
    avg_effort: facts.avgEffort === null ? null : Math.round(facts.avgEffort * 10) / 10,
    planner,
    ...(request ? { request: { reason: request.reason } } : {}),
  });
  // Where the ratings changed the final plan against the newest coach block: the "Used your ratings" reason.
  const adjustmentsFor = (plan: Plan): AdaptResult =>
    withRatings(applied, ratingsUsed({ plan, candidates: prepared.candidates, history, bank, preferences, releasedAnchors: prepared.releasedAnchors }));

  if (fallbackOnly) {
    log('fallback only: no model call');
    const fb = chooseDeterministic({ skeleton: prepared.skeleton, candidates: prepared.candidates, profile, bank, history, seed, preferences });
    return {
      ...base,
      adjustments: adjustmentsFor(fb.plan),
      inputs: inputsFor('fallback'),
      noteIds: [],
      mode: 'fallback-only',
      skeleton: fb.skeleton,
      plan: fb.plan,
      result: {
        model: null,
        promptVersion: null,
        inputHash: null,
        usage: null,
        attempts: 0,
        fallbackUsed: true,
        fallbackReason: 'requested with --fallback-only',
        fallbackCause: null,
        warnings: fb.warnings,
        fixedSlots: [],
        unreachable: fb.unreachable,
      },
    };
  }

  const problem = client ? null : modelSetupProblem(env, model);
  if (problem) throw new RunError(problem);
  log(`asking ${model}`);
  const generated = await generateBlock({
    skeleton: prepared.skeleton,
    candidates: prepared.candidates,
    profile,
    bank,
    history,
    // A requested block tells the model so in one line of its facts; the fallback planner never reads it.
    facts: request ? { ...facts, lines: [...facts.lines, requestLine(request)] } : facts,
    notes,
    lastTime: lastTimeFor(
      facts.setHistory,
      Object.values(prepared.candidates).flatMap((list) => list.map((c) => c.id)),
    ),
    client: client ?? createModelClient(env, model),
    model,
    seed,
    preferences,
    timeLeft,
    // The same language `runBatch` writes the schedule in (coach/run/batch.ts).
    language: deploymentLanguage(),
  });
  log(
    `model run: ${generated.attempts} attempt${generated.attempts === 1 ? '' : 's'}, last stop reason ${generated.stopReason ?? 'none'}, ${generated.usage.outputTokens} output tokens, ${generated.usage.inputTokens} input tokens`,
  );
  if (generated.fallbackUsed) warn(`fallback used (${generated.fallbackCause ?? 'unknown'}): ${generated.fallbackReason ?? 'no reason given'}`);
  if (detail && generated.modelErrorDetail) warn(`the model call failed, in full: ${generated.modelErrorDetail}`);
  const { plan, skeleton: finalSkeleton, modelErrorDetail: _detail, ...result } = generated;
  const modelWroteBriefs = Object.keys(plan.briefs ?? {}).length > 0;
  return {
    ...base,
    adjustments: adjustmentsFor(plan),
    inputs: inputsFor(result.fallbackUsed ? 'fallback' : 'model'),
    noteIds: modelWroteBriefs ? shownNoteIds : [],
    mode: 'model',
    skeleton: finalSkeleton,
    plan,
    result,
  };
}
