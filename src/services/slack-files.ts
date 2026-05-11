import type { Bot } from '../bots/bot';
import { log } from './logger';

const ACCEPTED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export interface DownloadedImage {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  data: string; // base64
  filename: string;
  size: number;
}

/**
 * Download an image attached to a Slack message and return it as base64
 * suitable for passing into Anthropic's image content blocks.
 *
 * Slack's file URLs require the bot token in the Authorization header.
 */
export async function downloadImage(bot: Bot, file: {
  url_private?: string;
  mimetype?: string;
  name?: string;
  size?: number;
}): Promise<DownloadedImage | null> {
  if (!file.url_private || !file.mimetype || !ACCEPTED_MIME.has(file.mimetype)) {
    log.debug(bot.id, `skipping non-image file: mimetype=${file.mimetype}`);
    return null;
  }
  // 8 MB cap — anything bigger is almost certainly not a product photo.
  if (file.size && file.size > 8 * 1024 * 1024) {
    log.warn(bot.id, `image too large (${file.size} bytes); skipping`);
    return null;
  }
  const res = await fetch(file.url_private, {
    headers: { Authorization: `Bearer ${bot.role.botToken}` },
  });
  if (!res.ok) {
    log.warn(bot.id, `image fetch failed: ${res.status} ${res.statusText}`);
    return null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return {
    mediaType: file.mimetype as DownloadedImage['mediaType'],
    data: buf.toString('base64'),
    filename: file.name ?? 'image',
    size: buf.length,
  };
}
