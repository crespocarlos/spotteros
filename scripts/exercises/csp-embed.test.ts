// The "How to" sheet embeds https://www.youtube-nocookie.com in an iframe. netlify.toml sends an enforcing
// Content-Security-Policy, so forgetting `frame-src` for that origin would block every embed while the weekly
// video check stays green. This test fails in that case (lib/headers.test.ts checks the rest of the policy).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

const hasCsp = (toml: string): boolean => /content-security-policy/i.test(toml);

/** Whether the policy text in the file lets the embed be framed: a `frame-src` directive that lists its origin. */
const allowsEmbed = (toml: string): boolean => {
  const policy = toml.slice(toml.search(/content-security-policy/i));
  return policy.split(';').some((directive) => /\bframe-src\b/.test(directive) && directive.includes(EMBED_ORIGIN));
};

const real = readFileSync(join(import.meta.dirname, '..', '..', 'netlify.toml'), 'utf8');

// Skipped only if the policy is ever removed from the file; lib/headers.test.ts fails then.
test('netlify.toml: a Content-Security-Policy lets the YouTube embed be framed', { skip: hasCsp(real) ? false : 'no Content-Security-Policy in netlify.toml' }, () => {
  assert.ok(allowsEmbed(real), `the policy needs "frame-src ${EMBED_ORIGIN}"`);
});

test('the check itself: it accepts a frame-src with the embed origin and rejects a policy without it', () => {
  const good = `[[headers]]\n  [headers.values]\n    Content-Security-Policy = "default-src 'self'; frame-src ${EMBED_ORIGIN}; img-src 'self'"`;
  assert.equal(hasCsp(good), true);
  assert.equal(allowsEmbed(good), true);
  assert.equal(allowsEmbed(good.replace(`frame-src ${EMBED_ORIGIN}`, "frame-src 'self'")), false);
  assert.equal(allowsEmbed(good.replace('frame-src', 'child-src')), false);
  assert.equal(allowsEmbed(good.replace(`; frame-src ${EMBED_ORIGIN}`, '')), false);
  assert.equal(hasCsp('[build]\n  publish = "frontend/dist"'), false);
});
