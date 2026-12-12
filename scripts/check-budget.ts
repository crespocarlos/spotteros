#!/usr/bin/env node
/**
 * Fails when the built frontend grows past its budget.
 *
 *   node scripts/check-budget.ts [dist-dir]      (default: frontend/dist, after `npm run build -w frontend`)
 *
 * - Initial JavaScript: the entry HTML's module script plus its modulepreloads (its static imports), gzipped, at most
 *   128 kB.
 * - Supabase client: the initial `supabase` vendor chunk must hold the client, at least 10 kB gzip (about 30 kB in
 *   full). A build with no `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` drops it (`src/auth.ts` then never creates
 *   one; about 1 kB of auth helpers stays in the chunk), so it would measure less than the app ships; it fails here.
 *   Placeholder values are enough (`.github/workflows/ci.yml`).
 * - Precache: the real total on disk (uncompressed) of every file the generated `sw.js` precaches (every script and
 *   stylesheet, the page, the manifest and the `includeAssets` icons; the large manifest icons are not in it), at most
 *   575 KiB. A listed file that is missing is an error.
 * - Offline: `index.html` and every built `assets/*.js` and `assets/*.css` must be in that precache, so every screen,
 *   the lazy ones included, opens with no network.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { SUPABASE_CHUNK } from '../frontend/vendor-chunks.ts';

const MAX_INITIAL_GZIP_BYTES = 128 * 1000;
const MAX_PRECACHE_BYTES = 575 * 1024;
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
  /** The page and the built scripts and stylesheets the service worker does not precache; empty when every screen opens offline. */
  missingFromPrecache: string[];
}

/** The `count` largest files of the precache with their sizes in bytes, biggest first (what to cut first). */
export function largestPrecached(dist: string, count = 5): { file: string; bytes: number }[] {
  const urls = precacheUrls(readFileSync(join(dist, 'sw.js'), 'utf8'));
  return urls
    .map((file) => ({ file, bytes: readFileSync(join(dist, file)).length }))
    .sort((a, b) => b.bytes - a.bytes || a.file.localeCompare(b.file))
    .slice(0, count);
}

export function measure(dist: string): Measurement {
  const read = (rel: string): Buffer => {
    const file = join(dist, rel);
    if (!existsSync(file)) throw new Error(`${rel} is listed but missing from ${dist}`);
    return readFileSync(file);
  };
  const initialFiles = initialScriptPaths(read('index.html').toString('utf8'));
  if (initialFiles.length === 0) throw new Error('index.html has no module script');
  const initialGzipBytes = initialFiles.reduce((sum, rel) => sum + gzipBytes(read(rel)), 0);
  const supabaseFile = initialFiles.find((rel) => rel.startsWith(`assets/${SUPABASE_CHUNK}-`));
  const urls = precacheUrls(read('sw.js').toString('utf8'));
  const precacheBytes = urls.reduce((sum, rel) => sum + read(rel).length, 0);
  const assets = join(dist, 'assets');
  const built = existsSync(assets)
    ? readdirSync(assets)
        .filter((f) => f.endsWith('.js') || f.endsWith('.css'))
        .sort()
        .map((f) => `assets/${f}`)
    : [];
  return {
    initialGzipBytes,
    initialFiles,
    supabaseGzipBytes: supabaseFile ? gzipBytes(read(supabaseFile)) : 0,
    precacheBytes,
    precacheFiles: urls.length,
    missingFromPrecache: ['index.html', ...built].filter((rel) => !urls.includes(rel)),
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
  if (m.missingFromPrecache.length > 0) out.push(`not precached, so they cannot open offline: ${m.missingFromPrecache.join(', ')}`);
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
