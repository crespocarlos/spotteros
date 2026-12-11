import { DEFAULT_MODEL } from '../config.ts';
import { RunError } from '../types.ts';
import { anthropicClient, type ModelClient } from './llm.ts';
import { openaiCompatibleClient } from './openai.ts';

export type Env = Record<string, string | undefined>;

const PROVIDERS = ['anthropic', 'openai-compatible'] as const;
export type Provider = (typeof PROVIDERS)[number];

const set = (value: string | undefined): string => (value ?? '').trim();

/** `COACH_PROVIDER`, default `anthropic`; throws for any other word so a typo never silently picks the wrong server. */
export function providerOf(env: Env): Provider {
  const name = set(env.COACH_PROVIDER) || 'anthropic';
  if (!(PROVIDERS as readonly string[]).includes(name)) throw new RunError(`COACH_PROVIDER must be one of ${PROVIDERS.join(', ')} (got "${name}")`);
  return name as Provider;
}

/** The key of the chosen provider: `COACH_API_KEY` for every provider, and no other variable is read. */
export function apiKeyOf(env: Env): string | undefined {
  return set(env.COACH_API_KEY) || undefined;
}

/** What is missing to call the model, as one sentence for an error, or null when the environment is complete. */
export function modelSetupProblem(env: Env, model: string = defaultModelOf(env)): string | null {
  if (providerOf(env) === 'anthropic' && set(env.COACH_BASE_URL)) return 'COACH_BASE_URL is set but COACH_PROVIDER is anthropic: set COACH_PROVIDER=openai-compatible, or unset COACH_BASE_URL';
  if (providerOf(env) === 'anthropic') return apiKeyOf(env) ? null : 'COACH_API_KEY is required (or use --fallback-only to skip the model)';
  const missing = [apiKeyOf(env) ? '' : 'COACH_API_KEY', set(env.COACH_BASE_URL) ? '' : 'COACH_BASE_URL', model ? '' : 'COACH_MODEL (or --model)'].filter(Boolean);
  return missing.length === 0 ? null : `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} required with COACH_PROVIDER=openai-compatible (or use --fallback-only to skip the model)`;
}

/** The model to ask: `COACH_MODEL`, else Anthropic's default; an OpenAI-compatible server has no default (its names are its own). */
export function defaultModelOf(env: Env): string {
  return set(env.COACH_MODEL) || (providerOf(env) === 'anthropic' ? DEFAULT_MODEL : '');
}

/** The client for the chosen provider; throws the setup problem when the environment is incomplete. */
export function createModelClient(env: Env, model: string): ModelClient {
  const problem = modelSetupProblem(env, model);
  if (problem) throw new RunError(problem);
  const apiKey = apiKeyOf(env) as string; // modelSetupProblem returned null, so the key is set
  if (providerOf(env) === 'anthropic') return anthropicClient({ apiKey });
  return openaiCompatibleClient({ apiKey, baseUrl: set(env.COACH_BASE_URL) });
}
