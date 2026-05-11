// Shared types for the Suparv Team Bot.

export type RoleId = 'ricky' | 'mira' | 'anya' | 'dev';

export interface RoleConfig {
  id: RoleId;
  displayName: string;
  emoji: string;
  oneLiner: string;
  botToken: string;
  appToken: string;
  signingSecret: string;
  /** Default Anthropic model for this role's heavy work. */
  model: string;
}

export interface AppConfig {
  roles: Record<RoleId, RoleConfig>;
  teamId: string;
  primaryChannelId: string;
  safeMode: boolean;
  dryRun: boolean;
  autopilotLevel: 0 | 1 | 2 | 3;
  dailySpendCapUsd: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  anthropic: {
    apiKey: string;
    cheapModel: string;
  };
  sanity: {
    projectId: string;
    dataset: string;
    writeToken: string | null;
  };
}

// --- Task ledger types ---
export type TaskStatus = 'assigned' | 'in_progress' | 'awaiting_review' | 'done' | 'blocked';

export type TaskKind = 'rental' | 'blog' | 'code' | 'other';

export type LedgerEvent =
  | { task: number; ts: string; event: 'created'; by: 'shraddha' | 'shishir' | RoleId; kind: TaskKind; subject: string; threadTs: string; raw?: string }
  | { task: number; ts: string; event: 'assigned'; from: RoleId; to: RoleId; subject?: string }
  | { task: number; ts: string; event: 'status'; by: RoleId; status: TaskStatus; note?: string }
  | { task: number; ts: string; event: 'handoff'; from: RoleId; to: RoleId; subject?: string }
  | { task: number; ts: string; event: 'note'; by: RoleId | 'system'; text: string }
  | { task: number; ts: string; event: 'awaiting_approval'; by: RoleId; gate: 'shraddha' | 'shishir' | 'either'; draftId?: string }
  | { task: number; ts: string; event: 'approved'; by: 'shraddha' | 'shishir'; via: 'slack' | 'studio' }
  | { task: number; ts: string; event: 'rejected'; by: 'shraddha' | 'shishir'; reason?: string }
  | { task: number; ts: string; event: 'published'; by: RoleId; target: 'sanity' | 'github'; ref: string }
  | { task: number; ts: string; event: 'completed'; by: RoleId };

// --- Cost ledger types ---
export interface CostEntry {
  ts: string;
  role: RoleId;
  model: string;
  task: number | null;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  purpose: string;
}
