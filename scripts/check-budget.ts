#!/usr/bin/env node
/**
 * Fails when the built frontend grows past its budget.
 *
 *   node scripts/check-budget.ts [dist-dir]      (default: frontend/dist, after `npm run build -w frontend`)
 *
 * - Initial JavaScript: the entry HTML's module script plus its modulepreloads, gzipped, at most 90 kB.
 * - Supabase client: the initial `supabase` vendor chunk must hold the client, at least 10 kB gzip (about 30 kB in
 *   full). A build with no `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` drops it (`src/auth.ts` then never creates
 *   one; about 1 kB of auth helpers stays in the chunk), so it would measure less than the app ships; it fails here.
 *   Placeholder values are enough (`.github/workflows/ci.yml`).
 * - Precache: the real total on disk (uncompressed) of every file the generated `sw.js` precaches
 *   (the code, the workout's lazy chunks, the manifest and the `includeAssets` icons; the other lazy chunks
 *   such as `StatsBody-*.js` and the large manifest icons are not in it), at most 400 KiB. A listed file that
 *   is missing is an error.
 * - Offline shell: `index.html`, the entry script, its modulepreloads and its stylesheets must all be in
 *   that precache (the app opens and shows the saved block with no network, Today included); the lazy
 *   chunks (`frontend/lazy-chunks.json`, read by `vite.config.ts`) are cached when first used instead.
 * - Offline workout: every chunk named in `frontend/offline-chunks.json` (lazy, but needed by a workout or the
 *   crash screen with no network) must have a built file in that precache, and every file it statically imports,
 *   directly or not, must be precached too; a renamed or dropped one, or a new shared chunk under it, fails here.
 * - Classified chunks: every `assets/*.js` is either in the precache or named in `lazy-chunks.json`; a new shared
 *   chunk that is neither would be cached by accident or never, so it fails here.
 * - Listed names: every name of `lazy-chunks.json` and `offline-chunks.json` matches a built chunk, except those of
 *   `CONDITIONAL_CHUNKS`; a name left behind after its chunk was merged away or renamed fails here.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import lazyChunkNames from '../frontend/lazy-chunks.json' with { type: 'json' };
import offlineChunkNames from '../frontend/offline-chunks.json' with { type: 'json' };
import { SUPABASE_CHUNK } from '../frontend/vendor-chunks.ts';

const MAX_INITIAL_GZIP_BYTES = 90 * 1000;
const MAX_PRECACHE_BYTES = 400 * 1024;
/** Below this the chunk is the helpers a build without Supabase settings keeps (about 1 kB), not the client (about 30 kB). */
export const MIN_SUPABASE_CLIENT_GZIP_BYTES = 10 * 1000;

