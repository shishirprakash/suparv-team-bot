import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import { log } from './services/logger';
import { Bot } from './bots/bot';
import { Router } from './routing/router';
import { taskState } from './state/tasks';
import { todaySpendUsd } from './models/cost-tracker';
import type { RoleId } from './types';

const PID_FILE = path.join(__dirname, '../ledger/.bot.pid');

function acquirePidLock(): void {
  const dir = path.dirname(PID_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(PID_FILE)) {
    const oldPidRaw = fs.readFileSync(PID_FILE, 'utf-8').trim();
    const oldPid = Number.parseInt(oldPidRaw, 10);
    if (oldPid > 0) {
      try {
        process.kill(oldPid, 0);
        // Old process is alive — refuse to start.
        console.error(`Another suparv-team-bot is already running (pid ${oldPid}). Kill it first or delete ${PID_FILE} if you know it's dead.`);
        process.exit(2);
      } catch {
        // Old pid is dead; safe to take over.
      }
    }
  }
  fs.writeFileSync(PID_FILE, String(process.pid));
  const release = (): void => {
    try { if (fs.readFileSync(PID_FILE, 'utf-8').trim() === String(process.pid)) fs.unlinkSync(PID_FILE); }
    catch { /* ignore */ }
  };
  process.on('exit', release);
}

// Surface previously-silent errors loudly.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

async function main(): Promise<void> {
  acquirePidLock();
  log.info('system', 'Suparv Team Bot starting');
  log.info('system', `safe_mode=${config.safeMode ? 'ON (no external writes)' : 'OFF'}`);
  log.info('system', `dry_run=${config.dryRun ? 'ON (stubs only)' : 'OFF (real model calls)'}`);
  log.info('system', `autopilot_level=L${config.autopilotLevel}  daily_spend_cap=$${config.dailySpendCapUsd}`);
  log.info('system', `today_spend_so_far=$${todaySpendUsd().toFixed(4)}`);
  log.info('system', `channel=${config.primaryChannelId} team=${config.teamId}`);
  taskState.load();

  const roleIds: RoleId[] = ['ricky', 'mira', 'anya', 'dev'];
  const bots = Object.fromEntries(
    roleIds.map((id) => [id, new Bot(config.roles[id])]),
  ) as Record<RoleId, Bot>;

  const router = new Router(bots);
  router.attach();

  // Start every bot. They run in parallel — each holds its own
  // Socket Mode connection to Slack.
  await Promise.all(roleIds.map((id) => bots[id].start()));

  log.info('system', 'all bots online; awaiting events in #suparv-team');

  // Graceful shutdown.
  const shutdown = async (sig: string): Promise<void> => {
    log.info('system', `received ${sig}, shutting down`);
    await Promise.allSettled(roleIds.map((id) => bots[id].stop()));
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});
