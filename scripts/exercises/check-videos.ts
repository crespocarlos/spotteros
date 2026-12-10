#!/usr/bin/env node
/**
 * Asks YouTube's public oEmbed endpoint about every verified video in data/exercises.json and
 * reports the ones that no longer work. No key and no secret: oEmbed is a public, read-only lookup.
 *
 *   node scripts/exercises/check-videos.ts [--bank <file>] [--report <file>]
 *
 * A video fails when it is
 *   removed          oEmbed answers 404 (deleted, or the id never existed)
 *   private          oEmbed answers 401 or 403 (private, or embedding is switched off)
 *   title-mismatch   the live title shares too few words with the title a person recorded when verifying it
 * A video that could not be checked (network, 429, 5xx, a bad answer, after 3 retries with backoff) is
 * `unreachable`: printed as a warning, never a failure, because it says nothing about the video.
 *
 * Prints a report and exits 1 only when a video failed. With `--report <file>` the same text is also
 * written to the file (the weekly workflow puts it in an issue). Text from YouTube is untrusted: it is
 * stripped of backticks, `@`, line breaks and capped before it enters the report. `checkVideos` takes
 * the `fetch` to use, so the tests never reach the network.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type ProblemKind = 'removed' | 'private' | 'title-mismatch' | 'unreachable';

/** Kinds that fail the run; `unreachable` is a warning. */
const FAILURES: ProblemKind[] = ['removed', 'private', 'title-mismatch'];

export interface VideoRef {
  exerciseId: string;
  exerciseName: string;
  videoId: string;
  /** The title a person recorded when verifying it. */
  title: string;
}

export interface Problem extends VideoRef {
  kind: ProblemKind;
  detail: string;
}

export interface CheckResult {
  checked: number;
  problems: Problem[];
}

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const OEMBED = 'https://www.youtube.com/oembed';
/** At least this share of the recorded title's words must appear in the live title. */
export const MIN_TITLE_OVERLAP = 0.6;
/** A lookup that could not be answered is tried again this many times, waiting 1, 2, then 4 seconds. */
export const RETRIES = 3;
const BACKOFF_MS = 1000;
/** The longest piece of text from outside that enters the report. */
const MAX_TEXT = 100;

/** Words that carry no meaning for matching one title to another. */
const FILLER = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'with', 'to', 'on', 'for', 'in', 'how', 'exercise', 'tutorial', 'form', 'guide']);

/** "presses" -> "press", "ups" -> "up", "curls" -> "curl": the same plural rule on both sides of a comparison. */
const stem = (w: string): string => {
  if (w.length > 4 && w.endsWith('sses')) return w.slice(0, -2);
  return w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
};

/** Lower-case words of a title, without filler, and a trailing "s" dropped (both sides are treated alike). */
export const tokens = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w))
    .map(stem);

/** Whether the live title is the recorded one: equal once normalised, or at least MIN_TITLE_OVERLAP of its words. */
export function titleMatches(recorded: string, live: string): boolean {
  const wanted = [...new Set(tokens(recorded))];
  if (wanted.length === 0) return recorded.trim().toLowerCase() === live.trim().toLowerCase();
  const have = new Set(tokens(live));
  return wanted.filter((w) => have.has(w)).length / wanted.length >= MIN_TITLE_OVERLAP;
}

