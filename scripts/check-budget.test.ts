import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipBytes, initialScriptPaths, largestPrecached, MIN_SUPABASE_CLIENT_GZIP_BYTES, measure, precacheUrls, violations } from './check-budget.ts';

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
const FILES = ['manifest.webmanifest', 'favicon.ico', 'assets/index-A.js', 'assets/preact-B.js', SUPABASE, 'assets/index-D.css'];

/** A fixture dist with the page, the service worker and every file it lists; `fn` gets its path. */
const withDist = (fn: (dist: string) => void): void => {
  const dist = mkdtempSync(join(tmpdir(), 'budget-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), HTML);
    writeFileSync(join(dist, 'sw.js'), SW);
    for (const f of FILES) writeFileSync(join(dist, f), contentOf(f));
    fn(dist);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
};

test('initial scripts are the module entry and its modulepreloads only', () => {
  assert.deepEqual(initialScriptPaths(HTML), ['assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js']);
});

test('precache urls come from the manifest, without a leading slash', () => {
  assert.deepEqual(precacheUrls(SW), ['manifest.webmanifest', 'index.html', 'assets/index-A.js', 'assets/preact-B.js', 'assets/supabase-C.js', 'assets/index-D.css', 'favicon.ico']);
  assert.throws(() => precacheUrls('nothing here'), /no precacheAndRoute/);
  assert.throws(() => precacheUrls('precacheAndRoute([],{})'), /lists no file/);
});

test('measure sizes a fixture dist and violations apply the limits', () => {
  withDist((dist) => {
    writeFileSync(join(dist, 'manifest.webmanifest'), 'r'.repeat(100));
    writeFileSync(join(dist, 'favicon.ico'), 'f'.repeat(200));
    writeFileSync(join(dist, 'assets/index-A.js'), 'a'.repeat(1000));
    writeFileSync(join(dist, 'assets/preact-B.js'), 'b'.repeat(1000));
    writeFileSync(join(dist, 'assets/index-D.css'), 'd'.repeat(500));
    const m = measure(dist);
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
    assert.match(violations({ ...m, initialGzipBytes: 128_001 })[0] ?? '', /over 128 kB/);
    assert.match(violations({ ...m, precacheBytes: 575 * 1024 + 1 })[0] ?? '', /over 575 KiB/);
    assert.equal(violations({ ...m, initialGzipBytes: 128_001 }).length, 1);
    assert.equal(violations({ ...m, initialGzipBytes: 128_000 }).length, 0);
    assert.equal(violations({ ...m, precacheBytes: 575 * 1024 + 1 }).length, 1);
    assert.equal(violations({ ...m, precacheBytes: 575 * 1024 }).length, 0);
    rmSync(join(dist, 'favicon.ico'));
    assert.throws(() => measure(dist), /favicon\.ico is listed but missing/);
  });
});

test('a build without the Supabase client (no VITE_SUPABASE_* at build time) fails instead of under-measuring', () => {
  withDist((dist) => {
    // What such a build keeps in the chunk: about 1 kB of auth helpers, no client.
    writeFileSync(join(dist, SUPABASE), 'const helpers=1;'.repeat(64));
    const m = measure(dist);
    assert.deepEqual(violations(m).length, 1);
    assert.match(violations(m)[0] ?? '', /no Supabase client in the initial JS.*VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/);
    // No Supabase chunk among the initial scripts fails the same way, even with a full client on disk.
    writeFileSync(join(dist, SUPABASE), CLIENT);
    writeFileSync(join(dist, 'index.html'), HTML.replace(`<link rel="modulepreload" crossorigin href="/${SUPABASE}">\n`, ''));
    assert.match(violations(measure(dist)).join('\n'), /no Supabase client/);
    writeFileSync(join(dist, 'index.html'), HTML);
    assert.deepEqual(violations(measure(dist)), []);
  });
});

test('the page, or a built script or stylesheet (a lazy chunk included), missing from the precache is a violation', () => {
  withDist((dist) => {
    writeFileSync(join(dist, 'assets/StatsBody-E.js'), 's');
    writeFileSync(join(dist, 'sw.js'), SW.replace('{url:"favicon.ico"', '{url:"assets/StatsBody-E.js",revision:null},{url:"favicon.ico"'));
    assert.deepEqual(violations(measure(dist)), []);
    // The service worker forgets the lazy chunk, the stylesheet and the page itself.
    writeFileSync(join(dist, 'sw.js'), SW.replace('{url:"assets/index-D.css",revision:null},', '').replace('{url:"index.html",revision:"h"},', ''));
    const m = measure(dist);
    assert.deepEqual(m.missingFromPrecache, ['index.html', 'assets/StatsBody-E.js', 'assets/index-D.css']);
    assert.match(violations(m)[0] ?? '', /cannot open offline: index\.html, assets\/StatsBody-E\.js, assets\/index-D\.css/);
  });
});
