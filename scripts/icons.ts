#!/usr/bin/env node
/**
 * Renders the app's icons (the home-screen set, the iOS touch icons and favicon.ico) from one logo.
 *
 *   npm run icons                 # instance/icons/ as it is, else instance/logo.svg, else instance/logo.example.svg
 *
 * The icons are a build product: `frontend/vite.config.ts` calls `ensureIcons` when the dev server starts and
 * when the app is built, and serves the folder as its public directory. The folder is ignored by git, so a
 * deployment's logo never changes a tracked file. Nothing is rendered when the logo, the accent and this file
 * are the ones the folder was rendered from; `npm run icons` renders regardless. A deployment with no SVG logo
 * puts a ready-made set in `instance/icons/` (every file of `ICON_NAMES`), which is copied and never rendered.
 *
 * The logo is a square SVG (a `viewBox` with equal width and height) that fills its whole square, background
 * included. The "any" icons are the logo as it is. The maskable icons and the iOS touch icons need an opaque
 * square, so they draw the logo on your `theme.accent` (the maskable ones at 80% inside the safe zone the OS
 * crops to): a logo with a transparent background, or one in the accent colour, looks best there.
 *
 * Needs `@resvg/resvg-js` (a development dependency, like Vite itself): it runs in the build, never in the app.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { loadTheme } from '../frontend/brand-config.ts';
import { DEFAULT_ACCENT } from '../frontend/theme-config.ts';

const INSTANCE = new URL('../instance/', import.meta.url);
/** Where the icon set is written: Vite's public directory (served at `/`), ignored by git. The stamp sits beside it, outside what is served. */
export const ICONS_DIR = new URL('../frontend/.generated/public/', import.meta.url);
const STAMP = '../icons.stamp';
/** A deployment's ready-made icon set, for one that has no SVG logo: used as it is instead of rendering. */
const PREBUILT = 'icons/';
const MAX_LOGO_BYTES = 200_000;
/** The share of a maskable icon the logo fills: the OS may crop the outer 10% on each side. */
const MASKABLE_SCALE = 0.8;

const ANY_SIZES = [72, 96, 128, 144, 152, 192, 384, 512];
const MASKABLE_SIZES = [192, 384, 512];
const TOUCH_SIZES = [120, 152, 167, 180];
const FAVICON_SIZES = [16, 32, 48];
const FAVICON = 'favicon.ico';

const anyName = (size: number): string => `icon-${size}x${size}.png`;
const maskableName = (size: number): string => `maskable-icon-${size}x${size}.png`;
const touchName = (size: number): string => `apple-touch-icon-${size}x${size}.png`;

/** Every file `renderIcons` produces: what the manifest and index.html may name (icons.test.ts checks they name nothing else). */
export const ICON_NAMES: readonly string[] = [...ANY_SIZES.map(anyName), ...MASKABLE_SIZES.map(maskableName), ...TOUCH_SIZES.map(touchName), FAVICON];

