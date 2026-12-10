/** Dollars per million tokens, from the claude-api skill (cached 2026-11-03): check the current price list before trusting a figure. */
export const PRICES: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-opus-5-5': { input: 4, output: 20 },
};

export function priceOf(model: string): { input: number; output: number } {
  const price = PRICES[model];
  if (!price) throw new Error(`no price known for ${model}: add it to PRICES in coach/model/prices.ts (from the current price list) or pick one of ${Object.keys(PRICES).join(', ')}`);
  return price;
}

export const dollars = (tokensIn: number, tokensOut: number, price: { input: number; output: number }): number => (tokensIn * price.input + tokensOut * price.output) / 1_000_000;
