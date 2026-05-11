import type { Bot } from '../bots/bot';
import { config, level } from '../config';
import { log } from '../services/logger';
import { createTask, assign, note, setStatus, approved } from '../services/ledger';
import { taskState } from '../state/tasks';
import { downloadImage, type DownloadedImage } from '../services/slack-files';
import { classify, type Intent } from './intent';
import { runRentalDraftFlow, approveAndPublishRental, reviseRentalInThread } from '../blog/rental-flow';
import { runBlogDraftFlow, publishBlogFromThread } from '../blog/blog-flow';
import { runUnpublishFlow, confirmUnpublishFromThread } from '../blog/unpublish-flow';
import type { RoleId } from '../types';

interface SlackFileRef {
  url_private?: string;
  mimetype?: string;
  name?: string;
  size?: number;
}

interface MessageEvent {
  type: 'message';
  subtype?: string;
  channel?: string;
  user?: string;
  bot_id?: string;
  text?: string;
  files?: SlackFileRef[];
  ts?: string;
  thread_ts?: string;
}

export class Router {
  private bots: Record<RoleId, Bot>;

  constructor(bots: Record<RoleId, Bot>) {
    this.bots = bots;
  }

  attach(): void {
    // Only Ricky listens to ambient channel chatter to avoid quadruple-handling.
    const ricky = this.bots.ricky;

    ricky.app.event('message', async ({ event }) => {
      const ev = event as MessageEvent;

      if (ev.channel !== config.primaryChannelId) return;
      if (ev.subtype && ev.subtype !== 'file_share') return;
      if (ev.bot_id) return;
      if (!ev.user) return;

      const selfIds = Object.values(this.bots)
        .map((b) => b.selfUserId)
        .filter((x): x is string => !!x);
      if (selfIds.includes(ev.user)) return;

      const text = ev.text ?? '';
      const files = ev.files ?? [];
      const fileTypes = files
        .map((f) => f.mimetype)
        .filter((m): m is string => typeof m === 'string');

      const messageTs = ev.ts ?? `${Date.now() / 1000}`;
      const threadTs = ev.thread_ts ?? messageTs;
      const tracked = taskState.byThreadTs(threadTs);

      const intent = classify({
        text,
        hasFiles: files.length > 0,
        fileTypes,
        fromUserId: ev.user,
        isBot: false,
        inTrackedThread: !!tracked,
      });

      // IMPORTANT: if we're already in a tracked rental thread, treat ambient
      // follow-up text as feedback on that draft, not as a fresh classified
      // task. Explicit approval/blog-publish words still fall through.
      const overrideAsFeedback =
        !!tracked &&
        tracked.kind === 'rental' &&
        !tracked.outcome &&
        intent.kind !== 'approval' &&
        intent.kind !== 'blog_publish' &&
        intent.kind !== 'image_upload' && // new images in-thread go through Mira fresh
        text.trim().length > 0;

      log.info('ricky', `intent=${intent.kind} (${intent.reason})  overrideFeedback=${overrideAsFeedback}`, {
        text: text.slice(0, 80),
        threadTs,
        tracked: tracked?.id ?? null,
      });

      try {
        if (overrideAsFeedback && tracked) {
          // Strip a leading 'changes:' prefix; everything else passes through.
          const cleanedFeedback = text.replace(/^changes?:\s*/i, '').trim();
          // Persist as a voice-note if Shraddha asked us to remember it.
          const persist = /\b(?:keep|save|remember|for future|going forward|always|next time)\b/i.test(text);
          await reviseRentalInThread({
            taskId: tracked.id,
            threadTs,
            feedback: cleanedFeedback,
            persistAsVoiceNote: persist,
            bots: { anya: this.bots.anya, ricky: this.bots.ricky },
          });
        } else {
          await this.handleIntent(intent, {
            text,
            files,
            threadTs,
            fromUserId: ev.user,
          });
        }
      } catch (err) {
        log.error('ricky', 'handleIntent threw', err);
        await this.bots.ricky.say(
          `🦝 something went wrong handling that message: ${(err as Error).message}`,
          { threadTs },
        );
      }
    });
  }

