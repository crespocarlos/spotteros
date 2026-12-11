import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Anthropic from '@anthropic-ai/sdk';
import { modelEffort } from '../config.ts';
import type { MessagesApi } from './llm.ts';
import { anthropicClient } from './llm.ts';
import { buildToolSchema } from './schema.ts';

const tool = buildToolSchema({
  '0:0': [
    { id: 'a', name: 'A', novel: true, anchor: false },
    { id: 'b', name: 'B', novel: true, anchor: false },
  ],
});
const request = { system: 'SYSTEM', messages: [{ role: 'user' as const, content: 'hello' }], tool, model: 'claude-sonnet-5-5' };

function fake(reply: Partial<Anthropic.Message> | Error) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const options: ({ timeout?: number } | undefined)[] = [];
  const sdk: MessagesApi = {
    messages: {
      async create(params, opts) {
        calls.push(params);
        options.push(opts);
        if (reply instanceof Error) throw reply;
        return {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: params.model,
          stop_sequence: null,
          content: [],
          stop_reason: 'tool_use',
          usage: { input_tokens: 10, output_tokens: 5 },
          ...reply,
        } as Anthropic.Message;
      },
    },
  };
  return { sdk, calls, options };
}
const toolUse = (input: unknown): Anthropic.ToolUseBlock => ({ type: 'tool_use', id: 't1', name: 'submit_block', input }) as Anthropic.ToolUseBlock;

test('the request carries the system prompt, one tool the model is asked to call (never forced) and the token limit', async () => {
  const { sdk, calls } = fake({ content: [toolUse({ ok: true })] });
  await anthropicClient({ sdk }).createMessage(request);
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.model, 'claude-sonnet-5-5');
  assert.equal(call.system, 'SYSTEM');
  assert.equal(call.max_tokens, 8192);
  assert.deepEqual(call.output_config, { effort: 'medium' }, 'effort is set, not left to the model default');
  assert.deepEqual(call.messages, [{ role: 'user', content: 'hello' }]);
  assert.deepEqual(call.tool_choice, { type: 'auto' }, 'forced tool choice is a 400 on the current models');
  assert.equal(call.tools?.length, 1);
  const sent = call.tools?.[0] as { name: string; description: string; input_schema: unknown };
  assert.equal(sent.name, 'submit_block');
  assert.deepEqual(sent.input_schema, tool.input_schema);
  assert.ok(!call.stream, 'not a streaming request');
});

test('a custom token limit is passed through', async () => {
  const { sdk, calls } = fake({ content: [toolUse({})] });
  await anthropicClient({ sdk }).createMessage({ ...request, maxTokens: 1000 });
  assert.equal(calls[0]?.max_tokens, 1000);
});

test("a call's own timeout (the time budget) is sent when shorter than the client's, never longer", async () => {
  const { sdk, options } = fake({ content: [toolUse({})] });
  const client = anthropicClient({ sdk, timeoutMs: 120000 });
  await client.createMessage(request);
  await client.createMessage({ ...request, timeoutMs: 30000 });
  await client.createMessage({ ...request, timeoutMs: 999999 });
  assert.deepEqual(options, [undefined, { timeout: 30000 }, { timeout: 120000 }]);
});

test('the input of the first submit_block call, the usage and the stop reason come back', async () => {
  const { sdk } = fake({
    content: [{ type: 'text', text: 'ignored', citations: null } as Anthropic.TextBlock, toolUse({ choices: { '0:0': 'a' } }), toolUse({ second: true })],
    usage: { input_tokens: 1234, output_tokens: 321 } as Anthropic.Usage,
  });
  const reply = await anthropicClient({ sdk }).createMessage(request);
  assert.deepEqual(reply.toolInput, { choices: { '0:0': 'a' } });
  assert.deepEqual(reply.usage, { inputTokens: 1234, outputTokens: 321 });
  assert.equal(reply.stopReason, 'tool_use');
});

test('no tool call gives a null input, and a truncated answer reports max_tokens', async () => {
  const none = await anthropicClient({ sdk: fake({ content: [{ type: 'text', text: 'hi', citations: null } as Anthropic.TextBlock], stop_reason: 'end_turn' }).sdk }).createMessage(request);
  assert.equal(none.toolInput, null);
  assert.equal(none.stopReason, 'end_turn');
  const cut = await anthropicClient({ sdk: fake({ content: [toolUse({ partial: true })], stop_reason: 'max_tokens' }).sdk }).createMessage(request);
  assert.equal(cut.stopReason, 'max_tokens');
});

test('an HTTP error from the API keeps its status and error type, not the body text the SDK puts in its message', async () => {
  // As the SDK's APIError: the message embeds the body, `error` is the parsed body.
  const body = { type: 'error', error: { type: 'overloaded_error', message: 'SENTINEL' } };
  const error = Object.assign(new Error(`529 ${JSON.stringify(body)}`), { status: 529, error: body });
  await assert.rejects(anthropicClient({ sdk: fake(error).sdk }).createMessage(request), { status: 529, message: 'model API returned 529 (overloaded_error)' });
  const offline = new Error('Connection error.');
  await assert.rejects(anthropicClient({ sdk: fake(offline).sdk }).createMessage(request), (e: unknown) => e === offline, 'no status, no body: thrown as it is');
});

test('COACH_EFFORT: low, medium and high are sent, off sends no output_config, anything else is an error', async () => {
  assert.equal(modelEffort(undefined), 'medium');
  assert.equal(modelEffort(''), 'medium');
  assert.equal(modelEffort(' High '), 'high');
  assert.equal(modelEffort('low'), 'low');
  assert.equal(modelEffort('off'), null);
  assert.throws(() => modelEffort('max'), /COACH_EFFORT must be one of low, medium, high or off/);
  const high = fake({ content: [toolUse({})] });
  await anthropicClient({ sdk: high.sdk, effort: modelEffort('high') }).createMessage(request);
  assert.deepEqual(high.calls[0]?.output_config, { effort: 'high' });
  const off = fake({ content: [toolUse({})] });
  await anthropicClient({ sdk: off.sdk, effort: modelEffort('off') }).createMessage(request);
  assert.ok(!('output_config' in (off.calls[0] ?? {})), 'no output_config when off');
});
