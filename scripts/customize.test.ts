import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { pathToFileURL } from 'node:url';
import { type Customization, configFrom, createCustomizeServer, current, type Dirs, prepare, save } from './customize.ts';

const EXAMPLE_INSTANCE = new URL('../instance/', import.meta.url);
const GOOD: Customization = { name: 'Atlas', shortName: 'Atlas', accent: '#0f766e', appBg: '#0a0f0e' };
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/></svg>';

/** A scratch instance folder (a copy of the template's example files). */
function scratch(): Dirs {
  const root = mkdtempSync(join(tmpdir(), 'customize-'));
  cpSync(new URL('spotter.config.example.json', EXAMPLE_INSTANCE), join(root, 'spotter.config.example.json'));
  cpSync(new URL('logo.example.svg', EXAMPLE_INSTANCE), join(root, 'logo.example.svg'));
  return { instance: pathToFileURL(`${root}/`) };
}

test('a good submission writes the config and the logo, and the page reads them back', () => {
  const dirs = scratch();
  const wrote = save({ ...GOOD, logo: LOGO }, dirs);
  assert.deepEqual(wrote, ['spotter.config.json', 'logo.svg']);
  const config = JSON.parse(readFileSync(new URL('spotter.config.json', dirs.instance), 'utf8'));
  assert.deepEqual(config.brand, { name: 'Atlas', shortName: 'Atlas' });
  assert.deepEqual(config.theme, { accent: '#0f766e', appBg: '#0a0f0e' });
  assert.equal(readFileSync(new URL('logo.svg', dirs.instance), 'utf8'), LOGO);
  assert.deepEqual({ ...current(dirs), logo: undefined }, { ...GOOD, mode: 'dark', logo: undefined });
});

test('saving keeps the operator section the page does not edit', () => {
  const dirs = scratch();
  const operator = { hosting: 'Cloudflare', backups: { enabled: false } };
  writeFileSync(new URL('spotter.config.json', dirs.instance), JSON.stringify({ brand: { name: 'Old', shortName: 'Old' }, operator }));
  save(GOOD, dirs);
  const config = JSON.parse(readFileSync(new URL('spotter.config.json', dirs.instance), 'utf8'));
  assert.equal(config.brand.name, 'Atlas');
  assert.deepEqual(config.operator, operator);
});

test('saving the default colours over a saved theme drops the theme: the form replaces it, an empty one is left out', () => {
  const dirs = scratch();
  writeFileSync(new URL('spotter.config.json', dirs.instance), JSON.stringify({ brand: { name: 'Old', shortName: 'Old' }, theme: { accent: '#ff5500' } }));
  save({ ...GOOD, accent: '#6366f1', appBg: '#111318' }, dirs);
  const config = JSON.parse(readFileSync(new URL('spotter.config.json', dirs.instance), 'utf8'));
  assert.equal(config.theme, undefined);
});

test('a saved config that cannot be parsed is not written over: the save is refused until it is fixed or deleted', () => {
  const dirs = scratch();
  const broken = '{ "brand": { "name": "Old" }, "operator": { "hosting": "Cloudflare" ';
  writeFileSync(new URL('spotter.config.json', dirs.instance), broken);
  assert.throws(() => save(GOOD, dirs), /not valid JSON.*fix or delete the file/);
  assert.equal(readFileSync(new URL('spotter.config.json', dirs.instance), 'utf8'), broken);
});

test('the light theme is saved as mode "light", and its own standard background is left out', () => {
  const dirs = scratch();
  const light: Customization = { name: 'Atlas', shortName: 'Atlas', accent: '#6366f1', appBg: '#f6f7f9', mode: 'light' };
  save(light, dirs);
  assert.deepEqual(JSON.parse(readFileSync(new URL('spotter.config.json', dirs.instance), 'utf8')).theme, { mode: 'light' });
  assert.deepEqual({ ...current(dirs), logo: undefined }, { ...light, logo: undefined });
});

test('the template defaults are left out of the config, so it stays the smallest file that says what you chose', () => {
  const config = configFrom({ name: 'Atlas', shortName: 'Atlas', accent: '#6366f1', appBg: '#111318' });
  assert.equal('theme' in config, false);
});