  private async handleIntent(
    intent: Intent,
    ctx: { text: string; files: SlackFileRef[]; threadTs: string; fromUserId: string },
  ): Promise<void> {
    const ricky = this.bots.ricky;
    const tracked = taskState.byThreadTs(ctx.threadTs);

    switch (intent.kind) {
      case 'ignore':
        return;

      case 'small_talk': {
        if (/^(hi|hello|hey|gm|good\s*morning|good\s*evening)\b/i.test(ctx.text)) {
          await ricky.say(`🦝 hi — Ricky here, all four of us are online (safe-mode=${config.safeMode ? 'ON' : 'OFF'}, dry-run=${config.dryRun ? 'ON' : 'OFF'}).`, { threadTs: ctx.threadTs });
        }
        return;
      }

      case 'question': {
        await ricky.say(
          `🦝 noted. I'll get to this once the answering pipeline is wired up. _(Right now I only route — not answer.)_`,
          { threadTs: ctx.threadTs },
        );
        return;
      }

      case 'image_upload': {
        // Download every image attached to the message.
        const downloads = (await Promise.all(
          ctx.files.map((f) => downloadImage(this.bots.mira, f)),
        )).filter((d): d is DownloadedImage => d !== null);

        const subject = `image upload (${downloads.length} file${downloads.length === 1 ? '' : 's'})`;
        const task = createTask({
          by: 'shraddha',
          kind: 'rental',
          subject,
          threadTs: ctx.threadTs,
          raw: ctx.text,
        });
        taskState.create({
          id: task,
          kind: 'rental',
          threadTs: ctx.threadTs,
          channel: config.primaryChannelId,
          createdBy: 'shraddha',
          subject,
          owner: 'mira',
          approvalGate: null,
          meta: {},
        });
        assign({ task, from: 'ricky', to: 'mira', subject });
        setStatus({ task, by: 'mira', status: 'assigned' });

        await ricky.say(
          `🦝 *Task #${task}* — ${downloads.length} image${downloads.length === 1 ? '' : 's'} received.\n` +
            `Routing to 🎨 Mira → ✍️ Anya. _(mode: L${config.autopilotLevel}, safe=${config.safeMode ? 'ON' : 'OFF'}, dry-run=${config.dryRun ? 'ON' : 'OFF'})_`,
          { threadTs: ctx.threadTs },
        );

        // Kick off the rental flow async — don't block Slack's event loop.
        void runRentalDraftFlow({
          taskId: task,
          threadTs: ctx.threadTs,
          notes: ctx.text || undefined,
          images: downloads,
          bots: { mira: this.bots.mira, anya: this.bots.anya, ricky: this.bots.ricky },
        });
        return;
      }

      case 'rental_text': {
        const subject = `rental copy request: ${ctx.text.slice(0, 80)}`;
        const task = createTask({
          by: 'shraddha',
          kind: 'rental',
          subject,
          threadTs: ctx.threadTs,
          raw: ctx.text,
        });
        taskState.create({
          id: task,
          kind: 'rental',
          threadTs: ctx.threadTs,
          channel: config.primaryChannelId,
          createdBy: 'shraddha',
          subject,
          owner: 'anya',
          approvalGate: null,
          meta: {},
        });
        assign({ task, from: 'ricky', to: 'anya', subject });
        setStatus({ task, by: 'anya', status: 'in_progress' });
        await this.bots.anya.say(
          `✍️ Anya here — task #${task}. Catalog-copy-only requests aren't fully wired yet; the image-driven flow is the supported path today.`,
          { threadTs: ctx.threadTs },
        );
        return;
      }

      case 'blog_request': {
        const subject = `blog: ${intent.topic.slice(0, 80)}`;
        const task = createTask({
          by: 'shraddha',
          kind: 'blog',
          subject,
          threadTs: ctx.threadTs,
          raw: ctx.text,
        });
        taskState.create({
          id: task,
          kind: 'blog',
          threadTs: ctx.threadTs,
          channel: config.primaryChannelId,
          createdBy: 'shraddha',
          subject,
          owner: 'anya',
          approvalGate: null,
          meta: { topic: intent.topic },
        });
        assign({ task, from: 'ricky', to: 'anya', subject });
        setStatus({ task, by: 'anya', status: 'in_progress' });
        await ricky.say(
          `🦝 *Task #${task}* — blog request received. Routing to ✍️ Anya. Blogs are *always reviewable* — they don't autopublish. When the draft is ready, reply \`publish\` in this thread to make it live, or \`reject\` to discard.`,
          { threadTs: ctx.threadTs },
        );
        void runBlogDraftFlow({
          taskId: task,
          threadTs: ctx.threadTs,
          topic: intent.topic,
          notes: ctx.text,
          bots: { anya: this.bots.anya, ricky: this.bots.ricky },
        });
        return;
      }

      case 'blog_publish': {
        if (!tracked || tracked.kind !== 'blog') {
          await ricky.say(`🦝 no blog draft in this thread to publish.`, { threadTs: ctx.threadTs });
          return;
        }
        approved({ task: tracked.id, by: intent.mentioned ?? 'shraddha', via: 'slack' });
        await publishBlogFromThread({
          taskId: tracked.id,
          threadTs: ctx.threadTs,
          approvedBy: intent.mentioned ?? 'shraddha',
          bots: { anya: this.bots.anya, ricky: this.bots.ricky },
        });
        return;
      }

      case 'unpublish_request': {
        const subject = `unpublish ${intent.target.kind === 'rentalItem' ? 'rental' : 'blog'}: ${intent.target.slug}`;
        const task = createTask({
          by: 'shraddha',
          kind: 'other',
          subject,
          threadTs: ctx.threadTs,
          raw: ctx.text,
        });
        taskState.create({
          id: task,
          kind: 'other',
          threadTs: ctx.threadTs,
          channel: config.primaryChannelId,
          createdBy: 'shraddha',
          subject,
          owner: 'anya',
          approvalGate: { who: 'shraddha', reason: 'unpublish confirm' },
          meta: { unpublishTarget: intent.target },
        });
        assign({ task, from: 'ricky', to: 'anya', subject });
        setStatus({ task, by: 'anya', status: 'in_progress' });
        await ricky.say(
          `🦝 *Task #${task}* — unpublish request received. Routing to ✍️ Anya for confirmation.`,
          { threadTs: ctx.threadTs },
        );
        void runUnpublishFlow({
          taskId: task,
          threadTs: ctx.threadTs,
          target: intent.target,
          bots: { anya: this.bots.anya, ricky: this.bots.ricky },
        });
        return;
      }

      case 'code_request': {
        const subject = `code/feature request: ${ctx.text.slice(0, 80)}`;
        const task = createTask({
          by: 'shraddha',
          kind: 'code',
          subject,
          threadTs: ctx.threadTs,
          raw: ctx.text,
        });
        taskState.create({
          id: task,
          kind: 'code',
          threadTs: ctx.threadTs,
          channel: config.primaryChannelId,
          createdBy: 'shraddha',
          subject,
          owner: 'dev',
          approvalGate: { who: 'shishir', reason: 'code change' },
          meta: {},
        });
        assign({ task, from: 'ricky', to: 'dev', subject });
        await ricky.say(
          `🦝 *Task #${task}* — routing to 🛠️ Dev. Per framework: Dev posts a plan and waits for Shishir's \`approve\` before writing code.\nRequest: _${ctx.text.slice(0, 240)}_`,
          { threadTs: ctx.threadTs },
        );
        await this.bots.dev.say(
          `🛠️ Dev here — task #${task} received. Code-planning pipeline isn't fully wired yet; for now this is an ack.`,
          { threadTs: ctx.threadTs },
        );
        return;
      }

      case 'approval': {
        if (!tracked) {
          if (intent.target === 'approve') {
            await ricky.say(
              `🦝 \`approve\` noted but no active draft in this thread. If you meant to publish a blog, reply \`publish\` in the draft thread.`,
              { threadTs: ctx.threadTs },
            );
          } else {
            note({ task: 0, by: 'system', text: `approval-style word (${intent.target}) outside a tracked thread; ignored.` });
          }
          return;
        }

        if (intent.target === 'approve') {
          if (tracked.kind === 'rental') {
            approved({ task: tracked.id, by: 'shraddha', via: 'slack' });
            await approveAndPublishRental({
              taskId: tracked.id,
              threadTs: ctx.threadTs,
              bots: { anya: this.bots.anya, ricky: this.bots.ricky },
            });
          } else if (tracked.kind === 'blog') {
            // `approve` in a blog thread — treat as publish (same intent, lower friction).
            approved({ task: tracked.id, by: 'shraddha', via: 'slack' });
            await publishBlogFromThread({
              taskId: tracked.id,
              threadTs: ctx.threadTs,
              approvedBy: 'shraddha',
              bots: { anya: this.bots.anya, ricky: this.bots.ricky },
            });
          } else if (tracked.kind === 'other' && (tracked.meta as { unpublishTarget?: unknown })?.unpublishTarget) {
            approved({ task: tracked.id, by: 'shraddha', via: 'slack' });
            await confirmUnpublishFromThread({
              taskId: tracked.id,
              threadTs: ctx.threadTs,
              bots: { anya: this.bots.anya, ricky: this.bots.ricky },
            });
          } else {
            await ricky.say(`🦝 approval noted for task #${tracked.id}.`, { threadTs: ctx.threadTs });
          }
          return;
        }

        if (intent.target === 'reject') {
          taskState.update(tracked.id, { outcome: 'rejected' });
          await ricky.say(`🦝 task #${tracked.id} rejected. No publish.`, { threadTs: ctx.threadTs });
          return;
        }

        if (intent.target === 'changes') {
          await this.bots.anya.say(
            `✍️ revisions pipeline coming next; for now please describe what to change and I'll re-draft once wired.`,
            { threadTs: ctx.threadTs },
          );
          return;
        }

        if (intent.target === 'hold') {
          await ricky.say(`🦝 task #${tracked.id} on hold.`, { threadTs: ctx.threadTs });
          return;
        }

        if (intent.target === 'undo' || intent.target === 'continue') {
          await ricky.say(`🦝 \`${intent.target}\` noted; this pathway is pending wiring.`, { threadTs: ctx.threadTs });
          return;
        }

        return;
      }
    }
  }
}
