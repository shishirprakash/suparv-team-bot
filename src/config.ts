import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import type { AppConfig, RoleConfig, RoleId } from './types';

/**
 * Load env from /home/labmonkey/.openclaw/secrets/.env.local first (real values),
 * then fall back to the local .env.example for any non-secret defaults.
 *
 * We deliberately read the secrets file from a path outside the repo so that
 * even a careless `git add .` can never include it.
 */
const SECRETS_PATH = process.env.SUPARV_SECRETS_PATH ||
  path.join(process.env.HOME ?? '', '.openclaw/secrets/.env.local');

function loadSecrets(filepath: string): void {
  if (!fs.existsSync(filepath)) return;
  const content = fs.readFileSync(filepath, 'utf-8');
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    // Don't overwrite anything already exported in process.env (which beats the file).
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadSecrets(SECRETS_PATH);

function required(key: string): string {
  const v = process.env[key];
  if (!v) {
    throw new Error(`Missing required env var: ${key}. Check ${SECRETS_PATH}.`);
  }
  return v;
}

function optional(key: string, fallback = ''): string {
  return process.env[key] ?? fallback;
}

function roleConfig(
  id: RoleId,
  displayName: string,
  emoji: string,
  oneLiner: string,
  defaultModel: string,
): RoleConfig {
  const upper = id.toUpperCase();
  return {
    id,
    displayName,
    emoji,
    oneLiner,
    botToken: required(`SLACK_BOT_TOKEN_${upper}`),
    appToken: required(`SLACK_APP_TOKEN_${upper}`),
    signingSecret: required(`SLACK_SIGNING_SECRET_${upper}`),
    model: optional(`ANTHROPIC_MODEL_${upper}`, defaultModel),
  };
}

function intOrDefault(key: string, fallback: number): number {
  const v = process.env[key];
  if (!v) return fallback;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

const autopilotLevel = (() => {
  const n = intOrDefault('SUPARV_AUTOPILOT_LEVEL', 0);
  const clamped = Math.max(0, Math.min(3, Math.trunc(n)));
  return clamped as 0 | 1 | 2 | 3;
})();

export const config: AppConfig = {
  roles: {
    ricky: roleConfig(
      'ricky',
      'Ricky',
      '🦝',
      'PM / Orchestrator — routes work, summarizes, holds context.',
      // Haiku is plenty for routing + short summaries; cheap and fast.
      'claude-haiku-4-5-20251001',
    ),
    mira: roleConfig(
      'mira',
      'Mira',
      '🎨',
      'Designer — image quality, brand-consistent visuals.',
      // Vision quality matters here; Sonnet 4.6 is a good middle ground.
      'claude-sonnet-4-5-20250929',
    ),
    anya: roleConfig(
      'anya',
      'Anya',
      '✍️',
      'Catalog Writer — drafts rental listings & SEO copy.',
      // Copy quality matters; Sonnet 4.5 gives us reliable JSON + good prose.
      'claude-sonnet-4-5-20250929',
    ),
    dev: roleConfig(
      'dev',
      'Dev',
      '🛠️',
      'Tech Reviewer — code changes via PR, no auto-merge.',
      // Opus for code reasoning; only spawns on real code requests.
      'claude-opus-4-5-20251101',
    ),
  },
  teamId: required('SLACK_TEAM_ID'),
  primaryChannelId: required('SLACK_CHANNEL_SUPARV_TEAM'),
  // Default to safe mode unless explicitly disabled.
  safeMode: (process.env.SUPARV_SAFE_MODE ?? '1') !== '0',
  // Default to dry-run for models unless explicitly disabled. Belt + suspenders
  // with safeMode: even if dry-run is off, safeMode still blocks Sanity/GitHub writes.
  dryRun: (process.env.SUPARV_DRY_RUN ?? '1') !== '0',
  autopilotLevel,
  dailySpendCapUsd: intOrDefault('SUPARV_DAILY_SPEND_CAP_USD', 10),
  logLevel: (process.env.SUPARV_LOG_LEVEL as AppConfig['logLevel']) ?? 'info',
  anthropic: {
    apiKey: optional('ANTHROPIC_API_KEY'),
    cheapModel: optional('ANTHROPIC_MODEL_CHEAP', 'claude-haiku-4-5-20251001'),
  },
  sanity: {
    projectId: optional('SANITY_PROJECT_ID', 'hra60dql'),
    dataset: optional('SANITY_DATASET', 'production'),
    writeToken: optional('SANITY_WRITE_TOKEN') || null,
  },
};

/** Whether real external writes (Sanity, GitHub) are permitted right now. */
export function canWriteExternally(): boolean {
  return !config.safeMode;
}

/** Whether real model calls are permitted (vs. returning stub responses). */
export function modelsLive(): boolean {
  return !config.dryRun && !!config.anthropic.apiKey;
}

/** Per-level capability gates — read these from feature code, not inline checks. */
export const level = {
  /** L1+: Shraddha approves drafts in Slack instead of opening Sanity Studio. */
  slackApprovalEnabled(): boolean {
    return config.autopilotLevel >= 1;
  },
  /** L2+: rentals auto-publish without explicit approval. */
  rentalAutopublish(): boolean {
    return config.autopilotLevel >= 2;
  },
  /** L3+: blogs auto-publish (we may never enable this). */
  blogAutopublish(): boolean {
    return config.autopilotLevel >= 3;
  },
};
