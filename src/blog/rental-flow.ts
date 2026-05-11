/**
 * End-to-end rental workflow:
 *   1. Mira inspects each image (Mira posts assessment in thread).
 *   2. Anya generates a structured draft.
 *   3. Anya posts the draft + asks Shraddha for `approve` / `changes:` / `reject`.
 *   4. On approve:
 *        - L0: drop a Studio link, let her click publish there.
 *        - L1+: bot creates Sanity draft + publishes it on her behalf.
 *        - L2+ (rentals only): skip the approval step entirely, auto-publish.
 *
 * This file orchestrates; it does not own Slack listeners (router.ts does).
 */
import { config, level } from '../config';
import { log } from '../services/logger';
import { setStatus, awaitingApproval, note, published as ledgerPublished } from '../services/ledger';
import { taskState } from '../state/tasks';
import { assessImage, type ImageAssessment } from './mira';
import { generateRentalDraft, reviseRentalDraft, type RentalDraftOutput } from './rental-draft';
import { formatRentalDraft } from './format';
import { addVoiceNote } from './voice-notes';
import { createRentalDraft, publishRentalDraft } from '../sanity/rentals';
import { findRentalBySlug } from '../sanity/queries';
import { canWriteToSanity } from '../sanity/client';
import { uploadImageAsset } from '../sanity/images';
import type { Bot } from '../bots/bot';
import type { DownloadedImage } from '../services/slack-files';

export interface RentalFlowInput {
  taskId: number;
  threadTs: string;
  notes?: string;
  images: DownloadedImage[];
  bots: { mira: Bot; anya: Bot; ricky: Bot };
}

/** Step 1+2+3. Step 4 (publish) is triggered later by the approval handler. */
export async function runRentalDraftFlow(input: RentalFlowInput): Promise<void> {
  try {
    await runRentalDraftFlowInner(input);
  } catch (err) {
    log.error('ricky', 'rental flow blew up', err);
    try {
      await input.bots.ricky.say(
        `🦝 task #${input.taskId} hit an unexpected error: \`${(err as Error).message}\`. I've logged it; nothing was published.`,
        { threadTs: input.threadTs },
      );
    } catch { /* swallow */ }
  }
}

async function runRentalDraftFlowInner(input: RentalFlowInput): Promise<void> {
  const { mira, anya, ricky } = input.bots;
  log.info('ricky', `rental flow start task=${input.taskId} images=${input.images.length} notes=${input.notes?.slice(0,40) ?? '(none)'}`);
  setStatus({ task: input.taskId, by: 'mira', status: 'in_progress' });

  // Cache the original image bytes on the task so the publish step
  // (which runs later, after approval) can upload them to Sanity.
  // Stored on disk in state.json — fine at Suparv's volume.
  taskState.update(input.taskId, {
    meta: {
      ...taskState.get(input.taskId)?.meta,
      sourceImages: input.images.map((i) => ({
        mediaType: i.mediaType,
        data: i.data,
        filename: i.filename,
      })),
    },
  });

  // --- Mira: assess each image (just the first one, to start)
  let assessment: ImageAssessment | null = null;
  if (input.images.length > 0) {
    try {
      assessment = await assessImage({
        image: { mediaType: input.images[0]!.mediaType, data: input.images[0]!.data },
        notes: input.notes,
        taskId: input.taskId,
      });
      await mira.say(formatMiraAssessment(assessment, input.images.length), { threadTs: input.threadTs });
    } catch (err) {
      log.error('mira', 'image assessment failed', err);
      await mira.say(
        `🎨 sorry — couldn't assess the image (${(err as Error).message}). Continuing with text-only context.`,
        { threadTs: input.threadTs },
      );
    }
  }

  // --- Anya: generate the draft
  setStatus({ task: input.taskId, by: 'anya', status: 'in_progress' });
  let draft: RentalDraftOutput;
  try {
    draft = await generateRentalDraft({
      notesFromShraddha: input.notes,
      images: input.images.map((i) => ({ mediaType: i.mediaType, data: i.data })),
      taskId: input.taskId,
      who: 'anya',
    });
  } catch (err) {
    log.error('anya', 'draft generation failed', err);
    await anya.say(
      `✍️ couldn't produce a draft: ${(err as Error).message}. Try again with clearer notes, or wait for fixes.`,
      { threadTs: input.threadTs },
    );
    setStatus({ task: input.taskId, by: 'anya', status: 'blocked', note: 'draft generation failed' });
    return;
  }

  // De-dup guard: if a published rental with this slug already exists, warn.
  let slugWarning = '';
  try {
    const existing = await findRentalBySlug(draft.slug);
    if (existing) {
      slugWarning = `\n\n⚠️ A rental with slug \`${draft.slug}\` already exists (\`${existing.name}\`). I'll suffix the slug on publish to avoid collision.`;
      draft.slug = `${draft.slug}-${Date.now().toString(36).slice(-4)}`;
    }
  } catch (err) {
    log.debug('anya', 'slug lookup failed (ignored)', err);
  }

  taskState.update(input.taskId, { meta: { ...taskState.get(input.taskId)?.meta, draft } });

  // --- Decide the gate based on autopilot level + draft confidence
  const lowConfidence = draft.confidence === 'low';
  const autopublish = level.rentalAutopublish() && !lowConfidence;

  if (autopublish && canWriteToSanity()) {
    // L2 path. Still announce, but go straight to publish.
    await anya.say(`✍️ autopublishing (L${config.autopilotLevel}) — low-friction mode is on.`, { threadTs: input.threadTs });
    await tryPublish({
      taskId: input.taskId,
      threadTs: input.threadTs,
      draft,
      bots: { anya, ricky },
    });
    return;
  }

  // L0 / L1: post the draft and wait for approval.
  const formatted = formatRentalDraft(draft);
  await anya.say(formatted + slugWarning, { threadTs: input.threadTs });

  if (level.slackApprovalEnabled() && canWriteToSanity()) {
    // L1: Shraddha types `approve` here and we publish.
    awaitingApproval({ task: input.taskId, by: 'anya', gate: 'shraddha' });
    setStatus({ task: input.taskId, by: 'anya', status: 'awaiting_review' });
  } else {
    // L0: traditional flow — Shraddha publishes in Studio.
    const studioUrl = `https://studio.suparv.in/desk/rentalItem;drafts.rental-${draft.slug}`;
    await ricky.say(
      `🦝 (L0 — manual review) When you're ready, open the draft in Sanity Studio and click Publish:\n${studioUrl}\n\n_Tip: once we move to L1, you'll be able to publish by typing \`approve\` here._`,
      { threadTs: input.threadTs },
    );
    awaitingApproval({ task: input.taskId, by: 'anya', gate: 'shraddha' });
    setStatus({ task: input.taskId, by: 'anya', status: 'awaiting_review' });
  }
}

