/**
 * Upload an image to Sanity's asset store. Returns the asset _id.
 *
 * The image bytes are already in memory (base64 from Slack), so we just
 * decode to a Buffer and hand it to `client.assets.upload`.
 */
import { writeClient, canWriteToSanity, SanityWriteUnavailableError } from './client';
import { log } from '../services/logger';

export interface UploadedAsset {
  assetId: string;       // e.g. image-abc123-1080x1440-jpg
  url: string;           // CDN url for the original
  size: number;          // bytes
  mediaType: string;     // e.g. image/jpeg
  filename: string;
}

export async function uploadImageAsset(args: {
  bytes: Buffer;
  filename: string;
  mediaType: string;
}): Promise<UploadedAsset> {
  if (!canWriteToSanity()) {
    throw new SanityWriteUnavailableError(
      'Cannot upload to Sanity: safe-mode is on, or SANITY_WRITE_TOKEN is missing.',
    );
  }
  const client = writeClient();
  const asset = await client.assets.upload('image', args.bytes, {
    filename: args.filename,
    contentType: args.mediaType,
  });
  log.info('anya', `uploaded asset ${asset._id} (${args.mediaType}, ${args.bytes.length} bytes)`);
  return {
    assetId: asset._id,
    url: asset.url,
    size: args.bytes.length,
    mediaType: args.mediaType,
    filename: args.filename,
  };
}
