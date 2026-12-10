/** Dollars per million tokens, from the claude-api skill (cached 2026-11-03): check the current price list before trusting a figure. */
export const PRICES: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-opus-5-5': { input: 4, output: 20 },
};

function priceFromEnv(name: string, value: string | undefined): number | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number of US dollars per million tokens (got "${text}")`);
  return n;
}

/**
 * Dollars per million tokens of a model. A listed model keeps its listed price. An unlisted one throws (a missing price must never look like a free run)
 * unless the owner supplies both `COACH_PRICE_INPUT_PER_MTOK` and `COACH_PRICE_OUTPUT_PER_MTOK`.
 */
export function priceOf(model: string, env: Record<string, string | undefined> = process.env): { input: number; output: number } {
  const price = PRICES[model];
  if (price) return price;
  const input = priceFromEnv('COACH_PRICE_INPUT_PER_MTOK', env.COACH_PRICE_INPUT_PER_MTOK);
  const output = priceFromEnv('COACH_PRICE_OUTPUT_PER_MTOK', env.COACH_PRICE_OUTPUT_PER_MTOK);
  if (input !== null && output !== null) return { input, output };
  throw new Error(
    `no price known for ${model}: add it to PRICES in coach/model/prices.ts (from the current price list), set COACH_PRICE_INPUT_PER_MTOK and COACH_PRICE_OUTPUT_PER_MTOK (USD per million tokens), or pick one of ${Object.keys(PRICES).join(', ')}`,
  );
}

export const dollars = (tokensIn: number, tokensOut: number, price: { input: number; output: number }): number => (tokensIn * price.input + tokensOut * price.output) / 1_000_000;
