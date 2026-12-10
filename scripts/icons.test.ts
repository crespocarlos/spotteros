import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Resvg } from '@resvg/resvg-js';
import { checkLogo, ico, onBackground, renderIcons } from './icons.ts';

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

test('the icon set has every file the manifest and the page name, at the right sizes', () => {
  const files = renderIcons(EXAMPLE, '#0a0f0e');
  for (const name of ['icon-192x192.png', 'icon-512x512.png', 'maskable-icon-512x512.png', 'apple-touch-icon-180x180.png', 'favicon.ico']) assert.ok(files.has(name), name);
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