/** Paths (relative to the site root, no leading slash) of the entry script and its modulepreloads. */
export function initialScriptPaths(html: string): string[] {
  const paths: string[] = [];
  const tags = html.match(/<(?:script|link)\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const isScript = /^<script\b/i.test(tag) && /\btype=["']module["']/i.test(tag);
    const isPreload = /^<link\b/i.test(tag) && /\brel=["']modulepreload["']/i.test(tag);
    if (!isScript && !isPreload) continue;
    const ref = tag.match(/\b(?:src|href)=["']([^"']+)["']/i)?.[1];
    if (ref) paths.push(ref.replace(/^\/+/, ''));
  }
  return [...new Set(paths)];
}

/** What the app needs to open offline: the page, the entry and vendor scripts, the stylesheets. */
export function shellPaths(html: string): string[] {
  const sheets = (html.match(/<link\b[^>]*>/gi) ?? [])
    .filter((tag) => /\brel=["']stylesheet["']/i.test(tag))
    .map((tag) => tag.match(/\bhref=["']([^"']+)["']/i)?.[1])
    .filter((ref): ref is string => ref !== undefined)
    .map((ref) => ref.replace(/^\/+/, ''));
  return [...new Set(['index.html', ...initialScriptPaths(html), ...sheets])];
}

/** The `url` of every entry in the `precacheAndRoute([...])` manifest of a generated service worker. */
export function precacheUrls(sw: string): string[] {
  const start = sw.indexOf('precacheAndRoute(');
  if (start === -1) throw new Error('no precacheAndRoute manifest found in sw.js');
  const urls: string[] = [];
  for (const m of sw.slice(start).matchAll(/\burl:\s*"([^"]+)"/g)) urls.push((m[1] ?? '').replace(/^\/+/, ''));
  if (urls.length === 0) throw new Error('the precache manifest in sw.js lists no file');
  return [...new Set(urls)];
}

export function gzipBytes(content: Uint8Array): number {
  return gzipSync(content).length;
}

export interface Measurement {
  initialGzipBytes: number;
  initialFiles: string[];
  /** Gzipped size of the initial `supabase` chunk, 0 without one; small for a build made without Supabase settings. */
  supabaseGzipBytes: number;
  precacheBytes: number;
  precacheFiles: number;
  /** Shell files the service worker does not precache; empty when the app can open offline. */
  missingFromPrecache: string[];
  /** Built scripts that are neither precached nor a listed lazy chunk. */
  unclassifiedChunks: string[];
  /** Names of `offline-chunks.json` with no built file in the precache, or one importing a file outside it; empty when a workout works offline. */
  offlineNotPrecached: string[];
  /** Names of `lazy-chunks.json` that match no built script, outside `CONDITIONAL_CHUNKS`. */
  unbuiltNames: string[];
}

/**
 * Listed chunks that only some builds emit, so their absence is no stale name: `googleSignIn` exists only when the build
 * has `VITE_GOOGLE_CLIENT_ID` (src/googleSignInOn.ts), which CI's placeholder build does not set. Every other name is
 * built in every build: the `i18n-*` dictionary chunks are named the same in every language (vite.config.ts).
 */
const CONDITIONAL_CHUNKS: readonly string[] = ['googleSignIn'];

/** The listed names no built script carries: a chunk merged away or renamed whose name stayed in the list. */
function unbuilt(scripts: readonly string[], names: readonly string[]): string[] {
  return names.filter((name) => !CONDITIONAL_CHUNKS.includes(name) && !scripts.some((rel) => isLazyChunk(rel, [name])));
}

/** Whether `assets/Name-hash.js` is one of the lazy chunks. */
export const isLazyChunk = (rel: string, names: readonly string[] = lazyChunkNames): boolean => names.some((name) => rel.startsWith(`assets/${name}-`));

/** The `assets/*.js` files of a build that the precache does not hold and no lazy name covers. */
export function unclassified(scripts: readonly string[], precached: readonly string[], names: readonly string[] = lazyChunkNames): string[] {
  return scripts.filter((rel) => !precached.includes(rel) && !isLazyChunk(rel, names));
}

/** The `assets/*.js` files a built chunk imports statically (`import ... from "./X.js"`, `import "./X.js"`); dynamic `import()` is lazy and left out. */
function staticImports(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"'/]+\.js)["']/g)) out.add(`assets/${m[1] ?? ''}`);
  return [...out];
}

/**
 * What keeps an offline chunk from loading with no network: a name with no precached `assets/Name-hash.js`, or a
 * precached one that statically imports (directly or through another import) a file the precache does not hold.
 */
export function offlineNotPrecached(scripts: readonly string[], precached: readonly string[], read: (rel: string) => string, names: readonly string[] = offlineChunkNames): string[] {
  const out: string[] = [];
  for (const name of names) {
    const file = scripts.find((rel) => isLazyChunk(rel, [name]) && precached.includes(rel));
    if (!file) {
      out.push(name);
      continue;
    }
    const seen = new Set([file]);
    const queue = [file];
    for (let rel = queue.shift(); rel !== undefined; rel = queue.shift()) {
      for (const dep of staticImports(read(rel))) {
        if (seen.has(dep)) continue;
        seen.add(dep);
        if (precached.includes(dep)) queue.push(dep);
        else out.push(`${name} (imports ${dep})`);
      }
    }
  }
  return out;
}

/** The `count` largest files of the precache with their sizes in bytes, biggest first (what to cut first). */
export function largestPrecached(dist: string, count = 5): { file: string; bytes: number }[] {
  const urls = precacheUrls(readFileSync(join(dist, 'sw.js'), 'utf8'));
  return urls
    .map((file) => ({ file, bytes: readFileSync(join(dist, file)).length }))
    .sort((a, b) => b.bytes - a.bytes || a.file.localeCompare(b.file))
    .slice(0, count);
}

export function measure(dist: string, offlineNames: readonly string[] = offlineChunkNames, lazyNames: readonly string[] = lazyChunkNames): Measurement {
  const read = (rel: string): Buffer => {
    const file = join(dist, rel);
    if (!existsSync(file)) throw new Error(`${rel} is listed but missing from ${dist}`);
    return readFileSync(file);
  };
  const initialFiles = initialScriptPaths(read('index.html').toString('utf8'));
  if (initialFiles.length === 0) throw new Error('index.html has no module script');
  const initialGzipBytes = initialFiles.reduce((sum, rel) => sum + gzipBytes(read(rel)), 0);
  const supabaseFile = initialFiles.find((rel) => isLazyChunk(rel, [SUPABASE_CHUNK]));
  const urls = precacheUrls(read('sw.js').toString('utf8'));
  const precacheBytes = urls.reduce((sum, rel) => sum + read(rel).length, 0);
  const missingFromPrecache = shellPaths(read('index.html').toString('utf8')).filter((rel) => !urls.includes(rel));
  const assets = join(dist, 'assets');
  const scripts = existsSync(assets)
    ? readdirSync(assets)
        .filter((f) => f.endsWith('.js'))
        .map((f) => `assets/${f}`)
    : [];
  return {
    initialGzipBytes,
    initialFiles,
    supabaseGzipBytes: supabaseFile ? gzipBytes(read(supabaseFile)) : 0,
    precacheBytes,
    precacheFiles: urls.length,
    missingFromPrecache,
    unclassifiedChunks: unclassified(scripts, urls, lazyNames),
    offlineNotPrecached: offlineNotPrecached(scripts, urls, (rel) => read(rel).toString('utf8'), offlineNames),
    // A stale name of offline-chunks.json is reported by offlineNotPrecached; every one of them is also in lazy-chunks.json.
    unbuiltNames: unbuilt(scripts, lazyNames),
  };
}

/** The budget failures for a measurement, empty when it is within budget. */
export function violations(m: Measurement): string[] {
  const out: string[] = [];
  if (m.supabaseGzipBytes < MIN_SUPABASE_CLIENT_GZIP_BYTES)
    out.push(
      `no Supabase client in the initial JS (${SUPABASE_CHUNK} chunk ${(m.supabaseGzipBytes / 1000).toFixed(2)} kB gzip, under ${MIN_SUPABASE_CLIENT_GZIP_BYTES / 1000} kB), so this build measures less than the app ships: rebuild with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY set (placeholders are enough, e.g. https://x.supabase.co and x)`,
    );
  if (m.initialGzipBytes > MAX_INITIAL_GZIP_BYTES) out.push(`initial JS ${(m.initialGzipBytes / 1000).toFixed(2)} kB gzip is over ${MAX_INITIAL_GZIP_BYTES / 1000} kB`);
  if (m.precacheBytes > MAX_PRECACHE_BYTES) out.push(`precache ${(m.precacheBytes / 1024).toFixed(2)} KiB is over ${MAX_PRECACHE_BYTES / 1024} KiB`);
  if (m.missingFromPrecache.length > 0) out.push(`not precached, so the app cannot open offline: ${m.missingFromPrecache.join(', ')}`);
  if (m.unclassifiedChunks.length > 0) out.push(`chunks neither precached nor listed in frontend/lazy-chunks.json: ${m.unclassifiedChunks.join(', ')}`);
  if (m.offlineNotPrecached.length > 0)
    out.push(`workout chunks of frontend/offline-chunks.json not loadable from the precache, so a workout cannot use them offline: ${m.offlineNotPrecached.join(', ')}`);
  if (m.unbuiltNames.length > 0) out.push(`names in frontend/lazy-chunks.json that match no built chunk (remove them, and from offline-chunks.json): ${m.unbuiltNames.join(', ')}`);
  return out;
}

function main(): void {
  const dist = process.argv[2] ?? join(import.meta.dirname, '..', 'frontend', 'dist');
  const m = measure(dist);
  console.log(`initial JS (gzip): ${(m.initialGzipBytes / 1000).toFixed(2)} kB of ${MAX_INITIAL_GZIP_BYTES / 1000} kB (${m.initialFiles.join(', ')})`);
  console.log(`precache: ${(m.precacheBytes / 1024).toFixed(2)} KiB of ${MAX_PRECACHE_BYTES / 1024} KiB (${m.precacheFiles} files)`);
  console.log('largest precached files:');
  for (const { file, bytes } of largestPrecached(dist)) console.log(`  ${(bytes / 1024).toFixed(2).padStart(8)} KiB  ${file}`);
  const failed = violations(m);
  if (failed.length > 0) {
    console.error(`budget exceeded:\n  ${failed.join('\n  ')}`);
    process.exit(1);
  }
}

if (import.meta.main) main();
