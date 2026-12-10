import Anthropic from '@anthropic-ai/sdk';
import { MAX_OUTPUT_TOKENS, modelEffort, REQUEST_TIMEOUT_MS } from '../config.ts';
import type { ToolDefinition } from './schema.ts';
import { TOOL_NAME } from './schema.ts';

export interface ModelMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ModelRequest {
  system: string;
  messages: ModelMessage[];
  tool: ToolDefinition;
  model: string;
  maxTokens?: number;
}

export interface ModelReply {
  /** The `input` of the first `submit_block` tool call, or null when the model made none. */
  toolInput: unknown | null;
  usage: { inputTokens: number; outputTokens: number };
  stopReason: string | null;
}

/** One model call. Errors from the API are thrown as they come (they carry `status`). */
export interface ModelClient {
  createMessage(request: ModelRequest): Promise<ModelReply>;
}

/** The slice of the SDK this module uses, so a test can pass a fake transport. */
export interface MessagesApi {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
  };
}

/**
 * `@anthropic-ai/sdk` behind the `ModelClient` interface: one `submit_block` tool call, requested in the prompt (a forced `tool_choice` is a 400 on the current models).
 * The SDK's own retries are off (`maxRetries: 0`) because the generation loop owns the retry
 * policy; the timeout is per request (`REQUEST_TIMEOUT_MS`, sized to a full answer: the call is not streamed).
 */
export function anthropicClient({
  apiKey,
  timeoutMs = REQUEST_TIMEOUT_MS,
  sdk,
  effort = modelEffort(process.env.COACH_EFFORT),
}: {
  apiKey?: string | undefined;
  timeoutMs?: number;
  sdk?: MessagesApi;
  /** Thinking effort; null sends none. Defaults to `COACH_EFFORT`, else `MODEL_EFFORT`. */
  effort?: ReturnType<typeof modelEffort>;
}): ModelClient {
  const api: MessagesApi = sdk ?? new Anthropic({ apiKey, maxRetries: 0, timeout: timeoutMs });
  return {
    async createMessage({ system, messages, tool, model, maxTokens = MAX_OUTPUT_TOKENS }) {
      const reply = await api.messages.create({
        model,
        max_tokens: maxTokens,
        system,
        messages,
        tools: [{ name: tool.name, description: tool.description, input_schema: tool.input_schema as Anthropic.Tool.InputSchema }],
        // Forcing a tool (`type: 'tool'` or `'any'`) is a 400 on the current Sonnet and Opus models, so the
        // model is asked to call it (see the system prompt) and generateBlock rejects and retries an
        // answer that does not.
        tool_choice: { type: 'auto' },
        ...(effort ? { output_config: { effort } } : {}),
      });
      const call = reply.content.find((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use' && block.name === TOOL_NAME);
      return {
        toolInput: call ? call.input : null,
        usage: { inputTokens: reply.usage.input_tokens, outputTokens: reply.usage.output_tokens },
        stopReason: reply.stop_reason,
      };
    },
  };
}
