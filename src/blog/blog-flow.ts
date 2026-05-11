/**
 * Blog drafting + publishing flow.
 *
 * Per DECISIONS.md #12, blogs NEVER auto-publish — a human must @-mention
 * Shraddha or Shishir along with the word `publish` in-thread.
 */
import { log } from '../services/logger';
import { setStatus, awaitingApproval, note, published as ledgerPublished } from '../services/ledger';
import { taskState } from '../state/tasks';
import { generateBlogDraft, type BlogDraft } from './draft';
import { formatBlogDraft } from './format';
import { canWriteToSanity } from '../sanity/client';
import { createBlogDraft, publishBlogDraft } from '../sanity/blogs';
import type { Bot } from '../bots/bot';

interface BlogDraftFlowInput {
  taskId: number;
  threadTs: string;
  topic: string;
  notes?: string;
  bots: { anya: Bot; ricky: Bot };
}

export async function runBlogDraftFlow(input: BlogDraftFlowInput): Promise<void> {
  const { anya, ricky } = input.bots;
  log.info('ricky', `blog flow start task=${input.taskId} topic="${input.topic}"`);
  setStatus({ task: input.taskId, by: 'anya', status: 'in_progress' });

  let draft: BlogDraft;
  try {
    draft = await generateBlogDraft({
      topic: input.topic,
      notesFromShraddha: input.notes,
      taskId: input.taskId,
      who: 'anya',
    });
  } catch (err) {
    log.error('anya', 'blog draft generation failed', err);
    await anya.say(
      `✍️ couldn't produce a blog draft: ${(err as Error).message}. Try again with a clearer topic.`,
      { threadTs: input.threadTs },
    );
    setStatus({ task: input.taskId, by: 'anya', status: 'blocked', note: 'blog draft generation failed' });
    return;
  }

  taskState.update(input.taskId, {
    meta: { ...taskState.get(input.taskId)?.meta, draft },
  });

  await anya.say(formatBlogDraft(draft), { threadTs: input.threadTs });
  awaitingApproval({ task: input.taskId, by: 'anya', gate: 'either' });
  setStatus({ task: input.taskId, by: 'anya', status: 'awaiting_review' });

  if (!canWriteToSanity()) {
    await ricky.say(
      `🦝 heads-up: \`SUPARV_SAFE_MODE\` is on (or the Sanity write token isn't loaded), so even after approval I won't actually publish. The draft is captured for review.`,
      { threadTs: input.threadTs },
    );
  }
}

/**
 * Called when the router sees `@shraddha publish` or `@shishir publish` in
 * a blog thread.
 */
export async function publishBlogFromThread(args: {
  taskId: number;
  threadTs: string;
  approvedBy: 'shraddha' | 'shishir';
  bots: { anya: Bot; ricky: Bot };
}): Promise<void> {
  const { taskId, threadTs, approvedBy, bots } = args;
  const task = taskState.get(taskId);
  if (!task || task.kind !== 'blog') {
    await bots.ricky.say(`🦝 nothing to publish for task #${taskId}.`, { threadTs });
    return;
  }
  const draft = (task.meta as { draft?: BlogDraft }).draft;
  if (!draft) {
    await bots.ricky.say(
      `🦝 I don't have a blog draft cached for task #${taskId}. Re-run the draft flow.`,
      { threadTs },
    );
    return;
  }

  if (!canWriteToSanity()) {
    await bots.ricky.say(
      `🦝 publish blocked: \`SUPARV_SAFE_MODE\` is on or the Sanity write token is missing. The approval from ${approvedBy} is logged.`,
      { threadTs },
    );
    note({ task: taskId, by: 'system', text: 'blog publish blocked: safe-mode or missing token' });
    return;
  }

  try {
    const created = await createBlogDraft({
      title: draft.title,
      slug: draft.slug,
      excerpt: draft.excerpt,
      tags: draft.tags,
      bodyMarkdown: draft.bodyMarkdown,
    });
    note({ task: taskId, by: 'anya', text: `created blog draft ${created.id}` });
    const pub = await publishBlogDraft(created.id);
    ledgerPublished({ task: taskId, by: 'anya', target: 'sanity', ref: pub.id });
    taskState.update(taskId, { outcome: 'published', sanityDraftId: created.id });

    const liveUrl = `https://www.suparv.in/blog/${draft.slug}`;
    await bots.anya.say(
      `✍️ *Blog published.* Approved by ${approvedBy}. Site picks it up via ISR in ~5 min.`,
      { threadTs },
    );
    await bots.ricky.say(
      `🦝 *Task #${taskId} complete.* Live URL once ISR catches up: ${liveUrl}\nSanity doc id: \`${pub.id}\``,
      { threadTs },
    );
  } catch (err) {
    log.error('anya', 'blog publish failed', err);
    await bots.anya.say(
      `✍️ blog publish failed: ${(err as Error).message}. Anything I'd already created is still in Sanity Studio.`,
      { threadTs },
    );
    note({ task: taskId, by: 'system', text: `blog publish failed: ${(err as Error).message}` });
  }
}
