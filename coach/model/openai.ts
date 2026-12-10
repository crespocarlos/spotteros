import { MAX_OUTPUT_TOKENS, REQUEST_TIMEOUT_MS } from '../config.ts';
import type { ModelClient, ModelReply, ModelRequest } from './llm.ts';

/** The slice of `fetch` this module uses, so a test can pass a fake transport. */
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

interface ChatCompletion {
  choices?: { finish_reason?: string | null; message?: { tool_calls?: { type?: string; function?: { name?: string; arguments?: string } }[] } }[];
  error?: unknown;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * Any server that speaks the OpenAI chat-completions protocol (OpenAI, Azure OpenAI, Gemini's compatible endpoint,
 * OpenRouter, a local Ollama or vLLM) behind the `ModelClient` interface: one `submit_block` function call. No SDK:
 * one `fetch`, so there is no new dependency. As with the Anthropic client, retries belong to the generation loop,
 * and an HTTP error is thrown with its `status`.
 */
export function openaiCompatibleClient({
  apiKey,
  baseUrl,
  timeoutMs = REQUEST_TIMEOUT_MS,
  fetchImpl = fetch as unknown as Fetch,
}: {
  apiKey: string;
  /** The API root that ends before `/chat/completions`, for example `https://api.openai.com/v1`. */
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: Fetch;
}): ModelClient {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  return {
    async createMessage({ system, messages, tool, model, maxTokens = MAX_OUTPUT_TOKENS }: ModelRequest): Promise<ModelReply> {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          // `max_tokens` is rejected by OpenAI's current models; `max_completion_tokens` is the name they and most compatible servers accept.
          max_completion_tokens: maxTokens,
          messages: [{ role: 'system', content: system }, ...messages],
          tools: [{ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.input_schema } }],
          // Forced: the one function is the only answer the loop reads.
          tool_choice: { type: 'function', function: { name: tool.name } },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      if (!response.ok) throw Object.assign(new Error(`model API returned ${response.status}: ${text.slice(0, 300)}`), { status: response.status });
      let reply: ChatCompletion;
      try {
        reply = JSON.parse(text) as ChatCompletion;
      } catch {
        // A proxy's HTML page or a cut-off body: say what came back, so the cause is findable in the alert.
        throw new Error(`model API returned a body that is not JSON: ${text.slice(0, 200)}`);
      }
      // Some servers answer 200 with an error body.
      if (reply.error) throw new Error(`model API returned an error: ${JSON.stringify(reply.error).slice(0, 300)}`);
      const choice = reply.choices?.[0];
      const call = choice?.message?.tool_calls?.find((c) => c.function?.name === tool.name);
      let toolInput: unknown | null = null;
      if (call?.function?.arguments) {
        try {
          toolInput = JSON.parse(call.function.arguments);
        } catch {
          // Arguments that are not JSON are an answer the generation loop rejects and retries, like a missing call.
          toolInput = null;
        }
      }
      return {
        toolInput,
        usage: { inputTokens: reply.usage?.prompt_tokens ?? 0, outputTokens: reply.usage?.completion_tokens ?? 0 },
        // The interface speaks Anthropic's vocabulary: the generation loop answers a cut-off with "write shorter".
        stopReason: choice?.finish_reason === 'length' ? 'max_tokens' : (choice?.finish_reason ?? null),
      };
    },
  };
}
