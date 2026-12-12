import { writeFileSync } from 'node:fs';
import { catalogSyncProblems } from '../../db/catalog-sync.ts';
import { createDb } from '../../lib/db/client.ts';
import { inCi } from '../../lib/env/ci.ts';
import { loadLocalEnv } from '../../lib/env/load-env.ts';
import { resolveUser } from '../../lib/identity/resolve.ts';
import { blockWeeks, fallbackOnlyMode, maxUsersPerRun, timeBudgetMinutes } from '../config.ts';
import { defaultModelOf, modelSetupProblem, providerOf } from '../model/provider.ts';
import { buildAlert, onboardedWithoutSchedule, renderSummary, unknownZones } from '../run/alerts.ts';
import type { Summary } from '../run/batch.ts';
import { messageOf, reasonOf, runBatch } from '../run/batch.ts';
import { requireCatalogSynced, requireSchema } from '../run/schema.ts';

/** The time budget counts from process start: the connection and the enrichment use the workflow step's time too. */
const STARTED_AT = Date.now();
const MS_PER_MINUTE = 60000;

const USAGE =
  'usage: run (--all-expired | --new-only | --user <id|id-prefix|email> | --enrich-only [--user <id|id-prefix|email>]) [--fallback-only] [--model <id>] [--dry-run] [--summary-file <path>] [--alert-file <path>]';

function fail(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(1);
}
const say = (message: string) => console.error(message);
const warn = (message: string) => console.warn(`warning: ${message}`);
/** Under CI the log is public on a public repository: the full text of an error is printed only on a local terminal. */
const LOCAL = !inCi(process.env);
/** `reasonOf`, plus the full message on a local terminal. */
const describeError = (error: unknown): string => (LOCAL && messageOf(error) !== reasonOf(error) ? `${reasonOf(error)}; in full: ${messageOf(error)}` : reasonOf(error));

interface Args {
  allExpired: boolean;
  /** Only first blocks, or a block requested in the last 3 hours (`newUsers`): the frequent scheduled run. */
  newOnly: boolean;
  /** What `--user` was given: an id, an id prefix or an email (`resolveUser`); empty when not given. */
  user: string;
  fallbackOnly: boolean;
  model: string;
  dryRun: boolean;
  /** Only enrich the live schedules: no block, no model, no key needed (everyone, or the one `--user`). */
  enrichOnly: boolean;
  /** Where to write the markdown summary and the JSON alert payload (the workflow reads them); empty: not written. */
  summaryFile: string;
  alertFile: string;
}

/** The value after a flag. A missing value, or another flag, is an error: swallowing `--dry-run` as a model name would turn a preview into a save. */
function value(flag: string, next: string | undefined): string {
  if (next === undefined || next.startsWith('--')) fail(`${flag} needs a value`);
  return next;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { allExpired: false, newOnly: false, user: '', fallbackOnly: false, model: defaultModelOf(process.env), dryRun: false, enrichOnly: false, summaryFile: '', alertFile: '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all-expired') args.allExpired = true;
    else if (arg === '--new-only') args.newOnly = true;
    else if (arg === '--enrich-only') args.enrichOnly = true;
    else if (arg === '--fallback-only') args.fallbackOnly = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--user') args.user = value(arg, argv[++i]);
    else if (arg === '--model') args.model = value(arg, argv[++i]);
    else if (arg === '--summary-file') args.summaryFile = value(arg, argv[++i]);
    else if (arg === '--alert-file') args.alertFile = value(arg, argv[++i]);
    else fail(`unknown argument: ${arg}`);
  }
  if (args.enrichOnly) {
    if (args.allExpired || args.newOnly) fail('--enrich-only enriches every live schedule already; leave out --all-expired and --new-only');
  } else if ([args.allExpired, args.newOnly, Boolean(args.user)].filter(Boolean).length !== 1) fail('pass exactly one of --all-expired, --new-only and --user <id|id-prefix|email>');
  if (!args.model) fail('--model needs an id');
  return args;
}

/** Where the workflow reads the summary and the alert from, and whether the run planned without a model; set once the arguments are parsed. */
const outputs = { summaryFile: '', alertFile: '', fallbackOnly: false };

/** GitHub's own address of the run, when this is a workflow; undefined on a laptop. */
function runUrl(): string | undefined {
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id } = process.env;
  return server && repo && id ? `${server}/${repo}/actions/runs/${id}` : undefined;
}

/** The full URL of the model-down runbook on the default branch, when this is a workflow. */
function runbookUrl(): string | undefined {
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo } = process.env;
  return server && repo ? `${server}/${repo}/blob/main/docs/runbooks/model-down.md` : undefined;
}

/** The markdown summary and the alert payload, for the workflow. A failure to write them must not hide the run's own result. */
function writeOutputs(summary: Summary | null, ctx: { noSchedule?: string[]; badZones?: string[]; runError?: string }): void {
  try {
    const full = { ...ctx, fallbackOnly: outputs.fallbackOnly, runUrl: runUrl(), runbookUrl: runbookUrl() };
    if (outputs.summaryFile) writeFileSync(outputs.summaryFile, renderSummary(summary, full));
    if (outputs.alertFile) writeFileSync(outputs.alertFile, `${JSON.stringify(buildAlert(summary, full), null, 2)}\n`);
  } catch (error) {
    warn(`could not write the summary or the alert: ${describeError(error)}`);
  }
}

