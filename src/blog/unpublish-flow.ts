/**
 * Unpublish-by-link flow.
 *
 * 1. Router calls runUnpublishFlow with a parsed (kind, slug, url).
 * 2. Anya looks the doc up in Sanity; posts a confirmation prompt.
 *    - If not found: posts a "couldn't find it" message and ends the task.
 * 3. Human types `confirm` (or `approve`) in-thread.
 * 4. Router calls confirmUnpublishFromThread which actually deletes.
 *
 * Two-step gate is intentional — too easy to paste a URL by mistake.
 */
import { log } from '../services/logger';
import { setStatus, awaitingApproval, note, published as ledgerPublished } from '../services/ledger';
import { taskState } from '../state/tasks';
import { findBySlug, unpublishBySlug, type UnpublishKind, type FoundDoc } from '../sanity/unpublish';
import { canWriteToSanity } from '../sanity/client';
import type { Bot } from '../bots/bot';

export interface UnpublishTarget {
  kind: UnpublishKind;
  slug: string;
  url: string;
}

export async function runUnpublishFlow(args: {
  taskId: number;
  threadTs: string;
  target: UnpublishTarget;
  bots: { anya: Bot; ricky: Bot };
}): Promise<void> {
  const { taskId, threadTs, target, bots } = args;
  log.info('anya', `unpublish flow start task=${taskId} kind=${target.kind} slug=${target.slug}`);
  setStatus({ task: taskId, by: 'anya', status: 'in_progress' });

  let found: FoundDoc | null;
  try {
    found = await findBySlug(target.kind, target.slug);
  } catch (err) {
    log.error('anya', 'unpublish lookup failed', err);
    await bots.anya.say(
      `✍️ couldn't look up that ${target.kind === 'rentalItem' ? 'rental' : 'blog'}: ${(err as Error).message}`,
      { threadTs },
    );
    setStatus({ task: taskId, by: 'anya', status: 'blocked', note: 'unpublish lookup failed' });
    return;
  }

  if (!found) {
    await bots.anya.say(
      `✍️ I couldn't find a ${target.kind === 'rentalItem' ? 'rental' : 'blog post'} with slug \`${target.slug}\` in Sanity. It may already be unpublished, or the URL might be wrong.`,
      { threadTs },
    );
    taskState.update(taskId, { outcome: 'cancelled' });
    setStatus({ task: taskId, by: 'anya', status: 'done', note: 'doc not found' });
    return;
  }

  // Cache the resolved doc so the confirm step doesn't need to re-look-up.
  taskState.update(taskId, {
    meta: {
      ...taskState.get(taskId)?.meta,
      unpublishTarget: target,
      unpublishFound: found,
    },
  });

  const label = target.kind === 'rentalItem' ? 'rental' : 'blog post';
  const draftLine = found.hasDraft
    ? `\n_(There's also an unpublished draft for this slug. I'll delete both.)_`
    : '';
  await bots.anya.say(
    `✍️ Found the ${label}:\n*${found.title}*  ·  slug: \`${found.slug}\`${draftLine}\n\n` +
      `Reply \`confirm\` (or \`approve\`) to unpublish — this will *delete* the document in Sanity. ` +
      `Image assets are kept (cheap to keep, expensive to lose). Reply \`reject\` to cancel.`,
    { threadTs },
  );
  awaitingApproval({ task: taskId, by: 'anya', gate: 'shraddha' });
  setStatus({ task: taskId, by: 'anya', status: 'awaiting_review' });
}

export async function confirmUnpublishFromThread(args: {
  taskId: number;
  threadTs: string;
  bots: { anya: Bot; ricky: Bot };
}): Promise<void> {
  const { taskId, threadTs, bots } = args;
  const task = taskState.get(taskId);
  if (!task) {
    await bots.ricky.say(`🦝 no task #${taskId} found.`, { threadTs });
    return;
  }
  const meta = task.meta as { unpublishTarget?: UnpublishTarget; unpublishFound?: FoundDoc };
  if (!meta.unpublishTarget) {
    await bots.ricky.say(`🦝 task #${taskId} isn't an unpublish task.`, { threadTs });
    return;
  }

  if (!canWriteToSanity()) {
    await bots.ricky.say(
      `🦝 unpublish blocked: \`SUPARV_SAFE_MODE\` is on or the Sanity write token is missing.`,
      { threadTs },
    );
    note({ task: taskId, by: 'system', text: 'unpublish blocked: safe-mode or missing token' });
    return;
  }

  try {
    const result = await unpublishBySlug(meta.unpublishTarget.kind, meta.unpublishTarget.slug);
    ledgerPublished({
      task: taskId,
      by: 'anya',
      target: 'sanity',
      ref: `unpublished:${result.deletedIds.join(',')}`,
    });
    taskState.update(taskId, { outcome: 'published' /* repurposing "published" as "action complete" */ });
    setStatus({ task: taskId, by: 'anya', status: 'done' });
    const label = meta.unpublishTarget.kind === 'rentalItem' ? 'rental' : 'blog post';
    await bots.anya.say(
      `✍️ *Unpublished.* Deleted ${result.deletedIds.length} document${result.deletedIds.length === 1 ? '' : 's'} for ${label} \`${meta.unpublishTarget.slug}\`. Site picks it up via ISR in ~5 min.`,
      { threadTs },
    );
    await bots.ricky.say(
      `🦝 *Task #${taskId} complete.* Document(s) deleted: ${result.deletedIds.map((id) => `\`${id}\``).join(', ')}`,
      { threadTs },
    );
  } catch (err) {
    log.error('anya', 'unpublish failed', err);
    await bots.anya.say(
      `✍️ unpublish failed: ${(err as Error).message}. Nothing deleted (or partially deleted — check Sanity Studio).`,
      { threadTs },
    );
    note({ task: taskId, by: 'system', text: `unpublish failed: ${(err as Error).message}` });
  }
}