function formatMiraAssessment(a: ImageAssessment, imgCount: number): string {
  return [
    `🎨 *Mira's read* — ${imgCount} image${imgCount === 1 ? '' : 's'} attached.`,
    `*Subject:* ${a.subject}`,
    a.colors.length ? `*Colors:* ${a.colors.join(', ')}` : '',
    `*Framing:* ${a.framing}`,
    `*Lighting:* ${a.lighting}`,
    a.improvements.length ? `*Suggested improvements:* ${a.improvements.join('; ')}` : '*No improvements suggested.*',
    `*Alt text:* ${a.altText}`,
    a.notes ? `_${a.notes}_` : '',
    `*Ship as-is?* ${a.goodEnoughToShip ? 'yes' : 'no'}`,
  ].filter(Boolean).join('\n');
}

/**
 * Called by router when Shraddha asks for changes on a rental draft
 * (either `changes: <feedback>` or any free-form follow-up inside the same thread).
 */
export async function reviseRentalInThread(args: {
  taskId: number;
  threadTs: string;
  feedback: string;
  persistAsVoiceNote: boolean;
  bots: { anya: Bot; ricky: Bot };
}): Promise<void> {
  const task = taskState.get(args.taskId);
  const previous = (task?.meta as { draft?: RentalDraftOutput } | undefined)?.draft;
  if (!task || !previous) {
    await args.bots.ricky.say(`🦝 I don't have a draft cached for task #${args.taskId} to revise.`, { threadTs: args.threadTs });
    return;
  }
  await args.bots.anya.say(`✍️ on it — revising based on your feedback…`, { threadTs: args.threadTs });
  try {
    if (args.persistAsVoiceNote) {
      addVoiceNote(args.feedback);
    }
    const revised = await reviseRentalDraft({
      previous,
      feedback: args.feedback,
      taskId: args.taskId,
      who: 'anya',
    });
    taskState.update(args.taskId, { meta: { ...task.meta, draft: revised } });
    note({ task: args.taskId, by: 'anya', text: `revised: ${args.feedback.slice(0, 100)}` });
    await args.bots.anya.say(formatRentalDraft(revised), { threadTs: args.threadTs });
  } catch (err) {
    log.error('anya', 'revise failed', err);
    await args.bots.anya.say(`✍️ revision failed: ${(err as Error).message}. Your original draft is still cached.`, { threadTs: args.threadTs });
  }
}

