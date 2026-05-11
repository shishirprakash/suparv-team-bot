import { config } from '../config';
import type { RoleId } from '../types';

const LEVELS = ['debug', 'info', 'warn', 'error'] as const;
type Level = (typeof LEVELS)[number];

function shouldLog(level: Level): boolean {
  return LEVELS.indexOf(level) >= LEVELS.indexOf(config.logLevel);
}

function ts(): string {
  return new Date().toISOString();
}

function tag(role: RoleId | 'system'): string {
  if (role === 'system') return 'system';
  const r = config.roles[role];
  return `${r.emoji} ${r.displayName}`;
}

export const log = {
  debug(role: RoleId | 'system', msg: string, meta?: unknown) {
    if (!shouldLog('debug')) return;
    console.log(`[${ts()}] DEBUG [${tag(role)}] ${msg}`, meta ?? '');
  },
  info(role: RoleId | 'system', msg: string, meta?: unknown) {
    if (!shouldLog('info')) return;
    console.log(`[${ts()}] INFO  [${tag(role)}] ${msg}`, meta ?? '');
  },
  warn(role: RoleId | 'system', msg: string, meta?: unknown) {
    if (!shouldLog('warn')) return;
    console.warn(`[${ts()}] WARN  [${tag(role)}] ${msg}`, meta ?? '');
  },
  error(role: RoleId | 'system', msg: string, meta?: unknown) {
    if (!shouldLog('error')) return;
    console.error(`[${ts()}] ERROR [${tag(role)}] ${msg}`, meta ?? '');
  },
};
