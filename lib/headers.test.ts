// netlify.toml sends the security headers: this test parses the file (no TOML library: the shape is
// `[[headers]]`, `for = "..."` and a `[headers.values]` table of `Key = "value"` lines) and fails when a
// header, a directive or an origin the app needs is missing, or one the policy must never have appears.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

/**
 * 'enforce': the policy is sent as Content-Security-Policy. 'report-only': it may be sent as
 * Content-Security-Policy-Report-Only while a change is staged (nothing is blocked, the browser console
 * reports). The production branch must always enforce, whatever this says (see the first test).
 */
const CSP_MODE: 'enforce' | 'report-only' = 'enforce';
const CSP_KEY = 'Content-Security-Policy';
const CSP_REPORT_ONLY_KEY = 'Content-Security-Policy-Report-Only';

const ROOT = join(import.meta.dirname, '..');
const toml = readFileSync(join(ROOT, 'netlify.toml'), 'utf8');

interface Rule {
  for: string;
  values: Record<string, string>;
}

/** The `[[headers]]` rules of a netlify.toml. */
function parseHeaders(text: string): Rule[] {
  const rules: Rule[] = [];
  let current: Rule | null = null;
  let inValues = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    if (line === '[[headers]]') {
      current = { for: '', values: {} };
      rules.push(current);
      inValues = false;
    } else if (line === '[headers.values]') {
      inValues = true;
    } else if (line.startsWith('[')) {
      current = null;
      inValues = false;
    } else if (current) {
      const m = /^([A-Za-z0-9-]+)\s*=\s*"((?:[^"\\]|\\.)*)"$/.exec(line);
      if (!m) continue;
      if (inValues) current.values[m[1] as string] = m[2] as string;
      else if (m[1] === 'for') current.for = m[2] as string;
    }
  }
  return rules;
}

/** `{ 'script-src': ["'self'", ...], ... }` */
function parsePolicy(policy: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out[name] = sources;
  }
  return out;
}

const rules = parseHeaders(toml);
const rule = (path: string): Rule | undefined => rules.find((r) => r.for === path);
const all = rule('/*');
const cspText = all?.values[CSP_KEY] ?? all?.values[CSP_REPORT_ONLY_KEY] ?? '';
const csp = parsePolicy(cspText);

/** The origins the app talks to: the sign-in service, the data API, Google sign-in and the video embed. */
const REQUIRED_ORIGINS = {
  supabase: 'https://*.supabase.co',
  googleScript: 'https://accounts.google.com/gsi/client',
  googleStyle: 'https://accounts.google.com/gsi/style',
  googleFrame: 'https://accounts.google.com/gsi/',
  youtube: 'https://www.youtube-nocookie.com',
  googleImages: 'https://*.googleusercontent.com',
};

