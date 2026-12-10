#!/usr/bin/env node
/**
 * Writes the app's icons (the home-screen set, the iOS touch icons and favicon.ico) from one logo.
 *
 *   npm run icons                 # reads instance/logo.svg, else instance/logo.example.svg
 *
 * The logo is a square SVG (a `viewBox` with equal width and height) that fills its whole square, background
 * included. The "any" icons are the logo as it is. The maskable icons and the iOS touch icons need an opaque
 * square, so they draw the logo on your `theme.accent` (the maskable ones at 80% inside the safe zone the OS
 * crops to): a logo with a transparent background, or one in the accent colour, looks best there. Run it after
 * you change the logo or `theme.accent`, and commit `frontend/public/`.
 *
 * Needs `@resvg/resvg-js` (a development dependency): nothing here runs in the app or the build.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { loadTheme } from '../frontend/brand-config.ts';
import { DEFAULT_ACCENT } from '../frontend/theme-config.ts';

const INSTANCE = new URL('../instance/', import.meta.url);
const PUBLIC = new URL('../frontend/public/', import.meta.url);
const MAX_LOGO_BYTES = 200_000;
/** The share of a maskable icon the logo fills: the OS may crop the outer 10% on each side. */
const MASKABLE_SCALE = 0.8;

const ANY_SIZES = [72, 96, 128, 144, 152, 192, 384, 512];
const MASKABLE_SIZES = [192, 384, 512];
const TOUCH_SIZES = [120, 152, 167, 180];
const FAVICON_SIZES = [16, 32, 48];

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

/** Every file of the icon set, by its name in `frontend/public/`. */
export function renderIcons(logo: string, background: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const opaque = onBackground(logo, background, 1);
  const maskable = onBackground(logo, background, MASKABLE_SCALE);
  for (const size of ANY_SIZES) files.set(`icon-${size}x${size}.png`, png(logo, size));
  for (const size of MASKABLE_SIZES) files.set(`maskable-icon-${size}x${size}.png`, png(maskable, size));
  for (const size of TOUCH_SIZES) files.set(`apple-touch-icon-${size}x${size}.png`, png(opaque, size));
  files.set('favicon.ico', ico(FAVICON_SIZES.map((size) => ({ size, data: png(logo, size) }))));
  return files;
}

function main(): void {
  const own = new URL('logo.svg', INSTANCE);
  const file = existsSync(own) ? own : new URL('logo.example.svg', INSTANCE);
  const logo = checkLogo(readFileSync(file, 'utf8'));
  const accent = loadTheme(INSTANCE).accent ?? DEFAULT_ACCENT;
  mkdirSync(PUBLIC, { recursive: true });
  const files = renderIcons(logo, accent);
  for (const [name, data] of files) writeFileSync(new URL(name, PUBLIC), data);
  console.log(`wrote ${files.size} files to frontend/public/ from ${file.pathname.split('/').slice(-2).join('/')} on ${accent}`);
}

if (import.meta.main) main();
