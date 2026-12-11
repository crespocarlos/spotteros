import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  gzipBytes,
  initialScriptPaths,
  isLazyChunk,
  largestPrecached,
  MIN_SUPABASE_CLIENT_GZIP_BYTES,
  measure,
  offlineNotPrecached,
  precacheUrls,
  shellPaths,
  unclassified,
  violations,
} from './check-budget.ts';

const HTML = `<head>
<script type="module" crossorigin src="/assets/index-A.js"></script>
<link rel="modulepreload" crossorigin href="/assets/preact-B.js">
<link rel="modulepreload" crossorigin href="/assets/supabase-C.js">
<link rel="stylesheet" crossorigin href="/assets/index-D.css">
<link rel="manifest" href="/manifest.webmanifest"></head>`;

const SW = `e.precacheAndRoute([{url:"manifest.webmanifest",revision:"x"},{url:"index.html",revision:"h"},{url:"assets/index-A.js",revision:null},{url:"assets/preact-B.js",revision:null},{url:"assets/supabase-C.js",revision:null},{url:"assets/index-D.css",revision:null},{url:"favicon.ico",revision:"y"}],{}),e.cleanupOutdatedCaches()`;

const SUPABASE = 'assets/supabase-C.js';
/** A Supabase chunk that holds the client: random bytes, so its gzip size stays above the minimum. */
const CLIENT = randomBytes(MIN_SUPABASE_CLIENT_GZIP_BYTES + 2000);
/** What a fixture file holds: the client for the Supabase chunk, a byte for the rest. */
const contentOf = (file: string): Buffer | string => (file === SUPABASE ? CLIENT : 'x');

test('initial scripts are the module entry and its modulepreloads only', () => {
  assert.deepEqual(initialScriptPaths(HTML), ['assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js']);
});

test('precache urls come from the manifest, without a leading slash', () => {
  assert.deepEqual(precacheUrls(SW), ['manifest.webmanifest', 'index.html', 'assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js', 'assets/index-D.css', 'favicon.ico']);
  assert.throws(() => precacheUrls('nothing here'), /no precacheAndRoute/);
  assert.throws(() => precacheUrls('precacheAndRoute([],{})'), /lists no file/);
});

test('measure sizes a fixture dist and violations apply the limits', () => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), HTML);
    writeFileSync(join(dist, 'sw.js'), SW);
    writeFileSync(join(dist, 'manifest.webmanifest'), 'r'.repeat(100));
    writeFileSync(join(dist, 'favicon.ico'), 'f'.repeat(200));
    writeFileSync(join(dist, 'assets/index-A.js'), 'a'.repeat(1000));
    writeFileSync(join(dist, 'assets/preact-B.js'), 'b'.repeat(1000));
    writeFileSync(join(dist, SUPABASE), CLIENT);
    writeFileSync(join(dist, 'assets/index-D.css'), 'd'.repeat(500));
    const m = measure(dist, [], []);
    assert.equal(m.precacheBytes, HTML.length + 100 + 1000 * 2 + CLIENT.length + 500 + 200);
    assert.deepEqual(m.missingFromPrecache, []);
    assert.deepEqual(
      largestPrecached(dist, 3).map((f) => [f.file, f.bytes]),
      [
        [SUPABASE, CLIENT.length],
        ['assets/index-A.js', 1000],
        ['assets/preact-B.js', 1000],
      ],
      'the biggest files first',
    );
    assert.equal(m.initialGzipBytes, 2 * gzipBytes(Buffer.from('a'.repeat(1000))) + gzipBytes(CLIENT));
    assert.deepEqual(violations(m), []);
    assert.match(violations({ ...m, initialGzipBytes: 90_001 })[0] ?? '', /over 90 kB/);
    assert.match(violations({ ...m, precacheBytes: 400 * 1024 + 1 })[0] ?? '', /over 400 KiB/);
    assert.equal(violations({ ...m, initialGzipBytes: 90_001 }).length, 1);
    assert.equal(violations({ ...m, initialGzipBytes: 90_000 }).length, 0);
    assert.equal(violations({ ...m, precacheBytes: 400 * 1024 + 1 }).length, 1);
    assert.equal(violations({ ...m, precacheBytes: 400 * 1024 }).length, 0);
    rmSync(join(dist, 'favicon.ico'));
    assert.throws(() => measure(dist, [], []), /favicon\.ico is listed but missing/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('a build without the Supabase client (no VITE_SUPABASE_* at build time) fails instead of under-measuring', () => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-no-client-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), HTML);
    writeFileSync(join(dist, 'sw.js'), SW);
    for (const f of ['manifest.webmanifest', 'favicon.ico', 'assets/index-A.js', 'assets/preact-B.js', 'assets/index-D.css']) writeFileSync(join(dist, f), contentOf(f));
    // What such a build keeps in the chunk: about 1 kB of auth helpers, no client.
    writeFileSync(join(dist, SUPABASE), 'const helpers=1;'.repeat(64));
    const m = measure(dist, [], []);
    assert.deepEqual(violations(m).length, 1);
    assert.match(violations(m)[0] ?? '', /no Supabase client in the initial JS.*VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/);
    // No Supabase chunk among the initial scripts fails the same way, even with a full client on disk.
    writeFileSync(join(dist, SUPABASE), CLIENT);
    writeFileSync(join(dist, 'index.html'), HTML.replace(`<link rel="modulepreload" crossorigin href="/${SUPABASE}">\n`, ''));
    assert.match(violations(measure(dist, [], [])).join('\n'), /no Supabase client/);
    writeFileSync(join(dist, 'index.html'), HTML);
    assert.deepEqual(violations(measure(dist, [], [])), []);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('the shell is the page, the entry, the vendor chunks and the stylesheets', () => {
  assert.deepEqual(shellPaths(HTML), ['index.html', 'assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js', 'assets/index-D.css']);
});

