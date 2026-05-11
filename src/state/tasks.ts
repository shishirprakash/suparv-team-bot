import fs from 'node:fs';
import path from 'node:path';
import type { RoleId, TaskKind } from '../types';
import { log } from '../services/logger';

/**
 * Lightweight in-memory + on-disk task state.
 *
 * Append-only ledger lives in `services/ledger.ts` and is the source of truth
 * for *what happened*. This module tracks current state — what's currently
 * waiting on whom, keyed by Slack thread_ts.
 *
 * On restart we rebuild state from the JSONL snapshot file (and could replay
 * the ledger as a stronger guarantee — TODO).
 */

const STATE_FILE = path.join(__dirname, '../../ledger/state.json');

export interface TaskRecord {
  id: number;
  kind: TaskKind;
  threadTs: string;
  channel: string;
  createdBy: 'shraddha' | 'shishir' | RoleId;
  subject: string;
  /** Who currently holds the work. */
  owner: RoleId;
  /** Who must approve next (if any). 'either' means Shraddha OR Shishir can approve. */
  approvalGate: null | { who: 'shraddha' | 'shishir' | 'either'; reason: string };
  /** Draft id in Sanity if applicable, e.g. drafts.rental-blush-pink-palace-lehenga. */
  sanityDraftId?: string;
  /** Free-form metadata for the specific kind. */
  meta: Record<string, unknown>;
  /** Final outcome, if reached. */
  outcome?: 'published' | 'rejected' | 'cancelled';
}

class TaskState {
  private byId = new Map<number, TaskRecord>();
  private byThread = new Map<string, number>();

  load(): void {
    if (!fs.existsSync(STATE_FILE)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as TaskRecord[];
      for (const t of raw) {
        this.byId.set(t.id, t);
        this.byThread.set(t.threadTs, t.id);
      }
      log.info('system', `loaded ${this.byId.size} task records from state.json`);
    } catch (err) {
      log.warn('system', 'failed to load task state; starting fresh', err);
    }
  }

  private persist(): void {
    const dir = path.dirname(STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify([...this.byId.values()], null, 2));
  }

  create(rec: TaskRecord): void {
    this.byId.set(rec.id, rec);
    this.byThread.set(rec.threadTs, rec.id);
    this.persist();
  }

  get(id: number): TaskRecord | null {
    return this.byId.get(id) ?? null;
  }

  byThreadTs(threadTs: string): TaskRecord | null {
    const id = this.byThread.get(threadTs);
    if (!id) return null;
    return this.get(id);
  }

  update(id: number, patch: Partial<TaskRecord>): TaskRecord | null {
    const cur = this.byId.get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch };
    this.byId.set(id, next);
    this.persist();
    return next;
  }
}

export const taskState = new TaskState();
