import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { modelAnswer } from '../fixtures.ts';
import type { EvalCase } from './cases.ts';
import { loadCases } from './cases.ts';
import type { Generated } from './generate.ts';
import { generateCase } from './generate.ts';
import { replayRecordings } from './recordings.ts';
import { replayRecorded } from './replay.ts';
import type { EvalRow } from './report.ts';
import { evaluate, passRates, renderReport } from './report.ts';

const USAGE = `usage: coach:eval [--case <name>] [--out <file>] [--print] [--record-simulated]
       coach:eval --judge --yes-spend [--max-usd <n>] [--model <id>] [--judge-model <id>] [--prompt-a <file> --prompt-b <file>]
       coach:eval --record --yes-spend [--max-usd <n>] [--case <name>]

Without --judge the run is offline: no key, no database, no model call, and it writes coach/evals/report.md.
--judge sends the generated plans to a model and spends money: it needs COACH_API_KEY set in the shell, --yes-spend, and prints an estimate first (hard cap --max-usd, default 2).
--record asks the configured provider and model (COACH_PROVIDER, COACH_MODEL) for a block per profile and saves the answers in coach/evals/recorded/<provider>/<model>/: it spends money, behind the same guard as --judge.`;

export interface Options {
  caseName: string | null;
  out: string;
  print: boolean;
  recordSimulated: boolean;
  judge: boolean;
  record: boolean;
  yesSpend: boolean;
  maxUsd: number;
  model: string | null;
  judgeModel: string | null;
  promptA: string | null;
  promptB: string | null;
}

export function parseArgs(argv: readonly string[], defaultOut: string): Options {
  const o: Options = {
    caseName: null,
    out: defaultOut,
    print: false,
    recordSimulated: false,
    judge: false,
    record: false,
    yesSpend: false,
    maxUsd: 2,
    model: null,
    judgeModel: null,
    promptA: null,
    promptB: null,
  };
  const need = (i: number, flag: string): string => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`);
    return v;
  };
  let outGiven = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--judge') o.judge = true;
    else if (arg === '--record') o.record = true;
    else if (arg === '--yes-spend') o.yesSpend = true;
    else if (arg === '--print') o.print = true;
    else if (arg === '--record-simulated') o.recordSimulated = true;
    else if (arg === '--case') o.caseName = need(i++, arg);
    else if (arg === '--out') {
      o.out = need(i++, arg);
      outGiven = true;
    } else if (arg === '--model') o.model = need(i++, arg);
    else if (arg === '--judge-model') o.judgeModel = need(i++, arg);
    else if (arg === '--prompt-a') o.promptA = need(i++, arg);
    else if (arg === '--prompt-b') o.promptB = need(i++, arg);
    else if (arg === '--max-usd') {
      const n = Number(need(i++, arg));
      if (!Number.isFinite(n) || n <= 0) throw new Error('--max-usd must be a positive number');
      o.maxUsd = n;
    } else throw new Error(`unknown argument: ${arg}`);
  }
  if ((o.promptA === null) !== (o.promptB === null)) throw new Error('--prompt-a and --prompt-b go together');
  if (o.judge && o.record) throw new Error('--judge and --record are separate runs');
  if (o.record && (outGiven || o.print || o.recordSimulated)) throw new Error('--out, --print and --record-simulated do not go with --record: it writes recordings, not the report');
  if (o.yesSpend && !o.judge && !o.record) throw new Error('--yes-spend only makes sense with --judge or --record');
  if ((o.promptA !== null || o.model !== null || o.judgeModel !== null) && !o.judge) throw new Error('--prompt-a/--prompt-b, --model and --judge-model only make sense with --judge');
  return o;
}

const RECORDED = new URL('./recorded/simulated/', import.meta.url);

/** Recorded model answers (`recorded/<profile>.json`) replayed through the real generate loop with a fake client. */
export async function modelRows(generated: readonly Generated[]): Promise<{ rows: EvalRow[]; notes: string[] }> {
  const have = new Set(
    readdirSync(RECORDED)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, '')),
  );
  const rows: EvalRow[] = [];
  const notes = [
    'Answers in `coach/evals/recorded/simulated/` are replayed through `generateBlock` with a fake client: the same schema check, validator and repair loop a live run goes through, and no network. They are **simulated**: `npm run coach:eval -- --record-simulated` writes them with `modelAnswer()` from `coach/fixtures.ts` (the first candidate of every slot, swapped until the volume is in band), not with a real model. They test the plumbing and the hard validators on the model path; they say nothing about how well a model chooses or writes.',
    '',
  ];
  for (const g of generated) {
    if (!have.has(g.case.name)) continue;
    const answer = JSON.parse(readFileSync(new URL(`${g.case.name}.json`, RECORDED), 'utf8'));
    const replayed = await replayRecorded(g, answer);
    rows.push(evaluate(replayed.generated));
    if (replayed.fallbackUsed) notes.push(`- ${g.case.name}: the recorded answer was not accepted (${replayed.fallbackReason}); the fallback plan is scored instead.`);
  }
  if (rows.length === 0) notes.push('No recorded answers yet.');
  return { rows, notes };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2), fileURLToPath(new URL('./report.md', import.meta.url)));
  let cases: EvalCase[] = loadCases();
  if (opts.caseName) {
    cases = cases.filter((c) => c.name === opts.caseName);
    if (cases.length === 0) throw new Error(`no profile named ${opts.caseName}`);
  }
  const generated = cases.map((c) => generateCase(c));
  const rows = generated.map(evaluate);

  if (opts.record) {
    const { runRecord } = await import('./record.ts');
    await runRecord({ generated, options: opts, env: process.env });
    return;
  }

  if (opts.recordSimulated && !opts.judge) {
    mkdirSync(RECORDED, { recursive: true });
    for (const g of generated) {
      const answer = modelAnswer({ skeleton: g.skeleton, candidates: g.candidates, profile: g.case.profile });
      writeFileSync(new URL(`${g.case.name}.json`, RECORDED), `${JSON.stringify(answer, null, 2)}\n`);
    }
    console.log(`recorded ${generated.length} simulated answers in ${fileURLToPath(RECORDED)}`);
  }

  if (opts.judge) {
    const { runJudge } = await import('./judge.ts');
    await runJudge({ generated, rows, options: opts, env: process.env });
    return;
  }

  const { rows: mRows, notes } = await modelRows(generated);
  const recorded = await replayRecordings(generated);
  const report = renderReport({ rows, modelRows: mRows, modelNotes: notes, recorded });
  const { independent, shared } = passRates(rows);
  if (!opts.caseName) {
    writeFileSync(opts.out, report);
    console.log(`wrote ${opts.out}`);
  }
  if (opts.print || opts.caseName) console.log(report);
  console.log(`${independent.passed}/${independent.applicable} independent checks pass, ${shared.passed}/${shared.applicable} consistency checks of shared logic, over ${rows.length} profiles`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(USAGE);
    process.exit(1);
  });
}