async function main(): Promise<void> {
  loadLocalEnv();
  try {
    providerOf(process.env);
  } catch (error) {
    fail((error as Error).message);
  }
  const args = parseArgs(process.argv.slice(2));
  outputs.summaryFile = args.summaryFile;
  outputs.alertFile = args.alertFile;
  // The no-key mode of a deployment (the repository variable of the scheduled run): the same as --fallback-only.
  // A bad value throws here, after the outputs are known, so the run's summary and alert say why it stopped.
  if (fallbackOnlyMode(process.env.COACH_FALLBACK_ONLY) && !args.fallbackOnly && !args.enrichOnly) {
    args.fallbackOnly = true;
    warn('COACH_FALLBACK_ONLY=true: every block comes from the deterministic planner, with no model call and no key');
  }
  outputs.fallbackOnly = args.fallbackOnly && !args.enrichOnly;
  const url = process.env.DATABASE_URL;
  if (!url) fail('DATABASE_URL is required');
  const setupProblem = args.enrichOnly || args.fallbackOnly ? null : modelSetupProblem(process.env, args.model);
  if (setupProblem) fail(setupProblem);
  // Before any database work: a run that writes blocks waits for the deploy, which waits for the catalog syncs. A dry
  // run writes nothing: it goes on and says what a real run would wait for.
  if (!args.enrichOnly) {
    const warning = requireCatalogSynced(catalogSyncProblems(), args);
    if (warning) warn(warning);
  }

  const db = createDb(url);
  let summary: Summary;
  let noSchedule: string[] = [];
  let badZones: string[] = [];
  try {
    // Before anyone is selected: a database behind the code fails every person on a missing column otherwise.
    await requireSchema(db);
    const personId = args.user ? (await resolveUser(db, args.user)).id : '';
    // Read once, before anyone is planned: a bad COACH_BLOCK_WEEKS stops the run instead of failing every person. An enrich-only run builds no block.
    const weeks = args.enrichOnly ? undefined : blockWeeks(process.env.COACH_BLOCK_WEEKS);
    const deadline = args.enrichOnly ? undefined : STARTED_AT + timeBudgetMinutes(process.env.COACH_TIME_BUDGET_MINUTES) * MS_PER_MINUTE;
    summary = await runBatch(db, {
      ...args,
      personId,
      weeks,
      deadline,
      maxUsers: args.allExpired || args.newOnly ? maxUsersPerRun(process.env.COACH_MAX_USERS_PER_RUN) : undefined,
      log: say,
      warn,
      detail: LOCAL,
    });
    // After the run, each in its own try: a failed side query must not lose the summary of blocks already saved.
    // Someone who finished onboarding and still has no block (a dry run saved nothing, so those it would have saved are not counted as missing).
    // An enrich-only run builds no block, so it looks for neither: only a refused or failed enrichment alerts. A new-only
    // run leaves both to the daily run, so a person it does not select is not reported every half hour.
    if (!args.enrichOnly && !args.newOnly) {
      try {
        // A deferred person is reported as deferred, not again as missing a schedule.
        noSchedule = await onboardedWithoutSchedule(
          db,
          [...summary.saved, ...summary.deferred].map((p) => p.person),
        );
      } catch (error) {
        warn(`could not look for people onboarded without a schedule: ${describeError(error)}`);
      }
      try {
        badZones = await unknownZones(db);
      } catch (error) {
        warn(`could not check the stored time zones: ${describeError(error)}`);
      }
    }
  } finally {
    await db.close();
  }
  console.log(JSON.stringify(summary, null, 2));
  say(`${summary.dryRun ? 'dry run, nothing saved: ' : ''}${summary.saved.length} ${summary.dryRun ? 'would be saved' : 'saved'}, ${summary.skipped.length} skipped, ${summary.failed.length} failed`);
  say(`live schedules ${summary.dryRun ? 'that would be ' : ''}enriched: ${summary.enriched.length}, not enriched: ${summary.enrichSkipped.length}`);
  for (const f of summary.failed) say(`failed ${f.person}: ${f.reason}`);
  if (summary.deferred.length > 0) say(`deferred to the next run (time budget): ${summary.deferred.map((d) => d.person).join(', ')}`);
  for (const e of summary.enrichSkipped) say(`not enriched (${e.status}) ${e.person || 'everyone'}: ${e.reason}`);
  const { inputTokens, outputTokens, estimatedUsd } = summary.usage;
  say(
    `model use: ${inputTokens} input and ${outputTokens} output tokens, ${estimatedUsd === null ? 'cost unknown (no price for the model)' : `about $${estimatedUsd.toFixed(4)}`} (an estimate: your model provider has the bill)`,
  );
  writeOutputs(summary, { noSchedule, badZones });
  if (noSchedule.length > 0) warn(`onboarded without a schedule: ${noSchedule.join(', ')}`);
  if (badZones.length > 0) warn(`unknown time zone stored for: ${badZones.join(', ')}`);
  // Enriching is all an enrich-only run does: one it could not do is its failure.
  if (summary.failed.length > 0 || (args.enrichOnly && summary.enrichSkipped.length > 0)) process.exit(1);
}

try {
  await main();
} catch (error) {
  console.error(`error: ${describeError(error)}`);
  // A run that died before it had a summary (a refused limit, no database) still alerts.
  writeOutputs(null, { runError: reasonOf(error) });
  process.exit(1);
}
