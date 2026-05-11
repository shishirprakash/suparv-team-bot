import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';
import { log } from '../services/logger';
import type { CostEntry, RoleId } from '../types';

const LEDGER_DIR = path.join(__dirname, '../../ledger');
const COSTS_FILE = path.join(LEDGER_DIR, 'costs.jsonl');

function ensureDir(): void {
  if (!fs.existsSync(LEDGER_DIR)) {
    fs.mkdirSync(LEDGER_DIR, { recursive: true });
  }
}

function todayKey(): string {
  // YYYY-MM-DD in UTC. Good enough for daily caps.
  return new Date().toISOString().slice(0, 10);
}

/** In-memory cache of today's spend so we don't re-read the file every call. */
let cachedDay = '';
let cachedTotal = 0;

function recomputeTodayFromFile(): number {
  if (!fs.existsSync(COSTS_FILE)) return 0;
  const today = todayKey();
  let total = 0;
  const content = fs.readFileSync(COSTS_FILE, 'utf-8');
  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as CostEntry;
      if (entry.ts.slice(0, 10) === today) {
        total += entry.usd;
      }
    } catch {
      // skip malformed lines
    }
  }
  return total;
}

export function todaySpendUsd(): number {
  const day = todayKey();
  if (cachedDay !== day) {
    cachedDay = day;
    cachedTotal = recomputeTodayFromFile();
  }
  return cachedTotal;
}

export function appendCost(entry: CostEntry): void {
  ensureDir();
  fs.appendFileSync(COSTS_FILE, JSON.stringify(entry) + '\n');
  // Update the cache.
  if (entry.ts.slice(0, 10) === todayKey()) {
    if (cachedDay !== todayKey()) cachedDay = todayKey();
    cachedTotal += entry.usd;
  }
  log.debug(entry.role, `cost +$${entry.usd.toFixed(4)} (${entry.purpose}); today=$${todaySpendUsd().toFixed(2)}`);
}

export interface SpendCheck {
  ok: boolean;
  spent: number;
  cap: number;
  remaining: number;
}

/** Returns whether we're under the daily cap, before charging anything. */
export function checkBeforeSpend(estimateUsd = 0): SpendCheck {
  const spent = todaySpendUsd();
  const cap = config.dailySpendCapUsd;
  const remaining = cap - spent - estimateUsd;
  return { ok: remaining >= 0, spent, cap, remaining };
}

export function recordCost(args: {
  role: RoleId;
  model: string;
  task: number | null;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  purpose: string;
}): void {
  appendCost({
    ts: new Date().toISOString(),
    ...args,
  });
}
