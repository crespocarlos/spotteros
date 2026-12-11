import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MODEL } from '../config.ts';
import { modelApiError, modelErrorDetail } from './api-error.ts';
import { type Fetch, openaiCompatibleClient } from './openai.ts';
import { apiKeyOf, createModelClient, defaultModelOf, modelSetupProblem, providerOf } from './provider.ts';
import { buildToolSchema } from './schema.ts';

const tool = buildToolSchema({
  '0:0': [
    { id: 'a', name: 'A', novel: true, anchor: false },
    { id: 'b', name: 'B', novel: true, anchor: false },
  ],
});
const request = { system: 'SYSTEM', messages: [{ role: 'user' as const, content: 'hello' }], tool, model: 'gpt-x' };

function fake(status: number, body: unknown) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetchImpl: Fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return { fetchImpl, calls };
}
const answer = (args: string) => ({
  choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ type: 'function', function: { name: 'submit_block', arguments: args } }] } }],
  usage: { prompt_tokens: 11, completion_tokens: 7 },
});

test('the OpenAI-compatible request carries the system prompt, one function the model is asked to call and the bearer key, to the root you gave', async () => {
  const { fetchImpl, calls } = fake(200, answer('{"ok":true}'));
  const reply = await openaiCompatibleClient({ apiKey: 'k', baseUrl: 'https://llm.example/v1/', fetchImpl }).createMessage(request);
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.url, 'https://llm.example/v1/chat/completions');
  assert.equal(call.headers.authorization, 'Bearer k');
  assert.deepEqual(call.body.messages, [
    { role: 'system', content: 'SYSTEM' },
    { role: 'user', content: 'hello' },
  ]);
  assert.deepEqual(call.body.tool_choice, { type: 'function', function: { name: 'submit_block' } }, 'the server is made to call the one function');
  assert.equal(call.body.max_completion_tokens, 8192, 'the name current OpenAI models accept');
  assert.equal('max_tokens' in call.body, false);
  assert.deepEqual(call.body.tools, [{ type: 'function', function: { name: 'submit_block', description: tool.description, parameters: tool.input_schema } }]);
  assert.deepEqual(reply, { toolInput: { ok: true }, usage: { inputTokens: 11, outputTokens: 7 }, stopReason: 'tool_calls' });
});

test('an answer with no call, or arguments that are not JSON, is a null tool input (the loop retries it); an HTTP error is thrown with its status', async () => {
  const none = fake(200, { choices: [{ finish_reason: 'stop', message: {} }] });
  assert.equal((await openaiCompatibleClient({ apiKey: 'k', baseUrl: 'https://x', fetchImpl: none.fetchImpl }).createMessage(request)).toolInput, null);
  const broken = fake(200, answer('{"cut off'));
  assert.equal((await openaiCompatibleClient({ apiKey: 'k', baseUrl: 'https://x', fetchImpl: broken.fetchImpl }).createMessage(request)).toolInput, null);
  const cut = fake(200, { choices: [{ finish_reason: 'length', message: {} }] });
  assert.equal(
    (await openaiCompatibleClient({ apiKey: 'k', baseUrl: 'https://x', fetchImpl: cut.fetchImpl }).createMessage(request)).stopReason,
    'max_tokens',
    'a cut-off answer is told "write shorter", not "call the tool"',
  );
  const html = fake(200, '<html>bad gateway</html>');
  await assert.rejects(openaiCompatibleClient({ apiKey: 'k', baseUrl: 'https://x', fetchImpl: html.fetchImpl }).createMessage(request), {
    message: 'model API returned a body that is not JSON (24 bytes)',
  });
  const down = fake(429, { error: { message: 'SENTINEL slow down', type: 'rate_limit_exceeded' } });
  await assert.rejects(openaiCompatibleClient({ apiKey: 'k', baseUrl: 'https://x', fetchImpl: down.fetchImpl }).createMessage(request), (e: Error & { status?: number }) => {
    assert.equal(e.status, 429);
    assert.equal(e.message, 'model API returned 429 (rate_limit_exceeded)');
    return true;
  });
});

test('a 200 answer that carries an error body is thrown, not read as an answer with no call', async () => {
  const failed = fake(200, { error: { message: 'SENTINEL quota exceeded', code: 'insufficient_quota' } });
  await assert.rejects(openaiCompatibleClient({ apiKey: 'k', baseUrl: 'https://x', fetchImpl: failed.fetchImpl }).createMessage(request), {
    message: 'model API returned an error (insufficient_quota)',
  });
});