/** Text from outside the repository, made safe for a report that becomes an issue: no backticks, `@`, line breaks, at most 100 characters. */
export const clean = (text: string): string => {
  const one = text
    .replace(/[`@\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return one.length > MAX_TEXT ? `${one.slice(0, MAX_TEXT - 1)}…` : one;
};

/** Every verified video of the bank, with the exercise it belongs to. */
export function collectVideos(bank: unknown): VideoRef[] {
  if (!Array.isArray(bank)) return [];
  return bank.flatMap((entry: { id?: unknown; name?: unknown; guidance?: { videos?: unknown } } | null) => {
    const videos = entry?.guidance?.videos;
    if (typeof entry?.id !== 'string' || typeof entry.name !== 'string' || !Array.isArray(videos)) return [];
    return videos.flatMap((v: { id?: unknown; title?: unknown } | null) =>
      typeof v?.id === 'string' ? [{ exerciseId: String(entry.id), exerciseName: String(entry.name), videoId: v.id, title: typeof v.title === 'string' ? v.title : '' }] : [],
    );
  });
}

/** One lookup: the verdict for a video, or `retry` when the answer says nothing about the video. */
type Verdict = { kind: ProblemKind | null; detail: string; retry: boolean };

async function lookup(video: VideoRef, fetchImpl: FetchLike): Promise<Verdict> {
  const watch = `https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`;
  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await fetchImpl(`${OEMBED}?format=json&url=${encodeURIComponent(watch)}`, { signal: AbortSignal.timeout(10_000) });
  } catch (e) {
    return { kind: 'unreachable', detail: clean(e instanceof Error ? e.message : String(e)), retry: true };
  }
  if (response.status === 404) return { kind: 'removed', detail: 'YouTube says the video does not exist (404)', retry: false };
  if (response.status === 401 || response.status === 403) {
    return { kind: 'private', detail: `YouTube refuses the lookup (${response.status}): the video is private or cannot be embedded`, retry: false };
  }
  if (!response.ok) return { kind: 'unreachable', detail: `YouTube answered ${response.status}`, retry: response.status === 429 || response.status >= 500 };
  let title = '';
  try {
    const body = (await response.json()) as { title?: unknown };
    title = typeof body?.title === 'string' ? body.title : '';
  } catch {
    return { kind: 'unreachable', detail: 'the answer was not JSON', retry: true };
  }
  if (!title) return { kind: 'unreachable', detail: 'the answer has no title', retry: false };
  if (!titleMatches(video.title, title)) return { kind: 'title-mismatch', detail: `live title "${clean(title)}" does not look like the recorded title "${clean(video.title)}"`, retry: false };
  return { kind: null, detail: '', retry: false };
}

/** Ask oEmbed about each video, one after the other. `fetchImpl` and `sleep` are injected so tests need no network or time. */
export async function checkVideos(
  videos: readonly VideoRef[],
  fetchImpl: FetchLike = (url, init) => fetch(url, init),
  { pauseMs = 0, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) }: { pauseMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<CheckResult> {
  const problems: Problem[] = [];
  for (const [i, video] of videos.entries()) {
    if (i > 0 && pauseMs > 0) await sleep(pauseMs);
    let verdict = await lookup(video, fetchImpl);
    for (let attempt = 0; verdict.retry && attempt < RETRIES; attempt++) {
      await sleep(BACKOFF_MS * 2 ** attempt);
      verdict = await lookup(video, fetchImpl);
    }
    if (verdict.kind !== null) problems.push({ ...video, kind: verdict.kind, detail: verdict.detail });
  }
  return { checked: videos.length, problems };
}

/** 1 when a video failed (removed, private, title mismatch), 0 otherwise: a video that could not be checked is only a warning. */
export const exitCodeOf = ({ problems }: CheckResult): number => (problems.some((p) => FAILURES.includes(p.kind)) ? 1 : 0);

/** The report, as plain text (also the body of the issue the weekly workflow opens). */
export function formatReport({ checked, problems }: CheckResult): string {
  if (checked === 0) return 'No verified videos in the bank: nothing to check.';
  const line = (p: Problem): string => `- ${p.kind}: ${clean(p.exerciseName)} (${clean(p.exerciseId)}), video https://www.youtube.com/watch?v=${encodeURIComponent(p.videoId)}: ${p.detail}`;
  const failed = problems.filter((p) => FAILURES.includes(p.kind));
  const warned = problems.filter((p) => !FAILURES.includes(p.kind));
  const out: string[] = [];
  if (failed.length === 0) out.push(`OK: ${checked} verified video${checked === 1 ? '' : 's'} checked, none failed.`);
  else out.push(`${failed.length} of ${checked} verified videos failed:`, '', ...failed.map(line));
  if (warned.length > 0) out.push('', `Could not check ${warned.length} (a warning, not a failure; retried ${RETRIES} times):`, '', ...warned.map(line));
  return out.join('\n');
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function main(argv: string[]): Promise<void> {
  let bankPath = join(import.meta.dirname, '..', '..', 'data', 'exercises.json');
  let reportPath: string | null = null;
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1];
    if ((argv[i] !== '--bank' && argv[i] !== '--report') || value === undefined || value.startsWith('--')) {
      console.error(`ERROR: bad argument "${argv[i]}"\nusage: check-videos.ts [--bank <file>] [--report <file>]`);
      process.exit(1);
    }
    if (argv[i] === '--bank') bankPath = value;
    else reportPath = value;
  }
  let bank: unknown;
  try {
    bank = JSON.parse(readFileSync(bankPath, 'utf8'));
  } catch (e) {
    console.error(`ERROR: ${messageOf(e)}`);
    process.exit(1);
  }
  const result = await checkVideos(collectVideos(bank), undefined, { pauseMs: 250 });
  const report = formatReport(result);
  console.log(report);
  if (reportPath) writeFileSync(reportPath, `${report}\n`);
  process.exit(exitCodeOf(result));
}

if (import.meta.main) await main(process.argv.slice(2));
