/**
 * `npm run customize`: a local page to set this deployment's name, colours and logo without editing JSON.
 *
 * It listens on 127.0.0.1 only, writes `instance/spotter.config.json` and `instance/logo.svg`, and renders the icon set
 * into `frontend/public/` (the same code as `npm run icons`). It never touches a database or the network. Every value goes
 * through the build's own checks (`parseBrand`, `parseTheme`, `checkLogo`), so what the page accepts is what the build accepts.
 * The page is a development tool: it is not part of the app and nothing of it reaches the bundle.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { parseBrand } from '../frontend/brand-config.ts';
import { DEFAULT_ACCENT, DEFAULT_APP_BG, parseTheme } from '../frontend/theme-config.ts';
import { PAGE } from './customize-page.ts';
import { checkLogo, renderIcons } from './icons.ts';

export interface Customization {
  name: string;
  shortName: string;
  accent: string;
  appBg: string;
  /** The SVG text of a new logo; absent keeps the one in `instance/` (or the template's example). */
  logo?: string;
}

export interface Dirs {
  instance: URL;
  publicDir: URL;
}

const MAX_BODY_BYTES = 300_000;
const CONFIG = 'spotter.config.json';
const LOGO = 'logo.svg';
const EXAMPLE_LOGO = 'logo.example.svg';

/** Checks a submission exactly as the build would and returns the config to write; throws a message that names the field. */
export function configFrom(input: Customization): Record<string, unknown> {
  const theme: Record<string, string> = {};
  if (input.accent.toLowerCase() !== DEFAULT_ACCENT) theme.accent = input.accent;
  if (input.appBg.toLowerCase() !== DEFAULT_APP_BG) theme.appBg = input.appBg;
  const config: Record<string, unknown> = {
    $schema: './spotter.config.schema.json',
    brand: { name: input.name, shortName: input.shortName },
    ...(Object.keys(theme).length > 0 ? { theme } : {}),
  };
  parseBrand(config);
  parseTheme(config.theme);
  if (input.logo !== undefined) checkLogo(input.logo);
  return config;
}

/** The logo to draw icons from: the new one, else the deployment's, else the template's. */
function currentLogo(dirs: Dirs, fresh: string | undefined): string {
  if (fresh !== undefined) return fresh;
  const own = new URL(LOGO, dirs.instance);
  return checkLogo(readFileSync(existsSync(own) ? own : new URL(EXAMPLE_LOGO, dirs.instance), 'utf8'));
}

/** Validates, then writes the config, the logo when one was given, and the icons. Nothing is written when a check fails. */
export function save(input: Customization, dirs: Dirs): string[] {
  const config = configFrom(input);
  const icons = renderIcons(currentLogo(dirs, input.logo), (config.theme as { accent?: string } | undefined)?.accent ?? DEFAULT_ACCENT);
  mkdirSync(dirs.publicDir, { recursive: true });
  writeFileSync(new URL(CONFIG, dirs.instance), `${JSON.stringify(config, null, 2)}\n`);
  if (input.logo !== undefined) writeFileSync(new URL(LOGO, dirs.instance), input.logo);
  for (const [name, data] of icons) writeFileSync(new URL(name, dirs.publicDir), data);
  return [CONFIG, ...(input.logo !== undefined ? [LOGO] : []), `${icons.size} icons`];
}

/** What the page starts with: the saved config (or the example) and the logo in use. */
export function current(dirs: Dirs): Customization {
  const own = new URL(CONFIG, dirs.instance);
  const raw = JSON.parse(readFileSync(existsSync(own) ? own : new URL('spotter.config.example.json', dirs.instance), 'utf8')) as Record<string, unknown>;
  const brand = parseBrand(raw);
  const theme = parseTheme(raw.theme);
  return { ...brand, accent: theme.accent ?? DEFAULT_ACCENT, appBg: theme.appBg ?? DEFAULT_APP_BG, logo: currentLogo(dirs, undefined) };
}

function parseInput(text: string): Customization {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) throw new Error('the request must be a JSON object');
  const o = raw as Record<string, unknown>;
  for (const key of ['name', 'shortName', 'accent', 'appBg']) if (typeof o[key] !== 'string') throw new Error(`${key} must be text`);
  if (o.logo !== undefined && typeof o.logo !== 'string') throw new Error('logo must be SVG text');
  return { name: o.name as string, shortName: o.shortName as string, accent: o.accent as string, appBg: o.appBg as string, ...(typeof o.logo === 'string' ? { logo: o.logo } : {}) };
}

const send = (res: ServerResponse, status: number, body: unknown, type = 'application/json'): void => {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('the request is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const sameToken = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The page's server. `token` must come back in `x-customize-token`; the Host header must be this machine's own address (no DNS rebinding). */
export function createCustomizeServer(dirs: Dirs, token: string = randomBytes(24).toString('hex')): { server: Server; token: string } {
  const server = createServer((req, res) => {
    void (async () => {
      try {
        const port = (server.address() as { port: number } | null)?.port;
        const host = req.headers.host ?? '';
        if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: 'wrong host' });
        if (req.method === 'GET' && req.url === '/') {
          const state = JSON.stringify(current(dirs)).replace(/</g, '\\u003c');
          return send(
            res,
            200,
            PAGE.replace('__TOKEN__', () => token).replace('"__STATE__"', () => state),
            'text/html',
          );
        }
        if (req.method !== 'POST' || (req.url !== '/check' && req.url !== '/save')) return send(res, 404, { error: 'not found' });
        const origin = req.headers.origin;
        if (origin !== undefined && origin !== `http://${host}`) return send(res, 403, { error: 'wrong origin' });
        const given = req.headers['x-customize-token'];
        if (typeof given !== 'string' || !sameToken(given, token)) return send(res, 403, { error: 'missing or wrong token' });
        const input = parseInput(await readBody(req));
        if (req.url === '/check') {
          configFrom(input);
          return send(res, 200, { ok: true });
        }
        return send(res, 200, { ok: true, wrote: save(input, dirs) });
      } catch (error) {
        return send(res, 400, { ok: false, error: (error as Error).message });
      }
    })();
  });
  return { server, token };
}

function main(): void {
  const dirs: Dirs = { instance: new URL('../instance/', import.meta.url), publicDir: new URL('../frontend/public/', import.meta.url) };
  const portArg = process.argv.indexOf('--port');
  const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 0;
  const { server } = createCustomizeServer(dirs);
  server.listen(port, '127.0.0.1', () => {
    const address = server.address() as { port: number };
    console.log(`customize: open http://127.0.0.1:${address.port}/ (only this computer can reach it; Ctrl+C stops it)`);
  });
}

if (import.meta.main) main();
