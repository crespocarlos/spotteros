import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { checkLogo, ensureIcons, ICON_NAMES, ico, onBackground, refuseLeftoverPublic, renderIcons } from './icons.ts';

const EXAMPLE = readFileSync(new URL('../instance/logo.example.svg', import.meta.url), 'utf8');

const pixel = (svg: string, x: number, y: number): string => {
  const render = new Resvg(svg, { fitTo: { mode: 'width', value: 100 } }).render();
  const at = (y * render.width + x) * 4;
  const [r = 0, g = 0, b = 0] = render.pixels.subarray(at, at + 3);
  return [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
};
const widthOf = (png: Buffer): number => png.readUInt32BE(16);

test('a logo must be a square SVG that draws everything itself', () => {
  assert.equal(checkLogo(EXAMPLE), EXAMPLE);
  const bad: [string, RegExp][] = [
    ['<html></html>', /not an SVG/],
    ['<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', /needs a viewBox/],
    ['<svg viewBox="0 0 512 256"><rect/></svg>', /must be a square, got 512 by 256/],
    ['<svg viewBox="0 0 10 10"><script>x</script></svg>', /not allowed/],
    ['<svg viewBox="0 0 10 10"><image href="https://x.test/a.png"/></svg>', /not allowed/],
    ['<svg viewBox="0 0 10 10"><rect fill="url(https://x.test/p)"/></svg>', /not allowed/],
    [`<svg viewBox="0 0 10 10">${' '.repeat(200_001)}</svg>`, /larger than/],
  ];
  for (const [svg, message] of bad) assert.throws(() => checkLogo(svg), message);
});

// The icons are not tracked: the build renders them. A name the manifest, the page or a screen asks for that the
// generator does not produce would be a 404 seen only on a phone.
test('every icon the manifest, index.html and the app name is one the generator produces', () => {
  const frontend = new URL('../frontend/', import.meta.url);
  const sources = readdirSync(new URL('src/', frontend), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file))
    .map((file) => `src/${file}`);
  const named = new Set<string>();
  for (const file of ['vite.config.ts', 'index.html', ...sources]) {
    for (const m of readFileSync(new URL(file, frontend), 'utf8').matchAll(/['"]\/?([\w.-]+\.(?:png|ico))['"]/g)) named.add(String(m[1]));
  }
  assert.ok(
    named.has('favicon.ico') && named.has('icon-192x192.png') && [...named].some((name) => name.startsWith('maskable-icon-512')),
    `the page and the manifest name their icons (found ${[...named].join(', ')})`,
  );
  for (const name of named) assert.ok(ICON_NAMES.includes(name), `${name} is named by the app but scripts/icons.ts does not produce it`);
});

test('icons are rendered once: again only when the logo or the accent changed, or a file is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'icons-'));
  const instance = pathToFileURL(`${root}/instance/`);
  const out = pathToFileURL(`${root}/generated/public/`);
  mkdirSync(instance);
  writeFileSync(new URL('spotter.config.example.json', instance), JSON.stringify({ brand: { name: 'x', shortName: 'x' } }));
  writeFileSync(new URL('logo.example.svg', instance), EXAMPLE);
  assert.equal(ensureIcons(instance, out)?.files, ICON_NAMES.length);
  for (const name of ICON_NAMES) assert.ok(existsSync(new URL(name, out)), name);
  assert.equal(ensureIcons(instance, out), null, 'up to date: nothing rendered');

  const before = readFileSync(new URL('icon-192x192.png', out));
  writeFileSync(new URL('logo.svg', instance), EXAMPLE.replaceAll('#6366f1', '#0f766e'));
  assert.equal(ensureIcons(instance, out)?.source, 'instance/logo.svg', "the deployment's own logo wins and renders again");
  assert.notDeepEqual(readFileSync(new URL('icon-192x192.png', out)), before);
  writeFileSync(new URL('spotter.config.json', instance), JSON.stringify({ brand: { name: 'x', shortName: 'x' }, theme: { accent: '#0f766e' } }));
  assert.equal(ensureIcons(instance, out)?.accent, '#0f766e');
  rmSync(new URL('favicon.ico', out));
  assert.notEqual(ensureIcons(instance, out), null, 'a missing file is rendered again');
  assert.deepEqual(readdirSync(out).sort(), [...ICON_NAMES].sort(), 'only the icons are in the served folder');
});

test('a ready-made set in instance/icons/ is served as it is, a missing file stops with its name, and files no longer produced are removed', () => {
  const root = mkdtempSync(join(tmpdir(), 'icons-'));
  const instance = pathToFileURL(`${root}/instance/`);
  const out = pathToFileURL(`${root}/generated/public/`);
  const own = new URL('icons/', instance);
  mkdirSync(own, { recursive: true });
  writeFileSync(new URL('spotter.config.example.json', instance), JSON.stringify({ brand: { name: 'x', shortName: 'x' } }));
  // A logo that could not even be rendered: with a ready-made set it is never read.
  writeFileSync(new URL('logo.svg', instance), 'not an svg');
  for (const name of ICON_NAMES) writeFileSync(new URL(name, own), `bytes of ${name}`);
  mkdirSync(out, { recursive: true });
  writeFileSync(new URL('icon-64x64.png', out), 'left by an older set');

  assert.equal(ensureIcons(instance, out)?.source, 'instance/icons/');
  assert.deepEqual(readdirSync(out).sort(), [...ICON_NAMES].sort());
  assert.equal(readFileSync(new URL('maskable-icon-512x512.png', out), 'utf8'), 'bytes of maskable-icon-512x512.png');
  assert.equal(ensureIcons(instance, out), null, 'up to date');
  writeFileSync(new URL('favicon.ico', own), 'a new favicon');
  assert.notEqual(ensureIcons(instance, out), null, 'a changed file is copied again');
  assert.equal(readFileSync(new URL('favicon.ico', out), 'utf8'), 'a new favicon');

  rmSync(new URL('icon-192x192.png', own));
  rmSync(new URL('favicon.ico', own));
  assert.throws(() => ensureIcons(instance, out), /instance\/icons\/ is missing icon-192x192\.png, favicon\.ico/);
});

test('files left in the old frontend/public/ stop the build: nothing there is served any more', () => {
  const dir = pathToFileURL(`${mkdtempSync(join(tmpdir(), 'public-'))}/`);
  assert.doesNotThrow(() => refuseLeftoverPublic(new URL('absent/', dir)));
  writeFileSync(new URL('.DS_Store', dir), '');
  assert.doesNotThrow(() => refuseLeftoverPublic(dir));
  mkdirSync(new URL('.well-known/', dir));
  assert.throws(() => refuseLeftoverPublic(dir), /holds 1 file \(\.well-known\)/, 'a dot folder was served too');
  rmSync(new URL('.well-known/', dir), { recursive: true });
  writeFileSync(new URL('icon-192x192.png', dir), 'x');
  assert.throws(() => refuseLeftoverPublic(dir), /frontend\/public\/ holds 1 file \(icon-192x192\.png\).*instance\/logo\.svg.*instance\/icons\/.*CHANGELOG\.md/s);
});

test('each icon is rendered at the size its name says', () => {
  const files = renderIcons(EXAMPLE, '#0a0f0e');
  assert.equal(widthOf(files.get('icon-72x72.png') as Buffer), 72);
  assert.equal(widthOf(files.get('maskable-icon-384x384.png') as Buffer), 384);
  assert.equal(widthOf(files.get('apple-touch-icon-167x167.png') as Buffer), 167);
});

test('maskable icons keep the logo inside the safe zone on your background; plain icons fill the square', () => {
  const maskable = onBackground(EXAMPLE, '#0a0f0e', 0.8);
  assert.equal(pixel(maskable, 2, 2), '0a0f0e', 'the corner is the colour you gave, not the logo');
  assert.equal(pixel(maskable, 50, 50), 'ffffff', 'the bar of the barbell is in the middle');
  assert.equal(pixel(EXAMPLE, 2, 2), '6366f1', 'the plain icon is the logo to the edge');
});

test('a logo exported with its own width, height and an XML declaration still fills the box on the maskable icon', () => {
  const exported = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- made with an editor -->\n${EXAMPLE.replace('<svg xmlns="http://www.w3.org/2000/svg"', '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" x="5" y="5"')}`;
  assert.equal(checkLogo(exported), exported);
  const maskable = onBackground(exported, '#0a0f0e', 0.8);
  assert.equal(pixel(maskable, 2, 2), '0a0f0e');
  assert.equal(pixel(maskable, 50, 50), 'ffffff', 'the bar is in the middle, not a speck in the corner');
  assert.equal(pixel(maskable, 15, 15), '6366f1', 'the logo background starts at the edge of the safe zone');
});

test('favicon.ico lists each image with its size and offset', () => {
  const images = [16, 32].map((size) => ({ size, data: Buffer.from(`png${size}`) }));
  const file = ico(images);
  assert.equal(file.readUInt16LE(2), 1, 'type: icon');
  assert.equal(file.readUInt16LE(4), 2, 'count');
  assert.equal(file.readUInt8(6), 16);
  assert.equal(file.readUInt8(22), 32);
  const offset = file.readUInt32LE(6 + 12);
  assert.equal(file.subarray(offset, offset + 5).toString(), 'png16');
});
