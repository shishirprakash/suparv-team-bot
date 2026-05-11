/**
 * One-shot revision: load a cached draft from state.json, ask Anya to revise
 * with the given feedback, save it back, and post the revised draft to Slack
 * in the original thread.
 *
 * Usage:
 *   npx tsx scripts/revise-task.ts <taskId> "<feedback text>" [--remember]
 */
import 'dotenv/config';
import { WebClient } from '@slack/web-api';
import { config } from '../src/config';
import { taskState } from '../src/state/tasks';
import type { RentalDraftOutput } from '../src/blog/rental-draft';
import { reviseRentalDraft } from '../src/blog/rental-draft';
import { addVoiceNote } from '../src/blog/voice-notes';
import { formatRentalDraft } from '../src/blog/format';
import { note } from '../src/services/ledger';

async function main(): Promise<void> {
  taskState.load();
  const [, , taskIdRaw, feedbackRaw, ...rest] = process.argv;
  const remember = rest.includes('--remember');

  if (!taskIdRaw || !feedbackRaw) {
    console.error('Usage: tsx scripts/revise-task.ts <taskId> "<feedback>" [--remember]');
    process.exit(1);
  }
  const taskId = Number.parseInt(taskIdRaw, 10);
  const task = taskState.get(taskId);
  if (!task) {
    console.error(`No task #${taskId} in state.json`);
    process.exit(1);
  }
  const previous = (task.meta as { draft?: RentalDraftOutput }).draft;
  if (!previous) {
    console.error(`Task #${taskId} has no cached draft`);
    process.exit(1);
  }

  const anya = new WebClient(config.roles.anya.botToken);
  await anya.chat.postMessage({
    channel: task.channel,
    thread_ts: task.threadTs,
    text: `✍️ on it — revising based on your feedback…`,
  });

  if (remember) {
    addVoiceNote(feedbackRaw);
    console.log('voice-note saved');
  }

  const revised = await reviseRentalDraft({
    previous,
    feedback: feedbackRaw,
    taskId,
    who: 'anya',
  });

  taskState.update(taskId, { meta: { ...task.meta, draft: revised } });
  note({ task: taskId, by: 'anya', text: `revised (one-shot): ${feedbackRaw.slice(0, 100)}` });

  await anya.chat.postMessage({
    channel: task.channel,
    thread_ts: task.threadTs,
    text: formatRentalDraft(revised),
  });
  console.log('posted revised draft.');
}

main().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});