test('a shell file missing from the precache is a violation; a lazy chunk being absent is not', () => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), HTML);
    // The lazy chunks (OnboardingForm, StatsBody, ...) are not listed and exist on disk.
    writeFileSync(join(dist, 'assets/OnboardingForm-E.js'), 'o');
    for (const f of ['manifest.webmanifest', 'favicon.ico', 'assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js', 'assets/index-D.css']) writeFileSync(join(dist, f), contentOf(f));
    writeFileSync(join(dist, 'sw.js'), SW);
    assert.deepEqual(violations(measure(dist, [], ['OnboardingForm'])), []);
    // The service worker forgets the stylesheet and the page itself.
    writeFileSync(join(dist, 'sw.js'), SW.replace('{url:"assets/index-D.css",revision:null},', '').replace('{url:"index.html",revision:"h"},', ''));
    const m = measure(dist, [], ['OnboardingForm']);
    assert.deepEqual(m.missingFromPrecache, ['index.html', 'assets/index-D.css']);
    assert.match(violations(m)[0] ?? '', /cannot open offline: index\.html, assets\/index-D\.css/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('every built script is precached or a listed lazy chunk', () => {
  const precached = ['assets/index-A.js', 'assets/preact-B.js'];
  assert.equal(isLazyChunk('assets/SetsPanel-x1.js', ['SetsPanel']), true);
  assert.equal(isLazyChunk('assets/SetsPanelExtra-x1.js', ['SetsPanel']), false);
  assert.deepEqual(unclassified(['assets/index-A.js', 'assets/SetsPanel-x1.js', 'assets/shared-Q.js'], precached, ['SetsPanel']), ['assets/shared-Q.js']);
  assert.deepEqual(unclassified(['assets/index-A.js'], precached, []), []);
});

test('measure reports a built script that is neither precached nor lazy, and violations fail on it', () => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-unclassified-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), HTML);
    writeFileSync(join(dist, 'sw.js'), SW);
    for (const f of ['manifest.webmanifest', 'favicon.ico', 'assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js', 'assets/index-D.css']) writeFileSync(join(dist, f), contentOf(f));
    writeFileSync(join(dist, 'assets/StatsBody-zz.js'), 'lazy');
    writeFileSync(join(dist, 'assets/mystery-q1.js'), 'surprise');
    const m = measure(dist, [], ['StatsBody']);
    assert.deepEqual(m.unclassifiedChunks, ['assets/mystery-q1.js']);
    assert.match(violations(m).join('\n'), /neither precached nor listed.*mystery-q1/);
    assert.deepEqual(violations({ ...m, unclassifiedChunks: [] }), []);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('a listed name with no built chunk is a violation, unless only some builds emit it', () => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-unbuilt-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), HTML);
    writeFileSync(join(dist, 'sw.js'), SW);
    for (const f of ['manifest.webmanifest', 'favicon.ico', 'assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js', 'assets/index-D.css']) writeFileSync(join(dist, f), contentOf(f));
    writeFileSync(join(dist, 'assets/StatsBody-zz.js'), 'lazy');
    // StatsBody-zz.js does not cover the longer name `StatsBodyOld`; `googleSignIn` is built only with a Google client id.
    const m = measure(dist, [], ['StatsBody', 'StatsBodyOld', 'googleSignIn']);
    assert.deepEqual(m.unbuiltNames, ['StatsBodyOld']);
    assert.match(violations(m).join('\n'), /match no built chunk.*StatsBodyOld/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('a workout chunk counts only when it and everything it statically imports are precached', () => {
  const SHEET = 'assets/SetEditorSheet-a1.js';
  const cases: { name: string; files: Record<string, string>; precached: string[]; missing: string[] }[] = [
    { name: 'built and precached', files: { [SHEET]: 'import{a}from"./index-A.js";' }, precached: [SHEET, 'assets/index-A.js'], missing: [] },
    { name: 'built but left to the runtime cache', files: { [SHEET]: '' }, precached: [], missing: ['SetEditorSheet'] },
    { name: 'not built (renamed or merged away)', files: {}, precached: [], missing: ['SetEditorSheet'] },
    { name: 'only a longer name is precached', files: { 'assets/SetEditorSheetX-a1.js': '' }, precached: ['assets/SetEditorSheetX-a1.js'], missing: ['SetEditorSheet'] },
    {
      name: 'imports a chunk left to the runtime cache',
      files: { [SHEET]: 'import{c}from"./Chip-q.js";import"./index-A.js";', 'assets/Chip-q.js': '' },
      precached: [SHEET, 'assets/index-A.js'],
      missing: ['SetEditorSheet (imports assets/Chip-q.js)'],
    },
    {
      name: 'reaches one through a precached import',
      files: { [SHEET]: 'import"./index-A.js";', 'assets/index-A.js': 'import"./shared-z.js";const x=()=>import("./StatsBody-s.js");' },
      precached: [SHEET, 'assets/index-A.js'],
      missing: ['SetEditorSheet (imports assets/shared-z.js)'],
    },
    { name: 'a dynamic import is lazy, not a gap', files: { [SHEET]: 'const g=()=>import("./GuidanceSheet-g.js");' }, precached: [SHEET], missing: [] },
  ];
  for (const c of cases) {
    const read = (rel: string): string => c.files[rel] ?? '';
    assert.deepEqual(offlineNotPrecached(Object.keys(c.files), c.precached, read, ['SetEditorSheet']), c.missing, c.name);
  }
});

test('measure fails the build when a workout chunk falls out of the precache', () => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-offline-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), HTML);
    for (const f of ['manifest.webmanifest', 'favicon.ico', 'assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js', 'assets/index-D.css', 'assets/Crash-E.js'])
      writeFileSync(join(dist, f), contentOf(f));
    writeFileSync(join(dist, 'sw.js'), SW.replace('{url:"favicon.ico"', '{url:"assets/Crash-E.js",revision:null},{url:"favicon.ico"'));
    assert.deepEqual(violations(measure(dist, ['Crash'], ['Crash'])), []);
    writeFileSync(join(dist, 'sw.js'), SW);
    const m = measure(dist, ['Crash'], ['Crash']);
    assert.deepEqual(m.offlineNotPrecached, ['Crash']);
    assert.match(violations(m).join('\n'), /offline-chunks\.json not loadable from the precache.*Crash/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
