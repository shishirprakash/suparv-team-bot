/**
 * Helper for manual / smoke testing: post a message as one of the four bots
 * without booting the full event loop.
 *
 *   npx tsx scripts/post-as.ts ricky "🦝 hello"
 */
import 'dotenv/config';
import { WebClient } from '@slack/web-api';
import { config } from '../src/config';
import type { RoleId } from '../src/types';

async function main(): Promise<void> {
  const [, , who, ...rest] = process.argv;
  const text = rest.join(' ');
  if (!who || !text) {
    console.error('Usage: tsx scripts/post-as.ts <ricky|mira|anya|dev> <text>');
    process.exit(1);
  }
  const id = who as RoleId;
  const role = config.roles[id];
  if (!role) {
    console.error(`Unknown role: ${who}. Valid: ricky | mira | anya | dev.`);
    process.exit(1);
  }
  const web = new WebClient(role.botToken);
  const res = await web.chat.postMessage({
    channel: config.primaryChannelId,
    text,
    unfurl_links: false,
    unfurl_media: false,
  });
  console.log(res.ok ? `posted ts=${res.ts}` : `failed: ${res.error}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