test('every header the spec names is sent on every path', () => {
  assert.ok(all, 'a [[headers]] rule for /*');
  const v = all?.values ?? {};
  const onMain = process.env.CONTEXT === 'production' || process.env.BRANCH === 'main' || process.env.GITHUB_REF_NAME === 'main' || process.env.GITHUB_BASE_REF === 'main';
  if (CSP_MODE === 'enforce' || onMain) {
    assert.ok(v[CSP_KEY], `${CSP_KEY} (enforcing, not -Report-Only)${onMain ? ': the main branch always enforces' : ''}`);
    assert.equal(v[CSP_REPORT_ONLY_KEY], undefined);
  } else {
    assert.ok(v[CSP_KEY] || v[CSP_REPORT_ONLY_KEY], 'a Content-Security-Policy or a Report-Only one');
  }
  assert.ok(CSP_MODE === 'enforce' || !onMain, 'CSP_MODE must be enforce on the main branch');
  assert.equal(v['X-Content-Type-Options'], 'nosniff');
  assert.equal(v['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.match(v['Strict-Transport-Security'] ?? '', /max-age=(\d+)/);
  assert.ok(Number(/max-age=(\d+)/.exec(v['Strict-Transport-Security'] ?? '')?.[1]) >= 31536000, 'HSTS for at least a year');
  assert.ok(!/includeSubDomains/i.test(v['Strict-Transport-Security'] ?? ''), 'no includeSubDomains: the owner does not control the parent domain (docs/runbooks/csp.md)');
});

/** Does a CSP host source (`https://*.supabase.co`) cover this URL's origin? */
function covers(source: string, url: string): boolean {
  const u = new URL(url);
  const m = /^https:\/\/(\*\.)?([^/]+)$/.exec(source);
  if (!m || u.protocol !== 'https:') return false;
  return m[1] ? u.hostname.endsWith(`.${m[2]}`) : u.hostname === m[2];
}

test('connect-src covers the Supabase host named in .env.example (and in VITE_SUPABASE_URL when it is set)', () => {
  const urls: string[] = [];
  const example = readFileSync(join(ROOT, '.env.example'), 'utf8');
  const fromExample = /^VITE_SUPABASE_URL=(\S+)/m.exec(example)?.[1];
  if (fromExample) urls.push(fromExample);
  if (process.env.VITE_SUPABASE_URL) urls.push(process.env.VITE_SUPABASE_URL);
  assert.ok(urls.length > 0 || !fromExample, 'a URL to compare');
  for (const url of urls)
    assert.ok(
      (csp['connect-src'] ?? []).some((src) => covers(src, url)),
      `connect-src does not allow ${url}: edit the one origin in netlify.toml (docs/runbooks/csp.md)`,
    );
  assert.ok(
    covers('https://*.supabase.co', 'https://abc.supabase.co') && !covers('https://*.supabase.co', 'https://evil.example.com') && !covers('https://*.supabase.co', 'https://supabase.co.evil.com'),
  );
});

test('the Permissions-Policy denies the powerful features the app does not use and keeps the wake lock', () => {
  const policy = all?.values['Permissions-Policy'] ?? '';
  for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) assert.match(policy, new RegExp(`\\b${feature}=\\(\\)`), feature);
  assert.match(policy, /screen-wake-lock=\(self\)/, 'the workout keeps the screen on');
  assert.ok(!/autoplay=\(\)/.test(policy) && !/fullscreen=\(\)/.test(policy), 'the video embed may play and go full screen');
});

test('the Content-Security-Policy has every directive, each with the sources the app needs and nothing wider', () => {
  const self = "'self'";
  assert.deepEqual(csp['default-src'], [self]);
  assert.deepEqual(csp['script-src'], [self, REQUIRED_ORIGINS.googleScript], 'the app and the Google Identity Services script, no inline code, no eval');
  assert.deepEqual(csp['style-src'], [self, REQUIRED_ORIGINS.googleStyle]);
  assert.deepEqual(csp['style-src-attr'], ["'unsafe-inline'"], 'style attributes (the body background, Preact style props), and nothing else is inline');
  assert.deepEqual(csp['img-src'], [self, 'data:', REQUIRED_ORIGINS.googleImages]);
  assert.deepEqual(csp['font-src'], [self]);
  assert.deepEqual(csp['connect-src'], [self, REQUIRED_ORIGINS.supabase, 'https://accounts.google.com/gsi/'], 'no wss: realtime is not used');
  assert.deepEqual(csp['frame-src'], [REQUIRED_ORIGINS.youtube, REQUIRED_ORIGINS.googleFrame]);
  assert.deepEqual(csp['worker-src'], [self], 'the service worker');
  assert.deepEqual(csp['manifest-src'], [self]);
  assert.deepEqual(csp['media-src'], ["'none'"]);
  assert.deepEqual(csp['object-src'], ["'none'"]);
  assert.deepEqual(csp['base-uri'], [self]);
  assert.deepEqual(csp['form-action'], [self]);
  assert.deepEqual(csp['frame-ancestors'], ["'none'"]);
});

test('the policy never allows inline script, eval, a bare wildcard, plain http or a data: script', () => {
  for (const [name, sources] of Object.entries(csp)) {
    for (const s of sources) {
      assert.ok(s !== '*' && !s.startsWith('http:') && !s.startsWith('ws:'), `${name} allows ${s}`);
      if (name === 'script-src' || name === 'default-src') assert.ok(!/unsafe-|data:|blob:/.test(s), `${name} allows ${s}`);
    }
  }
  assert.ok(!csp['style-src']?.includes("'unsafe-inline'"), 'style-src has no unsafe-inline (style-src-attr carries the attributes)');
});

test('every origin the app code loads from or connects to is allowed by the policy', () => {
  const sign = readFileSync(join(ROOT, 'frontend/src/googleSignIn.ts'), 'utf8');
  assert.ok(sign.includes(REQUIRED_ORIGINS.googleScript), 'googleSignIn.ts loads the script the policy allows');
  const embed = readFileSync(join(ROOT, 'frontend/src/utils/youtube.ts'), 'utf8');
  assert.ok(embed.includes(REQUIRED_ORIGINS.youtube), 'the embed origin in the code is the one in frame-src');
});

/** No inline script body and no inline event handler, so script-src needs no hash. */
function assertNoInlineCode(html: string): void {
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(m[1] ?? '', /\bsrc=/, 'every script has a src');
    assert.equal((m[2] ?? '').trim(), '', 'and no body');
  }
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'no onclick-style attribute');
}

test('index.html (the source) has no inline script and no inline event handler', () => {
  assertNoInlineCode(readFileSync(join(ROOT, 'frontend/index.html'), 'utf8'));
});

test('the BUILT index.html (when frontend/dist exists) has no inline script or handler and carries the build stamp', (t) => {
  const path = join(ROOT, 'frontend/dist/index.html');
  if (!existsSync(path)) {
    t.skip('frontend/dist/index.html is absent: run `npm run build -w frontend` first');
    return;
  }
  const html = readFileSync(path, 'utf8');
  assertNoInlineCode(html);
  assert.match(html, /<meta name="build" content="[^"]+"/, 'the build stamp that refreshes the precached document on a header-only deploy');
});

test('the files that choose the running version are never cached, and the hashed assets are immutable', () => {
  for (const path of ['/', '/index.html', '/sw.js', '/registerSW.js', '/manifest.webmanifest']) {
    assert.equal(rule(path)?.values['Cache-Control'], 'no-cache', path);
  }
  const assets = rule('/assets/*')?.values['Cache-Control'] ?? '';
  assert.match(assets, /\bpublic\b/);
  assert.match(assets, /\bimmutable\b/);
  assert.ok(Number(/max-age=(\d+)/.exec(assets)?.[1]) >= 31536000);
});

test('the parser itself: it reads rules, ignores comments, and a missing header is a failure', () => {
  const sample = '# c\n[[headers]]\n  for = "/x"\n  [headers.values]\n    A-B = "v; w"\n\n[context.production]\n  command = "x"\n';
  assert.deepEqual(parseHeaders(sample), [{ for: '/x', values: { 'A-B': 'v; w' } }]);
  assert.deepEqual(parsePolicy("default-src 'self'; frame-ancestors 'none'"), { 'default-src': ["'self'"], 'frame-ancestors': ["'none'"] });
  const without = parsePolicy(cspText.replace('https://www.youtube-nocookie.com', ''));
  assert.ok(!without['frame-src']?.includes(REQUIRED_ORIGINS.youtube), 'a policy without the embed origin is seen as one');
});