/**
 * Called by router when Shraddha types `approve` in a rental thread.
 */
export async function approveAndPublishRental(args: {
  taskId: number;
  threadTs: string;
  bots: { anya: Bot; ricky: Bot };
}): Promise<void> {
  const task = taskState.get(args.taskId);
  if (!task || task.kind !== 'rental') {
    await args.bots.ricky.say(`🦝 nothing to publish for task #${args.taskId}.`, { threadTs: args.threadTs });
    return;
  }
  const draft = (task.meta as { draft?: RentalDraftOutput }).draft;
  if (!draft) {
    await args.bots.ricky.say(`🦝 I don't have a draft cached for task #${args.taskId}. Re-run the draft flow.`, { threadTs: args.threadTs });
    return;
  }
  await tryPublish({ taskId: args.taskId, threadTs: args.threadTs, draft, bots: args.bots });
}

async function tryPublish(args: {
  taskId: number;
  threadTs: string;
  draft: RentalDraftOutput;
  bots: { anya: Bot; ricky: Bot };
}): Promise<void> {
  const { taskId, threadTs, draft, bots } = args;

  if (!canWriteToSanity()) {
    await bots.ricky.say(
      `🦝 publish is blocked because \`SUPARV_SAFE_MODE\` is on (or the Sanity write token isn't loaded).\n\n` +
        `*This is the expected behaviour at L0 with safe-mode enabled* — the draft is good, I just won't write it. ` +
        `To actually publish, an operator needs to set \`SUPARV_SAFE_MODE=0\` in the env file and restart, then you can \`approve\` again.`,
      { threadTs },
    );
    note({ task: taskId, by: 'system', text: 'publish blocked: safe-mode or missing token' });
    return;
  }

  try {
    // --- Step 1: pull the original Slack-downloaded images back from task state.
    const task = taskState.get(taskId);
    const sourceImages = ((task?.meta ?? {}) as { sourceImages?: Array<{ mediaType: string; data: string; filename: string }> })
      .sourceImages ?? [];

    let imageAssetIds: string[] = [];
    if (sourceImages.length > 0) {
      await bots.anya.say(
        `✍️ uploading ${sourceImages.length} image${sourceImages.length === 1 ? '' : 's'} to Sanity…`,
        { threadTs },
      );
      for (const img of sourceImages) {
        const buf = Buffer.from(img.data, 'base64');
        const asset = await uploadImageAsset({
          bytes: buf,
          filename: img.filename || `${draft.slug}.jpg`,
          mediaType: img.mediaType,
        });
        imageAssetIds.push(asset.assetId);
        note({ task: taskId, by: 'anya', text: `uploaded asset ${asset.assetId} (${img.filename}, ${buf.length} bytes)` });
      }
    } else {
      await bots.anya.say(
        `✍️ no source images cached for this task — publishing without images. (If this is the wrong behaviour, re-upload in this thread.)`,
        { threadTs },
      );
    }

    // --- Step 2: create the draft with image references, then atomically publish.
    const created = await createRentalDraft({
      name: draft.name,
      slug: draft.slug,
      category: draft.category,
      occasions: draft.occasions,
      description: draft.description,
      sizeNotes: draft.sizeNotes,
      depositNote: draft.depositNote,
      priceBand: draft.priceBand,
      featured: false,
      imageAssetIds,
    });
    note({ task: taskId, by: 'anya', text: `created draft ${created.id} with ${imageAssetIds.length} image refs` });
    const pub = await publishRentalDraft(created.id);
    ledgerPublished({ task: taskId, by: 'anya', target: 'sanity', ref: pub.id });
    taskState.update(taskId, { outcome: 'published', sanityDraftId: created.id });

    const liveUrl = `https://www.suparv.in/rentals/${draft.slug}`;
    await bots.anya.say(
      `✍️ *Published.* ${imageAssetIds.length} image${imageAssetIds.length === 1 ? '' : 's'} uploaded. The site will reflect it within ~5 minutes (ISR \`revalidate=300\`).`,
      { threadTs },
    );
    await bots.ricky.say(
      `🦝 *Task #${taskId} complete.* Live URL once ISR catches up: ${liveUrl}\nSanity doc id: \`${pub.id}\``,
      { threadTs },
    );
  } catch (err) {
    log.error('anya', 'publish failed', err);
    await bots.anya.say(`✍️ publish failed: ${(err as Error).message}. Anything I'd already created is still in Sanity Studio for manual cleanup or retry.`, { threadTs });
    note({ task: taskId, by: 'system', text: `publish failed: ${(err as Error).message}` });
  }
}
