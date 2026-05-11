import { App, LogLevel } from '@slack/bolt';
import { WebClient } from '@slack/web-api';
import { config } from '../config';
import { log } from '../services/logger';
import type { RoleConfig, RoleId } from '../types';

/**
 * A single Slack bot identity (Ricky, Mira, Anya, or Dev).
 *
 * Each role gets its own App + WebClient because Shraddha wants four
 * visually distinct senders in the channel — one shared bot wouldn't
 * give us that.
 */
export class Bot {
  readonly id: RoleId;
  readonly role: RoleConfig;
  readonly app: App;
  readonly web: WebClient;
  // Populated after start() resolves — the bot's own user id, used to
  // ignore self-messages and to detect mentions.
  selfUserId: string | null = null;

  constructor(role: RoleConfig) {
    this.id = role.id;
    this.role = role;
    this.app = new App({
      token: role.botToken,
      appToken: role.appToken,
      signingSecret: role.signingSecret,
      socketMode: true,
      logLevel:
        config.logLevel === 'debug' ? LogLevel.DEBUG
        : config.logLevel === 'warn' ? LogLevel.WARN
        : config.logLevel === 'error' ? LogLevel.ERROR
        : LogLevel.INFO,
    });
    this.web = new WebClient(role.botToken);
  }

  async start(): Promise<void> {
    await this.app.start();
    const me = await this.web.auth.test();
    this.selfUserId = (me as { user_id?: string }).user_id ?? null;
    log.info(this.id, `online as ${this.role.displayName} (user_id=${this.selfUserId})`);
  }

  async stop(): Promise<void> {
    await this.app.stop();
    log.info(this.id, 'stopped');
  }

  /** Post a message as this persona into the primary channel. */
  async say(text: string, opts: { threadTs?: string } = {}): Promise<string | null> {
    const res = await this.web.chat.postMessage({
      channel: config.primaryChannelId,
      text,
      thread_ts: opts.threadTs,
      unfurl_links: false,
      unfurl_media: false,
    });
    if (!res.ok) {
      log.error(this.id, `chat.postMessage failed: ${res.error}`);
      return null;
    }
    return (res.ts as string) ?? null;
  }
}
