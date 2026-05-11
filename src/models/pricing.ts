/**
 * Anthropic public list prices (USD per million tokens).
 *
 * IMPORTANT: these are *estimates* used only for the local cost tracker.
 * The actual billing comes from Anthropic; we set a hard monthly cap of
 * $25 on the API key in the console as the real safety net. If our table
 * is off, we'll see it in the console and update here.
 *
 * Claude 4 family numbers below are conservative placeholders; verify
 * against https://www.anthropic.com/pricing and update if needed.
 */
export interface ModelPrice {
  inputPerM: number;
  outputPerM: number;
}

const PRICES: Record<string, ModelPrice> = {
  // Claude 4 family (current — Suparv uses these)
  // Opus class
  'claude-opus-4-7': { inputPerM: 15, outputPerM: 75 },
  'claude-opus-4-6': { inputPerM: 15, outputPerM: 75 },
  'claude-opus-4-5-20251101': { inputPerM: 15, outputPerM: 75 },
  'claude-opus-4-1-20250805': { inputPerM: 15, outputPerM: 75 },
  'claude-opus-4-20250514': { inputPerM: 15, outputPerM: 75 },
  // Sonnet class
  'claude-sonnet-4-6': { inputPerM: 3, outputPerM: 15 },
  'claude-sonnet-4-5-20250929': { inputPerM: 3, outputPerM: 15 },
  'claude-sonnet-4-20250514': { inputPerM: 3, outputPerM: 15 },
  // Haiku class
  'claude-haiku-4-5-20251001': { inputPerM: 1, outputPerM: 5 },
};

// Default if a model isn't in the table — assume mid-tier so we don't
// under-estimate cost on an unknown model.
const DEFAULT: ModelPrice = { inputPerM: 3, outputPerM: 15 };

export function priceFor(model: string): ModelPrice {
  return PRICES[model] ?? DEFAULT;
}

export function estimateCost(model: string, inputTokens: number, outputTokens: number): number {
  const p = priceFor(model);
  return (inputTokens * p.inputPerM + outputTokens * p.outputPerM) / 1_000_000;
}
