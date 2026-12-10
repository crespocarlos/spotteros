import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkVideos, clean, collectVideos, exitCodeOf, formatReport, RETRIES, titleMatches, tokens, type VideoRef } from './check-videos.ts';

const video = (patch: Partial<VideoRef> = {}): VideoRef => ({
  exerciseId: 'flat-barbell-bench-press',
  exerciseName: 'Flat Barbell Bench Press',
  videoId: 'dQw4w9WgXcQ',
  title: 'How to Bench Press: perfect form',
  ...patch,
});

type Answer = { status: number; body?: unknown } | Error;

/** A fetch that answers from a table of video id -> response (a list answers one entry per try, the last one repeating), and records every URL. */
const fakeFetch = (answers: Record<string, Answer | Answer[]>) => {
  const urls: string[] = [];
  const tries: Record<string, number> = {};
  const fetchImpl = async (url: string) => {
    urls.push(url);
    const id = new URL(url).searchParams.get('url')?.split('v=')[1] ?? '';
    const given = answers[id];
    const n = (tries[id] ?? 0) + 1;
    tries[id] = n;
    const answer = Array.isArray(given) ? given[Math.min(n, given.length) - 1] : given;
    if (!answer) throw new Error(`unexpected id ${id}`);
    if (answer instanceof Error) throw answer;
    return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body };
  };
  return { fetchImpl, urls };
};

test('collectVideos lists the verified videos of every entry, and nothing for a bank without any', () => {
  const bank = [
    { id: 'a', name: 'A', guidance: { videos: [{ id: 'aaaaaaaaaaa', title: 'T' }] } },
    { id: 'b', name: 'B', guidance: { videos: [] } },
    { id: 'c', name: 'C' },
    null,
    {
      id: 'd',
      name: 'D',
      guidance: {
        videos: [
          { id: 'ddddddddddd', title: 'D1' },
          { id: 'eeeeeeeeeee', title: 'D2' },
        ],
      },
    },
  ];
  assert.deepEqual(
    collectVideos(bank).map((v) => `${v.exerciseId}:${v.videoId}`),
    ['a:aaaaaaaaaaa', 'd:ddddddddddd', 'd:eeeeeeeeeee'],
  );
  assert.deepEqual(collectVideos({}), []);
});