test('a provider error keeps the status and a plain machine code, never the body text; the body message is a hidden detail', () => {
  const cases: [name: string, status: number | undefined, body: unknown, message: string, detail: string | null][] = [
    ['OpenAI code wins over type', 400, { error: { code: 'model_not_found', type: 'invalid_request_error', message: 'SENTINEL' } }, 'model API returned 400 (model_not_found)', 'SENTINEL'],
    ['OpenAI type when the code is null', 401, { error: { code: null, type: 'invalid_request_error', message: 'SENTINEL' } }, 'model API returned 401 (invalid_request_error)', 'SENTINEL'],
    ['an integer code is printed as a number', 200, { error: { code: 429, message: 'SENTINEL' } }, 'model API returned 200 (429)', 'SENTINEL'],
    ['Anthropic error.type', 529, { type: 'error', error: { type: 'overloaded_error', message: 'SENTINEL' } }, 'model API returned 529 (overloaded_error)', 'SENTINEL'],
    ['a code with free text is dropped', 400, { error: { code: 'SENTINEL has spaces', message: 'SENTINEL' } }, 'model API returned 400', 'SENTINEL'],
    ['a code with punctuation is dropped', 400, { error: { code: 'a.b:c-d' } }, 'model API returned 400', null],
    ['a code over 40 characters is dropped', 400, { error: { type: 'x'.repeat(41) } }, 'model API returned 400', null],
    ['an error that is a string', 500, { error: 'SENTINEL' }, 'model API returned 500', 'SENTINEL'],
    ['no body', 502, undefined, 'model API returned 502', null],
    ['no status', undefined, { error: { type: 'server_error' } }, 'model API returned an error (server_error)', null],
  ];
  for (const [name, status, body, message, detail] of cases) {
    const error = modelApiError(status, body);
    assert.equal(error.message, message, name);
    assert.equal(error.status, status, name);
    assert.equal(modelErrorDetail(error), detail, name);
    assert.ok(!JSON.stringify({ ...error }).includes('SENTINEL'), `${name}: the detail is not enumerable`);
  }
});

test('Anthropic with COACH_BASE_URL set is a setup problem, so a third-party key is never posted to Anthropic', () => {
  assert.match(modelSetupProblem({ COACH_API_KEY: 'k', COACH_BASE_URL: 'https://x/v1' }) ?? '', /COACH_BASE_URL is set but COACH_PROVIDER is anthropic/);
  assert.equal(modelSetupProblem({ COACH_API_KEY: 'k', COACH_BASE_URL: '  ' }), null);
});

test('the provider is chosen by COACH_PROVIDER, anthropic by default, and a typo is an error', () => {
  assert.equal(providerOf({}), 'anthropic');
  assert.equal(providerOf({ COACH_PROVIDER: ' openai-compatible ' }), 'openai-compatible');
  assert.throws(() => providerOf({ COACH_PROVIDER: 'openai' }), /must be one of anthropic, openai-compatible/);
});

test('each provider names what is missing, reads its own key, and only Anthropic has a default model', () => {
  assert.match(modelSetupProblem({}) ?? '', /COACH_API_KEY is required/);
  assert.equal(modelSetupProblem({ COACH_API_KEY: 'k' }), null, 'one key name for every provider');
  assert.equal(defaultModelOf({}), DEFAULT_MODEL);
  const other = { COACH_PROVIDER: 'openai-compatible' };
  assert.match(modelSetupProblem(other) ?? '', /COACH_API_KEY, COACH_BASE_URL, COACH_MODEL \(or --model\) are required/);
  assert.equal(defaultModelOf(other), '');
  assert.equal(modelSetupProblem({ ...other, COACH_API_KEY: 'k', COACH_BASE_URL: 'https://x/v1' }, 'gpt-x'), null, 'a --model given on the command line counts');
  assert.equal(apiKeyOf({ ...other, COACH_API_KEY: 'c' }), 'c');
  assert.equal(apiKeyOf({ COACH_API_KEY: 'c' }), 'c', 'COACH_API_KEY is read for Anthropic too');
  assert.throws(() => createModelClient(other, 'gpt-x'), /COACH_API_KEY, COACH_BASE_URL are required/);
});
