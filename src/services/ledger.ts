import fs from 'node:fs';
import path from 'node:path';
import type { LedgerEvent, RoleId, TaskKind, TaskStatus } from '../types';
import { log } from './logger';

const LEDGER_DIR = path.join(__dirname, '../../ledger');
const LEDGER_FILE = path.join(LEDGER_DIR, 'tasks.jsonl');
const COUNTER_FILE = path.join(LEDGER_DIR, '.counter');

function ensureDir(): void {
  if (!fs.existsSync(LEDGER_DIR)) {
    fs.mkdirSync(LEDGER_DIR, { recursive: true });
  }
}

function nextTaskId(): number {
  ensureDir();
  let current = 0;
  if (fs.existsSync(COUNTER_FILE)) {
    const raw = fs.readFileSync(COUNTER_FILE, 'utf-8').trim();
    current = Number.parseInt(raw, 10) || 0;
  }
  const next = current + 1;
  fs.writeFileSync(COUNTER_FILE, String(next));
  return next;
}

export function appendEvent(event: LedgerEvent): void {
  ensureDir();
  const line = JSON.stringify(event);
  fs.appendFileSync(LEDGER_FILE, line + '\n');
  log.debug('system', `ledger ← ${line}`);
}

export function createTask(args: {
  by: 'shraddha' | 'shishir' | RoleId;
  kind: TaskKind;
  subject: string;
  threadTs: string;
  raw?: string;
}): number {
  const task = nextTaskId();
  appendEvent({
    task,
    ts: new Date().toISOString(),
    event: 'created',
    by: args.by,
    kind: args.kind,
    subject: args.subject,
    threadTs: args.threadTs,
    raw: args.raw,
  });
  return task;
}

export function assign(args: {
  task: number;
  from: RoleId;
  to: RoleId;
  subject?: string;
}): void {
  appendEvent({
    task: args.task,
    ts: new Date().toISOString(),
    event: 'assigned',
    from: args.from,
    to: args.to,
    subject: args.subject,
  });
}

export function setStatus(args: {
  task: number;
  by: RoleId;
  status: TaskStatus;
  note?: string;
}): void {
  appendEvent({
    task: args.task,
    ts: new Date().toISOString(),
    event: 'status',
    by: args.by,
    status: args.status,
    note: args.note,
  });
}

export function awaitingApproval(args: {
  task: number;
  by: RoleId;
  gate: 'shraddha' | 'shishir' | 'either';
  draftId?: string;
}): void {
  appendEvent({
    task: args.task,
    ts: new Date().toISOString(),
    event: 'awaiting_approval',
    by: args.by,
    gate: args.gate,
    draftId: args.draftId,
  });
}

export function approved(args: { task: number; by: 'shraddha' | 'shishir'; via: 'slack' | 'studio' }): void {
  appendEvent({
    task: args.task,
    ts: new Date().toISOString(),
    event: 'approved',
    by: args.by,
    via: args.via,
  });
}

export function published(args: { task: number; by: RoleId; target: 'sanity' | 'github'; ref: string }): void {
  appendEvent({
    task: args.task,
    ts: new Date().toISOString(),
    event: 'published',
    by: args.by,
    target: args.target,
    ref: args.ref,
  });
}

export function note(args: { task: number; by: RoleId | 'system'; text: string }): void {
  appendEvent({
    task: args.task,
    ts: new Date().toISOString(),
    event: 'note',
    by: args.by,
    text: args.text,
  });
}