test('a video that exists and matches the exercise passes, and the lookup is the public oEmbed endpoint', async () => {
  const { fetchImpl, urls } = fakeFetch({ dQw4w9WgXcQ: { status: 200, body: { title: 'HOW TO BENCH PRESS - perfect form!', author_name: 'X' } } });
  const result = await checkVideos([video()], fetchImpl);
  assert.deepEqual(result, { checked: 1, problems: [] });
  const url = new URL(urls[0] ?? '');
  assert.equal(url.origin + url.pathname, 'https://www.youtube.com/oembed');
  assert.equal(url.searchParams.get('url'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(url.searchParams.get('format'), 'json');
});

const noSleep = async (): Promise<void> => {};

test('removed (404), private (401 and 403), title-mismatched and unreachable videos are each reported', async () => {
  const { fetchImpl } = fakeFetch({
    removedvideo: { status: 404 },
    privatevideo: { status: 401 },
    forbidvideo1: { status: 403 },
    wrongvideo11: { status: 200, body: { title: 'My holiday in Portugal' } },
    servererror1: { status: 503 },
    networkdown1: new TypeError('fetch failed'),
    badjson11111: { status: 200, body: {} },
    goodvideo111: { status: 200, body: { title: 'Perfect bench press form' } },
  });
  const ids = ['removedvideo', 'privatevideo', 'forbidvideo1', 'wrongvideo11', 'servererror1', 'networkdown1', 'badjson11111', 'goodvideo111'];
  const result = await checkVideos(
    ids.map((videoId) => video({ videoId })),
    fetchImpl,
    { sleep: noSleep },
  );
  assert.equal(result.checked, 8);
  assert.deepEqual(
    result.problems.map((p) => [p.videoId, p.kind]),
    [
      ['removedvideo', 'removed'],
      ['privatevideo', 'private'],
      ['forbidvideo1', 'private'],
      ['wrongvideo11', 'title-mismatch'],
      ['servererror1', 'unreachable'],
      ['networkdown1', 'unreachable'],
      ['badjson11111', 'unreachable'],
    ],
  );
});

test('the live title is compared with the recorded title, not with the exercise name', async () => {
  // "Bench Press Tutorial" shares little with the name "Flat Barbell Bench Press", but it is what a person recorded.
  const ok = fakeFetch({ dQw4w9WgXcQ: { status: 200, body: { title: 'Bench Press Tutorial' } } });
  assert.deepEqual((await checkVideos([video({ title: 'bench press tutorial' })], ok.fetchImpl)).problems, []);
  // A re-upload with another title is a mismatch even though it still says "barbell bench press".
  const changed = fakeFetch({ dQw4w9WgXcQ: { status: 200, body: { title: 'Flat Barbell Bench Press' } } });
  const result = await checkVideos([video({ title: 'Rowing machine for beginners' })], changed.fetchImpl);
  assert.deepEqual(
    result.problems.map((p) => p.kind),
    ['title-mismatch'],
  );
  assert.equal(titleMatches('Bench press form', 'BENCH PRESS FORM'), true);
  assert.equal(titleMatches('The perfect bench press form', 'Perfect bench press'), true);
  assert.equal(titleMatches('Barbell back squat form', 'Leg press for beginners'), false);
  assert.equal(titleMatches('Bench Press', 'Bench Press Tutorial'), true, 'filler words do not count');
  assert.equal(titleMatches('Push-ups', 'push up'), true);
  assert.equal(titleMatches('Tutorial', 'tutorial'), true, 'a title of filler only must be equal');
  assert.equal(titleMatches('Tutorial', 'anything else'), false);
  assert.deepEqual(tokens('The Push-ups with Bands'), ['push', 'up', 'band']);
});

test('a lookup that could not be answered is tried 3 more times with growing waits before it is recorded', async () => {
  const waits: number[] = [];
  const sleep = async (ms: number) => void waits.push(ms);
  const down = fakeFetch({ dQw4w9WgXcQ: { status: 503 } });
  const result = await checkVideos([video()], down.fetchImpl, { sleep });
  assert.equal(RETRIES, 3);
  assert.equal(down.urls.length, 4, 'one try and three retries');
  assert.deepEqual(waits, [1000, 2000, 4000]);
  assert.deepEqual(
    result.problems.map((p) => p.kind),
    ['unreachable'],
  );
  for (const answer of [{ status: 429 }, new TypeError('fetch failed')]) {
    const f = fakeFetch({ dQw4w9WgXcQ: answer });
    await checkVideos([video()], f.fetchImpl, { sleep: noSleep });
    assert.equal(f.urls.length, 4);
  }
});

test('a lookup that works on a retry records nothing; a removed or private video is not retried', async () => {
  const flaky = fakeFetch({ dQw4w9WgXcQ: [{ status: 429 }, new TypeError('fetch failed'), { status: 200, body: { title: 'How to bench press' } }] });
  assert.deepEqual((await checkVideos([video()], flaky.fetchImpl, { sleep: noSleep })).problems, []);
  assert.equal(flaky.urls.length, 3);
  for (const status of [404, 401, 403]) {
    const f = fakeFetch({ dQw4w9WgXcQ: { status } });
    await checkVideos([video()], f.fetchImpl, { sleep: noSleep });
    assert.equal(f.urls.length, 1, `${status} is an answer, not a failure to ask`);
  }
});

test('only a removed, private or mismatched video makes the run fail; one that could not be checked is a warning', async () => {
  const down = await checkVideos([video()], fakeFetch({ dQw4w9WgXcQ: { status: 500 } }).fetchImpl, { sleep: noSleep });
  assert.equal(exitCodeOf(down), 0);
  const report = formatReport(down);
  assert.match(report, /^OK: 1 verified video checked, none failed\./);
  assert.match(report, /Could not check 1 \(a warning, not a failure/);
  assert.match(report, /- unreachable: /);
  for (const f of [{ status: 404 }, { status: 403 }, { status: 200, body: { title: 'Totally unrelated holiday' } }]) {
    const result = await checkVideos([video()], fakeFetch({ dQw4w9WgXcQ: f }).fetchImpl, { sleep: noSleep });
    assert.equal(exitCodeOf(result), 1);
  }
});

test('text from YouTube is made safe for an issue: no backticks, @, line breaks, at most 100 characters', async () => {
  assert.equal(clean('a `b` @carlos\r\nsecond line'), 'a b carlos second line');
  assert.equal(clean('x'.repeat(300)).length, 100);
  const hostile = `\`\`\`\n@everyone click https://evil.example \`\`\` ${'y'.repeat(200)}`;
  const { fetchImpl } = fakeFetch({ dQw4w9WgXcQ: { status: 200, body: { title: hostile } } });
  const result = await checkVideos([video({ title: 'Something else entirely' })], fetchImpl);
  const report = formatReport(result);
  assert.ok(!report.includes('`'), 'no backtick survives');
  assert.ok(!report.includes('@'));
  assert.ok(!/\r/.test(report));
  assert.ok(report.split('\n').every((l) => l.length < 400));
  const error = fakeFetch({ dQw4w9WgXcQ: new TypeError('boom ``` @x\nmore') });
  const text = formatReport(await checkVideos([video()], error.fetchImpl, { sleep: noSleep }));
  assert.ok(!text.includes('`') && !text.includes('@'));
});

test('the pause between lookups is requested through the injected sleep, never a real timer', async () => {
  const { fetchImpl } = fakeFetch({ aaaaaaaaaaa: { status: 200, body: { title: 'Bench press' } }, bbbbbbbbbbb: { status: 200, body: { title: 'Bench press' } } });
  const pauses: number[] = [];
  await checkVideos([video({ videoId: 'aaaaaaaaaaa' }), video({ videoId: 'bbbbbbbbbbb' })], fetchImpl, { pauseMs: 250, sleep: async (ms) => void pauses.push(ms) });
  assert.deepEqual(pauses, [250]);
});

test('the report says what failed, and an empty or clean run says so', async () => {
  assert.match(formatReport({ checked: 0, problems: [] }), /nothing to check/);
  assert.match(formatReport({ checked: 3, problems: [] }), /^OK: 3 verified videos checked/);
  const { fetchImpl } = fakeFetch({ dQw4w9WgXcQ: { status: 404 } });
  const text = formatReport(await checkVideos([video()], fetchImpl, { sleep: noSleep }));
  assert.match(text, /1 of 1 verified videos failed/);
  assert.match(text, /- removed: Flat Barbell Bench Press \(flat-barbell-bench-press\), video https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ/);
});

const CLI = join(import.meta.dirname, 'check-videos.ts');
const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('CLI: the committed bank has no verified video yet, so it prints that and exits 0 without a request', () => {
  const result = cli();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /nothing to check|OK:/);
});

test('CLI: a bad argument or a missing bank exits 1; --report writes the report file', () => {
  assert.equal(cli('--nope').status, 1);
  assert.equal(cli('--bank').status, 1);
  assert.equal(cli('--bank', join(tmpdir(), 'no-such-bank.json')).status, 1);
  const dir = mkdtempSync(join(tmpdir(), 'videos-'));
  const bank = join(dir, 'bank.json');
  const report = join(dir, 'report.txt');
  writeFileSync(bank, JSON.stringify([{ id: 'x', name: 'X', guidance: { videos: [] } }]));
  assert.equal(cli('--bank', bank, '--report', report).status, 0);
  assert.match(readFileSync(report, 'utf8'), /nothing to check/);
});
