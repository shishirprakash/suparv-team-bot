import Anthropic from '@anthropic-ai/sdk';
import { config, modelsLive } from '../config';
import { log } from '../services/logger';
import { estimateCost } from './pricing';
import { checkBeforeSpend, recordCost } from './cost-tracker';
import type { RoleId } from '../types';

/**
 * Thin wrapper around the Anthropic SDK that:
 *   - returns a stub response when `dryRun` is on (no network call, $0)
 *   - records cost on every real call
 *   - refuses to call if today's spend cap would be exceeded
 *
 * Every call is attributed to a role and (optionally) a task — so the cost
 * ledger can answer "how much did Mira spend on task #42?"
 */

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (client) return client;
  if (!config.anthropic.apiKey) {
    throw new Error('ANTHROPIC_API_KEY missing; cannot make real model calls. Set SUPARV_DRY_RUN=1 to use stubs.');
  }
  client = new Anthropic({ apiKey: config.anthropic.apiKey });
  return client;
}

export interface AskInput {
  role: RoleId;
  task: number | null;
  purpose: string;
  system?: string;
  prompt: string;
  // Optional image inputs (Mira). base64-encoded image bytes.
  images?: Array<{ mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string }>;
  /** Force a specific model. Defaults to the role's default. */
  model?: string;
  /** Override max_tokens for output. */
  maxOutputTokens?: number;
}

export interface AskResult {
  text: string;
  /** If true, this was a stub (dry-run); no cost recorded. */
  stubbed: boolean;
  model: string;
  inputTokens: number;
  outputTokens: number;
  usd: number;
}

function pickModel(input: AskInput): string {
  if (input.model) return input.model;
  return config.roles[input.role].model;
}

function stubReplyFor(role: RoleId, purpose: string): string {
  return `[dry-run stub for ${role}/${purpose}] models are disabled (SUPARV_DRY_RUN=1). When enabled, a real response from the configured model goes here.`;
}

export async function ask(input: AskInput): Promise<AskResult> {
  const model = pickModel(input);

  if (!modelsLive()) {
    const text = stubReplyFor(input.role, input.purpose);
    log.info(input.role, `dry-run ask: model=${model} purpose=${input.purpose}`);
    return { text, stubbed: true, model, inputTokens: 0, outputTokens: 0, usd: 0 };
  }

  // Pre-flight: don't even call if we're already at the cap.
  const pre = checkBeforeSpend(0);
  if (!pre.ok) {
    throw new Error(
      `Daily spend cap reached ($${pre.spent.toFixed(2)} / $${pre.cap}). Refusing model call. Raise SUPARV_DAILY_SPEND_CAP_USD or wait until tomorrow.`,
    );
  }

  const c = getClient();
  const userContent: Anthropic.MessageParam['content'] = [];
  if (input.images?.length) {
    for (const img of input.images) {
      userContent.push({
        type: 'image',
        source: { type: 'base64', media_type: img.mediaType, data: img.data },
      });
    }
  }
  userContent.push({ type: 'text', text: input.prompt });

  const res = await c.messages.create({
    model,
    max_tokens: input.maxOutputTokens ?? 1024,
    system: input.system,
    messages: [{ role: 'user', content: userContent }],
  });

  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();

  const inputTokens = res.usage.input_tokens;
  const outputTokens = res.usage.output_tokens;
  const usd = estimateCost(model, inputTokens, outputTokens);

  recordCost({
    role: input.role,
    model,
    task: input.task,
    inputTokens,
    outputTokens,
    usd,
    purpose: input.purpose,
  });

  log.info(input.role, `ask done model=${model} purpose=${input.purpose} in=${inputTokens} out=${outputTokens} $${usd.toFixed(4)}`);

  return { text, stubbed: false, model, inputTokens, outputTokens, usd };
}