test('a saved config the build now refuses still opens the page, with the template values and a warning', () => {
  const dirs = scratch();
  writeFileSync(new URL('spotter.config.json', dirs.instance), JSON.stringify({ brand: { name: 'Atlas', shortName: 'Atlas' }, theme: { appBg: 'white' } }));
  writeFileSync(new URL('logo.svg', dirs.instance), '<svg viewBox="0 0 10 5"/>');
  const state = current(dirs);
  assert.equal(state.appBg, '#111318');
  assert.match(state.warning ?? '', /theme\.appBg must be a colour.*must be a square/s);
  assert.ok(state.logo?.includes('viewBox'), 'the example logo is shown instead');
});

test('a logo that passes the text checks but cannot be drawn fails the check, not only the save', () => {
  const dirs = scratch();
  const broken = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10"';
  assert.doesNotThrow(() => configFrom({ ...GOOD, logo: broken }));
  assert.throws(() => prepare({ ...GOOD, logo: broken }, dirs));
  assert.throws(() => save({ ...GOOD, logo: broken }, dirs));
  assert.equal(existsSync(new URL('spotter.config.json', dirs.instance)), false);
});

test('what the build would refuse is refused before anything is written', () => {
  const dirs = scratch();
  const bad: [Partial<Customization>, RegExp][] = [
    [{ name: '' }, /brand\.name/],
    [{ name: 'A<b>' }, /must not contain/],
    [{ accent: 'teal' }, /six hex digits/],
    [{ logo: '<svg viewBox="0 0 10 5"/>' }, /must be a square/],
    [{ logo: '<svg viewBox="0 0 10 10"><script/></svg>' }, /not allowed/],
  ];
  for (const [change, message] of bad) assert.throws(() => save({ ...GOOD, ...change }, dirs), message);
  assert.equal(existsSync(new URL('spotter.config.json', dirs.instance)), false, 'nothing was written');
});

test('the server only answers this computer, with the token, and saves through the same checks', async () => {
  const dirs = scratch();
  const { server, token } = createCustomizeServer(dirs, 'secret-token');
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, init: { token?: string; host?: string; origin?: string; body?: unknown } = {}) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(init.token ? { 'x-customize-token': init.token } : {}), ...(init.origin ? { origin: init.origin } : {}) },
      body: JSON.stringify(init.body ?? GOOD),
    });

  const page = await (await fetch(`${base}/`)).text();
  assert.match(page, /Customize your deployment/);
  assert.ok(page.includes(token), 'the page carries the token');
  assert.ok(!page.includes('__TOKEN__') && !page.includes('__STATE__'));

  assert.equal((await post('/save')).status, 403, 'no token');
  assert.equal((await post('/save', { token: 'wrong-token!' })).status, 403, 'wrong token');
  assert.equal((await post('/save', { token, origin: 'http://evil.example' })).status, 403, 'another origin');
  assert.equal(existsSync(new URL('spotter.config.json', dirs.instance)), false);

  const refused = await post('/check', { token, body: { ...GOOD, appBg: 'white' } });
  assert.equal(refused.status, 400);
  assert.match(((await refused.json()) as { error: string }).error, /theme\.appBg must be a colour/);

  // A colour below a contrast rule passes the check, as in the build, with the build's warning and the nearest passing colour.
  const warned = await post('/check', { token, body: { ...GOOD, appBg: '#ffffff' } });
  assert.equal(warned.status, 200);
  assert.match(((await warned.json()) as { warning?: string }).warning ?? '', /does not suit the dark theme.*nearest passing theme\.appBg is #[0-9a-f]{6}/);
  assert.equal(((await (await post('/check', { token })).json()) as { warning?: string }).warning, undefined);

  const saved = await post('/save', { token, body: { ...GOOD, logo: LOGO } });
  assert.equal(saved.status, 200);
  assert.equal(readFileSync(new URL('logo.svg', dirs.instance), 'utf8'), LOGO);

  // fetch will not set a Host header, so a rebound DNS name is sent with node:http.
  const status = await new Promise<number>((resolve, reject) => {
    request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: '/', headers: { host: 'evil.example' } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    })
      .on('error', reject)
      .end();
  });
  assert.equal(status, 403, 'a rebound DNS name is refused');
});