/** Checks the logo text: a square `viewBox`, a sane size, nothing that loads another file. Returns the text. */
export function checkLogo(svg: string): string {
  if (svg.length > MAX_LOGO_BYTES) throw new Error(`logo: larger than ${MAX_LOGO_BYTES / 1000} kB`);
  const open = /<svg\b[^>]*>/i.exec(svg)?.[0];
  if (!open) throw new Error('logo: not an SVG (no <svg> element)');
  const box = /\bviewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)\s*["']/i.exec(open);
  if (!box) throw new Error('logo: the <svg> element needs a viewBox, for example viewBox="0 0 512 512"');
  const [width, height] = [Number(box[3]), Number(box[4])];
  if (!(width > 0) || Math.abs(width - height) > 0.001) throw new Error(`logo: the viewBox must be a square, got ${width} by ${height}`);
  if (/<script\b|<foreignObject\b|<image\b|\bhref\s*=\s*["'](?!#)|\bsrc\s*=|url\(\s*["']?(?!#)/i.test(svg)) {
    throw new Error('logo: scripts, embedded images and links to other files are not allowed; draw it with shapes and paths');
  }
  return svg;
}

/** The logo from its root `<svg>` on, with that root's own width, height, x and y replaced by "fill the box I am nested in" (exporters write width="512" there). */
function nestable(logo: string): string {
  const fromRoot = logo.replace(/^[\s\S]*?(?=<svg\b)/i, '');
  return fromRoot.replace(/^<svg\b[^>]*>/i, (open) => `${open.replace(/\s(?:width|height|x|y)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '').replace(/^<svg\b/i, '<svg width="100%" height="100%"')}`);
}

/** The logo on an opaque square of `background`, the logo scaled to `scale` and centred. */
export function onBackground(logo: string, background: string, scale: number): string {
  const inset = ((1 - scale) / 2) * 1000;
  const size = scale * 1000;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="${background}"/><svg x="${inset}" y="${inset}" width="${size}" height="${size}">${nestable(logo)}</svg></svg>`;
}

export function png(svg: string, size: number): Buffer {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
}

/** A favicon.ico that holds one PNG per size (supported by every current browser). */
export function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = Buffer.alloc(16 * images.length);
  let offset = header.length + entries.length;
  images.forEach(({ size, data }, i) => {
    entries.writeUInt8(size, i * 16);
    entries.writeUInt8(size, i * 16 + 1);
    entries.writeUInt16LE(1, i * 16 + 4);
    entries.writeUInt16LE(32, i * 16 + 6);
    entries.writeUInt32LE(data.length, i * 16 + 8);
    entries.writeUInt32LE(offset, i * 16 + 12);
    offset += data.length;
  });
  return Buffer.concat([header, entries, ...images.map((i) => i.data)]);
}

/** Every file of the icon set, by the name it is served at. */
export function renderIcons(logo: string, background: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const opaque = onBackground(logo, background, 1);
  const maskable = onBackground(logo, background, MASKABLE_SCALE);
  for (const size of ANY_SIZES) files.set(anyName(size), png(logo, size));
  for (const size of MASKABLE_SIZES) files.set(maskableName(size), png(maskable, size));
  for (const size of TOUCH_SIZES) files.set(touchName(size), png(opaque, size));
  files.set(FAVICON, ico(FAVICON_SIZES.map((size) => ({ size, data: png(logo, size) }))));
  return files;
}

/** Where a deployment's icons come from: its own ready-made set, its own logo, or the template's example logo. */
export type IconSource = 'prebuilt' | 'logo' | 'example';

export function iconSource(instance: URL = INSTANCE): IconSource {
  if (existsSync(new URL(PREBUILT, instance))) return 'prebuilt';
  return existsSync(new URL('logo.svg', instance)) ? 'logo' : 'example';
}

/** The ready-made set of `instance/icons/`, as it is. Every name of the set must be there: a missing one would be a 404 on a phone. */
function prebuiltIcons(dir: URL): Map<string, Buffer> {
  const missing = ICON_NAMES.filter((name) => !existsSync(new URL(name, dir)));
  if (missing.length > 0) {
    throw new Error(
      `instance/${PREBUILT} is missing ${missing.join(', ')}: a ready-made icon set needs every file of the set (instance/README.md); add them, or remove the folder to render the icons from instance/logo.svg`,
    );
  }
  return new Map(ICON_NAMES.map((name) => [name, readFileSync(new URL(name, dir))]));
}

const sha256 = (parts: (string | Buffer)[]): string => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part).update('\0');
  return hash.digest('hex');
};

/**
 * Makes `out` hold exactly the deployment's icon set: the files of `instance/icons/` copied as they are when that
 * folder exists, else rendered from `instance/logo.svg` (else the template's example) on the accent. Returns what it
 * wrote, or null when the folder was already up to date. The stamp records what the folder was made from: the
 * ready-made files, or the logo, the accent and this file (a changed size list or drawing rule renders again).
 */
export function ensureIcons(instance: URL = INSTANCE, out: URL = ICONS_DIR, force = false): { files: number; source: string; accent?: string } | null {
  const source = iconSource(instance);
  let made: () => Map<string, Buffer>;
  let madeFrom: string;
  let report: { source: string; accent?: string };
  if (source === 'prebuilt') {
    const files = prebuiltIcons(new URL(PREBUILT, instance));
    made = () => files;
    madeFrom = sha256(['prebuilt', ...[...files].flat()]);
    report = { source: `instance/${PREBUILT}` };
  } else {
    const name = source === 'logo' ? 'logo.svg' : 'logo.example.svg';
    const logo = checkLogo(readFileSync(new URL(name, instance), 'utf8'));
    const accent = loadTheme(instance).accent ?? DEFAULT_ACCENT;
    made = () => renderIcons(logo, accent);
    madeFrom = sha256([readFileSync(new URL(import.meta.url), 'utf8'), accent, logo]);
    report = { source: `instance/${name}`, accent };
  }
  const stamp = new URL(STAMP, out);
  const present = existsSync(out) ? readdirSync(out) : [];
  const current = existsSync(stamp) && readFileSync(stamp, 'utf8') === madeFrom && present.length === ICON_NAMES.length && ICON_NAMES.every((name) => present.includes(name));
  if (current && !force) return null;
  const files = made();
  mkdirSync(out, { recursive: true });
  for (const [name, data] of files) writeFileSync(new URL(name, out), data);
  // A file an earlier version of the set produced would still be served: only the set stays.
  for (const name of present) if (!files.has(name)) rmSync(new URL(name, out), { recursive: true });
  // Last, so a run that stopped half way is done again.
  writeFileSync(stamp, madeFrom);
  return { files: files.size, ...report };
}

/**
 * Stops the build when the old public folder still holds files: until icons became a build product they were tracked
 * in `frontend/public/`, and nothing there is served any more, so a deployment's own icons left there would be
 * replaced without a word.
 */
// Files an editor or a placeholder leaves behind; anything else, dot-prefixed or not, was meant to be served.
const JUNK = new Set(['.DS_Store', '.gitkeep']);

export function refuseLeftoverPublic(dir: URL = new URL('../frontend/public/', import.meta.url)): void {
  const left = existsSync(dir) ? readdirSync(dir).filter((name) => !JUNK.has(name)) : [];
  if (left.length === 0) return;
  throw new Error(
    `frontend/public/ holds ${left.length} file${left.length === 1 ? '' : 's'} (${left.slice(0, 3).join(', ')}${left.length > 3 ? ', ...' : ''}), but nothing there is served any more. Icons are built from instance/logo.svg, or copied from a ready-made set in instance/icons/. Move your icons to instance/icons/ or delete the folder: see "Required action" under icons in CHANGELOG.md and instance/README.md. Other static files (such as .well-known/) have no home in the template yet.`,
  );
}

function main(): void {
  // Asked for by hand: render even when the folder looks up to date.
  const done = ensureIcons(INSTANCE, ICONS_DIR, true);
  if (done) console.log(`wrote ${done.files} files to frontend/.generated/public/ (ignored by git) from ${done.source}${done.accent ? ` on ${done.accent}` : ''}`);
}

if (import.meta.main) main();
